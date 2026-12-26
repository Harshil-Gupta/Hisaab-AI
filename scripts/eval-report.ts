import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";

const reportSchema = z.object({
  startTime: z.number(),
  testResults: z.array(z.object({
    name: z.string(), startTime: z.number(), endTime: z.number(),
    assertionResults: z.array(z.object({ status: z.string() })),
  })),
});

async function main() {
  const raw = await readFile(".hisaab-evals/evaluation-raw.json", "utf8");
  const result = reportSchema.parse(JSON.parse(raw));
  const groups = new Map<string,{category:string; passed:number; total:number; durationMs:number}>();
  for (const suite of result.testResults) {
    const category = suite.name.replaceAll("\\", "/").split("/").at(-2) ?? "other";
    const passed = suite.assertionResults.filter((assertion) => assertion.status === "passed").length;
    const group = groups.get(category) ?? {category, passed:0, total:0, durationMs:0};
    group.passed += passed;
    group.total += suite.assertionResults.length;
    group.durationMs += Math.round(suite.endTime - suite.startTime);
    groups.set(category, group);
  }
  const categories = [...groups.values()].sort((a,b)=>a.category.localeCompare(b.category));
  const report = {
    generatedAt: new Date(result.startTime).toISOString(),
    mode: "mock",
    total: categories.reduce((count, category) => count + category.total, 0),
    passed: categories.reduce((count, category) => count + category.passed, 0),
    categories,
  };
  await writeFile("evals/results.json", `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${report.passed}/${report.total} deterministic cases passed. Updated evals/results.json.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not create evaluation report.");
  process.exitCode = 1;
});
