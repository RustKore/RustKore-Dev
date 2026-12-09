import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const discord = join(root, "integrations/discord");
const config = JSON.parse(await readFile(join(discord, "channels.json"), "utf8"));
config.channels = Object.fromEntries(Object.entries(config.channels).map(([name, channel]) => [name, { ...channel, id: channel.id ?? process.env[channel.idEnv] ?? "" }]));
const files = ["rules.json", "community-roles.json", "welcome.json", "introductions.json", "project-status.json", "announcements.json"];
const publications = await Promise.all(files.map(async (file) => JSON.parse(await readFile(join(discord, "content", file), "utf8"))));
const registryPath = process.env.RUSTKORE_DISCORD_REGISTRY;
let entries = {};
if (registryPath) {
	try { entries = JSON.parse(await readFile(registryPath, "utf8")).entries ?? {}; } catch { /* Empty registry is expected for check/plan tests. */ }
}
const botId = process.env.DISCORD_APPLICATION_ID;
const messages = new Map();
const channelIds = new Map(Object.entries(config.channels).map(([name, channel]) => [name, channel.id]));
for (const publication of publications) {
	const entry = entries[publication.key];
	if (!entry?.messageId) continue;
	const resolve = (text) => text.replace(/\{\{channel:([a-z-]+)\}\}/g, (_match, name) => config.channels[name]?.id ? `<#${config.channels[name].id}>` : `#${name}`);
	const description = [publication.description, publication.closing].filter(Boolean).map(resolve).join("\n\n");
	const labels={rules:"Community Rules",community_roles:"Community Roles",welcome:"Welcome",introductions:"Introductions",project_status:"About RustKore",announcements:"Community Updates"};
	const embed = {title:publication.title,...(description?{description}:{}),color:0xc67446,...(publication.fields?.length?{fields:publication.fields.map((field)=>({name:resolve(field.name),value:resolve(field.value),inline:false}))}:{}),footer:{text:`RustKore · ${labels[publication.key]}`}};
	const stableJson = (value) => Array.isArray(value) ? `[${value.map(stableJson).join(",")}]` : value && typeof value === "object" ? `{${Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${stableJson(child)}`).join(",")}}` : JSON.stringify(value);
	const revision=createHash("sha256").update(stableJson(embed)).digest("hex"),correlation=new URL(`https://discord.com/channels/${config.guildId}/${entry.channelId}`);
	correlation.searchParams.set("rk_ref","official");correlation.searchParams.set("rk_publication",publication.key);correlation.searchParams.set("rk_revision",revision);
	const message = {
		id: entry.messageId,
		channel_id: entry.channelId,
		author: { id: botId, username: "RustKore", bot: true },
		content: resolve(publication.content ?? ""),
		embeds: [embed],
		components:[{type:1,components:[{type:2,style:5,label:"Open in Discord ↗",url:correlation.toString()}]}],
		pinned: publication.pin,
	};
	messages.set(entry.messageId, message);
}

function response(body, status = 200) {
	return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

globalThis.fetch = async (input, init = {}) => {
	const url = new URL(String(input));
	const path = url.pathname.replace("/api/v10", "");
	const method = init.method ?? "GET";
	if (method === "GET" && path === "/users/@me") return response({ id: botId, bot: true });
	if (method === "GET" && path === `/guilds/${config.guildId}`) return response({ id: config.guildId });
	const channel = Object.values(config.channels).find((item) => path === `/channels/${item.id}`);
	if (method === "GET" && channel) return response({ id: channel.id, guild_id: config.guildId, type: channel.type });
	if (method === "GET" && path.includes("/permissions/member/")) return response({ permissions: "2251799813770240" });
	const history = path.match(/^\/channels\/(\d+)\/messages$/);
	if (method === "GET" && history) {
		const candidates = [...messages.values()].filter((message) => message.channel_id === history[1]);
		if (process.env.DISCORD_CLI_AMBIGUOUS === "1" && history[1] === channelIds.get("rules")) {
			return response(["2000000000000000001", "2000000000000000002"].map((id) => ({ id, channel_id: history[1], author: { id: botId, bot: true }, embeds: [{ footer: { text: "rk:official:rules" } }], pinned: false })));
		}
		return response(candidates);
	}
	const single = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/);
	if (method === "GET" && single) {
		const message = messages.get(single[2]);
		return message ? response(message) : response({}, 404);
	}
	return response({}, 500);
};
