import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, afterAll, test, expect } from "vitest";
import { defaultProfile, seedDemo } from "../../lib/server/db/seed";
import { type Sql } from "../../lib/server/db/database";
import { readWorkspace } from "../../lib/server/db/read-model";
import { sharma } from "../fixtures/v3/sharma";

const db = new PGlite("memory://");
const read = (file: string) => readFile(join(process.cwd(), "db", file), "utf8");
const tables = ["orders","order_history","products","stock_movements","bank_rows"];
let upgrade: string;
let baseline: unknown[];

async function snapshot() {
  const tables = ["businesses","customers","sales","payments","tasks","ledger_entries","collection_events","rules"];
  return Promise.all(tables.map(async table => (await db.query(
    "SELECT * FROM hisaab." + table + " ORDER BY id"
  )).rows));
}
beforeAll(async () => {
  const v2 = await read("001-hisaab.sql");
  const parts = await Promise.all(["v3-stock.sql","v3-orders.sql","v3-reconciliation.sql","v3-policies.sql"].map(read));
  upgrade = [v2,...parts].join("\n");
  await db.exec(v2);
  await db.query("INSERT INTO hisaab.businesses (id,profile) VALUES ('legacy',$1),('other',$2)",
    [JSON.stringify(defaultProfile(true)),JSON.stringify(defaultProfile(false))]);
  const sql:Sql = {
    async query<T>(query:string,params?:Array<string|number|null|boolean>){return (await db.query<T>(query,params)).rows;},
    async exec(query){await db.exec(query);},
  };
  await seedDemo(sql,"legacy","2026-12-26");
  await db.exec(`
    INSERT INTO hisaab.collection_events (business_id,id,sale_id,kind,body,balance_paise)
      VALUES ('legacy','saved-note','sale-demo-21','note','Call back tomorrow',510000);
    INSERT INTO hisaab.rules (business_id,id,spec,enabled_on)
      VALUES ('legacy','saved-rule','{"kind":"receipt","threshold":0,"draft":true}','2026-12-26');
  `);
  baseline=await snapshot();
});
afterAll(async()=>{await db.close();});

test("an interrupted V3 migration rolls back its schema and leaves V2 records intact",async()=>{
  await expect(db.transaction(async tx=>{
    await tx.exec(upgrade);
    throw new Error("simulated interruption");
  })).rejects.toThrow("simulated interruption");
  expect((await db.query("SELECT to_regclass('hisaab.orders') AS relation")).rows).toEqual([{relation:null}]);
  expect(await snapshot()).toEqual(baseline);
});

test("V3 upgrade and rerun preserve V2 rows and produce a readable scoped snapshot",async()=>{
  await db.transaction(async tx=>{await tx.exec(upgrade);});
  await db.transaction(async tx=>{await tx.exec(upgrade);});
  expect(await snapshot()).toEqual(baseline);
  const data = await db.transaction(async tx=>{
    const sql:Sql={
      async query<T>(query:string,params?:Array<string|number|null|boolean>){return (await tx.query<T>(query,params)).rows;},
      async exec(query){await tx.exec(query);},
    };
    await sql.query("SELECT set_config('hisaab.business_id','legacy',true)");
    return readWorkspace(sql,"legacy");
  });
  expect(data.customers.some(c=>c.name===sharma.customer)).toBe(true);
  expect(data.sales.find(s=>s.id==="sale-demo-21")?.reference).toBe("INV-1021");
  expect(data.collectionEvents?.[0].text).toBe("Call back tomorrow");
  expect(data.rules?.[0].kind).toBe("receipt");
  expect(data.orders).toEqual([]);
  expect(data.products).toEqual([]);
  expect(data.bankRows).toEqual([]);
});

test("all added relations enforce business scope with an ordinary runtime role",async()=>{
  await db.exec(upgrade);
  await db.exec(`
    CREATE ROLE test_app NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA hisaab TO test_app;
    GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA hisaab TO test_app;
    INSERT INTO hisaab.products (business_id,id,name,on_hand,threshold,reorder_quantity)
    VALUES ('legacy','p1','Hamper',220,20,50),('other','p2','Foreign',11,0,10);
  `);
  const protectedTables=await db.query<{name:string}>(`
    SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_policies p ON p.tablename=c.relname AND p.schemaname=n.nspname
    WHERE n.nspname='hisaab' AND c.relrowsecurity AND c.relforcerowsecurity AND p.policyname='business_scope'`);
  expect(protectedTables.rows.map(r=>r.name)).toEqual(expect.arrayContaining(tables));
  await db.transaction(async tx=>{
    await tx.exec("SET LOCAL ROLE test_app");
    await tx.query("SELECT set_config('hisaab.business_id','legacy',true)");
    expect((await tx.query("SELECT id FROM hisaab.products")).rows).toEqual([{id:"p1"}]);
  });
  await expect(db.transaction(async tx=>{
    await tx.exec("SET LOCAL ROLE test_app");
    await tx.query("SELECT set_config('hisaab.business_id','legacy',true)");
    await tx.query("INSERT INTO hisaab.products (business_id,id,name,on_hand,threshold,reorder_quantity) VALUES ('other','p3','Wrong',1,0,1)");
  })).rejects.toThrow(/row-level security/i);
});
