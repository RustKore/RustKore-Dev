const GITHUB_API_ORIGIN = "https://api.github.com";

export function githubApiUrl(path) {
	if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
		throw new TypeError("GitHub API path must be an absolute path on api.github.com");
	}
	const url = new URL(path, GITHUB_API_ORIGIN);
	if (url.origin !== GITHUB_API_ORIGIN || url.username || url.password || url.hash) {
		throw new TypeError("GitHub API URL is outside the approved origin");
	}
	return url;
}

export function githubApiRequest(path, token) {
	if (typeof token !== "string" || !token.trim()) throw new TypeError("GitHub API token is required");
	return new Request(githubApiUrl(path), {
		method: "GET",
		headers: {
			authorization: `Bearer ${token}`,
			accept: "application/vnd.github+json",
			"user-agent": "RustKore-org-access-verification",
			"x-github-api-version": "2022-11-28",
		},
		redirect: "manual",
		signal: AbortSignal.timeout(8000),
	});
}

export async function githubApiGet(path, token, fetcher = fetch) {
	const response = await fetcher(githubApiRequest(path, token));
	if (response.status >= 300 && response.status < 400) throw new Error("GitHub API redirect refused");
	return response;
}
