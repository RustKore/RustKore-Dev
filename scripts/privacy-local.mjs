#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const args = process.argv.slice(2);
const usage = () => console.log("Usage: npm run privacy:local -- --mode <inventory|export|plan|coverage> [--collaborator <id>] [--out <absolute-path>] [--limit <1-100>]");
const isWithin = (parent, child) => {
	const rel = relative(parent, child);
	return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
};

function parseArgs(values) {
	const result = {};
	for (let index = 0; index < values.length; index++) {
		const key = values[index];
		if (!["--mode", "--collaborator", "--out", "--limit"].includes(key) || !values[index + 1] || values[index + 1].startsWith("--")) {
			throw new Error("Only --mode, --collaborator, --out and --limit are supported. Remote flags and arbitrary SQL are not accepted.");
		}
		if (Object.hasOwn(result, key)) throw new Error("Duplicate option: " + key);
		result[key] = values[++index];
	}
	return result;
}
function sqlLiteral(value) {
	if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
	if (typeof value !== "string") throw new Error("The local D1 adapter accepts only scalar parameters.");
	return "'" + value.replaceAll("'", "''") + "'";
}
function bindSql(sql, values) {
	let cursor = 0;
	const bound = sql.replaceAll("?", () => {
		if (cursor >= values.length) throw new Error("Privacy query parameter mismatch.");
		return sqlLiteral(values[cursor++]);
	});
	if (cursor !== values.length) throw new Error("Privacy query parameter mismatch.");
	return bound;
}
function extractRows(stdout) {
	let parsed;
	try { parsed = JSON.parse(stdout); } catch { throw new Error("Wrangler did not return parseable local D1 JSON."); }
	for (const candidate of (Array.isArray(parsed) ? parsed : [parsed])) {
		if (Array.isArray(candidate?.results)) return candidate.results;
		if (Array.isArray(candidate?.result?.results)) return candidate.result.results;
	}
	throw new Error("Wrangler local D1 output did not contain query results.");
}
function runLocalQuery(sql) {
	const wrangler = resolve(repoRoot, "node_modules/wrangler/bin/wrangler.js");
	const result = spawnSync(process.execPath, [wrangler, "d1", "execute", "rustkore-db", "--local", "--json", "--command", sql], {
		cwd: repoRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 30_000,
		env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
	});
	if (result.error || result.status !== 0) throw new Error("Local D1 query failed; details are suppressed to avoid writing subject data to logs.");
	return extractRows(result.stdout);
}
const db = {
	prepare(sql) {
		return {
			bind(...values) {
				const bound = bindSql(sql, values);
				return {
					async all() { return { results: runLocalQuery(bound) }; },
					async first() { return runLocalQuery(bound)[0] ?? null; },
				};
			},
		};
	},
};
async function safeOutputPath(value) {
	if (!isAbsolute(value)) throw new Error("Output must be an absolute path outside the repository.");
	const output = resolve(value);
	const repoReal = await realpath(repoRoot);
	const parentReal = await realpath(dirname(output));
	if (isWithin(repoReal, output) || isWithin(repoReal, parentReal)) throw new Error("Output must resolve outside the repository.");
	return resolve(parentReal, output.slice(dirname(output).length + 1));
}
async function writePrivateOutput(path, text) {
	const file = await open(path, "wx", 0o600);
	try { await file.writeFile(text, "utf8"); }
	finally { await file.close(); }
}

try {
	const options = parseArgs(args);
	const mode = options["--mode"];
	if (!["inventory", "export", "plan", "coverage"].includes(mode)) throw new Error("Choose inventory, export, plan or coverage.");
	const { validatePrivacyCoverage, buildPrivacyInventory } = await import("../src/privacy.ts");
	if (mode === "coverage") {
		const coverage = validatePrivacyCoverage();
		console.log(JSON.stringify(coverage, null, 2));
		process.exitCode = coverage.valid ? 0 : 1;
	} else {
		const collaboratorId = options["--collaborator"];
		if (!collaboratorId) throw new Error("--collaborator is required for this mode.");
		if (!options["--out"]) throw new Error("--out is required; reports are written only to a new file outside the repository.");
		const limit = options["--limit"] === undefined ? 100 : Number(options["--limit"]);
		if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("--limit must be an integer from 1 to 100.");
		const outputPath = await safeOutputPath(options["--out"]);
		const data = await buildPrivacyInventory(db, collaboratorId, { mode, limitPerCategory: limit });
		await writePrivateOutput(outputPath, JSON.stringify(data, null, 2) + "\n");
		console.log(JSON.stringify({
			mode, output: outputPath, schemaVersion: data.schemaVersion,
			recordCount: data.coverage?.recordCount ?? data.operations?.length ?? data.categories?.reduce((sum, category) => sum + category.records.length, 0),
			humanReviewRequired: data.humanReviewRequired, complete: data.complete ?? null, diagnosticOnly: data.diagnosticOnly ?? false,
		}, null, 2));
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : "Privacy local tool failed.");
	usage();
	process.exitCode = 1;
}
