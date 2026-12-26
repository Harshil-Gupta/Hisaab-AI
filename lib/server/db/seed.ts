import type { DocumentRecord, Profile } from "../../contracts";
import { relativeDay, todayInIndia, type Parameter, type Sql } from "./database";

const customers = [
  ["cust-sharma", "Sharma Enterprises", ["Sharma", "Sharma ji", "शर्मा", "ಶರ್ಮಾ"]],
  ["cust-rahul", "Rahul Enterprises", ["Rahul", "राहुल", "ರಾಹುಲ್"]],
  ["cust-gupta", "Gupta Enterprises", ["Gupta", "Gupta ji", "गुप्ता"]],
  ["cust-mehta", "Mehta Retail", ["Mehta"]],
  ["cust-rangoli", "Rangoli Collective", ["Rangoli"]],
  ["cust-parijat", "Parijat Hotels", ["Parijat"]],
  ["cust-kirti", "Kirti Training Studio", ["Kirti"]],
  ["cust-saanjh", "Saanjh Stores", ["Saanjh"]],
  ["cust-banyan", "Banyan Events", ["Banyan"]],
  ["cust-amaltas", "Amaltas Works", ["Amaltas"]],
  ["cust-uttara", "Uttara Design House", ["Uttara"]],
  ["cust-nandini", "Nandini Homeware", ["Nandini"]],
  ["cust-mitra", "Mitra Canteens", ["Mitra"]],
  ["cust-bluekite", "Blue Kite Services", ["Blue Kite"]],
  ["cust-dhaaga", "Dhaaga Textiles", ["Dhaaga"]],
  ["cust-indigofinch", "Indigo Finch Collective", ["Indigo Finch"]],
  ["cust-pathik", "Pathik Travel Desk", ["Pathik"]],
  ["cust-aamra", "Aamra Market", ["Aamra"]],
  ["cust-neem", "Neem Studio", ["Neem"]],
  ["cust-sitara", "Sitara Learning", ["Sitara"]],
] as const;

const suppliers = [
  ["sup-packcraft", "PackCraft Supplies"],
  ["sup-copperleaf", "Copperleaf Print House"],
  ["sup-papertrail", "Paper Trail Wholesale"],
  ["sup-kaarigar", "Kaarigar Workshop"],
  ["sup-brassbloom", "Brass Bloom Traders"],
  ["sup-tiffin", "Tiffin Couriers"],
  ["sup-jute", "Jute Lane Co-op"],
  ["sup-saffron", "Saffron Packaging"],
] as const;

const products = [
  ["Gift Hampers", 40000], ["Executive Diaries", 28000], ["Steel Water Bottles", 34000],
  ["Custom Notebooks", 14500], ["Branded Mugs", 16000], ["Packaging Boxes", 8500],
  ["Festive Gifting Kits", 61000], ["Canvas Tote Bags", 16500], ["Desk Organisers", 33000],
  ["Pen Gift Sets", 21000], ["Insulated Tumblers", 45000], ["Snack Samplers", 32000],
  ["Cotton Pouches", 9500], ["Recycled Paper Cards", 3800], ["Tea Gift Sets", 36500],
] as const;

const expenseTypes = [
  ["Logistics", "Local deliveries"], ["Packaging", "Protective carton material"],
  ["Utilities", "Workshop electricity"], ["Marketing", "Product catalogue printing"],
  ["Office", "Workshop supplies"], ["Travel", "Supplier visit"],
] as const;

type Row = Parameter[];

async function insertRows(sql: Sql, target: string, rows: Row[]) {
  const values = rows.map((row, rowIndex) => `(${row.map((_, index) => `$${rowIndex * row.length + index + 1}`).join(", ")})`);
  await sql.query(`INSERT INTO ${target} VALUES ${values.join(", ")}`, rows.flat());
}

export function defaultProfile(demo: boolean): Profile {
  return {
    name: demo ? "Utsav Corporate Gifts" : "My business",
    owner: demo ? "Ananya" : "",
    category: demo ? "Corporate gifting & distribution" : "",
    phone: "", email: "", gstin: "", currency: "INR", timezone: "Asia/Kolkata", language: "en-IN", demo,
  };
}

