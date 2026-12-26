import {expect,test} from "@playwright/test";
test("Margin Simulator passes pricing to an editable quote with a private customer print view",async({page},info)=>{
  await page.goto("/#insights");
  const button=(name:string)=>page.getByRole("button",{name,exact:true}).first();
  await button("Margin simulator").click();
  await button("Create quote").click();
  await expect(page.getByLabel("Quantity 1")).toHaveValue("200");
  await expect(page.getByLabel(/Unit cost 1/)).toHaveValue("260");
  await expect(page.getByLabel("Discount (%)")).toHaveValue("10");
  await page.getByRole("combobox",{name:"Customer",exact:true}).selectOption({label:"Sharma Enterprises"});
  await page.getByLabel("Description 1").fill("Custom gifts");
  await button("Save quote").click();
  await expect(page.getByText("Quote saved.")).toBeVisible();
  await page.screenshot({path:info.outputPath("quote.png")});
  await button("Customer preview").click();
  await page.emulateMedia({media:"print"});
  await expect(page.getByText("Custom gifts",{exact:false})).toBeVisible();
  await expect(page.getByText(/₹72,000/).first()).toBeVisible();
  await expect(page.getByText(/margin|estimated profit|unit cost|₹18,000|₹260/i)).toHaveCount(0);
  await expect(page.getByRole("navigation",{name:"Main navigation"})).toHaveCount(0);
  await page.emulateMedia({media:"screen"});
  await button("Back to quote").click();
  await button("Cancel quote").click();
  await button("Confirm cancellation").click();
  await expect(page.getByText("Cancellation recorded.")).toBeVisible();
});

test("Hinglish quote and quantity correction stay editable after reload",async({page})=>{
  await page.goto("/#assistant");
  const send=async(text:string)=>{
    await page.getByLabel("Message Hisaab").fill(text);
    await page.getByRole("button",{name:"Send message"}).click();
  };
  const links=page.getByRole("button",{name:"Review quote"});
  await send("Sharma ji ke liye 200 gift hampers ka quotation banao, ₹400 per piece.");
  await expect(links).toHaveCount(1);
  await send("Change the quantity to 250");
  await expect(links).toHaveCount(2);
  await page.reload();
  await links.last().click();
  await expect(page.getByLabel("Quantity 1")).toHaveValue("250");
  await expect(page.getByLabel(/Unit price 1/)).toHaveValue("400");
  await expect(page.getByRole("combobox",{name:"Customer",exact:true})).toHaveValue("cust-sharma");
});
