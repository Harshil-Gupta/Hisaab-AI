import {formatMoney,type Language,type Workspace} from "@/lib/contracts";
import {amountPaise,localDigits,localized,normalized} from "@/lib/server/ai/values";
import type {Handoff} from "@/lib/v3/assistant";
import {quoteTotals,type Order,type OrderSeed} from "@/lib/v3/orders";

type Reply={text:string;handoff?:Handoff};
type Say=(en:string,hi:string,kn:string)=>string;

const quote=/\b(?:quotes?|quotations?|estimate|koteshan)\b|कोटेशन|कोटेशन्|क्वोट|ಕೊಟೇಶನ್|ಕೋಟೇಶನ್|ಕ್ವೋಟ್/u;
const quantity=/\b(?:quantity|qty|matra)\b|मात्रा|संख्या|ಪ್ರಮಾಣ|ಸಂಖ್ಯೆ/u;
const edit=/\b(?:change|update|revise|edit|correct|set|karo|kar do|badlo|badal|make)\b|बदल|कर दो|बढ़ा|ಬದಲ|ಮಾಡಿ/u;
const statement=/\b(?:statements?|khata|khaata)\b|स्टेटमेंट|खाता|ಸ್ಟೇಟ್ಮೆಂಟ್|ಸ್ಟೇಟ್‌ಮೆಂಟ್|ಖಾತೆ/u;
const stock=/\b(?:inventory|stock|available to ship|ready to ship|ship today)\b|स्टॉक|उपलब्ध|ಸ್ಟಾಕ್|ಲಭ್ಯ/u;
const reconciliation=/\b(?:unmatched|unallocated|unreconciled|reconcile|reconciliation|bank statement|bank credits?)\b|बेमेल|मिलान|अनमैच|ಹೊಂದಿಕೆಯಾಗದ|ಹೊಂದಾಣಿಕೆ|ಮ್ಯಾಚ್ ಆಗದ/u;
const reference=/\bqt[- ]([a-z0-9]{6,16})\b/iu;
const includes=(text:string,word:string)=>!!normalized(word) && (" "+text+" ").includes(" "+normalized(word)+" ");

function quantityOf(text:string) {
  const numbers = [...text.replace(reference,"").matchAll(/[+-]?\d[\d,]*(?:\.\d+)?/gu)];
  if(numbers.length!==1 || !/^\d{1,7},?$/u.test(numbers[0][0])) return null;
  const n=Number(numbers[0][0].replace(/,$/u,""));
  return n>0 && n<=1_000_000 ? n : null;
}

function preview(say:Say,data:Workspace,seed:OrderSeed,prior?:Order):Reply {
  const customer=data.customers.find(c=>c.id===(prior?.customerId ?? seed.customerId));
  const line=seed.lines?.[0];
  const handoff:Handoff={page:"orders",seed};
  if (!line?.quantity || !line.unitPaise || !line.description) {
    return {handoff,text:say("Complete the customer, item, quantity and unit price in the quote editor.",
      "कोटेशन में ग्राहक, सामान, संख्या और प्रति इकाई कीमत जाँचें।","ಕೊಟೇಶನ್‌ನಲ್ಲಿ ಗ್ರಾಹಕ, ವಸ್ತು, ಸಂಖ್ಯೆ ಮತ್ತು ಪ್ರತಿ ಘಟಕದ ಬೆಲೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.")};
  }
  const {quantity,unitPaise,description}=line;
  let total;
  try {
    total=quoteTotals({lines:[{quantity,unitPaise,description,productId:null,id:"1",unitCostPaise:prior?.lines[0].unitCostPaise ?? 0}],
      discountBps:prior?.discountBps ?? 0,extraPaise:prior?.extraPaise ?? 0}).totalPaise;
  } catch {
    return {text:say("Check the quote quantity and unit price.","कृपया संख्या और कीमत जाँचें।","ಸಂಖ್ಯೆ ಮತ್ತು ಬೆಲೆಯನ್ನು ಪರಿಶೀಲಿಸಿ.")};
  }
  const subject = [prior?.reference,customer?.name,description].filter(Boolean).join(" · ");
  const figures=quantity+" × "+formatMoney(unitPaise);
  const closing=formatMoney(total);
  return {handoff,text:say(
    subject+"\n"+figures+". Quote total "+closing+". Review and save the quote to keep these terms. No sale recorded.",
    subject+"\n"+figures+"। कुल कोटेशन "+closing+"। जाँचकर कोटेशन सेव करें। बिक्री दर्ज नहीं हुई है।",
    subject+"\n"+figures+". ಒಟ್ಟು ಕೊಟೇಶನ್ "+closing+". ಪರಿಶೀಲಿಸಿ ಉಳಿಸಿ. ಮಾರಾಟ ದಾಖಲಾಗಿಲ್ಲ.")};
}

