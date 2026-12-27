import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { DiscordClient, DiscordRequestNotIssuedError } from "../integrations/discord/client.js";
import { sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import { currentDecisionApproval, approvedDecisionCopies, readApprovalTranslation, syncDecisionApproval, stageDecisionApproval } from "../src/discord-decision-approvals";
import { decisionEmbed, type DecisionSnapshot } from "../src/discord-events";
import migration from "../migrations/0064_discord_decision_approval_messages.sql?raw";
import legacyApprovals from "../integrations/discord/architecture-lote01-legacy-approvals.json";
import lote01 from "../integrations/discord/architecture-lote01-publication-updates.json";
import legacyConclusions from "./fixtures/lote01-legacy-conclusions.json";

const db=(env as {rustkore_db:D1Database}).rustkore_db;
const thread="1578604680479641600",guild="1578496950393639105",forum="1578604680479641601",bot="1578814293993066649";
const history1="10000000-0000-4000-8000-000000000001",history2="10000000-0000-4000-8000-000000000002";
const sourceHash="a".repeat(64);
const snapshot:DecisionSnapshot={id:"D02",publicId:"D02",revision:2,sourceSha256:sourceHash,discordTopicUrl:null,title:"Question",problem:"Why?",discussion:"Technical context",decisionClass:"C",state:"discussion",questionState:"closed",conclusion:"Use typed tasks",primaryTheme:"ai_runtime",secondaryTheme:null,alternatives:[]};
beforeAll(async()=>{
  const statements=[
    "CREATE TABLE architecture_decisions(id TEXT PRIMARY KEY,visibility TEXT,status TEXT,question_state TEXT,conclusion TEXT,title TEXT,problem TEXT,decision_class TEXT)",
    "CREATE TABLE architecture_alternatives(id TEXT,title TEXT,decision_id TEXT,position INTEGER)",
    "CREATE TABLE architecture_history(id TEXT PRIMARY KEY,entity_type TEXT,entity_id TEXT,revision INTEGER,operation TEXT,snapshot_json TEXT,visibility TEXT,actor_id TEXT DEFAULT 'fixture')",
    "CREATE TABLE discord_architecture_publication_copies(decision_id TEXT,content_json TEXT,content_sha256 TEXT,approval_state TEXT,source_revision INTEGER,source_sha256 TEXT)",
    "CREATE TABLE discord_architecture_publication_translations(decision_id TEXT,locale TEXT,content_json TEXT,content_sha256 TEXT,source_revision INTEGER,source_content_sha256 TEXT,assessment_json TEXT,assessment_sha256 TEXT)",
    "CREATE TABLE discord_decision_topic_lifecycle(decision_id TEXT PRIMARY KEY,archive_timestamp TEXT,pending_action TEXT,updated_at INTEGER)",
    "CREATE TABLE discord_entity_links(entity_type TEXT,entity_id TEXT,destination_key TEXT,thread_id TEXT,guild_id TEXT,channel_id TEXT)",
    "CREATE TABLE decision_identity_associations(decision_id TEXT,canonical_id TEXT)",
    ...migration.split(";").map(s=>s.replace(/^\s*--[^\n]*\n/gm,"").trim()).filter(Boolean)
  ];
  await db.batch(statements.map(s=>db.prepare(s)));
  const en={title:"Question",question:"Why?",discussion:"Technical context",conclusion:"Use typed tasks",alternatives:[]};
  const pt={title:"Questão",question:"Por quê?",discussion:"Contexto técnico",conclusion:"Usar tarefas tipadas",alternatives:[]};
  const enSha=await sha256Json(en),ptSha=await sha256Json(pt);
  const assessment={kind:"automated_semantic",result:"equivalent",agent:"fixture",policyVersion:"1",evidence:"Synthetic test",englishContentSha256:enSha,translationContentSha256:ptSha};
  await db.batch([
    db.prepare("INSERT INTO architecture_decisions VALUES('D02','public','discussion','closed','Use typed tasks','Question','Why?','C')"),
    db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D02',1,'question_recorded',?,'public')").bind("10000000-0000-4000-8000-000000000000",JSON.stringify({state:"open",conclusion:""})),
    db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D02',2,'question_updated',?,'public')").bind(history1,JSON.stringify({state:"closed",conclusion:"Use typed tasks"})),
    db.prepare("INSERT INTO discord_architecture_publication_copies VALUES('D02',?,?,'approved',2,?)").bind(JSON.stringify(en),enSha,sourceHash),
    db.prepare("INSERT INTO discord_architecture_publication_translations VALUES('D02','pt-BR',?,?,2,?,?,?)").bind(JSON.stringify(pt),ptSha,enSha,JSON.stringify(assessment),await sha256Json(assessment)),
    db.prepare("INSERT INTO discord_entity_links VALUES('decision','D02','discussions',?,?,?)").bind(thread,guild,forum)
  ]);
});
function fixture(){
  const messages=new Map<string,any>();let posts=0,lose=false,losePin=false,rejectPost=false,ignorePin=false;const calls:string[]=[];
  const client=new DiscordClient({token:"fixture",maxRetries:0,fetcher:async(input,init)=>{
    const req=input instanceof Request?input:new Request(input,init),url=new URL(req.url),path=url.pathname.replace("/api/v10",""),method=req.method;
    calls.push(method+" "+path);
    if(method==="POST"){
      if(rejectPost){rejectPost=false;throw new DiscordRequestNotIssuedError("budget_exhausted");}
      posts++;const body=await req.json<any>(),id=String(1580000000000000000n+BigInt(posts));
      const m={id,channel_id:thread,author:{id:bot},pinned:false,...body};messages.set(id,m);
      if(lose){lose=false;throw new Error("lost response");}return Response.json(m);
    }
    if(path.endsWith("/messages"))return Response.json([...messages.values()].reverse());
    const id=path.split("/").at(-1)!,m=messages.get(id);
    if(!m)return new Response(null,{status:404});
    if(path.includes("/pins/")){if(!ignorePin)m.pinned=method==="PUT";if(losePin){losePin=false;throw new Error("lost pin response");}return new Response(null,{status:204});}
    if(method==="PATCH"){Object.assign(m,await req.json());return Response.json(m);}
    return Response.json(m);
  }});
  const sync=(s:DecisionSnapshot=snapshot,canPin=true)=>syncDecisionApproval({db,client,snapshot:s,thread,guild,bot,canPin,remaining:()=>20,assertWrite:async()=>{},
    render:(content,locale,revision,icon)=>decisionEmbed(s,{entityType:"decision",entityId:s.id,sourceActivityId:history1,aggregateRevision:1},{content,locale,approvalRevision:revision,footerIconUrl:icon,rejectTruncation:true}),components:[]});
  return {sync,messages,calls,posts:()=>posts,lose:()=>{lose=true;},losePin:()=>{losePin=true;},ignorePin:()=>{ignorePin=true;},rejectPost:()=>{rejectPost=true;}};
}
describe("architectural approval delivery",()=>{
  it.each(legacyApprovals.entries)("recognizes only the evidenced legacy approval for $publicId",async(entry)=>{
    const id="fixture-"+entry.publicId;
    const conclusion=legacyConclusions[entry.publicId as keyof typeof legacyConclusions];
    const pack=lote01.entries.find(e=>e.publicId===entry.publicId);
    expect(pack?.sourceContentSha256).toBe(entry.originalCopySha256);
    expect(pack?.translationContentSha256).toBe(entry.originalTranslationSha256);
    expect(await sha256Json(conclusion)).toBe(entry.conclusionSha256);
    await db.batch([
      db.prepare("INSERT INTO architecture_decisions VALUES(?,'public','discussion','closed',?,'Question','Why?','C')").bind(id,conclusion),
      db.prepare("INSERT INTO decision_identity_associations VALUES(?,?)").bind(id,entry.publicId),
      db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision',?,?,'question_updated',?,'public')")
        .bind(entry.historyId,id,entry.revision,JSON.stringify({state:"closed",conclusion}))
    ]);
    try {
      expect(await currentDecisionApproval(db,id,conclusion)).toEqual({id:entry.historyId,revision:entry.revision,conclusion});
      expect(await currentDecisionApproval(db,id,conclusion+" Changed")).toBeNull();
      await db.prepare("UPDATE architecture_history SET actor_id=NULL WHERE id=?").bind(entry.historyId).run();
      expect(await currentDecisionApproval(db,id,conclusion)).toBeNull();
      await db.prepare("UPDATE architecture_history SET actor_id='fixture' WHERE id=?").bind(entry.historyId).run();
      // Editorial changes do not create a new architectural approval identity.
      await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision',?,3,'publication_copy_approved',?,'public')")
        .bind(id+"-edit",id,JSON.stringify({state:null})).run();
      expect((await currentDecisionApproval(db,id,conclusion))?.id).toBe(entry.historyId);
      await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision',?,3,'question_updated',?,'public')")
        .bind(id+"-closed-edit",id,JSON.stringify({state:"closed",conclusion})).run();
      expect((await currentDecisionApproval(db,id,conclusion))?.id).toBe(entry.historyId);
      await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision',?,4,'question_updated',?,'public')")
        .bind(id+"-reopen",id,JSON.stringify({state:"open",conclusion})).run();
      expect(await currentDecisionApproval(db,id,conclusion)).toBeNull();
      await db.prepare("UPDATE architecture_history SET snapshot_json=? WHERE id=?")
        .bind(JSON.stringify({state:"closed",conclusion:"Another direction"}),id+"-reopen").run();
      expect(await currentDecisionApproval(db,id,conclusion)).toBeNull();
    } finally {
      await db.batch([
        db.prepare("DELETE FROM architecture_history WHERE entity_id=?").bind(id),
        db.prepare("DELETE FROM decision_identity_associations WHERE decision_id=?").bind(id),
        db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)
      ]);
    }
  });
  it("rejects a closed creation without evidence of approval",async()=>{
    const legacyId="10000000-0000-4000-8000-000000000004",laterId="10000000-0000-4000-8000-000000000005";
    await db.batch([
      db.prepare("INSERT INTO architecture_decisions VALUES('D03','public','discussion','closed','Approved direction','Question','Why?','C')"),
      db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D03',1,'question_recorded',?,'public')").bind(legacyId,JSON.stringify({state:"closed"}))
    ]);
    expect(await currentDecisionApproval(db,"D03","Approved direction")).toBeNull();
    await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D03',2,'question_updated',?,'public')").bind(laterId,JSON.stringify({state:"closed",conclusion:"Changed direction"})).run();
    expect(await currentDecisionApproval(db,"D03","Changed direction")).toBeNull();
    await db.batch([db.prepare("DELETE FROM architecture_history WHERE entity_id='D03'"),db.prepare("DELETE FROM architecture_decisions WHERE id='D03'")]);
  });
  it("recognizes an authorized closed creation only after its approval was staged",async()=>{
    const id="fixture-closed-creation",history="10000000-0000-4000-8000-000000000008";
    const copy=await db.prepare("SELECT * FROM discord_architecture_publication_copies WHERE decision_id='D02'").first<any>();
    const pt=await db.prepare("SELECT * FROM discord_architecture_publication_translations WHERE decision_id='D02'").first<any>();
    await db.batch([
      db.prepare("INSERT INTO architecture_decisions VALUES(?,'public','discussion','closed','Use typed tasks','Question','Why?','C')").bind(id),
      db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision',?,1,'question_recorded',?,'public')")
        .bind(history,id,JSON.stringify({state:"closed",conclusion:"Use typed tasks"})),
      db.prepare("INSERT INTO discord_architecture_publication_copies VALUES(?,?,?,'approved',1,?)")
        .bind(id,copy.content_json,copy.content_sha256,sourceHash),
      db.prepare("INSERT INTO discord_architecture_publication_translations VALUES(?,'pt-BR',?,?,1,?,?,?)")
        .bind(id,pt.content_json,pt.content_sha256,copy.content_sha256,pt.assessment_json,pt.assessment_sha256)
    ]);
    try {
      expect(await currentDecisionApproval(db,id,"Use typed tasks")).toBeNull();
      await stageDecisionApproval(db,{id,historyId:history,revision:1,sourceSha:sourceHash,
        copySha:copy.content_sha256,translationSha:pt.content_sha256,copyJson:copy.content_json,translationJson:pt.content_json}).run();
      expect(await currentDecisionApproval(db,id,"Use typed tasks")).toEqual({id:history,revision:1,conclusion:"Use typed tasks"});
    } finally {
      await db.batch([
        db.prepare("DELETE FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(history),
        db.prepare("DELETE FROM discord_architecture_publication_translations WHERE decision_id=?").bind(id),
        db.prepare("DELETE FROM discord_architecture_publication_copies WHERE decision_id=?").bind(id),
        db.prepare("DELETE FROM architecture_history WHERE id=?").bind(history),
        db.prepare("DELETE FROM architecture_decisions WHERE id=?").bind(id)
      ]);
    }
  });
  it("retries a POST rejected before transport without treating it as an uncertain send",async()=>{
    const f=fixture();f.rejectPost();await expect(f.sync()).rejects.toThrow("budget_exhausted");
    expect(f.posts()).toBe(0);
    expect(await db.prepare("SELECT delivery_state FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(history1).first()).toEqual({delivery_state:"ready"});
    expect((await f.sync()).url).toContain(thread);expect(f.posts()).toBe(1);
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
  });
  it("renders a historical approval independently of the reopened question's alternatives",()=>{
    const alternatives=Array.from({length:9},(_,i)=>({id:String(i),title:`Option ${i}`}));
    expect(()=>decisionEmbed({...snapshot,questionState:"open"},{entityType:"decision",entityId:"D02",sourceActivityId:history1,aggregateRevision:1},
      {content:{title:"Question",problem:"Why?",discussion:"Context",conclusion:"Approved",alternatives},approvalRevision:2,rejectTruncation:true})).not.toThrow();
  });
  it("reconciles a lost pin response when the question was reopened",async()=>{
    const f=fixture();f.losePin();await expect(f.sync()).rejects.toThrow();
    const m=[...f.messages.values()][0];expect(m.pinned).toBe(true);
    expect((await f.sync({...snapshot,questionState:"open"})).url).toBeNull();expect(m.pinned).toBe(false);expect(f.posts()).toBe(1);
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
  });
  it("does not publish a current decision without pin permission",async()=>{
    const f=fixture();await expect(f.sync(snapshot,false)).rejects.toThrow("permissions");expect(f.posts()).toBe(0);
  });
  it("does not treat a successful pin request as a verified pin",async()=>{
    const f=fixture();f.ignorePin();await expect(f.sync()).rejects.toThrow("pin_verification_pending");
    expect(await db.prepare("SELECT managed_pin,pin_pending,archive_completed FROM discord_decision_approval_messages WHERE approval_history_id=?")
      .bind(history1).first()).toEqual({managed_pin:0,pin_pending:1,archive_completed:0});
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
  });
  it("accepts an exact legacy source digest but rejects a changed source",async()=>{
    const legacy=await sha256Json({id:"D02",title:"Question",problem:"Why?",decisionClass:"C",conclusion:"Use typed tasks",alternatives:[],revision:2});
    await db.prepare("UPDATE discord_architecture_publication_copies SET source_sha256=?").bind(legacy).run();
    expect((await approvedDecisionCopies(db,snapshot))?.sourceSha).toBe(legacy);
    await db.prepare("UPDATE architecture_decisions SET title='Changed' WHERE id='D02'").run();
    expect(await approvedDecisionCopies(db,snapshot)).toBeNull();
    await db.batch([db.prepare("UPDATE architecture_decisions SET title='Question' WHERE id='D02'"),db.prepare("UPDATE discord_architecture_publication_copies SET source_sha256=?").bind(sourceHash)]);
  });
  it("delivers a staged approval as history when reopened before delivery",async()=>{
    const copy=await db.prepare("SELECT content_json AS json,content_sha256 AS sha FROM discord_architecture_publication_copies WHERE decision_id='D02'").first<{json:string;sha:string}>();
    const pt=await db.prepare("SELECT content_json AS json,content_sha256 AS sha FROM discord_architecture_publication_translations WHERE decision_id='D02'").first<{json:string;sha:string}>();
    const stage=()=>stageDecisionApproval(db,{id:"D02",historyId:history1,revision:2,sourceSha:sourceHash,copySha:copy!.sha,translationSha:pt!.sha,copyJson:copy!.json,translationJson:pt!.json}).run();
    expect((await stage()).meta.changes).toBe(1);expect((await stage()).meta.changes).toBe(1);
    const reopenId="10000000-0000-4000-8000-000000000003";
    await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D02',3,'question_updated',?,'public')").bind(reopenId,JSON.stringify({state:"open",conclusion:""})).run();
    const f=fixture();await expect(f.sync({...snapshot,questionState:"open"})).rejects.toThrow("budget_exhausted");
    expect(f.posts()).toBe(1);expect([...f.messages.values()][0].pinned).toBe(false);
    expect((await f.sync({...snapshot,questionState:"open"})).url).toBeNull();expect(f.posts()).toBe(1);
    await db.batch([db.prepare("DELETE FROM discord_decision_approval_messages"),db.prepare("DELETE FROM architecture_history WHERE id=?").bind(reopenId)]);
  });
  it("publishes once, pins, retains history on reopen and publishes a new approval",async()=>{
    const f=fixture(),first=await f.sync();expect(first.archive).toBe(true);expect(f.posts()).toBe(1);
    const message=[...f.messages.values()][0];expect(message.pinned).toBe(true);
    await db.prepare("UPDATE discord_decision_approval_messages SET archive_completed=1 WHERE approval_history_id=?").bind(history1).run();
    expect((await f.sync()).archive).toBe(false);expect(f.posts()).toBe(1);
    const icon=message.embeds[0].footer.icon_url;
    expect((await readApprovalTranslation(db,{guild,forum,thread,message:message.id,icon}))?.content.conclusion).toBe("Usar tarefas tipadas");
    expect(await readApprovalTranslation(db,{guild,forum,thread,message:message.id,icon:"bad"})).toBeNull();
    await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D02',3,'question_updated',?,'public')").bind("10000000-0000-4000-8000-000000000003",JSON.stringify({state:"open",conclusion:""})).run();
    const reopened=await f.sync({...snapshot,questionState:"open"});expect(reopened.url).toBeNull();expect(message.pinned).toBe(false);
    await db.prepare("INSERT INTO architecture_history(id,entity_type,entity_id,revision,operation,snapshot_json,visibility) VALUES(?,'decision','D02',4,'question_updated',?,'public')").bind(history2,JSON.stringify({state:"closed",conclusion:"Use typed tasks"})).run();
    expect((await f.sync()).approvalId).toBe(history2);expect(f.posts()).toBe(2);
    expect(message.pinned).toBe(false);expect([...f.messages.values()][1].pinned).toBe(true);
    expect((await readApprovalTranslation(db,{guild,forum,thread,message:message.id,icon}))?.revision).toBe(2);
  });
  it("recovers a lost POST response without creating a duplicate",async()=>{
    // Use a separate approval identity for this isolated delivery.
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
    const f=fixture();f.lose();await expect(f.sync()).rejects.toThrow();
    expect(f.posts()).toBe(1);expect((await f.sync()).url).toContain(thread);expect(f.posts()).toBe(1);
  });
  it("edits the same approval for an editorial correction and preserves unrelated pins",async()=>{
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
    const f=fixture(),first=await f.sync(),m=[...f.messages.values()][0];
    const en={title:"Question revised",question:"Why?",discussion:"Technical context",conclusion:"Use typed tasks",alternatives:[]};
    const pt={title:"Questão revisada",question:"Por quê?",discussion:"Contexto técnico",conclusion:"Usar tarefas tipadas",alternatives:[]};
    const enSha=await sha256Json(en),ptSha=await sha256Json(pt);
    const assessment={kind:"automated_semantic",result:"equivalent",agent:"fixture",policyVersion:"1",evidence:"Synthetic test",englishContentSha256:enSha,translationContentSha256:ptSha};
    await db.batch([
      db.prepare("UPDATE discord_architecture_publication_copies SET content_json=?,content_sha256=?").bind(JSON.stringify(en),enSha),
      db.prepare("UPDATE discord_architecture_publication_translations SET content_json=?,content_sha256=?,source_content_sha256=?,assessment_json=?,assessment_sha256=?").bind(JSON.stringify(pt),ptSha,enSha,JSON.stringify(assessment),await sha256Json(assessment))
    ]);
    const result=await f.sync();expect(result.url).toBe(first.url);expect(f.posts()).toBe(1);
    expect(m.embeds[0].title).toContain("Question revised");expect(m.pinned).toBe(true);
    expect(f.calls.filter(c=>c.startsWith("DELETE"))).toHaveLength(0);
  });
  it("rejects unproven conclusions and stale translations without sending",async()=>{
    expect(await currentDecisionApproval(db,"D02","Unrecorded conclusion")).toBeNull();
    await db.prepare("DELETE FROM discord_decision_approval_messages").run();
    await db.prepare("UPDATE discord_architecture_publication_translations SET source_content_sha256=?").bind("b".repeat(64)).run();
    const f=fixture();await expect(f.sync()).rejects.toThrow("architecture_translation_not_reviewed");expect(f.posts()).toBe(0);
  });
});
