import { randomUUID } from "node:crypto";
import { safePaise, StoreError, todayInIndia, type Sql } from "../../db/database";
import { normalized, referenceKey, type BankCommand, type BankRow } from "../../../v3/reconciliation";

const projection = `id, import_id AS "importId", account, booked_on::text AS date, reference,
  direction, description, amount_paise AS "amountPaise", state AS status, issue, payment_id AS "paymentId", revision`;

export async function readBankRows(sql:Sql,id:string):Promise<BankRow[]> {
  const rows=await sql.query<BankRow>(`SELECT ${projection} FROM hisaab.bank_rows WHERE business_id=$1
    ORDER BY booked_on DESC, created_at DESC, id`,[id]);
  return rows.map(r=>({...r,amountPaise:safePaise(r.amountPaise)}));
}

// The caller holds the business lock, including during duplicate checks and receipt posting.
async function importStatement(sql:Sql,id:string,cmd:Extract<BankCommand,{type:"bank_import"}>) {
  const importId=randomUUID();
  const account=normalized(cmd.account);
  const today=todayInIndia();
  const existing=await sql.query<BankRow>(`SELECT ${projection} FROM hisaab.bank_rows WHERE business_id=$1 AND account_key=$2`,[id,account]);
  const refs=new Map(existing.filter(r=>referenceKey(r.reference)).map(r=>[referenceKey(r.reference),r]));
  const seen=new Set(existing.map(r=>[r.date,r.direction,r.amountPaise].join("|")));
  for(const r of cmd.rows) {
    if(r.date>today) throw new StoreError("Statement dates cannot be in the future.",400);
    const ref=referenceKey(r.reference);
    const prior=ref && refs.get(ref);
    if(prior) {
      if(prior.date!==r.date || prior.direction!==r.direction || safePaise(prior.amountPaise)!==r.amountPaise)
        throw new StoreError("This reference has conflicting amounts, dates or directions. Check the account and reference column.",409);
      continue;
    }
    const key=[r.date,r.direction,r.amountPaise].join("|");
    const issue=r.direction!=="credit" ? "Only incoming customer credits can be allocated." :
      !ref ? seen.has(key) ? "Possible duplicate. Same amount and date without a reference." :
      "No stable reference. Check for duplicates before matching." : "";
    const row:BankRow={...r,id:randomUUID(),importId,account:cmd.account,status:issue?"review":"unmatched",revision:1,paymentId:null,issue};
    await sql.query(`INSERT INTO hisaab.bank_rows
      (business_id,id,import_id,account,account_key,booked_on,reference,ref_key,direction,description,amount_paise,state,issue)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id,row.id,importId,cmd.account,account,r.date,r.reference,ref,r.direction,r.description,r.amountPaise,row.status,issue]);
    seen.add(key);
    if(ref) refs.set(ref,row);
  }
}

export async function applyBank(sql:Sql,id:string,cmd:BankCommand,
  post:(saleId:string,amountPaise:number,date:string,expectedPaise:number)=>Promise<string>) {
  if(cmd.type==="bank_import") return importStatement(sql,id,cmd);
  const [row]=await sql.query<BankRow>(`SELECT ${projection} FROM hisaab.bank_rows WHERE business_id=$1 AND id=$2 FOR UPDATE`,[id,cmd.id]);
  if(!row) throw new StoreError("Statement row not found.",404);
  if(row.revision!==cmd.revision) throw new StoreError("The statement row changed. Refresh and review it again.",409);
  const amount=safePaise(row.amountPaise);
  let state:BankRow["status"]="linked";
  let paymentId:string|null=null;
  if(cmd.type==="bank_reopen") {
    if(row.status!=="excluded") throw new StoreError("Only excluded rows can be reopened.",409);
    state=row.issue?"review":"unmatched";
  } else {
    if(row.status==="linked"||row.status==="excluded") throw new StoreError("This row is already resolved.",409);
    if(cmd.type==="bank_exclude") state="excluded";
    else {
      if(row.direction!=="credit" || row.date>todayInIndia()) throw new StoreError("Only received customer credits may be allocated.",400);
      if(cmd.type==="bank_link") {
        const [receipt] = await sql.query(`SELECT p.id FROM hisaab.payments p
          JOIN hisaab.sales s ON s.business_id=p.business_id AND s.id=p.sale_id
          WHERE p.business_id=$1 AND p.id=$2 AND p.reversed_at IS NULL AND s.reversed_at IS NULL
            AND p.amount_paise=$3 AND NOT EXISTS
              (SELECT 1 FROM hisaab.bank_rows r WHERE r.business_id=$1 AND r.payment_id=p.id)`,[id,cmd.paymentId,amount]);
        if(!receipt) throw new StoreError("Choose an active unlinked receipt for the same amount.",409);
        paymentId=cmd.paymentId;
      } else {
        const [sale]=await sql.query<{balance:string|number;date:string}>(`SELECT s.booked_on::text AS date,
          s.amount_paise - COALESCE((SELECT SUM(amount_paise) FROM hisaab.payments
          WHERE business_id=$1 AND sale_id=s.id AND reversed_at IS NULL),0) AS balance
          FROM hisaab.sales s WHERE s.business_id=$1 AND s.id=$2 AND s.reversed_at IS NULL`,[id,cmd.saleId]);
        if(!sale || safePaise(sale.balance)!==cmd.expectedPaise || cmd.expectedPaise<amount || row.date<sale.date)
          throw new StoreError("Check the invoice date and current outstanding balance before posting.",409);
        if(!cmd.distinctReceipt) {
          const [possibleDuplicate]=await sql.query(`SELECT id FROM hisaab.payments WHERE business_id=$1 AND sale_id=$2
            AND amount_paise=$3 AND received_on=$4 AND reversed_at IS NULL LIMIT 1`,[id,cmd.saleId,amount,row.date]);
          if(possibleDuplicate) throw new StoreError("A receipt for this invoice has the same date and amount. Verify it is a separate payment.",409);
        }
        paymentId=await post(cmd.saleId,amount,row.date,cmd.expectedPaise);
      }
    }
  }
  await sql.query(`UPDATE hisaab.bank_rows SET state=$3,payment_id=$4,revision=revision+1
    WHERE business_id=$1 AND id=$2`,[id,row.id,state,paymentId]);
}

export async function unlinkPayment(sql:Sql,id:string,paymentId:string) {
  await sql.query(`UPDATE hisaab.bank_rows SET state='review',payment_id=NULL,
    issue='Linked receipt reversed. Verify this credit before matching again.',revision=revision+1
    WHERE business_id=$1 AND payment_id=$2`,[id,paymentId]);
}