// Narrow to one line before suggesting any price. Multi-line terms and unclear
// totals go to the form for explicit entry instead of guessing a unit price.
function parseTerms(input:string) {
  const numbers=[...input.matchAll(/[+-]?\d+(?:,\d+)*(?:\.\d+)?/gu)];
  if(numbers.length!==2 || /\b(?:total|discount|advance|off|tax|excluding|including)\b|%|कुल|ಒಟ್ಟು/iu.test(input)) return null;
  const [first,last]=numbers;
  const qty=Number(first[0]);
  const unitPaise=amountPaise(last[0]);
  if (!/^\d+$/u.test(first[0]) || qty<1 || qty>1_000_000 || !unitPaise || /^[+-]/u.test(last[0])) return null;
  const middle=input.slice(first.index!+first[0].length,last.index);
  if (!/(?:@|\bat\b|₹|\brs\.?|\binr\b)/iu.test(middle) && !/(?:per|each|piece|प्रति|प्रत्येक|ಪ್ರತಿ)/iu.test(input.slice(last.index))) return null;
  const description=middle.split(/[,;@₹]|\b(?:quote|quotation|at|for|ka|ke|ki|rs|inr|priced)\b|के लिए|का |की |कोटेशन|प्रति|ಕೋಟೇಶನ್|ಕೊಟೇಶನ್|ಪ್ರತಿ/iu)[0]
    .trim().replace(/[.।]+$/u,"");
  if (!description || description.length>200 || /\b(?:and|aur)\b/iu.test(description)) return null;
  return {description,quantity:qty,unitPaise};
}

