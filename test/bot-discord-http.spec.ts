import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
const sourceFiles = Object.entries(import.meta.glob<string>('../migrations/*.sql', { eager: true, query: '?raw', import: 'default' }));
import {
	awaitWithinDeadline,
	handleDiscordInteraction,
	parseBotAllowedChannelIds,
	validateAiSelection,
	verifyCurrentPortuguesePublication,
} from '../src/bot/discord-http';
import { architecturePublicationDigest, sha256Json } from '../integrations/discord/architecture-publication-approval.js';
import { decisionEmbed } from '../src/discord-events';
import reviewPack from '../integrations/discord/architecture-editorial-review-pack.json';
import translations from '../integrations/discord/architecture-publication-translations.pt-BR.json';
import lote01Updates from '../integrations/discord/architecture-lote01-publication-updates.json';
import worker from '../src/index';
import { retrieveKnowledge, retrieveKnowledgeWithArchitecture } from '../src/bot/knowledge';
import { composeSelectedEvidence } from '../src/bot/hybrid';
import { collectInitialGroundedSources } from '../src/bot/grounded-generation';
import { deriveLedgerKey } from '../src/bot/contracts';
import { ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../integrations/discord/architecture-components.js';

const db = (env as { rustkore_db: D1Database }).rustkore_db;
function migrationQueries(source: string) {
	const queries: string[] = [];
	let pending = '';
	let inTrigger = false;
	for (const line of source.split(/\r?\n/)) {
		if (/^\s*CREATE TRIGGER/i.test(line) && pending.split(/\r?\n/).every((part) => !part.trim() || part.trimStart().startsWith('--')))
			inTrigger = true;
		pending += `${line}\n`;
		if ((inTrigger && /^END;\s*$/.test(line)) || (!inTrigger && /;\s*$/.test(line))) {
			queries.push(pending.trim().replace(/;\s*$/, ''));
			pending = '';
			inTrigger = false;
		}
	}
	if (pending.trim()) queries.push(pending.trim());
	return queries;
}
let privateKey: CryptoKey;
let publicKeyHex: string;
const secret = 'synthetic-bot-ledger-hmac-secret-longer-than-32-bytes';
const appId = '1578814293993066649';
const guildId = '1578496950393639105';
const channelId = '1578496951165526028';
let counter = 10_000_000_000_000_000n;

beforeAll(async () => {
	for (const [path, source] of sourceFiles.sort(([a], [b]) => a.localeCompare(b)))
		await applyD1Migrations(db, [{ name: path.split('/').at(-1)!, queries: migrationQueries(source) }]);
	const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
	privateKey = pair.privateKey;
	publicKeyHex = [...new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))]
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
});

function payload(overrides: Record<string, unknown> = {}) {
	return {
		id: String(++counter),
		application_id: appId,
		type: 2,
		guild_id: guildId,
		channel_id: channelId,
		channel: { id: channelId, type: 0 },
		locale: 'en-US',
		member: { user: { id: String(counter + 100n), bot: false } },
		data: { type: 1, name: 'ask', options: [{ type: 3, name: 'question', value: 'What is the purpose of RustKore?' }] },
		...overrides,
	};
}

async function signedRequest(body: unknown, opts: { timestamp?: string; publicKey?: string; alterAfterSign?: boolean } = {}) {
	const timestamp = opts.timestamp ?? String(Math.floor(Date.now() / 1_000));
	const bytes = new TextEncoder().encode(JSON.stringify(body));
	const signed = new Uint8Array(timestamp.length + bytes.length);
	signed.set(new TextEncoder().encode(timestamp));
	signed.set(bytes, timestamp.length);
	const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, signed));
	const bodyBytes = opts.alterAfterSign ? new TextEncoder().encode(`${JSON.stringify(body)} `) : bytes;
	return new Request('https://rustkore.dev/api/bot/interactions', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-signature-timestamp': timestamp,
			'x-signature-ed25519': [...signature].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
		},
		body: bodyBytes,
	});
}

async function signedRawRequest(raw: string) {
	const timestamp = String(Math.floor(Date.now() / 1_000));
	const bytes = new TextEncoder().encode(raw);
	const signed = new Uint8Array(timestamp.length + bytes.length);
	signed.set(new TextEncoder().encode(timestamp));
	signed.set(bytes, timestamp.length);
	const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, signed));
	return new Request('https://rustkore.dev/api/bot/interactions', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-signature-timestamp': timestamp,
			'x-signature-ed25519': [...signature].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
		},
		body: bytes,
	});
}

const runtime = (overrides: Record<string, unknown> = {}) => ({
	rustkore_db: db,
	BOT_ENABLED: 'true',
	BOT_AI_ENABLED: 'false',
	BOT_GATEWAY_ENABLED: 'false',
	BOT_ALLOWED_CHANNEL_IDS: channelId,
	DISCORD_APPLICATION_ID: appId,
	DISCORD_APPLICATION_PUBLIC_KEY: publicKeyHex,
	BOT_LEDGER_HMAC_SECRET: secret,
	DISCORD_TASKS_FORUM_CHANNEL_ID: '1578604882296840242',
	DISCORD_DISCUSSIONS_FORUM_CHANNEL_ID: '1578604747609481287',
	DISCORD_ISSUES_FORUM_CHANNEL_ID: '1578605271092170822',
	...overrides,
});

afterEach(() => vi.useRealTimers());

