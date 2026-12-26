import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

async function main() {
  const { closeDatabase, createWorkspace, migrateDatabase } = await import("../lib/server/store");
  try {
    if (process.argv[2] === "migrate") {
      await migrateDatabase();
      console.log("Hisaab database schema is ready.");
    } else if (process.argv[2] === "seed") {
      const businessId = randomUUID();
      await createWorkspace(businessId, true);
      console.log(`Created synthetic business ${businessId}.`);
    } else {
      throw new Error("Choose migrate or seed.");
    }
  } finally {
    await closeDatabase();
  }
}

main().catch((error: unknown) => {
  console.error("The database command failed.", error instanceof Error ? error.name : "Unknown error");
  process.exitCode = 1;
});