export function assistantV3(input:string,language:Language,data:Workspace,contextId?:string):Reply|null {
  const raw=localDigits(input.normalize("NFKC").trim());
  const text=normalized(raw);
  const say:Say=(en,hi,kn)=>localized(language,en,hi,kn);
  const flags=data.v3;
  const unavailable={text:say("This feature is disabled. You can still review existing entries in Transactions.",
    "यह सुविधा बंद है। पुरानी एंट्री के लिए लेन-देन देखें।","ಈ ಸೌಲಭ್ಯ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ. ಹಳೆಯ ದಾಖಲೆಗಳಿಗೆ ವಹಿವಾಟುಗಳನ್ನು ನೋಡಿ.")};
  const ref=reference.exec(raw)?.[1]?.toUpperCase();
  const correction=quantity.test(text) && edit.test(text);
  const isQuote=quote.test(text) || !!ref || correction;
  const isBank=reconciliation.test(text);
  const isStock=stock.test(text);
  const isStatement=statement.test(text);
  if (!isQuote && !isBank && !isStock && !isStatement) return null;
  if(!flags?.assistant) return unavailable;
  const customers=data.customers.filter(c=>[c.name,...c.aliases].some(alias=>includes(text,alias)));
  const customer=customers[0];
  const clarify={text:say("Please name one customer exactly as shown in Customers.",
    "कृपया ग्राहकों की सूची से एक ग्राहक का पूरा नाम बताएं।","ಗ್ರಾಹಕರ ಪಟ್ಟಿಯಲ್ಲಿರುವಂತೆ ಒಬ್ಬ ಗ್ರಾಹಕರ ಪೂರ್ಣ ಹೆಸರು ಹೇಳಿ.")};
  const productChoice={text:say("Please specify one product from Inventory.",
    "इन्वेंटरी से एक सामान का नाम बताएं।","ಇನ್ವೆಂಟರಿಯಿಂದ ಒಂದು ಉತ್ಪನ್ನದ ಹೆಸರನ್ನು ನೀಡಿ.")};
  if (isQuote) {
    if(!flags.orders) return unavailable;
    if(customers.length>1) return clarify;
    const choose={text:say("Specify the draft quote reference and the new quantity, or open the quote to edit individual lines.",
      "ड्राफ्ट कोटेशन का नंबर और नई संख्या बताएं या कोटेशन खोलकर बदलाव करें।",
      "ಕರಡು ಕೊಟೇಶನ್ ಸಂಖ್ಯೆ ಮತ್ತು ಹೊಸ ಪ್ರಮಾಣ ತಿಳಿಸಿ ಅಥವಾ ಕೊಟೇಶನ್ ತೆರೆಯಿರಿ.")};
    const previous=data.messages.at(-1);
    const context=previous?.role==="assistant" && previous.handoff?.page==="orders" ? previous.handoff.seed : undefined;
    if(ref || correction || (edit.test(text) && /\b(?:edit|revise|update)\b/u.test(text))) {
      const count=correction ? quantityOf(raw) : undefined;
      if (count===null) return choose;
      const drafts=(data.orders??[]).filter(o=>o.status==="draft" && (!customer || o.customerId===customer.id));
      let prior:Order|undefined;
      if (ref) prior=drafts.find(o=>o.reference==="QT-"+ref);
      else if (customer) prior=drafts.length===1 ? drafts[0] : undefined;
      else if (context && (contextId===undefined || previous?.id===contextId)) {
        if (!context.id && context.lines?.length===1 && count) {
          return preview(say,data,{...context,lines:[{...context.lines[0],quantity:count}]});
        }
        prior=drafts.find(o=>o.id===context.id && o.revision===context.revision);
      }
      if (!prior || prior.lines.length!==1 || (!count && /\b(?:change|update)\b/u.test(text))) return choose;
      const {id,description,unitPaise,productId,quantity:old}=prior.lines[0];
      if(productId && !flags.stock) return unavailable;
      return preview(say,data,{id:prior.id,revision:prior.revision,customerId:prior.customerId,
        lines:[{id,description,unitPaise,productId,quantity:count??old}]},prior);
    }
    const terms=parseTerms(raw);
    const candidates=terms && flags.stock ? (data.products??[]).filter(p=>includes(normalized(terms.description),p.name)) : [];
    if (candidates.length>1) return productChoice;
    const productId=candidates[0] && normalized(candidates[0].name)===normalized(terms!.description) ? candidates[0].id : null;
    const seed:OrderSeed={customerId:customer?.id,lines:terms?[{...terms,productId}]:undefined};
    const result=preview(say,data,seed);
    if(!customer) result.text=clarify.text+" "+result.text;
    return result;
  }
  if(isBank) {
    if(!flags.reconciliation) return unavailable;
    const unresolved=(data.bankRows??[]).filter(row=>row.status==="unmatched" || row.status==="review").length;
    return {handoff:{page:"reconciliation"},text:say(
      unresolved+" statement rows need review. Check the evidence before linking a receipt or recording a payment.",
      unresolved+" बैंक एंट्री की समीक्षा बाकी है। भुगतान दर्ज करने से पहले जाँचें।",
      unresolved+" ಬ್ಯಾಂಕ್ ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸಬೇಕು. ಪಾವತಿಯನ್ನು ದಾಖಲಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.")};
  }
  if(isStatement) {
    if(!flags.reports) return unavailable;
    if(customers.length!==1) return clarify;
    const name=customer.name, balance=formatMoney(customer.outstandingPaise);
    return {handoff:{page:"statements",customerId:customer.id},text:say(
      name+" has "+balance+" outstanding. Open the statement to choose a date range.",
      name+" का बकाया "+balance+" है। अवधि चुनने के लिए स्टेटमेंट खोलें।",
      name+" ಬಾಕಿ "+balance+". ದಿನಾಂಕಗಳನ್ನು ಆಯ್ಕೆ ಮಾಡಲು ಸ್ಟೇಟ್ಮೆಂಟ್ ತೆರೆಯಿರಿ.")};
  }
  if (!flags.stock) return unavailable;
  const products=data.products??[];
  const matches=products.filter(p=>includes(text,p.name));
  if (matches.length>1) return productChoice;
  const product=matches[0];
  const available=product?[product]:products.filter(p=>p.available>0);
  const lines=available.slice(0,5).map(p=>p.name+" · "+p.available);
  const heading = say("Available after reservations","आरक्षण के बाद उपलब्ध","ಕಾಯ್ದಿರಿಸಿದ ನಂತರ ಲಭ್ಯ");
  return {handoff:{page:"stock",productId:product?.id??""},text:lines.length ? [heading,...lines].join("\n") :
    say("No tracked items are currently available.","कोई ट्रैक किया हुआ सामान उपलब्ध नहीं है।","ಲಭ್ಯವಿರುವ ಉತ್ಪನ್ನಗಳಿಲ್ಲ.")};
}
