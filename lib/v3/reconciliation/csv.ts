import { importLine, normalized, referenceKey, type ImportLine } from "./index";

type Column = "date"|"reference"|"amount"|"debit"|"direction"|"description";
type Mapping = Record<Column,number>;
const aliases:Record<Column,string[]> = {
  date:["date","transaction date","txn date","value date","posting date"],
  amount:["amount","credit","credit amount","deposit","deposit amount","amount inr","amount rs","credit inr"],
  debit:["debit","withdrawal","withdrawal amount","debit amount","debit inr"],
  direction:["type","direction","transaction type","dr cr","cr dr","debit credit"],
  reference:["reference","transaction reference","transaction id","reference number","reference no","ref","ref no","utr","upi ref no","utr no","upi transaction id"],
  description:["description","remarks","narration","details","particulars","payer"],
};
export const columns:Column[]=["date","amount","reference","description","direction","debit"];
export function defaultMapping(headers:string[]) {
  const mapping={} as Mapping;
  for(const key of columns) mapping[key]=headers.findIndex(h=>aliases[key].includes(h.toLowerCase().replace(/[^a-z0-9]+/g," ").trim()));
  return mapping;
}

// Quote-aware parsing keeps transaction references and grouped INR amounts intact.
export function readCsv(text:string) {
  if(text.length>512_000) throw new Error("Split the CSV into files smaller than 500 KB.");
  const input=text.replace(/^\uFEFF/u,"").replace(/\r\n?/g,"\n");
  const rows:string[][]=[];
  let row:string[]=[], field="", quoted=false, closed=false;
  for(let i=0;i<=input.length;i++) {
    const c=input[i]??"\n";
    if(quoted) {
      if(c!=='"') field+=c;
      else if(input[i+1]==='"') { field+='"'; i++; }
      else { quoted=false; closed=true; }
    } else if(c===","||c==="\n") {
      row.push(field.trim());
      field=""; closed=false;
      if(row.length>80) throw new Error("The statement has over 80 columns. Check commas and quotes.");
      if(c==="\n") {
        if(row.some(Boolean)) rows.push(row);
        row=[];
      }
    } else if(c==='"' && !closed && !field.trim()) { quoted=true; field=""; }
    else if(closed && c.trim()) throw new Error("Check quotes and separators in the CSV.");
    else if(c==='"') throw new Error("Unexpected quote in a CSV field.");
    else field+=c;
  }
  if(quoted) throw new Error("Close the quoted field in the CSV.");
  const [headers,...body]=rows;
  if(!headers || !body.length) throw new Error("Include column headers and at least one row.");
  if(body.length>250) throw new Error("Import up to 250 statement rows at a time.");
  return {headers,body};
}

function amount(text:string) {
  const cleaned=text.trim().replace(/^(?:inr|rs\.?|₹)\s*/i,"");
  const m=/^([+-]?)(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if(!m) throw new Error("Use an INR amount with up to two decimal places.");
  const paise=Number(m[2].replaceAll(",",""))*100+Number((m[3]??"").padEnd(2,"0"));
  if(!Number.isSafeInteger(paise)||paise>1_000_000_000_000) throw new Error("Amount outside supported range.");
  return m[1]==="-" ? -paise : paise;
}

export function mapCsv(csv:ReturnType<typeof readCsv>, mapping:Mapping, today:string) {
  if(mapping.date<0 || mapping.amount<0) throw new Error("Choose date and amount columns.");
  const selected=Object.values(mapping).filter(n=>n>=0);
  if(new Set(selected).size!==selected.length) throw new Error("Select a different column for each field.");
  return csv.body.map((row,i):ImportLine=>{
    try {
      if(row.length!==csv.headers.length) throw new Error("Column count differs. Quote amounts containing commas.");
      const get=(key:Column)=>row[mapping[key]]??"";
      const local=/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(get("date"));
      const date=local ? [local[3],local[2].padStart(2,"0"),local[1].padStart(2,"0")].join("-") : get("date");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || date>today || date<"1900-01-01" || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)
        throw new Error("Use YYYY-MM-DD or DD/MM/YYYY through today.");
      const primary=get("amount") ? amount(get("amount")) : 0;
      const debit=get("debit") ? amount(get("debit")) : 0;
      if((primary&&debit)||(!primary&&!debit)) throw new Error("Choose one non-zero credit or debit amount.");
      const type=normalized(get("direction"));
      const description=get("description");
      let direction:ImportLine["direction"]=debit||primary<0 ? "debit":"credit";
      if(type && !/^(?:C|CR|CREDIT|IN|DEPOSIT|D|DR|DEBIT|OUT|WITHDRAWAL|REFUND|REVERSAL)$/.test(type))
        throw new Error("Check the direction column. Use Credit, Debit, CR, DR or Refund.");
      if(direction==="debit" && /^(?:C|CR|CREDIT|IN|DEPOSIT)$/.test(type)) throw new Error("Credit type conflicts with a debit amount.");
      if(/^(?:D|DR|DEBIT|OUT|WITHDRAWAL)$/.test(type)) direction="debit";
      if(/^(?:REFUND|REVERSAL)$/.test(type)||/\b(?:refund|reversal)\b/i.test(description)) direction="refund";
      const parsed=importLine.safeParse({date,reference:get("reference"),amountPaise:Math.abs(primary||debit),direction,description});
      if(!parsed.success) throw new Error("Check field lengths. Reference supports 100 characters and description 200.");
      return parsed.data;
    } catch(e) { throw new Error("Row "+(i+2)+" · "+(e instanceof Error?e.message:"Invalid values")); }
  });
}

export function previewRows(items:ImportLine[],prior:ImportLine[]) {
  const refs=new Map(prior.map(r=>[referenceKey(r.reference),r]));
  return items.map(row=>{
    const ref=referenceKey(row.reference);
    const old=ref&&refs.get(ref);
    if(old) {
      if(old.amountPaise!==row.amountPaise||old.direction!==row.direction||old.date!==row.date)
        throw new Error("Conflicting statement entries for "+ref+". Check the account and reference column.");
      return {row,action:"Skip duplicate"};
    }
    if(ref) refs.set(ref,row);
    return {row,action:row.direction!=="credit"?"Review only":!ref?"Check duplicate":"Import"};
  });
}