describe('BOT-M3 signed Discord HTTP interactions', () => {
	it('does not fall back to static translations when no applied current editorial copy exists', async () => {
		const forumId = '1578604747609481287';
		const threadId = '1583234386122514532';
		const outboxBefore = await db.prepare('SELECT COUNT(*) AS count FROM discord_event_outbox').first<any>();
		const original = await db.prepare("SELECT title,problem,visibility FROM architecture_decisions WHERE id='D07'").first<any>();
		await db
			.prepare("DELETE FROM discord_entity_links WHERE entity_type='decision' AND entity_id='D07' AND destination_key='discussions'")
			.run();
		await db
			.prepare(
				`INSERT INTO discord_entity_links(entity_type,entity_id,decision_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,source_history_id,processed_revision,created_at,updated_at)
			VALUES('decision','D07','D07','discussions','forum_thread',?,?,?,?,'seed-D07',1,unixepoch(),unixepoch())`,
			)
			.bind(guildId, forumId, threadId, threadId)
			.run();
		const fixtureLink = await db
			.prepare(
				"SELECT d.id,d.visibility,link.thread_id AS threadId,link.starter_message_id AS starterId FROM discord_entity_links link JOIN architecture_decisions d ON d.id=link.decision_id WHERE link.entity_type='decision' AND link.destination_key='discussions' AND link.target_kind='forum_thread' AND link.guild_id=? AND link.thread_id=? AND link.starter_message_id=? AND link.channel_id=? AND d.visibility='public' AND d.status<>'draft'",
			)
			.bind(guildId, threadId, threadId, forumId)
			.first<any>();
		expect(fixtureLink).toMatchObject({ id: 'D07', visibility: 'public', threadId, starterId: threadId });
		const body = payload({
			type: 3,
			channel_id: threadId,
			channel: { id: threadId, type: 11 },
			data: { component_type: 2, custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID },
			message: { id: threadId, channel_id: threadId, author: { id: appId, bot: true }, content: '', embeds: [] },
		});
		try {
			const first = await handleDiscordInteraction(
				await signedRequest(body),
				runtime({ BOT_ENABLED: 'false', DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
			);
			const translated = await first.json<any>();
			expect(first.status).toBe(200);
			expect(translated).toMatchObject({ type: 4, data: { flags: 64, allowed_mentions: { parse: [] } } });
			expect(translated.data.content).toBe('A versão em português desta publicação não está disponível no momento.');
			const repeated = await handleDiscordInteraction(
				await signedRequest(body),
				runtime({ BOT_ENABLED: 'false', DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
			);
			expect(await repeated.json()).toEqual(translated);
			await db.prepare("UPDATE architecture_decisions SET visibility='private' WHERE id='D07'").run();
			const privateResponse = await handleDiscordInteraction(
				await signedRequest(body),
				runtime({ DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
			);
			expect((await privateResponse.json<any>()).data.content).toBe(
				'A versão em português desta publicação não está disponível no momento.',
			);
			await db
				.prepare("UPDATE architecture_decisions SET visibility=?,title=?,problem=? WHERE id='D07'")
				.bind(original.visibility, original.title, original.problem)
				.run();
			await db.prepare("UPDATE architecture_decisions SET title='Uncatalogued title',problem='Uncatalogued question' WHERE id='D07'").run();
			const missingTranslation = await handleDiscordInteraction(
				await signedRequest(body),
				runtime({ DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
			);
			expect((await missingTranslation.json<any>()).data.content).toBe(
				'A versão em português desta publicação não está disponível no momento.',
			);
			expect(await db.prepare('SELECT COUNT(*) AS count FROM discord_event_outbox').first<any>()).toEqual(outboxBefore);
		} finally {
			if (original)
				await db
					.prepare("UPDATE architecture_decisions SET visibility=?,title=?,problem=? WHERE id='D07'")
					.bind(original.visibility, original.title, original.problem)
					.run();
			await db
				.prepare("DELETE FROM discord_entity_links WHERE entity_type='decision' AND entity_id='D07' AND destination_key='discussions'")
				.run();
		}
	});

	it('renders all 53 Portuguese copies through the same embed renderer as the approved English copies', async () => {
		const entries=(reviewPack as any).entries as any[], translated=(translations as any).entries as any[];expect(entries).toHaveLength(53);expect(translated).toHaveLength(53);
		const updateEntries=(lote01Updates as any).entries as any[];expect(updateEntries.map((entry)=>entry.publicId).sort()).toEqual(['D02','D03','D04','D05','D13','D58','D60']);
		const currentCopyById=new Map(updateEntries.map((entry)=>[entry.publicId,entry.discordCopy]));
		const rendered=new Map<string,{en:any;pt:any}>();
		for(const entry of entries){
			const item=translated.find((candidate)=>candidate.publicId===entry.canonicalId);expect(item,entry.canonicalId).toBeDefined();
			const publishedCopy=(currentCopyById.get(entry.canonicalId) as any)??entry.discordCopy;
			const publishedAlternativeTitles=(publishedCopy.alternatives??[]).map((alternative:any)=>typeof alternative==='string'?alternative:alternative.title);
			const copy={...publishedCopy,alternatives:item.ptBR.alternatives.map((alternative:any,index:number)=>({id:alternative.id,title:publishedAlternativeTitles[index]}))};for(const field of ['title','question','discussion','conclusion'] as const)expect((publishedCopy[field]??'').trim().endsWith('?'),`${entry.canonicalId} ${field} punctuation`).toBe((item.ptBR[field]??'').trim().endsWith('?'));
			const copySha256=await sha256Json(copy);expect(copySha256,entry.canonicalId).toBe(item.sourceContentSha256);expect(await sha256Json(item.ptBR),entry.canonicalId).toBe(item.translationContentSha256);expect(await sha256Json(item.assessment),entry.canonicalId).toBe(item.assessmentSha256);
			const sourceSha256='a'.repeat(64),verified=await verifyCurrentPortuguesePublication({copyJson:JSON.stringify(copy),copySha256,copyApprovalState:'approved',copySourceRevision:item.sourceRevision,copySourceSha256:sourceSha256,currentSourceSha256:sourceSha256,
				translationLocale:'pt-BR',translationJson:JSON.stringify(item.ptBR),translationSha256:item.translationContentSha256,translationSourceRevision:item.sourceRevision,translationSourceContentSha256:copySha256,assessmentJson:JSON.stringify(item.assessment),assessmentSha256:item.assessmentSha256});
			expect(verified,entry.canonicalId).not.toBeNull();
			const snapshot:any={id:entry.canonicalId,publicId:entry.canonicalId,title:publishedCopy.title,problem:publishedCopy.question,discussion:publishedCopy.discussion,decisionClass:'C',state:'discussion',questionState:currentCopyById.has(entry.canonicalId)?'closed':'open',conclusion:publishedCopy.conclusion||null,alternatives:copy.alternatives.map((alt:any)=>({...alt,advantages:[],disadvantages:[],tradeoffs:[]}))};
			const row:any={entityType:'decision',entityId:entry.canonicalId,sourceActivityId:'test',aggregateRevision:1};
			const en=decisionEmbed(snapshot,row,{content:{...copy,problem:copy.question},footerIconUrl:null});const pt=decisionEmbed(snapshot,row,{locale:'pt-BR',content:verified!,footerIconUrl:null,rejectTruncation:true});
			expect(pt.color,entry.canonicalId).toBe(en.color);expect(pt.footer.icon_url,entry.canonicalId).toBe(en.footer.icon_url);expect(pt.title.startsWith(`${entry.canonicalId} · `),entry.canonicalId).toBe(true);
			expect(pt.description.match(/\n/g)?.length??0,entry.canonicalId).toBe(en.description.match(/\n/g)?.length??0);expect([...pt.description].length,entry.canonicalId).toBeLessThanOrEqual(3900);
			for(const [locale,description] of [['EN',en.description],['PT-BR',pt.description]] as const){expect((description.match(/(?<!\\)\*\*/g)??[]).length%2,`${entry.canonicalId} ${locale} bold delimiters`).toBe(0);expect((description.match(/(?<!\\)`/g)??[]).length%2,`${entry.canonicalId} ${locale} inline-code delimiters`).toBe(0);}
			for(const section of [['Question','Pergunta'],['Options under consideration','Opções em discussão'],['Conclusion','Conclusão'],['Discussion','Discussão'],['Status','Estado']] as const){expect(en.description.includes(`**${section[0]}**`),`${entry.canonicalId} English ${section[0]} section`).toBe(pt.description.includes(`**${section[1]}**`));}
			rendered.set(entry.canonicalId,{en,pt});
		}
		expect(rendered.get('D01')?.pt.description).toContain('**Discussão**');expect(rendered.get('D07')?.pt.description.match(/• /g)).toHaveLength(4);
		expect(rendered.get('D07')?.en.description).toContain('**Conventional A\\***');expect(rendered.get('D07')?.en.description).not.toContain('**Conventional A***');
		expect(rendered.get('D07')?.pt.description).toContain('**A\\* convencional**');expect(rendered.get('D07')?.pt.description).not.toContain('**A* convencional**');
		for(const title of ['A\\* convencional','Conectividade pré\\-computada','Cache ou hierarquia','Planejador ponderado por recursos'])expect(rendered.get('D07')?.pt.description).toContain(title);
		expect(rendered.get('D04')?.en.description).toContain('Fixed tick and pure events are historical alternatives, not open choices');
		expect(rendered.get('D04')?.pt.description).toContain('Tick fixo e somente eventos são alternativas históricas, não escolhas em aberto');
		for(const [id,enText,ptText] of [['D02','task-model contract unit remains Pending','task-model permanece pendente'],['D03','action-arbitration contract remains Pending','action-arbitration permanece pendente'],['D04','decision-loop contract remains Pending','decision-loop permanece pendente'],['D05','operation-baseline contract remains Pending','operation-baseline permanece pendente'],['D13','session-state contract remains Pending','session-state permanece pendente'],['D58','inventory-readiness and readiness-baseline contract units remain Pending','inventory-readiness e readiness-baseline permanecem pendentes'],['D60','task-lifecycle contract remains Pending','task-lifecycle permanece pendente']] as const){const enPhrase=enText.replaceAll('-','\\-');const ptPhrase=ptText.replaceAll('-','\\-');expect(rendered.get(id)?.en.description,`${id} contract remains pending`).toContain(enPhrase);expect(rendered.get(id)?.pt.description,`${id} contract remains pending in Portuguese`).toContain(ptPhrase);}
		expect(rendered.get('D14')?.pt.description).toContain('YAML restrito, TOML, JSON e uma DSL específica');expect(rendered.get('D14')?.pt.description).toContain('Esses detalhes estão fora do escopo da unidade de formato aprovada e não devem ser inferidos a partir dela\\.');expect(rendered.get('D14')?.pt.description).not.toContain('não devem ser inferidos a partir dela?');
		expect(rendered.get('D56')?.pt.description).toContain('Que evidências mostrarão');expect(rendered.get('D56')?.pt.description).not.toMatch(/validação (está )?concluída/i);
		for(const item of translated){const update=updateEntries.some((candidate)=>candidate.publicId===item.publicId);const migrationName=update?'0062_lote01_portuguese_publications.sql':'0061_discord_architecture_portuguese_publications.sql';const migration=sourceFiles.find(([path])=>path.endsWith(migrationName))?.[1];expect(migration,`${item.publicId} migration`).toBeDefined();expect(migration,`${item.publicId} migration content`).toContain(JSON.stringify(item.ptBR));expect(migration,`${item.publicId} migration translation hash`).toContain(item.translationContentSha256);expect(migration,`${item.publicId} migration assessment hash`).toContain(item.assessmentSha256);if(update){expect(migration,`${item.publicId} guarded English copy hash`).toContain(item.sourceContentSha256);expect(migration,`${item.publicId} source revision`).toContain(`c.source_revision=${item.sourceRevision}`);}}
		const lote01Migration=sourceFiles.find(([path])=>path.endsWith('0062_lote01_portuguese_publications.sql'))?.[1]??'';expect(lote01Migration.match(/AND \(SELECT COUNT\(\*\)[\s\S]*?\)=7/g)??[]).toHaveLength(7);
	});

	it('rejects stale copy, source, translation, revision and assessment hashes without fallback',async()=>{
		const en={title:'Current title',question:'Current question',discussion:'',conclusion:'',alternatives:[]},pt={title:'Título atual',question:'Pergunta atual',discussion:'',conclusion:'',alternatives:[]};
		const assessment={kind:'automated_semantic',result:'equivalent',agent:'Codex GPT-6',policyVersion:'v1',evidence:'Field-by-field translation assessment.',englishContentSha256:await sha256Json(en),translationContentSha256:await sha256Json(pt)};
		const base={copyJson:JSON.stringify(en),copySha256:await sha256Json(en),copyApprovalState:'approved',copySourceRevision:4,copySourceSha256:'a'.repeat(64),currentSourceSha256:'a'.repeat(64),translationLocale:'pt-BR',translationJson:JSON.stringify(pt),translationSha256:await sha256Json(pt),translationSourceRevision:4,translationSourceContentSha256:await sha256Json(en),assessmentJson:JSON.stringify(assessment),assessmentSha256:await sha256Json(assessment)};
		expect(await verifyCurrentPortuguesePublication(base)).not.toBeNull();expect(await verifyCurrentPortuguesePublication({...base,copySha256:'0'.repeat(64)})).toBeNull();expect(await verifyCurrentPortuguesePublication({...base,currentSourceSha256:'b'.repeat(64)})).toBeNull();
		expect(await verifyCurrentPortuguesePublication({...base,translationSourceRevision:5})).toBeNull();expect(await verifyCurrentPortuguesePublication({...base,translationSourceContentSha256:'c'.repeat(64)})).toBeNull();expect(await verifyCurrentPortuguesePublication({...base,translationSha256:'d'.repeat(64)})).toBeNull();
		expect(await verifyCurrentPortuguesePublication({...base,copyApprovalState:'draft'})).toBeNull();expect(await verifyCurrentPortuguesePublication({...base,translationLocale:'en'})).toBeNull();expect(await verifyCurrentPortuguesePublication({...base,assessmentSha256:'e'.repeat(64)})).toBeNull();
	});

	it('returns one ephemeral translated D07 embed and performs no database write',async()=>{
		const source=(reviewPack as any).entries.find((entry:any)=>entry.canonicalId==='D07'),item=(translations as any).entries.find((entry:any)=>entry.publicId==='D07');
		const en={...source.discordCopy,alternatives:item.ptBR.alternatives.map((alt:any,index:number)=>({id:alt.id,title:source.discordCopy.alternatives[index]}))};
		const alternatives=en.alternatives.map((alt:any)=>({id:alt.id,title:alt.title}));const sourceSha256=await architecturePublicationDigest({id:'D07',title:source.officialProposal.en.title,problem:source.officialProposal.en.problem,decisionClass:'C',conclusion:null,alternatives});
		const row={id:'D07',publicId:'D07',title:source.officialProposal.en.title,problem:source.officialProposal.en.problem,decisionClass:'C',status:'discussion',questionState:'open',conclusion:null,revision:4,discordTopicUrl:'https://discord.com/channels/1578496950393639105/1581095422204846294',
			publicationCopyJson:JSON.stringify(en),publicationCopySha256:item.sourceContentSha256,copySourceRevision:item.sourceRevision,copySourceSha256:sourceSha256,copyApprovalState:'approved',translationLocale:'pt-BR',translationJson:JSON.stringify(item.ptBR),translationSha256:item.translationContentSha256,
			translationSourceRevision:item.sourceRevision,translationSourceContentSha256:item.sourceContentSha256,translationAssessmentJson:JSON.stringify(item.assessment),translationAssessmentSha256:item.assessmentSha256};
		const rows=en.alternatives.map((alt:any,position:number)=>({...row,alternativeId:alt.id,alternativeTitle:alt.title,position}));let writes=0;
		const readOnlyDb={prepare:()=>({bind:()=>({first:async()=>null,all:async()=>({results:rows}),run:async()=>{writes++;throw Error('unexpected write');}})})};const forumId='1578604747609481287';
		const requestPayload=payload({type:3,channel_id:forumId,channel:{id:forumId,type:11},data:{component_type:2,custom_id:ARCHITECTURE_PORTUGUESE_BUTTON_ID},message:{id:'1581095422204846294',channel_id:forumId,author:{id:appId,bot:true},embeds:[{footer:{text:'RustKore · Architecture',icon_url:'https://rustkore.dev/favicon.ico'}}]}});
		const result=await handleDiscordInteraction(await signedRequest(requestPayload),runtime({rustkore_db:readOnlyDb,DISCORD_DECISIONS_FORUM_CHANNEL_ID:forumId}) as never),body=await result.json<any>();
		expect(body).toMatchObject({type:4,data:{flags:64,allowed_mentions:{parse:[]}}});expect(body.data.content).toBeUndefined();expect(body.data.embeds).toHaveLength(1);expect(body.data.embeds[0].title).toBe('D07 · Quais dados de mapa, custos e algoritmos de navegação são necessários?');
		expect(body.data.embeds[0].description).toContain('**Pergunta**');expect(body.data.embeds[0].description.match(/• /g)).toHaveLength(4);expect(body.data.embeds[0].footer).toEqual({text:'RustKore · Arquitetura',icon_url:'https://rustkore.dev/favicon.ico'});expect(writes).toBe(0);
	});
	it('rejects oversized translated embeds rather than silently truncating meaning',()=>{const snapshot:any={id:'DXX',publicId:'DXX',title:'Title',problem:'Question',decisionClass:'C',state:'discussion',questionState:'open',conclusion:null,alternatives:[]};const content:any={title:'Título',problem:'Pergunta',discussion:'texto '.repeat(500),conclusion:null,alternatives:[]};const row:any={entityType:'decision',entityId:'DXX',sourceActivityId:'test',aggregateRevision:1};expect(()=>decisionEmbed(snapshot,row,{locale:'pt-BR',content,footerIconUrl:null,rejectTruncation:true})).toThrow('translated_embed_exceeds_discord_limit');expect(()=>decisionEmbed(snapshot,row,{locale:'pt-BR',content:{...content,discussion:'ok',alternatives:Array.from({length:9},(_,index)=>({id:String(index),title:'Opção'}))},footerIconUrl:null,rejectTruncation:true})).toThrow('translated_embed_exceeds_discord_limit');});

	it('does not reveal content for a non-starter or non-public decision interaction', async () => {
		const forumId = '1578604747609481287';
		const response = await handleDiscordInteraction(
			await signedRequest(
				payload({
					type: 3,
					channel_id: '1583234386122514532',
					channel: { id: '1583234386122514532', type: 11 },
					data: { component_type: 2, custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID },
					message: { id: '1583234386122514533', channel_id: '1583234386122514532', author: { id: appId, bot: true } },
				}),
			),
			runtime({ DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
		);
		const result = await response.json<any>();
		expect(result.type).toBe(4);
		expect(result.data.flags).toBe(64);
		expect(result.data.content).toBe('A versão em português desta publicação não está disponível no momento.');
		expect(result.data.allowed_mentions.parse).toEqual([]);
	});

	it('returns an ephemeral unavailable response when the linked-record lookup exhausts the HTTP deadline', async () => {
		const forumId = '1578604747609481287';
		const request = await signedRequest(
			payload({
				type: 3,
				channel_id: '1583234386122514532',
				channel: { id: '1583234386122514532', type: 11 },
				data: { component_type: 2, custom_id: ARCHITECTURE_PORTUGUESE_BUTTON_ID },
				message: { id: '1583234386122514532', channel_id: '1583234386122514532', author: { id: appId, bot: true } },
			}),
		);
		vi.useFakeTimers();
		const slowDb = { prepare: () => ({ bind: () => ({ all: () => new Promise<never>(() => {}) }) }) };
		const pending = handleDiscordInteraction(
			request,
			runtime({ rustkore_db: slowDb, DISCORD_DECISIONS_FORUM_CHANNEL_ID: forumId }) as never,
		);
		await vi.advanceTimersByTimeAsync(2_700);
		const result = await (await pending).json<any>();
		expect(result.type).toBe(4);
		expect(result.data.flags).toBe(64);
		expect(result.data.content).toBe('A versão em português desta publicação não está disponível no momento.');
	});

	it.each([
		{
			question: 'O que é o RustKore e por que estamos desenvolvendo?',
			required: ['foundation:rustkore', 'foundation:rustkore_dev'],
			facts: ['Rust reimplementation of [OpenKore]', 'platform coordinates contributions; it is not the software itself'],
		},
		{
			question: 'Como deverá funcionar a movimentação de um personagem?',
			required: ['c4:navigation', 'navigation.movement'],
			facts: ['current position remains the last server-confirmed location', 'send confirmation and movement start do not prove arrival'],
		},
		{
			question: 'O heartbeat consegue recuperar uma reserva expirada?',
			required: ['mcp-heartbeat-lifecycle', 'mcp-heartbeat'],
			facts: ['lease_until>unixepoch()', 'Lease is missing, expired', 'never bypass expiry'],
		},
		{
			question: 'Qual a diferença entre RustKore e RustKore-DEV?',
			required: ['foundation:rustkore', 'foundation:rustkore_dev'],
			facts: ['Rust software', 'collaboration platform'],
		},
		{
			question: 'Como funciona a integração do RustKore-DEV com Discord?',
			required: ['Task event delivery', 'Message correlation contract'],
			facts: ['outbox', 'Discord', 'M1 institutional publisher'],
		},
	])('prevalidates full public evidence for the functional proof: $question', async ({ question, required, facts }) => {
		const prepared = await collectInitialGroundedSources(db, question, 'pt-BR');
		const corpus = prepared.sources.map((item) => `${item.id}\n${item.text}`).join('\n\n');
		for (const marker of required) expect(corpus.toLowerCase()).toContain(marker.toLowerCase());
		for (const phrase of facts) expect(corpus.toLowerCase()).toContain(phrase.toLowerCase());
		for (const item of prepared.sources) {
			expect(item.provenance.revision).toMatch(/^(?:[a-f0-9]{40}|element-revision-\d+)$/);
			expect(item.provenance.url).toMatch(/^https:\/\//);
		}
	});

	it('keeps deterministic and source-only HTTP answers available with AI and Gateway off', async () => {
		const neverRun = {
			run: async () => {
				throw new Error('AI disabled in deterministic mode');
			},
		};
		const deterministic = await handleDiscordInteraction(
			await signedRequest(
				payload({ data: { type: 1, name: 'ask', options: [{ name: 'question', value: 'Qual é a finalidade do RustKore?' }] } }),
			),
			runtime({ BOT_ENABLED: 'true', BOT_AI_ENABLED: 'false', BOT_GATEWAY_ENABLED: 'false', AI: neverRun }) as never,
		);
		const fact = await deterministic.json<any>();
		expect(fact.type).toBe(4);
		expect(fact.data.content).toContain('reimplementar o OpenKore em Rust');
		const technical = await handleDiscordInteraction(
			await signedRequest(
				payload({ data: { type: 1, name: 'ask', options: [{ name: 'question', value: 'How should pathfinding work in RustKore?' }] } }),
			),
			runtime({ BOT_ENABLED: 'true', BOT_AI_ENABLED: 'false', BOT_GATEWAY_ENABLED: 'false', AI: neverRun }) as never,
		);
		const sourceOnly = await technical.json<any>();
		expect(sourceOnly.type).toBe(4);
		expect(sourceOnly.data.content).toMatch(/source|evidence|fonte|evidência/i);
		expect(sourceOnly.data.allowed_mentions.parse).toEqual([]);
	});

	it('accepts only evidence IDs supplied by the backend and rejects free factual text', () => {
		const evidence = [
			{
				id: 'source-1',
				information: 'Movement is planned.',
				source: {
					repository: 'rustkore' as const,
					path: 'docs/roadmap.json',
					title: 'Roadmap',
					section: 'Movement',
					revision: 'abc',
					url: 'https://github.com/RustKore/RustKore/blob/abc',
				},
				state: 'planned' as const,
				relevance: 1,
				freshness: { kind: 'pinned_revision' as const, observedAt: '2026-01-01', revision: 'abc' },
				limitations: [],
				conflicts: [],
				trustBoundary: 'untrusted_public_source' as const,
				executionAuthorized: false as const,
			},
		];
		const selection = {
			status: 'select',
			evidenceIds: ['source-1'],
		};
		expect(validateAiSelection(selection, evidence, { inputTokens: 30, outputTokens: 8 })).toBe(true);
		expect(validateAiSelection({ ...selection, evidenceIds: ['invented-source'] }, evidence, { inputTokens: 30, outputTokens: 8 })).toBe(
			false,
		);
		expect(validateAiSelection({ ...selection, text: 'Invented factual claim' }, evidence, { inputTokens: 30, outputTokens: 8 })).toBe(
			false,
		);
	});

	it('answers PING when all conversation switches are disabled', async () => {
		const request = await signedRequest({ id: String(++counter), application_id: appId, type: 1 });
		const response = await handleDiscordInteraction(
			request,
			runtime({ BOT_ENABLED: 'false', BOT_AI_ENABLED: 'false', BOT_GATEWAY_ENABLED: 'false' }) as never,
		);
		expect(await response.json()).toEqual({ type: 1 });
	});

	it('runs /ask through deterministic BOT-M2 and deduplicates a repeated interaction', async () => {
		const body = payload();
		const first = await worker.fetch(await signedRequest(body), runtime() as never, { waitUntil() {} } as ExecutionContext);
		const result = await first.json<any>();
		expect(first.status).toBe(200);
		expect(result.type).toBe(4);
		expect(result.data.content).toContain('RustKore');
		expect(result.data.content).toContain('https://github.com/RustKore/RustKore');
		expect(result.data.allowed_mentions.parse).toEqual([]);
		expect(result.data.flags).toBeUndefined();
		const concurrentBody = payload();
		const duplicateResults = await Promise.all([
			handleDiscordInteraction(await signedRequest(concurrentBody), runtime() as never),
			handleDiscordInteraction(await signedRequest(concurrentBody), runtime() as never),
		]);
		const duplicateResponses = await Promise.all(duplicateResults.map((item) => item.json<any>()));
		expect(duplicateResponses.filter((item) => item.data.flags === 64)).toHaveLength(1);
		expect(duplicateResponses.filter((item) => item.data.flags === undefined)).toHaveLength(1);
		expect(
			(
				await db
					.prepare(
						"SELECT COUNT(*) AS count FROM bot_request_ledger WHERE record_kind='request' AND request_key=(SELECT request_key FROM bot_request_ledger ORDER BY created_at DESC LIMIT 1)",
					)
					.first<any>()
			).count,
		).toBe(1);
	});

	it.each([
		{ patchStatus: 204, expectedStatus: 'completed' },
		{ patchStatus: 500, expectedStatus: 'failed' },
	])('finalizes the HTTP receipt after Discord delivery (PATCH $patchStatus)', async ({ patchStatus, expectedStatus }) => {
		const selectedId = '1578496950393639003';
		const body = payload({
			token: 'synthetic-interaction-token',
			data: {
				type: 3,
				name: 'Ask RustKore',
				target_id: selectedId,
				resolved: {
					messages: {
						[selectedId]: {
							id: selectedId,
							channel_id: channelId,
							content: 'The RustKore pathfinding planner should support diagonal movement.',
							author: { id: '1578496950393639004' },
						},
					},
				},
			},
		});
		expect(retrieveKnowledge('The RustKore pathfinding planner should support diagonal movement.').status).toBe('found');
		let providerCalls = 0;
		let edited: any;
		const providerBinding = {
			async run(model: string, input: any) {
				providerCalls++;
				expect(model).toBe('@cf/zai-org/glm-4.7-flash');
				expect(input).toMatchObject({ chat_template_kwargs: { enable_thinking: false }, stream: false });
				const supplied = JSON.parse(input.messages[1].content);
				const architectureIndex = supplied.public_sources.findIndex((item: any) => item.provenance.url.includes('/api/architecture/model'));
				expect(architectureIndex).toBeGreaterThanOrEqual(0);
				return {
					choices: [
						{
							message: {
								role: 'assistant',
								content: `Public evidence describes the planned navigation responsibilities; it does not prove that pathfinding is implemented. [E${architectureIndex + 1}]`,
							},
							finish_reason: 'stop',
						},
					],
					usage: { prompt_tokens: 180, completion_tokens: 42 },
				};
			},
		};
		const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
			if (init?.method === 'PATCH') edited = JSON.parse(String(init.body));
			return new Response(null, { status: patchStatus });
		});
		vi.stubGlobal('fetch', fetchMock);
		const background: Promise<unknown>[] = [];
		const reply = await handleDiscordInteraction(
			await signedRequest(body),
			runtime({ BOT_AI_ENABLED: 'true', AI: providerBinding }) as never,
			{
				waitUntil(task) {
					background.push(task);
				},
			},
		);
		const deferredBody = await reply.json();
		expect(deferredBody).toMatchObject({ type: 5, data: { allowed_mentions: { parse: [] } } });
		await Promise.all(background);
		expect(providerCalls).toBe(1);
		if (patchStatus === 204) {
			expect(edited.content).toContain('Public evidence describes the planned navigation responsibilities');
			expect(edited.content).toContain('does not prove that pathfinding is implemented');
			expect(edited.content).toContain('https://rustkore.dev/api/architecture/model');
			expect(edited.allowed_mentions).toEqual({ parse: [] });
		}
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const requestKey = await deriveLedgerKey(secret, 'request', body.id);
		const receipt = await db
			.prepare("SELECT status FROM bot_request_ledger WHERE record_kind='request' AND attempt_no=0 AND request_key=?")
			.bind(requestKey)
			.first<{ status: string }>();
		expect(receipt?.status).toBe(expectedStatus);
	});

	it('does not retrieve or infer for the authenticated-only architecture-question index', async () => {
		const provider = { run: vi.fn() };
		const request = await signedRequest(
			payload({
				data: { type: 1, name: 'ask', options: [{ type: 3, name: 'pergunta', value: 'Quais questões arquiteturais estão abertas?' }] },
			}),
		);
		const reply = await handleDiscordInteraction(request, runtime({ BOT_AI_ENABLED: 'true', AI: provider }) as never);
		const body = await reply.json();
		expect(body.data.content).toContain('usuários autenticados');
		expect(provider.run).not.toHaveBeenCalled();
	});

	it('uses only the resolved selected message and refuses a bot-authored reference', async () => {
		const targetId = '1578496950393639001';
		const body = payload({
			data: {
				type: 3,
				name: 'Ask RustKore',
				target_id: targetId,
				resolved: {
					messages: {
						[targetId]: {
							id: targetId,
							channel_id: channelId,
							content: 'What is the purpose of RustKore?',
							author: { id: '1578496950393639002' },
						},
					},
				},
			},
		});
		const answer = await handleDiscordInteraction(await signedRequest(body), runtime() as never);
		expect((await answer.json<any>()).data.content).toContain('reimplement OpenKore');
		expect(answer.status).toBe(200);
		const forbidden = payload({
			data: {
				type: 3,
				name: 'Ask RustKore',
				target_id: targetId,
				resolved: {
					messages: {
						[targetId]: {
							id: targetId,
							channel_id: channelId,
							content: 'What is the purpose of RustKore?',
							author: { id: '1578496950393639002', bot: true },
						},
					},
				},
			},
		});
		expect((await (await handleDiscordInteraction(await signedRequest(forbidden), runtime() as never)).json<any>()).data.flags).toBe(64);
	});

	it('accepts an authorized public forum thread and localizes replies to the Discord locale', async () => {
		const threadId = '1578604882296840243';
		const body = payload({
			channel_id: threadId,
			channel: { id: threadId, type: 11, parent_id: '1578604882296840242' },
			locale: 'en-US',
			data: { type: 1, name: 'ask', options: [{ type: 3, name: 'pergunta', value: 'Qual a finalidade do RustKore?' }] },
		});
		const reply = await handleDiscordInteraction(await signedRequest(body), runtime({ BOT_ALLOWED_CHANNEL_IDS: threadId }) as never);
		const result = await reply.json<any>();
		expect(result.data.content).toContain('projeto comunitário independente');
		expect(result.data.flags).toBeUndefined();
		const offTopic = payload({
			locale: 'en-US',
			data: { type: 1, name: 'ask', options: [{ type: 3, name: 'question', value: 'What is the weather today?' }] },
		});
		const refusal = await handleDiscordInteraction(await signedRequest(offTopic), runtime() as never);
		expect((await refusal.json<any>()).data).toMatchObject({ flags: 64, content: expect.stringContaining('I can help with RustKore') });
	});

	it('requires explicit channel IDs and never inherits authorization from existing channels or forum parents', async () => {
		const testChannel = '1580000000000000001';
		expect([...parseBotAllowedChannelIds(undefined)!]).toEqual([]);
		expect(parseBotAllowedChannelIds(`${testChannel}, 1580000000000000002`)).toEqual(new Set([testChannel, '1580000000000000002']));
		expect(parseBotAllowedChannelIds(`${testChannel},invalid`)).toBeNull();
		expect(parseBotAllowedChannelIds(`${testChannel},`)).toBeNull();

		const permitted = payload({ channel_id: testChannel, channel: { id: testChannel, type: 0 } });
		const answer = await handleDiscordInteraction(
			await signedRequest(permitted),
			runtime({ BOT_ALLOWED_CHANNEL_IDS: testChannel }) as never,
		);
		expect((await answer.json<any>()).data.content).toContain('RustKore');

		const existingChannels = [
			payload(),
			payload({ channel_id: '1578604376610709534', channel: { id: '1578604376610709534', type: 0 } }),
			payload({ channel_id: '1578604882296840242', channel: { id: '1578604882296840242', type: 15 } }),
			payload({
				channel_id: '1578604882296840243',
				channel: { id: '1578604882296840243', type: 11, parent_id: '1578604882296840242' },
			}),
		];
		for (const event of existingChannels) {
			const denied = await handleDiscordInteraction(await signedRequest(event), runtime({ BOT_ALLOWED_CHANNEL_IDS: testChannel }) as never);
			expect((await denied.json<any>()).data.flags).toBe(64);
		}
		const defaultDenied = await handleDiscordInteraction(await signedRequest(payload()), runtime({ BOT_ALLOWED_CHANNEL_IDS: '' }) as never);
		expect((await defaultDenied.json<any>()).data.flags).toBe(64);
		const malformedDenied = await handleDiscordInteraction(
			await signedRequest(payload()),
			runtime({ BOT_ALLOWED_CHANNEL_IDS: `${channelId},bad` }) as never,
		);
		expect((await malformedDenied.json<any>()).data.flags).toBe(64);
	});

	it('keeps a legacy /architecture command usable as a private navigation-only link', async () => {
		const architectureCommand = payload({ data: { type: 1, name: 'architecture', options: [] } });
		const result = await handleDiscordInteraction(await signedRequest(architectureCommand), runtime() as never);
		const body = await result.json<any>();
		expect(body.type).toBe(4);
		expect(body.data.flags).toBe(64);
		expect(body.data.content).toContain('https://rustkore.dev/architecture.html?view=decisions');
	});

	it('renders movement from current local C4 metadata and keeps roadmap status separate', async () => {
		await db.prepare("DELETE FROM architecture_evidence WHERE element_id='navigation'").run();
		try {
			await db
				.prepare(
					"UPDATE architecture_elements SET definition_state='proposed',implementation_state='not_implemented',revision=4 WHERE id='navigation'",
				)
				.run();
			const first = await retrieveKnowledgeWithArchitecture(db, 'How is character movement arrival confirmed?');
			const firstC4 = first.evidence.find((item) => item.id === 'c4:navigation')!;
			const firstRoadmap = first.evidence.find((item) => item.id.endsWith('navigation.arrival-confirmation'))!;
			const firstAnswer = composeSelectedEvidence(
				{ status: 'select', evidenceIds: [firstC4.id, firstRoadmap.id] },
				[firstC4, firstRoadmap],
				'en',
				'How is character movement arrival confirmed?',
			);
			expect(firstC4.architecture).toMatchObject({
				definitionState: 'proposed',
				implementationState: 'not implemented',
				evidence: [],
			});
			expect(firstAnswer.text).toContain('definition proposed');
			expect(firstAnswer.text).toContain('implementation not implemented');
			expect(firstAnswer.text).toContain('revision element-revision-4');
			expect(firstAnswer.text).toContain('no public implementation evidence attached');
			expect(firstAnswer.text).toContain('Arrival confirmation: planned');

			await db
				.prepare(
					"UPDATE architecture_elements SET definition_state='agreed',implementation_state='in_progress',revision=9 WHERE id='navigation'",
				)
				.run();
			await db
				.prepare(
					"INSERT INTO architecture_evidence(id,element_id,label,url,description) VALUES('bot-test-navigation-evidence','navigation','Synthetic movement implementation evidence','https://github.com/RustKore/RustKore/blob/4019e9d0a7292fc669bf8a56d9996291ed05e117/src/lib.rs','synthetic fixture')",
				)
				.run();
			const changed = await retrieveKnowledgeWithArchitecture(db, 'How is character movement arrival confirmed?');
			const changedC4 = changed.evidence.find((item) => item.id === 'c4:navigation')!;
			const changedRoadmap = changed.evidence.find((item) => item.id.endsWith('navigation.arrival-confirmation'))!;
			const changedAnswer = composeSelectedEvidence(
				{ status: 'select', evidenceIds: [changedC4.id, changedRoadmap.id] },
				[changedC4, changedRoadmap],
				'en',
				'How is character movement arrival confirmed?',
			);
			expect(changedC4.architecture).toMatchObject({
				definitionState: 'agreed',
				implementationState: 'in progress',
				evidence: [{ label: 'Synthetic movement implementation evidence' }],
			});
			expect(changedAnswer.text).toContain('definition agreed');
			expect(changedAnswer.text).toContain('implementation in progress');
			expect(changedAnswer.text).toContain('revision element-revision-9');
			expect(changedAnswer.text).toContain('Synthetic movement implementation evidence');
			expect(changedAnswer.text).toContain('Arrival confirmation: planned (4019e9d0a7292fc669bf8a56d9996291ed05e117)');
			expect(changedAnswer.text).toContain('Arrival confirmation: planned');
			expect(changedAnswer.text).not.toContain('no public implementation evidence attached');
		} finally {
			await db.prepare("DELETE FROM architecture_evidence WHERE id='bot-test-navigation-evidence'").run();
			await db
				.prepare(
					"UPDATE architecture_elements SET definition_state='recommended',implementation_state='not_implemented',revision=1 WHERE id='navigation'",
				)
				.run();
		}
	});

	it('rejects modified, invalid, stale, wrong-application, external-guild, DM, and private-thread requests', async () => {
		const good = payload();
		expect((await handleDiscordInteraction(await signedRequest(good, { alterAfterSign: true }), runtime() as never)).status).toBe(401);
		const invalidSignature = await signedRequest(good);
		invalidSignature.headers.set('x-signature-ed25519', '0'.repeat(128));
		expect((await handleDiscordInteraction(invalidSignature, runtime() as never)).status).toBe(401);
		expect(
			(
				await handleDiscordInteraction(
					await signedRequest(good, { timestamp: String(Math.floor(Date.now() / 1_000) - 600) }),
					runtime() as never,
				)
			).status,
		).toBe(401);
		expect(
			(await handleDiscordInteraction(await signedRequest(payload({ application_id: '1578814293993066666' })), runtime() as never)).status,
		).toBe(400);
		for (const invalid of [
			payload({ guild_id: '1578496950393639111' }),
			payload({ guild_id: undefined }),
			payload({ channel: { id: channelId, type: 12, parent_id: '1578604882296840242' } }),
			payload({ channel_id: '1578605271092170801', channel: { id: '1578605271092170801', type: 11, parent_id: '1578605271092170820' } }),
		]) {
			const response = await handleDiscordInteraction(await signedRequest(invalid), runtime() as never);
			expect(response.status).toBe(200);
			expect((await response.json<any>()).data.flags).toBe(64);
		}
	});

	it('rejects unknown commands and uses an ephemeral response when the shared rate limiter denies', async () => {
		const unknown = payload({ data: { type: 1, name: 'unknown', options: [] } });
		expect((await (await handleDiscordInteraction(await signedRequest(unknown), runtime() as never)).json<any>()).data.flags).toBe(64);
		const throttled = payload();
		const result = await handleDiscordInteraction(
			await signedRequest(throttled),
			runtime({
				API_RATE_LIMITER: {
					async limit() {
						return { success: false };
					},
				},
			}) as never,
		);
		expect((await result.json<any>()).data.flags).toBe(64);
	});

	it('enforces endpoint method, content type, body cap, and JSON shape', async () => {
		expect((await handleDiscordInteraction(new Request('https://rustkore.dev/api/bot/interactions'), runtime() as never)).status).toBe(405);
		expect(
			(
				await handleDiscordInteraction(
					new Request('https://rustkore.dev/api/bot/interactions', {
						method: 'POST',
						headers: { 'content-type': 'text/plain' },
						body: '{}',
					}),
					runtime() as never,
				)
			).status,
		).toBe(415);
		expect(
			(
				await handleDiscordInteraction(
					new Request('https://rustkore.dev/api/bot/interactions', {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: 'x'.repeat(16_385),
					}),
					runtime() as never,
				)
			).status,
		).toBe(413);
		expect((await handleDiscordInteraction(await signedRawRequest('{'), runtime() as never)).status).toBe(400);
	});

	it('returns on the explicit pre-acknowledgement deadline without retrying the query', async () => {
		vi.useFakeTimers();
		const pending = awaitWithinDeadline(new Promise<never>(() => {}), performance.now() + 50);
		const assertion = expect(pending).rejects.toThrow('interaction_deadline');
		await vi.advanceTimersByTimeAsync(50);
		await assertion;
	});

	it('rejects disabled switch values before normalization, admission, and ledger access', async () => {
		const disabledValues: Array<string | undefined> = [undefined, '', 'false', 'False', 'invalid'];
		for (const BOT_ENABLED of disabledValues) {
			const ledger = {
				prepare: vi.fn(() => {
					throw new Error('ledger must not be accessed while BOT is disabled');
				}),
			};
			const response = await handleDiscordInteraction(
				await signedRequest(payload()),
				runtime({ BOT_ENABLED, rustkore_db: ledger }) as never,
			);
			const body = await response.json<any>();
			expect(body.type).toBe(4);
			expect(body.data.flags).toBe(64);
			expect(body.data.content).toContain('temporarily unavailable');
			expect(ledger.prepare).not.toHaveBeenCalled();
		}
	});
});
