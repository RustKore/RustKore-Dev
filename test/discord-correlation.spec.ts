import { describe, expect, it } from "vitest";
import { DISCORD_CORRELATION_ICON, correlationIconUrl, formatCorrelation, parseCorrelationIconUrl, readEmbedCorrelation } from "../integrations/discord/correlation.ts";

describe("Discord footer correlation", () => {
	const base = { kind: "snapshot" as const, entityType: "task" as const, entityId: "11223344-5566-4788-99aa-bbccddeeff00", revision: "4", sourceId: "00112233-4455-4677-8899-aabbccddeeff", event: "snapshot" };

	it("distinguishes visually identical messages using the same stable asset URL", () => {
		const first = correlationIconUrl(base);
		const second = correlationIconUrl({ ...base, entityId: "ffeeddcc-bbaa-4988-8877-665544332211", sourceId: "ffeeddcc-bbaa-4988-8877-665544332211" });
		expect(new URL(first).origin + new URL(first).pathname).toBe(DISCORD_CORRELATION_ICON);
		expect(new URL(second).origin + new URL(second).pathname).toBe(DISCORD_CORRELATION_ICON);
		expect(first).not.toBe(second);
		expect(parseCorrelationIconUrl(first)).toEqual({ state: "valid", value: base });
	});

	it("rejects wrong origins, paths, query strings, unknown versions, and duplicate icons", () => {
		const valid = correlationIconUrl(base);
		for (const invalid of [valid.replace("rustkore.dev", "example.com"), valid.replace("rustkorefill-64.png", "other.png"), `${valid}?cache=1`, valid.replace("rk1.", "rk9."), `${valid}%2Eextra`]) {
			expect(parseCorrelationIconUrl(invalid).state).toBe("invalid");
		}
		expect(readEmbedCorrelation([{ footer: { icon_url: valid } }, { footer: { icon_url: valid } }]).state).toBe("invalid");
		expect(readEmbedCorrelation([{ footer: { icon_url: "https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png" } }]).state).toBe("invalid");
	});

	it("does not require the icon asset to respond over HTTP to recover its fragment", () => {
		const value = readEmbedCorrelation([{ footer: { icon_url: correlationIconUrl(base), proxy_icon_url: "https://cdn.discordapp.com/proxy.png" } }]);
		expect(value).toEqual({ state: "valid", value: base });
	});

	it("accepts only authorized identity shapes and kind/entity/event combinations", () => {
		for (const invalid of [
			{ ...base, entityId: "private-title-with-spaces" },
			{ ...base, sourceId: "user@example.com" },
			{ ...base, kind: "snapshot" as const, event: "published" },
			{ ...base, entityType: "release" as const, entityId: "1472554035:77", kind: "event" as const, event: "task_integrated" },
			{ ...base, entityType: "official" as const, entityId: "rules", kind: "publication" as const, revision: "1", sourceId: "task-uuid", event: "snapshot" },
		]) expect(() => formatCorrelation(invalid)).toThrow("Invalid Discord correlation identity");
	});

	it("accepts the platform's prefixed architectural decision identifiers", () => {
		const decision = { ...base, entityType: "decision" as const, entityId: "decision-84a5a86c-9fcb-4380-962f-3e51ddb6f345" };
		expect(parseCorrelationIconUrl(correlationIconUrl(decision))).toEqual({ state: "valid", value: decision });
		const question = { ...base, entityType: "decision" as const, entityId: "question-84a5a86c-9fcb-4380-962f-3e51ddb6f345" };
		expect(parseCorrelationIconUrl(correlationIconUrl(question))).toEqual({ state: "valid", value: question });
	});

	it("accepts preserved seeded decision IDs while rejecting other short IDs", () => {
		for (const entityId of ["D04", "D49", "D56"]) {
			const decision = { ...base, entityType: "decision" as const, entityId };
			expect(parseCorrelationIconUrl(correlationIconUrl(decision))).toEqual({ state: "valid", value: decision });
		}
		for (const entityId of ["D4", "D999", "DEC-49"]) {
			expect(() => formatCorrelation({ ...base, entityType: "decision", entityId })).toThrow("Invalid Discord correlation identity");
		}
	});

	it("accepts compact activity UUIDs and the platform's deterministic lease event IDs", () => {
		for (const sourceId of ["71d56fc4e40306acc5ec55413a10edf5", "lease-expired:00112233-4455-4677-8899-aabbccddeeff", "reservation-release:released:00112233-4455-4677-8899-aabbccddeeff:11223344-5566-4788-99aa-bbccddeeff00", "task-dependency-updated:00112233-4455-4677-8899-aabbccddeeff:11223344-5566-4788-99aa-bbccddeeff00"]) {
			const value = { ...base, sourceId };
			expect(parseCorrelationIconUrl(correlationIconUrl(value))).toEqual({ state: "valid", value });
		}
	});
});
