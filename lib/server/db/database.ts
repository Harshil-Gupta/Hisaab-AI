import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolClient } from "pg";

export type Parameter = string | number | boolean | null;
export type Sql = {
  query<T>(text: string, params?: Parameter[]): Promise<T[]>;
  exec(text: string): Promise<void>;
};
type Database = {
  transaction<T>(run: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

const host = globalThis as typeof globalThis & { hisaabDatabase?: Promise<Database> };

function postgresSession(client: PoolClient): Sql {
  return {
    async query<T>(text: string, params?: Parameter[]) {
      return (await client.query(text, params)).rows as T[];
    },
    async exec(text: string) {
      await client.query(text);
    },
  };
}

async function migrationSql() {
  const files = ["001-hisaab.sql", "v3-stock.sql", "v3-orders.sql", "v3-reconciliation.sql", "v3-policies.sql"];
  return (await Promise.all(files.map(file => readFile(join(process.cwd(), "db", file), "utf8")))).join("\n");
}

function hostedDatabase(connectionString: string): Database {
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
  return {
    close: () => pool.end(),
    async transaction<T>(run: (sql: Sql) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await run(postgresSession(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

async function initializeHosted(database: Database) {
  const migration = await migrationSql();
  await database.transaction(async (sql) => {
    await sql.query("SELECT pg_advisory_xact_lock(21886, 1)");
    await sql.exec(migration);
  });
}

async function connect(): Promise<Database> {
  if (process.env.DATABASE_URL) {
    const database = hostedDatabase(process.env.DATABASE_URL);
    if (process.env.HISAAB_MIGRATE_ON_STARTUP !== "false") {
      try {
        await initializeHosted(database);
      } catch (error) {
        await database.close();
        throw error;
      }
    }
    return database;
  }

  const migration = await migrationSql();
  const localPath = process.env.HISAAB_DATA_DIR === "memory://"
    ? "memory://"
    : resolve(/*turbopackIgnore: true*/ process.env.HISAAB_DATA_DIR || ".hisaab-data");
  if (localPath !== "memory://") await mkdir(dirname(localPath), { recursive: true });
  const local = new PGlite(localPath);
  try {
    await local.transaction(async (transaction) => { await transaction.exec(migration); });
  } catch (error) {
    await local.close();
    throw error;
  }
  return {
    close: () => local.close(),
    transaction<T>(run: (sql: Sql) => Promise<T>) {
      return local.transaction(async (transaction) => run({
        async query<Row>(text: string, params?: Parameter[]) {
          return (await transaction.query<Row>(text, params)).rows;
        },
        async exec(text: string) {
          await transaction.exec(text);
        },
      }));
    },
  };
}

export async function scopedTransaction<T>(businessId: string, run: (sql: Sql) => Promise<T>): Promise<T> {
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(businessId)) throw new StoreError("Invalid business session", 400);
  host.hisaabDatabase ??= connect().catch((error) => {
    delete host.hisaabDatabase;
    throw error;
  });
  const database = await host.hisaabDatabase;
  return database.transaction(async (sql) => {
    await sql.query("SELECT set_config('hisaab.business_id', $1, true)", [businessId]);
    return run(sql);
  });
}

export async function closeDatabase(): Promise<void> {
  const pending = host.hisaabDatabase;
  if (!pending) return;
  const database = await pending;
  await database.close();
  if (host.hisaabDatabase === pending) delete host.hisaabDatabase;
}

export async function runMigration(): Promise<void> {
  const connectionString = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    await scopedTransaction("migrate", async () => undefined);
    return;
  }
  const database = hostedDatabase(connectionString);
  try {
    await initializeHosted(database);
  } finally {
    await database.close();
  }
}

export class StoreError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409 | 422 = 422) {
    super(message);
    this.name = "StoreError";
  }
}

export async function lockWorkspace(sql: Sql, businessId: string) {
  const [workspace] = await sql.query<{ profile: import("../../contracts").Profile }>(
    "SELECT profile FROM hisaab.businesses WHERE id = $1 FOR UPDATE",
    [businessId],
  );
  if (!workspace) throw new StoreError("Business session was not found", 404);
  return workspace.profile;
}

export function todayInIndia(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const value = (part: "year" | "month" | "day") => parts.find((entry) => entry.type === part)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function relativeDay(date: string, offset: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + offset);
  return shifted.toISOString().slice(0, 10);
}

export function safePaise(value: string | number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error("Ledger amount exceeds safe integer range");
  return parsed;
}
