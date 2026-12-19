import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const [file] = process.argv.slice(2);
if (!file) {
  console.error("Usage: node scripts/architecture-publication-review.mjs <canonical-snapshot.json>");
  process.exitCode = 2;
} else {
  const snapshot = JSON.parse(await readFile(file, "utf8"));
  const source = {
    id: snapshot.id,
    title: snapshot.title,
    problem: snapshot.problem,
    decisionClass: snapshot.decisionClass,
    conclusion: snapshot.conclusion ?? null,
    alternatives: (snapshot.alternatives ?? []).map(({ id, title }) => ({ id, title })),
  };
  const canonical = (value) => Array.isArray(value) ? `[${value.map(canonical).join(",")}]`
    : value && typeof value === "object" ? `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`
      : JSON.stringify(value);
  console.log(JSON.stringify({ source, source_sha256: createHash("sha256").update(canonical(source)).digest("hex") }, null, 2));
}
