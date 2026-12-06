#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const args = process.argv.slice(2);
const usage = () => console.log("Usage: npm run privacy:local -- --mode <inventory|export|plan|coverage|explain> [--collaborator <id>] [--category <category>] [--offset <0-1000000>] [--out <absolute-path>] [--limit <1-25>]");
const isWithin = (parent, child) => {
	const rel = relative(parent, child);
	return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
};

function parseArgs(values) {
	const result = {};
	for (let index = 0; index < values.length; index++) {
		const key = values[index];
		if (!["--mode", "--collaborator", "--category", "--offset", "--out", "--limit"].includes(key) || !values[index + 1] || values[index + 1].startsWith("--")) {
			throw new Error("Only --mode, --collaborator, --category, --offset, --out and --limit are supported. Remote flags and arbitrary SQL are not accepted.");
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
function extractResult(stdout) {
	let parsed;
	try { parsed = JSON.parse(stdout); } catch { throw new Error("Wrangler did not return parseable local D1 JSON."); }
	for (const candidate of (Array.isArray(parsed) ? parsed : [parsed])) {
		if (Array.isArray(candidate?.results)) return { results: candidate.results, meta: candidate.meta ?? {} };
		if (Array.isArray(candidate?.result?.results)) return { results: candidate.result.results, meta: candidate.result.meta ?? {} };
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
	return extractResult(result.stdout);
}
const db = {
	prepare(sql) {
		return {
			bind(...values) {
				const bound = bindSql(sql, values);
				return {
					async all() { return runLocalQuery(bound); },
					async first() { return runLocalQuery(bound).results[0] ?? null; },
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
	if (!["inventory", "export", "plan", "coverage", "explain"].includes(mode)) throw new Error("Choose inventory, export, plan, coverage or explain.");
	const { validatePrivacyCoverage, buildPrivacyInventory, inspectPrivacyQueryPlans } = await import("../src/privacy.ts");
	if (mode === "coverage") {
		const coverage = validatePrivacyCoverage();
		console.log(JSON.stringify(coverage, null, 2));
		process.exitCode = coverage.valid ? 0 : 1;
	} else if (mode === "explain") {
		const plans = await inspectPrivacyQueryPlans(db);
		console.log(JSON.stringify({ mode, queryCount: plans.length, plans }, null, 2));
	} else {
		const collaboratorId = options["--collaborator"];
		if (!collaboratorId) throw new Error("--collaborator is required for this mode.");
		if (!options["--out"]) throw new Error("--out is required; reports are written only to a new file outside the repository.");
		const limit = options["--limit"] === undefined ? 25 : Number(options["--limit"]);
		const offset = options["--offset"] === undefined ? 0 : Number(options["--offset"]);
		if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error("--limit must be an integer from 1 to 25.");
		if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw new Error("--offset must be an integer from 0 to 1000000.");
		const outputPath = await safeOutputPath(options["--out"]);
		const data = await buildPrivacyInventory(db, collaboratorId, { mode, limitPerCategory: limit, offsetPerCategory: offset, category: options["--category"] });
		const output = JSON.stringify(data) + "\n";
		if (new TextEncoder().encode(output).byteLength > 8 * 1024 * 1024) throw new Error("The compact report exceeds the 8 MiB file safety limit; request one smaller category page.");
		await writePrivateOutput(outputPath, output);
		console.log(JSON.stringify({
			mode, output: outputPath, schemaVersion: data.schemaVersion,
			recordCount: data.coverage?.recordsReturned ?? data.operations?.length ?? data.coverage?.implementedCategories?.length ?? 0,
			humanReviewRequired: data.humanReviewRequired,
			omittedCategories: data.coverage?.omittedCategories ?? data.omittedCategories ?? [],
			pageComplete: data.coverage?.pageComplete ?? null,
			inventoryComplete: data.coverage?.inventoryComplete ?? null,
			contentComplete: data.coverage?.contentComplete ?? null,
			complete: data.coverage?.complete ?? null,
			diagnosticOnly: data.diagnosticOnly ?? false,
			nextPages: data.categories?.filter(category => category.hasMore || category.status !== "complete").map(category => ({ category: category.category, nextOffset: category.nextOffset, status: category.status, pageComplete: category.pageComplete, categoryComplete: category.categoryComplete, contentComplete: category.contentComplete })) ?? [],
		}, null, 2));
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : "Privacy local tool failed.");
	usage();
	process.exitCode = 1;
}
