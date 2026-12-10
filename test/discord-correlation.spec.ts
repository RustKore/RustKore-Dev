import { describe, expect, it } from "vitest";
import { DISCORD_CORRELATION_ICON, correlationIconUrl, parseCorrelationIconUrl, readEmbedCorrelation } from "../integrations/discord/correlation.ts";

describe("Discord footer correlation", () => {
	const base = { kind: "snapshot" as const, entityType: "task" as const, entityId: "task-123", revision: "4", sourceId: "activity:456", event: "snapshot" };

	it("distinguishes visually identical messages using the same stable asset URL", () => {
		const first = correlationIconUrl(base);
		const second = correlationIconUrl({ ...base, entityId: "task-789", sourceId: "activity:999" });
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
});