export async function seedDemo(sql: Sql, businessId: string, today = todayInIndia()) {
  const ledger: Row[] = [];
  const sales: Row[] = [];
  const payments: Row[] = [];
  const expenses: Row[] = [];
  const purchases: Row[] = [];
  const supplierPayments: Row[] = [];
  const tasks: Row[] = [];
  const documents: Row[] = [];

  await insertRows(sql, "hisaab.customers (business_id, id, name, phone, email, aliases)",
    customers.map(([id, name, aliases]) => [businessId, id, name, "", `${id.slice(5)}@example.invalid`, JSON.stringify(aliases)]));
  await insertRows(sql, "hisaab.suppliers (business_id, id, name, phone, email)",
    suppliers.map(([id, name]) => [businessId, id, name, "", `${id.slice(4)}@example.invalid`]));

  for (let index = 0; index < 60; index += 1) {
    const [customerId] = customers[(index * 7) % customers.length];
    const [item, unitPaise] = products[(index * 13) % products.length];
    const quantity = 12 + (index * 19) % 83;
    const amount = quantity * unitPaise;
    const date = relativeDay(today, -Math.floor(index * 0.8));
    const due = relativeDay(date, 14 + (index % 4) * 3);
    const id = `sale-demo-${index + 1}`;
    sales.push([businessId, id, customerId, `INV-${1001 + index}`, item, quantity, amount, date, due]);
    ledger.push([businessId, `ledger-${id}`, "sale", id, amount, date]);
    if (index % 3 !== 2) {
      const paid = index % 3 === 0 ? amount : Math.floor(amount * 2 / 5);
      const paidOn = relativeDay(date, Math.min(Math.floor(index * 0.8), 2 + index % 9));
      const paymentId = `payment-demo-${index + 1}`;
      payments.push([businessId, paymentId, id, paid, paidOn]);
      ledger.push([businessId, `ledger-${paymentId}`, "payment", paymentId, paid, paidOn]);
    }
  }

  for (let index = 0; index < 30; index += 1) {
    const [category, detail] = expenseTypes[index % expenseTypes.length];
    const amount = (450 + (index * 799) % 8000) * 100;
    const date = relativeDay(today, -Math.floor(index * 1.4));
    const id = `expense-demo-${index + 1}`;
    expenses.push([businessId, id, category, detail, amount, date]);
    ledger.push([businessId, `ledger-${id}`, "expense", id, amount, date]);
  }

  for (let index = 0; index < 10; index += 1) {
    const [supplierId, supplier] = suppliers[index % suppliers.length];
    const [item, unitPaise] = products[index];
    const quantity = index === 0 ? 100 : 15 + (index * 7) % 60;
    const amount = unitPaise * quantity;
    const date = relativeDay(today, -(3 + index * 2));
    const due = relativeDay(date, 10);
    const id = `purchase-demo-${index + 1}`;
    const reference = `PO-${1001 + index}`;
    purchases.push([businessId, id, supplierId, reference, item, quantity, amount, date, due]);
    ledger.push([businessId, `ledger-${id}`, "purchase", id, amount, date]);
    if (index % 2 === 1) {
      const paid = index % 4 === 1 ? amount : Math.floor(amount / 2);
      const paidOn = relativeDay(date, 2);
      const paymentId = `supplier-payment-demo-${index + 1}`;
      supplierPayments.push([businessId, paymentId, id, paid, paidOn]);
      ledger.push([businessId, `ledger-${paymentId}`, "supplier_payment", paymentId, paid, paidOn]);
    }

    const invoiceUnit = index === 0 ? 45000 : [4, 8].includes(index) ? unitPaise + 1700 : unitPaise;
    const invoiceTotal = invoiceUnit * quantity;
    const document: DocumentRecord = {
      id: `document-demo-${index + 1}`,
      name: `Supplier invoice ${1001 + index}.pdf`,
      createdAt: `${date}T07:30:00.000Z`,
      reviewed: ![0, 4, 8].includes(index),
      source: "mock",
      invoice: {
        number: `SUP-${1001 + index}`, supplier, customer: "Utsav Corporate Gifts", issueDate: date,
        dueDate: due, purchaseOrder: reference, lines: [{ item, quantity, unitPaise: invoiceUnit, totalPaise: invoiceTotal }],
        taxPaise: 0, discountPaise: 0, totalPaise: invoiceTotal, payment: null,
      },
    };
    documents.push([businessId, document.id, JSON.stringify(document)]);
  }

  const taskTitles = [
    "Follow up with Sharma Enterprises", "Send revised quotation to Rahul Enterprises",
    "Confirm Gupta Enterprises delivery", "Review PackCraft supplier invoice", "Reorder carton inserts",
    "Check collections due this week", "Call Mehta Retail about the sample kit", "Update festival hamper catalogue",
    "Review courier delivery schedule", "Collect purchase estimates", "Confirm print proofs",
    "Prepare Friday collections list", "Check mug stock with distributor", "Review open supplier balances",
    "Schedule next customer pickup",
  ];
  for (const [index, title] of taskTitles.entries()) {
    const shift = Math.floor(index / 2) - 2;
    tasks.push([businessId, `task-demo-${index + 1}`, title, relativeDay(today, shift), `${10 + index % 6}:00`,
      "open", index % 4 === 0 ? "high" : "normal", index === 11 ? "weekly" : "none",
      index < 3 ? customers[index][0] : null, null]);
  }

  await insertRows(sql, "hisaab.sales (business_id, id, customer_id, reference, item, quantity, amount_paise, booked_on, due_on)", sales);
  await insertRows(sql, "hisaab.payments (business_id, id, sale_id, amount_paise, received_on)", payments);
  await insertRows(sql, "hisaab.expenses (business_id, id, category, description, amount_paise, incurred_on)", expenses);
  await insertRows(sql, "hisaab.purchases (business_id, id, supplier_id, reference, item, quantity, total_paise, placed_on, due_on)", purchases);
  await insertRows(sql, "hisaab.supplier_payments (business_id, id, purchase_id, amount_paise, paid_on)", supplierPayments);
  await insertRows(sql, "hisaab.ledger_entries (business_id, id, type, record_id, amount_paise, booked_on)", ledger);
  await insertRows(sql, "hisaab.tasks (business_id, id, title, due_on, due_time, state, priority, repeat, customer_id, sale_id)", tasks);
  await insertRows(sql, "hisaab.documents (business_id, id, record)", documents);
}
