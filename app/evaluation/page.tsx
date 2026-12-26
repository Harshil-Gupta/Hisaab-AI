import Link from "next/link";
import results from "../../evals/results.json";
import styles from "./page.module.css";

const categoryLabels: Record<string, string> = {
  documents: "Invoice reconciliation",
  financial: "Ledger and payments",
  intents: "Planning and language",
  "multi-action": "Execution and approvals",
  multilingual: "Business insights",
  regression: "Provider and transport",
  safety: "Request boundaries",
};

export default function EvaluationPage() {
  return <main className={styles.page}>
    <Link href="/" className="text-button">← Workspace</Link>
    <div className="page-head"><div><h1>Evaluation</h1><p>Recorded mock test run · {results.generatedAt.slice(0, 10)}</p></div></div>
    <section className="panel" aria-labelledby="eval-heading">
      <div className="panel-heading"><div><h2 id="eval-heading">{results.passed} of {results.total} cases passed</h2><p>Deterministic fixtures and simulated provider responses</p></div></div>
      <div className={styles.tableWrap}><table className={styles.table}>
        <thead><tr><th>Suite</th><th>Passed</th><th>Duration</th></tr></thead>
        <tbody>{results.categories.map((category) => <tr key={category.category}>
          <td>{categoryLabels[category.category] ?? category.category}</td><td>{category.passed} / {category.total}</td><td>{category.durationMs} ms</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <p>Timings are local test durations. Live model accuracy, latency, and credit usage were outside this run.</p>
  </main>;
}
