export default {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === "/api/v10/oauth2/token" && request.method === "POST") {
			const form = new URLSearchParams(await request.text());
			return Response.json({ access_token: `browser-${form.get("code")}`, token_type: "Bearer", scope: "identify" });
		}
		if (url.pathname === "/api/v10/users/@me" && request.method === "GET") {
			const token = request.headers.get("authorization") ?? "";
			const account = token.endsWith("account-b") ? "b" : "a";
			return Response.json({
				id: account === "a" ? "111111111111111111" : "222222222222222222",
				username: `browser-user-${account}`,
				global_name: `Browser User ${account.toUpperCase()}`,
				avatar: null,
			});
		}
		if (url.pathname === "/api/v10/oauth2/token/revoke" && request.method === "POST") return new Response(null, { status: 204 });
		return Response.json({ error: "Unexpected controlled Discord API request" }, { status: 404 });
	},
};
