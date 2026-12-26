import {randomUUID} from "node:crypto";
import {NextRequest} from "next/server";
import {afterAll,beforeAll,expect,test,vi} from "vitest";
import {GET} from "@/app/api/v3/reports/route";
import {closeDatabase,scopedTransaction} from "@/lib/server/db/database";
import {createWorkspace,getWorkspace} from "@/lib/server/store";
import {dailyReview,type Statement} from "@/lib/v3/reports";

const id=randomUUID(),other=randomUUID();
beforeAll(async()=>{
  await createWorkspace(id,false);
  await createWorkspace(other,true);
  await scopedTransaction(id,async sql=>{
    await sql.query("INSERT INTO hisaab.customers (business_id,id,name) VALUES ($1,'party','Sharma'),($1,'bulk','=hidden, party')",[id]);
    await sql.query(`INSERT INTO hisaab.sales (business_id,id,customer_id,reference,item,quantity,amount_paise,booked_on)
      VALUES ($1,'sale','party','INV-1','Gifts',200,8000000,'2026-01-05')`,[id]);
    await sql.query(`INSERT INTO hisaab.payments (business_id,id,sale_id,amount_paise,received_on,reversed_at)
      VALUES ($1,'first','sale',3000000,'2026-01-05',NULL), ($1,'last','sale',5000000,'2026-01-31','2026-02-01')`,[id]);
    await sql.query(`INSERT INTO hisaab.ledger_entries (business_id,id,type,record_id,amount_paise,booked_on,reverses_entry_id)
      VALUES ($1,'i','sale','sale',8000000,'2026-01-05',NULL),($1,'a','payment','first',3000000,'2026-01-05',NULL),
        ($1,'b','payment','last',5000000,'2026-01-31',NULL),($1,'r','payment','last',-5000000,'2026-02-01','b')`,[id]);
    await sql.query(`INSERT INTO hisaab.sales (business_id,id,customer_id,reference,item,quantity,amount_paise,booked_on)
      SELECT $1,'sale'||n,'bulk','+test'||n,'Item',1,101,'2026-01-01' FROM generate_series(1,150) n`,[id]);
    await sql.query(`INSERT INTO hisaab.ledger_entries (business_id,id,type,record_id,amount_paise,booked_on)
      SELECT $1,'bulk'||n,'sale','sale'||n,101,'2026-01-01' FROM generate_series(1,150) n`,[id]);
  });
});
afterAll(closeDatabase);

function report(query:string,business:string=id) {
  return GET(new NextRequest("https://demo.local/api/v3/reports?"+query,{headers:business?{cookie:"hisaab_workspace="+business}:{}}));
}
async function data(query:string):Promise<Statement> {
  const response=await report(query);
  expect(response.status).toBe(200);
  return response.json();
}

test("a reversal changes February without altering January or writing any ledger entries",async()=>{
  const before=await getWorkspace(id);
  const january=await data("customerId=party&from=2026-01-01&to=2026-01-31");
  expect(january).toMatchObject({openingPaise:0,closingPaise:0,paymentsPaise:8000000,count:3});
  expect(january.entries.map(e=>e.balancePaise)).toEqual([8000000,5000000,0]);
  const february=await data("customerId=party&from=2026-02-01&to=2026-02-28");
  expect(february.entries[0]).toMatchObject({kind:"Receipt reversal",signedPaise:5000000,balancePaise:5000000});
  expect(february.openingPaise).toEqual(january.closingPaise);
  const march=await data("customerId=party&from=2026-03-01&to=2026-03-31");
  expect(march).toMatchObject({openingPaise:5000000,closingPaise:5000000,count:0});
  expect(await getWorkspace(id)).toEqual(before);
});

test("pagination retains running balances, CSV and print cover all 150 entries",async()=>{
  const last=await data("customerId=bulk&page=6");
  expect(last).toMatchObject({count:150,page:6,closingPaise:15150});
  expect(last.entries).toHaveLength(25);
  expect(last.entries[0].balancePaise).toBe(126*101);
  expect((await data("customerId=bulk&page=6&format=print")).entries).toHaveLength(150);
  const response=await report("customerId=bulk&page=6&format=csv");
  const csv=await response.text();
  expect(csv.trim().split("\r\n")).toHaveLength(153);
  expect(csv).toContain("\"'=hidden, party\"");
  expect(csv).toContain("\"'+test");
  expect(csv).not.toContain("INV-1");
});

test("statement access validates session, business, dates, and the server feature switch",async()=>{
  expect((await report("customerId=party","")).status).toBe(401);
  expect((await report("customerId=party&format=csv",other)).status).toBe(404);
  expect((await report("customerId=party&from=2026-02-28&to=2026-02-01")).status).toBe(400);
  expect((await report("customerId=party&from=2026-02-29")).status).toBe(400);
  try {
    vi.stubEnv("HISAAB_DISABLE_V3","reports");
    expect((await report("customerId=party")).status).toBe(404);
  } finally {vi.unstubAllEnvs();}
});

test("priorities deduplicate each source and link to the exact missed invoice, credit, and document",async()=>{
  const workspace=await getWorkspace(other);
  const sale=workspace.sales.find(s=>s.amountPaise>s.paidPaise)!;
  const credit={id:"row",reference:"UTR",importId:"import",date:"2026-01-01",account:"main",amountPaise:50000,
    status:"review" as const,direction:"credit" as const,description:"",issue:"",paymentId:null,revision:1};
  const list=dailyReview({...workspace,bankRows:[credit,credit],collectionEvents:[{id:"p",kind:"promise",saleId:sale.id,
    text:"",date:"2001-04-02",createdAt:"2001-04-01",language:null,balancePaise:100}]});
  expect(list[0]).toMatchObject({page:"vasooli",target:sale.reference});
  expect(list[1]).toMatchObject({page:"reconciliation",target:"row"});
  expect(list.filter(r=>r.target==="row")).toHaveLength(1);
  expect(list.some(r=>r.target==="document-demo-1")).toBe(true);
});
