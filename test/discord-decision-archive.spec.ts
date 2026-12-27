import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DiscordClient } from "../integrations/discord/client.js";
import { archiveDecisionTopic, decisionArchiveRecovery } from "../src/discord-decision-archive.js";
import { reconcileDecisionArchiveChecks } from "../src/discord-events.js";
import lifecycle from "../migrations/0054_discord_decision_topic_lifecycle.sql?raw";
import approvals from "../migrations/0064_discord_decision_approval_messages.sql?raw";
import verification from "../migrations/0065_discord_decision_archive_verification.sql?raw";

const db=(env as {rustkore_db:D1Database}).rustkore_db;
const guild="1578496950393639105",forum="1578604680479641600",thread="1581095416357855264",bot="1578814293993066649";
const destination={guild,forum,thread,bot};
const before="2026-12-20T00:00:00.000Z", after="2026-12-20T00:01:00.000Z";
const message="1585696104471859211",approval="history-closed";
const active=()=>({id:thread,guild_id:guild,parent_id:forum,owner_id:bot,type:11,last_message_id:message,
  thread_metadata:{archived:false,locked:false,archive_timestamp:before}});
const sql=(s:string)=>s.split(";").map(x=>x.replace(/^\s*--[^\n]*\n/gm,"").trim()).filter(Boolean);
beforeAll(async()=>{
  await db.batch([
    "CREATE TABLE architecture_decisions(id TEXT PRIMARY KEY,visibility TEXT,status TEXT,question_state TEXT,conclusion TEXT,revision INTEGER)",
    "CREATE TABLE architecture_history(id TEXT PRIMARY KEY,entity_type TEXT,entity_id TEXT,revision INTEGER,operation TEXT,snapshot_json TEXT,visibility TEXT,actor_id TEXT)",
    "CREATE TABLE decision_identity_associations(decision_id TEXT,canonical_id TEXT)",
    "CREATE TABLE discord_entity_links(entity_type TEXT,entity_id TEXT,destination_key TEXT,guild_id TEXT,channel_id TEXT,thread_id TEXT,archive_state TEXT,updated_at INTEGER)",
    "CREATE TABLE discord_event_outbox(id TEXT PRIMARY KEY,entity_type TEXT,entity_id TEXT,destination_key TEXT,aggregate_revision INTEGER,status TEXT,attempts INTEGER,next_attempt_at INTEGER,published_at INTEGER,notification_required INTEGER,snapshot_completed INTEGER,notification_completed INTEGER,notification_reconcile_required INTEGER,reconcile_required INTEGER,last_error_code TEXT,updated_at INTEGER)",
    ...sql(lifecycle),...sql(approvals),...sql(verification)
  ].map(s=>db.prepare(s)));
});
beforeEach(async()=>{
  await db.batch(["discord_decision_approval_messages","discord_decision_topic_lifecycle","discord_entity_links","discord_event_outbox","architecture_history","architecture_decisions"].map(t=>db.prepare("DELETE FROM "+t)));
  await db.batch([
    db.prepare("INSERT INTO architecture_decisions VALUES('D04','public','discussion','closed','Direction',2)"),
    db.prepare("INSERT INTO architecture_history VALUES('history-open','decision','D04',1,'question_recorded',?,'public','fixture')").bind(JSON.stringify({state:"open"})),
    db.prepare("INSERT INTO architecture_history VALUES(?,'decision','D04',2,'question_updated',?,'public','fixture')").bind(approval,JSON.stringify({state:"closed",conclusion:"Direction"})),
    db.prepare("INSERT INTO discord_entity_links VALUES('decision','D04','discussions',?,?,?,'closed_by_bot',0)").bind(guild,forum,thread),
    db.prepare("INSERT INTO discord_decision_approval_messages(approval_history_id,decision_id,approval_revision,thread_id,message_id,delivery_state,copy_sha256,translation_sha256,copy_json,translation_json,archive_completed) VALUES(?,'D04',2,?,?,'sent',?,?,'{}','{}',0)").bind(approval,thread,message,"a".repeat(64),"b".repeat(64)),
    db.prepare("INSERT INTO discord_event_outbox(id,entity_type,entity_id,destination_key,aggregate_revision,status) VALUES('event','decision','D04','discussions',2,'published')")
  ]);
});
function fixture() {
  let live=active(),patches=0,ghost=false,lose=false,activity:unknown[]=[];
  const client=new DiscordClient({token:"fixture",maxRetries:0,fetcher:async(input,init)=>{
    const req=input instanceof Request?input:new Request(input,init);
    if(req.url.includes("/messages?"))return Response.json(activity);
    if(req.method==="PATCH") {
      patches++;
      const archived={...live,thread_metadata:{archived:true,locked:false,archive_timestamp:after}};
      if(!ghost)live=archived as typeof live;
      if(lose){lose=false;throw new Error("connection lost");}
      return Response.json(archived);
    }
    if(req.url.endsWith("/users/@me"))return Response.json({id:bot});
    return Response.json(live);
  }});
  const run=()=>archiveDecisionTopic({db,client,destination,decisionId:"D04",approvalId:approval,assertCurrent:async()=>{}});
  return {client,run,patches:()=>patches,set:(t:ReturnType<typeof active>)=>{live=t;},activity:(m:unknown[])=>{activity=m;},ghost:()=>{ghost=true;},resume:()=>{ghost=false;},lose:()=>{lose=true;}};
}
describe("decision archive verification",()=>{
  it("requires a subsequent effective state and retries the same operation",async()=>{
    const f=fixture();f.ghost();
    await expect(f.run()).rejects.toThrow("archive_verification_pending");
    expect(await db.prepare("SELECT archive_completed FROM discord_decision_approval_messages").first()).toEqual({archive_completed:0});
    expect(await db.prepare("SELECT pending_action FROM discord_decision_topic_lifecycle").first()).toEqual({pending_action:"archive"});
    f.set({...active(),thread_metadata:{archived:true,locked:false,archive_timestamp:after}});
    await f.run();
    expect(f.patches()).toBe(1);
    expect(await db.prepare("SELECT archive_completed FROM discord_decision_approval_messages").first()).toEqual({archive_completed:1});
  });
  it("recovers a lost PATCH response without another PATCH",async()=>{
    const f=fixture();f.lose();await expect(f.run()).rejects.toThrow();
    await f.run();expect(f.patches()).toBe(1);
    expect(await db.prepare("SELECT pending_action FROM discord_decision_topic_lifecycle").first()).toEqual({pending_action:null});
    expect(await db.prepare("SELECT archive_state FROM discord_entity_links").first()).toEqual({archive_state:null});
  });
  it("restores after verified bot approval activity but preserves intervening community messages",async()=>{
    const f=fixture(),newId="1585696104471859220",otherId="1585696104471859219";
    const botMessage={id:newId,channel_id:thread,author:{id:bot},type:0};
    f.set({...active(),last_message_id:newId});
    const restore=()=>archiveDecisionTopic({db,client:f.client,destination,decisionId:"D04",approvalId:approval,
      assertCurrent:async()=>{},restoreLastMessageId:message,approvalMessageId:newId});
    f.activity([{id:otherId,channel_id:thread,author:{id:"1578496955555555555"},type:0},botMessage]);
    await expect(restore()).rejects.toThrow("archive_intervention");expect(f.patches()).toBe(0);
    f.activity([botMessage]);await restore();expect(f.patches()).toBe(1);
  });
  it("retries a contradictory response once the effective channel can be archived",async()=>{
    const f=fixture();f.ghost();await expect(f.run()).rejects.toThrow("archive_verification_pending");
    f.resume();await f.run();expect(f.patches()).toBe(2);
    expect(await db.prepare("SELECT archive_completed FROM discord_decision_approval_messages").first()).toEqual({archive_completed:1});
  });
  it("holds after new discussion or a changed archive timestamp",async()=>{
    const f=fixture();f.ghost();await expect(f.run()).rejects.toThrow();
    f.set({...active(),last_message_id:"1585696104471859212"});
    await expect(f.run()).rejects.toThrow("archive_intervention");
    f.set({...active(),thread_metadata:{archived:false,locked:false,archive_timestamp:"2026-12-20T00:02:00.000Z"}});
    await expect(f.run()).rejects.toThrow("archive_intervention");expect(f.patches()).toBe(1);
  });
  it("never claims a locked or unrelated topic",async()=>{
    const f=fixture();f.set({...active(),thread_metadata:{archived:false,locked:true,archive_timestamp:before}});
    await expect(f.run()).rejects.toThrow("destination_mismatch");expect(f.patches()).toBe(0);
  });
  it("holds a legacy pending action without an approval checkpoint",async()=>{
    await db.prepare("INSERT INTO discord_decision_topic_lifecycle(decision_id,pending_action) VALUES('D04','archive')").run();
    const f=fixture();await expect(f.run()).rejects.toThrow("archive_intervention");expect(f.patches()).toBe(0);
  });
  it("requires an exact checkpoint for recovery",()=>{
    expect(decisionArchiveRecovery(active(),{archiveApprovalId:approval,attemptTimestamp:before,lastMessageId:message},approval)).toBe("retry");
    expect(decisionArchiveRecovery(active(),{archiveApprovalId:approval,attemptTimestamp:before,lastMessageId:null},approval)).toBe("hold");
  });
  it.each(["changed timestamp","new message","legacy missing baseline"] as const)("preserves %s during scheduled checks",async(kind)=>{
    await db.batch([
      db.prepare("UPDATE discord_decision_approval_messages SET archive_completed=1"),
      db.prepare("INSERT INTO discord_decision_topic_lifecycle(decision_id,archive_timestamp,verified_last_message_id) VALUES('D04',?,?)")
        .bind(before,kind==="legacy missing baseline"?null:message)
    ]);
    const f=fixture();
    if(kind==="changed timestamp")f.set({...active(),thread_metadata:{archived:false,locked:false,archive_timestamp:after}});
    if(kind==="new message")f.set({...active(),last_message_id:"1585696104471859212"});
    const api={fetch:(request:Request)=> {
      if(request.url.endsWith("/users/@me"))return Promise.resolve(Response.json({id:bot}));
      return Promise.resolve(Response.json(kind==="changed timestamp"?{...active(),thread_metadata:{archived:false,locked:false,archive_timestamp:after}}:
        kind==="new message"?{...active(),last_message_id:"1585696104471859212"}:active()));
    }};
    await reconcileDecisionArchiveChecks(db,{DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"fixture",DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api});
    expect(await db.prepare("SELECT status FROM discord_event_outbox").first()).toEqual({status:"published"});
    expect(await db.prepare("SELECT archive_observation FROM discord_decision_topic_lifecycle").first()).toEqual({archive_observation:"external_or_unknown"});
    expect(f.patches()).toBe(0);
  });
  it("queues one existing event for a contradictory state with matching verified evidence",async()=>{
    await db.batch([
      db.prepare("UPDATE discord_decision_approval_messages SET archive_completed=1"),
      db.prepare("INSERT INTO discord_decision_topic_lifecycle(decision_id,archive_timestamp,verified_last_message_id) VALUES('D04',?,?)").bind(before,message)
    ]);
    const api={fetch:async(request:Request)=>Response.json(request.url.endsWith("/users/@me")?{id:bot}:active())};
    const config={DISCORD_EVENT_DELIVERY_ENABLED:"true",DISCORD_BOT_TOKEN:"fixture",DISCORD_DECISIONS_FORUM_CHANNEL_ID:forum,discord_api:api};
    await reconcileDecisionArchiveChecks(db,config);await reconcileDecisionArchiveChecks(db,config);
    expect(await db.prepare("SELECT status,aggregate_revision FROM discord_event_outbox").first()).toEqual({status:"pending",aggregate_revision:3});
    expect(await db.prepare("SELECT pending_action,archive_approval_id FROM discord_decision_topic_lifecycle").first()).toEqual({pending_action:"archive",archive_approval_id:approval});
  });
});
