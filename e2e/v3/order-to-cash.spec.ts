import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Workspace } from "../../lib/contracts";
import { sharma as sample, statementCsv } from "../../evals/fixtures/v3/sharma";

const api="/api/workspace";
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true}).first();

async function snapshot(page:Page, data?:object) {
  const result=data ? await page.request.post(api,{data}) : await page.request.get(api);
  expect(result.status()).toBe(200);
  const state:Workspace=await result.json();
  expect(state.mode).toBe("mock");
  return state;
}
async function prepare(page:Page) {
  await snapshot(page);
  await snapshot(page,{type:"onboard",profile:{name:sample.business,owner:"Test owner",category:"Gifting",language:"en-IN"}});
  await snapshot(page,{type:"customer",name:sample.customer});
  const start=await snapshot(page,{type:"enable_rule",requestId:randomUUID(),confirmed:true,rule:{kind:"receipt",threshold:0,draft:true}});
  expect(start.sales).toHaveLength(0);
  expect(start.customers).toHaveLength(1);
  // Align the browser with the server's India day without changing the host clock.
  await page.clock.setFixedTime(new Date(start.today+"T09:00:00+05:30"));
  return start;
}

async function fit(page:Page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(0);
}

for(const width of [1280,375]) {
  test("Sharma order, stock, matching and reversal at "+width+"px",async({page,request})=>{
    test.setTimeout(65000);
    const errors:string[]=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.setViewportSize({width,height:812});
    const start=await prepare(page);
    const nav=async(name:string)=>{
      if(width<760) await button(page,"More pages").click();
      await page.getByRole("navigation",{name:width<760?"More workspace pages":"Main navigation"})
        .getByRole("button",{name,exact:true}).click();
    };
    await page.goto("/");
    await nav("Inventory");
    await button(page,"Add product").click();
    await page.getByLabel("Product name").fill(sample.product);
    await page.getByLabel("Opening quantity").fill(String(sample.openingUnits));
    await button(page,"Save product").click();
    await expect(button(page,"Open "+sample.product)).toBeVisible();
    await fit(page);
    await nav("Quotes & orders");
    await button(page,"New quote").click();
    await page.getByRole("combobox",{name:"Customer",exact:true}).selectOption({label:sample.customer});
    await page.getByRole("combobox",{name:"Product 1",exact:true}).selectOption({label:sample.product});
    await page.getByLabel("Quantity 1").fill(String(sample.shippingUnits));
    await page.getByLabel(/Unit price 1/).fill(String(sample.unitRupees));
    await page.getByLabel(/Unit cost 1/).fill(String(sample.unitCost));
    await page.getByLabel(/Extra costs/).fill(String(sample.extras));
    await expect(page.getByText("₹26,000",{exact:true})).toBeVisible();
    await expect(page.getByText("32.5%",{exact:true})).toBeVisible();
    await fit(page);
    await button(page,"Save quote").click();
    await button(page,"Accept quote").click();
    await button(page,"Confirm order").click();
    await expect(button(page,"Dispatch order")).toBeVisible();
    const accepted=await snapshot(page);
    expect(accepted.sales).toHaveLength(0);
    expect(accepted.products![0]).toMatchObject({onHand:220,reserved:200,available:20});
    await button(page,"Dispatch order").click();
    await page.getByLabel("Payment due").fill(start.today);
    const dispatch=page.waitForRequest(req=>req.method()==="POST" && req.url().endsWith(api) && req.postDataJSON().type==="quote_dispatch");
    await button(page,"Confirm dispatch").click();
    await expect(button(page,"Open Vasooli")).toBeVisible();
    const shipped=await snapshot(page,(await dispatch).postDataJSON());
    expect(shipped.sales).toHaveLength(1);
    expect(shipped.products![0]).toMatchObject({onHand:20,reserved:0,available:20});
    const sale=shipped.sales[0];
    expect(sale.amountPaise).toBe(sample.salePaise);
    await button(page,"Open Vasooli").click();
    await button(page,"Open "+sale.reference).click();
    await button(page,"Set promise").click();
    await page.getByLabel("Promised date").fill(start.today);
    await button(page,"Save promise").click();
    await expect(page.getByText("Promise and follow-up saved.")).toBeVisible();
    await button(page,"Record payment").click();
    await page.getByLabel(/Amount received/).fill(String(sample.advancePaise/100));
    await page.getByLabel(/I confirm this payment/).check();
    await button(page,"Confirm payment").click();
    await expect(page.getByText("Recorded ₹30,000 against "+sale.reference+".")).toBeVisible();
    await page.keyboard.press("Escape");
    const advance=await snapshot(page);
    expect(advance.totals.receivablesPaise).toBe(sample.balancePaise);
    const inputs={asOf:start.today,horizon:7,openingPaise:sample.advancePaise,spendPaise:0,expensePaise:0,rates:[40,70,100]};
    await snapshot(page,{type:"save_forecast",cashRevision:advance.cashRevision,inputs});
    await nav("Reconciliation");
    const upload=async()=>{
      await button(page,"Import CSV").click();
      await page.getByLabel("Paste CSV").fill(statementCsv(start.today));
      await button(page,"Import rows").click();
    };
    await upload();
    await expect(page.getByText(/2 rows imported/)).toBeVisible();
    await fit(page);
    await button(page,"Review UPI30000").click();
    await button(page,"Link existing receipt").click();
    await page.getByRole("combobox",{name:"Existing receipt"}).selectOption(advance.payments[0].id);
    await button(page,"Confirm link").click();
    await expect(page.getByText(/Existing receipt linked/)).toBeVisible();
    await button(page,"Review UPI50000").click();
    await button(page,"Record new payment").click();
    await expect(button(page,"Confirm payment")).toBeDisabled();
    await page.getByRole("combobox",{name:"Invoice"}).selectOption(sale.id);
    const preview=await snapshot(page);
    expect(preview.payments).toHaveLength(1);
    expect(preview.forecastInputs?.openingPaise).toBe(sample.advancePaise);
    const post=page.waitForRequest(req=>req.method()==="POST" && req.url().endsWith(api) && req.postDataJSON().type==="bank_post");
    await button(page,"Confirm payment").click();
    await expect(page.getByText("Payment recorded and linked.")).toBeVisible();
    await snapshot(page,(await post).postDataJSON());
    await upload();
    await expect(page.getByText(/2 duplicate references skipped/)).toBeVisible();
    await page.reload();
    await expect(button(page,"Review UPI50000")).toContainText("Linked");
    const paid=await snapshot(page);
    expect(paid.bankRows).toHaveLength(2);
    expect(paid.payments).toHaveLength(2);
    expect(paid.ruleRuns).toHaveLength(2);
    expect(paid.totals).toMatchObject({receivedPaise:sample.salePaise,receivablesPaise:0});
    expect(paid.tasks.find(task=>task.saleId===sale.id)?.status).toBe("completed");
    expect(paid.forecastInputs?.openingPaise).toBeNull();

    await nav("Statements");
    await page.getByRole("combobox",{name:"Customer",exact:true}).selectOption(start.customers[0].id);
    await expect(page.getByText("Closing balance",{exact:true}).locator("..").getByText("₹0",{exact:true})).toBeVisible();
    const exportLink=page.getByRole("link",{name:"Export CSV"});
    await expect(exportLink).toBeVisible();
    const url=(await exportLink.getAttribute("href"))!;
    const response=await page.request.get(url);
    expect(response.headers()["content-type"]).toContain("text/csv");
    const lines=(await response.text()).trim().split(/\r?\n/);
    expect(lines).toHaveLength(6);
    expect(lines[5]).toMatch(/Closing balance.*0\.00$/);
    expect(lines.slice(2,5).every(row=>row.includes(sale.reference))).toBe(true);
    await request.get(api);
    expect((await request.get(url)).status()).toBe(404);
    await fit(page);
    await nav("Transactions");
    await page.getByRole("button",{name:/^payments$/i}).first().click();
    await page.getByRole("row").filter({hasText:"₹50,000"}).getByRole("button",{name:"Reverse"}).click();
    await page.getByLabel("Reason").fill("Credit belongs to another customer");
    await page.getByLabel(/I confirm this ledger change/).check();
    await button(page,"Reverse ledger entry").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const reversed=await snapshot(page);
    expect(reversed.bankRows?.find(row=>row.reference==="UPI50000")).toMatchObject({status:"review",paymentId:null});
    expect(reversed.tasks.find(task=>task.saleId===sale.id)?.status).toBe("open");
    expect(reversed.totals.receivablesPaise).toBe(sample.balancePaise);
    expect(reversed.products).toEqual(paid.products);
    expect(reversed.ruleRuns?.filter(run=>run.title==="Receipt reversed")).toHaveLength(1);
    await nav("Statements");
    await page.getByRole("combobox",{name:"Customer",exact:true}).selectOption(start.customers[0].id);
    await expect(page.getByText("Closing balance",{exact:true}).locator("..").getByText("₹50,000",{exact:true})).toBeVisible();
    expect(errors).toEqual([]);
  });
}
