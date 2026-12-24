import { DiscordApiError, type DiscordClient } from "../integrations/discord/client.js";
import { correlationIconUrl, readEmbedCorrelation } from "../integrations/discord/correlation.js";
import { sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import legacyApprovals from "../integrations/discord/architecture-lote01-legacy-approvals.json";
import { verifyCurrentPortuguesePublication } from "./discord-publication-translation.js";
import type { DecisionEmbedContent, DecisionSnapshot } from "./discord-events.js";

type Approval = { id:string; revision:number; conclusion:string };
type Delivery = { approval_history_id:string; approval_revision:number; thread_id:string|null; message_id:string|null; delivery_state:"ready"|"sending"|"sent"; copy_sha256:string; translation_sha256:string; copy_json:string; translation_json:string; archive_completed:number; managed_pin:number; pin_pending:number };
type Message = { id?:string; channel_id?:string; author?:{id?:string}; pinned?:boolean; embeds?:Array<{footer?:{icon_url?:string}}> };
const snowflake = (v:unknown):v is string => typeof v==="string" && /^\d{17,20}$/.test(v);
function fail(reason:string):never { throw new Error(reason); }

// These six reviewed Lote 01 records have no preceding open snapshot. Their
// question_updated snapshots contain the approved direction but no preceding
// open snapshot. The allowlist binds the official history identity and exact
// conclusion to the versioned approval evidence. It is not a general rule for
// closed questions or for editorial approvals.
async function legacyDecisionApproval(db:D1Database,id:string,conclusion:string):Promise<Approval|null> {
  const evidence=await db.prepare(`SELECT h.id,h.revision,a.canonical_id AS publicId
    FROM architecture_history h JOIN architecture_decisions d ON d.id=h.entity_id
    JOIN decision_identity_associations a ON a.decision_id=d.id
    WHERE d.id=? AND d.visibility='public' AND d.question_state='closed' AND d.conclusion=?
      AND h.entity_type='decision' AND h.visibility='public' AND h.operation='question_updated'
      AND h.id IN (SELECT value FROM json_each(?))
      AND h.actor_id IS NOT NULL AND json_extract(h.snapshot_json,'$.state')='closed'
      AND json_extract(h.snapshot_json,'$.conclusion')=d.conclusion
      AND NOT EXISTS (SELECT 1 FROM architecture_history n WHERE n.entity_type='decision'
        AND n.entity_id=d.id AND n.visibility='public' AND n.operation IN ('question_recorded','question_updated')
        AND (n.revision>h.revision OR (n.revision=h.revision AND n.rowid>h.rowid))
        AND (json_extract(n.snapshot_json,'$.state')='open' OR
          (json_extract(n.snapshot_json,'$.state')='closed' AND json_extract(n.snapshot_json,'$.conclusion') IS NOT d.conclusion)))
    ORDER BY h.revision DESC,h.rowid DESC LIMIT 1`).bind(id,conclusion,JSON.stringify(legacyApprovals.entries.map(e=>e.historyId)))
    .first<{id:string;revision:number;publicId:string}>();
  if(!evidence)return null;
  const reviewed=legacyApprovals.entries.find(entry=>entry.publicId===evidence.publicId &&
    entry.historyId===evidence.id && entry.revision===evidence.revision);
  if(!reviewed||await sha256Json(conclusion)!==reviewed.conclusionSha256)return null;
  return {id:evidence.id,revision:evidence.revision,conclusion};
}

// The authorized creation endpoint can create a closed question and stage its
// approval in the same transaction. Require that durable staging record rather
// than treating an arbitrary closed creation as an approval.
async function stagedCreationApproval(db:D1Database,id:string,conclusion:string):Promise<Approval|null> {
  const row=await db.prepare(`SELECT h.id,h.revision FROM architecture_history h
    JOIN architecture_decisions d ON d.id=h.entity_id
    JOIN discord_decision_approval_messages m ON m.approval_history_id=h.id
      AND m.decision_id=d.id AND m.approval_revision=h.revision
    WHERE d.id=? AND d.visibility='public' AND d.question_state='closed' AND d.conclusion=?
      AND h.entity_type='decision' AND h.visibility='public' AND h.operation='question_recorded'
      AND h.revision=1 AND h.actor_id IS NOT NULL AND json_extract(h.snapshot_json,'$.state')='closed'
      AND json_extract(h.snapshot_json,'$.conclusion')=d.conclusion
      AND NOT EXISTS (SELECT 1 FROM architecture_history n WHERE n.entity_type='decision'
        AND n.entity_id=d.id AND n.visibility='public' AND n.operation IN ('question_recorded','question_updated')
        AND (n.revision>h.revision OR (n.revision=h.revision AND n.rowid>h.rowid))
        AND (json_extract(n.snapshot_json,'$.state')='open' OR
          (json_extract(n.snapshot_json,'$.state')='closed' AND json_extract(n.snapshot_json,'$.conclusion') IS NOT d.conclusion)))
    LIMIT 1`).bind(id,conclusion).first<{id:string;revision:number}>();
  return row?{...row,conclusion}:null;
}

// Subsequent edits while closed do not create a new approval.
export async function currentDecisionApproval(db:D1Database,id:string,conclusion:string|null):Promise<Approval|null> {
  if (!conclusion?.trim()) return null;
  const row=await db.prepare(`WITH states AS (
    SELECT id,revision,operation,json_extract(snapshot_json,'$.state') AS state,
      json_extract(snapshot_json,'$.conclusion') AS conclusion,
      LAG(json_extract(snapshot_json,'$.state')) OVER (ORDER BY revision,rowid) AS previous
    FROM architecture_history WHERE entity_type='decision' AND entity_id=? AND visibility='public'
      AND operation IN ('question_recorded','question_updated')
      AND json_extract(snapshot_json,'$.state') IN ('open','closed')
  ) SELECT id,revision,conclusion,operation,
      (SELECT COUNT(*) FROM states newer WHERE newer.revision>states.revision) AS laterStates FROM states
    WHERE state='closed' AND (SELECT state FROM states ORDER BY revision DESC LIMIT 1)='closed'
      AND previous='open'
    ORDER BY revision DESC LIMIT 1`).bind(id).first<{id:string;revision:number;conclusion:string|null;operation:string;laterStates:number}>();
  if(!row)return (await stagedCreationApproval(db,id,conclusion))??legacyDecisionApproval(db,id,conclusion);
  return row.conclusion===conclusion?{id:row.id,revision:row.revision,conclusion}:null;
}

export async function approvedDecisionCopies(db:D1Database,snapshot:Pick<DecisionSnapshot,"id"|"sourceSha256">) {
  const r=await db.prepare(`SELECT c.content_json AS copyJson,c.content_sha256 AS copySha256,c.approval_state AS copyApprovalState,
    c.source_revision AS copySourceRevision,c.source_sha256 AS copySourceSha256,
    t.locale AS translationLocale,t.content_json AS translationJson,t.content_sha256 AS translationSha256,
    t.source_revision AS translationSourceRevision,t.source_content_sha256 AS translationSourceContentSha256,
    t.assessment_json AS assessmentJson,t.assessment_sha256 AS assessmentSha256
    FROM discord_architecture_publication_copies c LEFT JOIN discord_architecture_publication_translations t
      ON t.decision_id=c.decision_id AND t.locale='pt-BR' WHERE c.decision_id=?`).bind(snapshot.id).first<any>();
  if (!r) return null;
  let currentSourceSha256=snapshot.sourceSha256;
  // Older approved copies included the source revision in their digest. Accept
  // only the same full source at that recorded revision, as the publisher does.
  if(r.copySourceSha256!==currentSourceSha256) {
    const d=await db.prepare("SELECT id,title,problem,decision_class AS decisionClass,conclusion FROM architecture_decisions WHERE id=? AND visibility='public'").bind(snapshot.id).first<any>();
    if(!d)return null;
    const alternatives=await db.prepare("SELECT id,title FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id LIMIT 20").bind(snapshot.id).all<{id:string;title:string}>();
    const legacy=await sha256Json({...d,conclusion:d.conclusion??null,alternatives:alternatives.results,revision:Number(r.copySourceRevision)});
    if(legacy!==r.copySourceSha256)return null;
    currentSourceSha256=legacy;
  }
  const pt=await verifyCurrentPortuguesePublication({...r,currentSourceSha256});
  if (!pt) return null;
  const en=JSON.parse(r.copyJson);
  if (!en.conclusion?.trim() || !pt.conclusion?.trim()) return null;
  const asContent=(v:any):DecisionEmbedContent=>({title:v.title,problem:v.question,discussion:v.discussion,conclusion:v.conclusion||null,alternatives:v.alternatives});
  return {en:asContent(en),pt,sourceSha:currentSourceSha256,copySha:r.copySha256,translationSha:r.translationSha256,copyJson:r.copyJson,translationJson:r.translationJson};
}

// Freeze the approved bilingual copy alongside its official closure. Later edits
// cannot replace a historical approval that has not yet reached Discord.
export function stageDecisionApproval(db:D1Database,input:{id:string;historyId:string;revision:number;sourceSha:string;copySha:string;translationSha:string;copyJson:string;translationJson:string}) {
  return db.prepare(`INSERT INTO discord_decision_approval_messages
    (approval_history_id,decision_id,approval_revision,thread_id,delivery_state,copy_sha256,translation_sha256,copy_json,translation_json)
    SELECT h.id,d.id,h.revision,(SELECT thread_id FROM discord_entity_links WHERE entity_type='decision' AND entity_id=d.id AND destination_key='discussions'),
      'ready',?,?,?,?
    FROM architecture_history h JOIN architecture_decisions d ON d.id=h.entity_id
    JOIN discord_architecture_publication_copies c ON c.decision_id=d.id
    JOIN discord_architecture_publication_translations t ON t.decision_id=d.id AND t.locale='pt-BR'
    WHERE h.id=? AND d.id=? AND d.visibility='public' AND d.question_state='closed' AND h.visibility='public'
      AND h.entity_type='decision' AND h.operation IN ('question_recorded','question_updated')
      AND json_extract(h.snapshot_json,'$.state')='closed' AND (
        json_extract(h.snapshot_json,'$.conclusion')=d.conclusion OR
        (h.operation='question_recorded' AND json_type(h.snapshot_json,'$.conclusion') IS NULL AND d.conclusion IS NOT NULL
          AND NOT EXISTS(SELECT 1 FROM architecture_history newer WHERE newer.entity_type='decision' AND newer.entity_id=d.id
            AND newer.visibility='public' AND newer.operation IN ('question_recorded','question_updated') AND newer.revision>h.revision)))
      AND c.approval_state='approved' AND c.source_sha256=? AND c.content_sha256=?
      AND t.source_content_sha256=c.content_sha256 AND t.content_sha256=?
    ON CONFLICT(approval_history_id) DO UPDATE SET copy_sha256=excluded.copy_sha256,translation_sha256=excluded.translation_sha256,
      copy_json=excluded.copy_json,translation_json=excluded.translation_json,updated_at=unixepoch()
      WHERE discord_decision_approval_messages.delivery_state='ready'`)
    .bind(input.copySha,input.translationSha,input.copyJson,input.translationJson,input.historyId,input.id,input.sourceSha,input.copySha,input.translationSha);
}

function storedContent(raw:string):DecisionEmbedContent {
  const v=JSON.parse(raw);
  return {title:v.title,problem:v.question,discussion:v.discussion,conclusion:v.conclusion||null,alternatives:v.alternatives};
}

export async function assertDecisionCopiesCurrent(db:D1Database,id:string,source:string,copy:string,translation:string) {
  const current=await db.prepare(`SELECT 1 FROM discord_architecture_publication_copies c
    JOIN discord_architecture_publication_translations t ON t.decision_id=c.decision_id AND t.locale='pt-BR'
    WHERE c.decision_id=? AND c.approval_state='approved' AND c.source_sha256=? AND c.content_sha256=?
      AND t.content_sha256=? AND t.source_content_sha256=c.content_sha256`).bind(id,source,copy,translation).first();
  if(!current)fail('destination_mismatch');
}

function marker(id:string,a:Approval) {
  return correlationIconUrl({kind:"event",entityType:"decision",entityId:id,revision:String(a.revision),sourceId:a.id,event:"approved"});
}
export function matchesApprovalMessage(message:Message,id:string,a:Approval,thread:string,bot:string) {
  const c=readEmbedCorrelation(message.embeds);
  return snowflake(message.id)&&message.channel_id===thread&&message.author?.id===bot&&c.state==="valid"&&
    c.value.kind==="event"&&c.value.entityType==="decision"&&c.value.entityId===id&&c.value.sourceId===a.id&&
    c.value.revision===String(a.revision)&&c.value.event==="approved";
}

export function approvalMessageUrl(guild:string,thread:string,message:string) {
  return `https://discord.com/channels/${guild}/${thread}/${message}`;
}

// A send checkpoint is persisted before POST. A lost response is recovered by its
// correlation marker; an inconclusive search never issues a second POST.
async function recoverMessage(client:DiscordClient,thread:string,bot:string,id:string,a:Approval,remaining:()=>number) {
  let before:string|undefined, found:Message|undefined;
  for(let page=0;page<4;page++) {
    if(remaining()<2) fail("approval_delivery_uncertain");
    const q=new URLSearchParams({limit:"100"});if(before)q.set("before",before);
    const messages=await client.get<Message[]>(`/channels/${thread}/messages?${q}`);
    if(!Array.isArray(messages))fail("invalid_response");
    for(const m of messages) {
      const c=readEmbedCorrelation(m.embeds);
      if(c.state==="valid"&&c.value.kind==="event"&&c.value.entityType==="decision"&&c.value.entityId===id&&c.value.sourceId===a.id) {
        if(found||!matchesApprovalMessage(m,id,a,thread,bot))fail("destination_mismatch");
        found=m;
      }
    }
    if(messages.length<100)return found??null;
    if(found)return found;
    const last=messages.at(-1)?.id;if(!snowflake(last)||last===before)fail("destination_mismatch");before=last;
  }
  return found??null;
}

export async function syncDecisionApproval(input:{
  db:D1Database;client:DiscordClient;snapshot:DecisionSnapshot;thread:string;guild:string;bot:string;canPin:boolean;
  remaining:()=>number;assertWrite:()=>Promise<void>;
  render:(content:DecisionEmbedContent,locale:"en"|"pt-BR",revision:number,icon:string)=>unknown;
  components:unknown;
}) {
  const {db,client,snapshot:s,thread,guild,bot,canPin,remaining,assertWrite,render,components}=input;
  if(s.questionState!=="open"&&s.questionState!=="closed")return {url:null,archive:false,approvalId:null,sourceSha:null,copySha:null,translationSha:null};
  const approval=s.questionState==="closed"?await currentDecisionApproval(db,s.id,
    (await db.prepare("SELECT conclusion FROM architecture_decisions WHERE id=? AND visibility='public' AND question_state='closed'").bind(s.id).first<{conclusion:string|null}>())?.conclusion??null):null;
  if(s.questionState==="closed"&&!approval)fail("architecture_approval_unverified");
  const copies=approval?await approvedDecisionCopies(db,s):null;
  if(approval&&!copies)fail("architecture_translation_not_reviewed");
  const assertCurrentCopy=async()=>{
    await assertWrite();
    if(copies)await assertDecisionCopiesCurrent(db,s.id,copies.sourceSha,copies.copySha,copies.translationSha);
  };
  // Deliver already staged approvals in order even if the question was reopened
  // before the outbox ran. They are historical and must never be pinned as current.
  const historical=await db.prepare(`SELECT * FROM discord_decision_approval_messages WHERE decision_id=?
    AND delivery_state IN ('ready','sending') AND (? IS NULL OR approval_history_id<>?) ORDER BY approval_revision LIMIT 1`)
    .bind(s.id,approval?.id??null,approval?.id??null).first<Delivery>();
  if(historical) {
    if(historical.thread_id&&historical.thread_id!==thread)fail("destination_mismatch");
    if(await sha256Json(JSON.parse(historical.copy_json))!==historical.copy_sha256||
      await sha256Json(JSON.parse(historical.translation_json))!==historical.translation_sha256)fail("destination_mismatch");
    const old:Approval={id:historical.approval_history_id,revision:historical.approval_revision,conclusion:""};
    let sent:Message|null=null;
    if(historical.delivery_state==="sending") sent=await recoverMessage(client,thread,bot,s.id,old,remaining);
    else {
      const embed=render(storedContent(historical.copy_json),"en",old.revision,marker(s.id,old));
      if(remaining()<1)fail("budget_exhausted");
      await assertWrite();
      const claim=await db.prepare("UPDATE discord_decision_approval_messages SET delivery_state='sending',thread_id=?,updated_at=unixepoch() WHERE approval_history_id=? AND delivery_state='ready'").bind(thread,old.id).run();
      if(claim.meta.changes!==1)fail("budget_exhausted");
      try {sent=await client.post<Message>(`/channels/${thread}/messages`,{embeds:[embed],components,allowed_mentions:{parse:[]}});}
      catch(error) {
        if((error instanceof DiscordApiError && error.status>=400 && error.status<500) || (error instanceof Error && error.message==="budget_exhausted"))
          await db.prepare("UPDATE discord_decision_approval_messages SET delivery_state='ready' WHERE approval_history_id=? AND delivery_state='sending'").bind(old.id).run();
        throw error;
      }
    }
    if(!sent||!matchesApprovalMessage(sent,s.id,old,thread,bot))fail("approval_delivery_uncertain");
    await db.prepare("UPDATE discord_decision_approval_messages SET message_id=?,thread_id=?,delivery_state='sent',updated_at=unixepoch() WHERE approval_history_id=? AND delivery_state='sending'").bind(sent.id,thread,old.id).run();
    // Yield between historical publications to keep each delivery bounded.
    fail("budget_exhausted");
  }
  const unresolvedPins=await db.prepare(`SELECT * FROM discord_decision_approval_messages WHERE decision_id=? AND pin_pending=1
    AND (? IS NULL OR approval_history_id<>?)`).bind(s.id,approval?.id??null,approval?.id??null).all<Delivery>();
  for(const old of unresolvedPins.results) {
    if(old.thread_id!==thread||!old.message_id)fail("approval_delivery_uncertain");
    const m=await client.get<Message>(`/channels/${thread}/messages/${old.message_id}`);
    if(!matchesApprovalMessage(m,s.id,{id:old.approval_history_id,revision:old.approval_revision,conclusion:""},thread,bot)||typeof m.pinned!=="boolean")fail("approval_delivery_uncertain");
    // The pending checkpoint was written only after observing an unpinned
    // message. Reconcile the remote result before handling a later state.
    await db.prepare("UPDATE discord_decision_approval_messages SET managed_pin=?,pin_pending=0 WHERE approval_history_id=? AND pin_pending=1")
      .bind(m.pinned?1:0,old.approval_history_id).run();
  }
  const managed=await db.prepare("SELECT 1 FROM discord_decision_approval_messages WHERE decision_id=? AND managed_pin=1 LIMIT 1").bind(s.id).first();
  if((approval||managed)&&!canPin)fail("permissions");
  let delivery=approval?await db.prepare("SELECT * FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(approval.id).first<Delivery>():null;
  let created=false;
  if(approval&&copies) {
    if(delivery?.thread_id&&delivery.thread_id!==thread)fail("destination_mismatch");
    const icon=marker(s.id,approval);
    const embed=render(copies.en,"en",approval.revision,icon);
    if(!delivery||delivery.delivery_state==="ready") {
      if(remaining()<1)fail("budget_exhausted");
      await assertCurrentCopy();
      const inserted=delivery
        ?await db.prepare(`UPDATE discord_decision_approval_messages SET delivery_state='sending',thread_id=?,
          copy_sha256=?,translation_sha256=?,copy_json=?,translation_json=?,updated_at=unixepoch()
          WHERE approval_history_id=? AND delivery_state='ready'`).bind(thread,copies.copySha,copies.translationSha,copies.copyJson,copies.translationJson,approval.id).run()
        :await db.prepare(`INSERT OR IGNORE INTO discord_decision_approval_messages
          (approval_history_id,decision_id,approval_revision,thread_id,delivery_state,copy_sha256,translation_sha256,copy_json,translation_json)
          VALUES(?,?,?,?,'sending',?,?,?,?)`).bind(approval.id,s.id,approval.revision,thread,copies.copySha,copies.translationSha,copies.copyJson,copies.translationJson).run();
      if(inserted.meta.changes!==1)fail("budget_exhausted");
      try {
        const sent=await client.post<Message>(`/channels/${thread}/messages`,{embeds:[embed],components,allowed_mentions:{parse:[]}});
        if(!matchesApprovalMessage(sent,s.id,approval,thread,bot))fail("invalid_response");
        const updated=await db.prepare("UPDATE discord_decision_approval_messages SET message_id=?,delivery_state='sent',updated_at=unixepoch() WHERE approval_history_id=? AND delivery_state='sending'").bind(sent.id,approval.id).run();
        if(updated.meta.changes!==1)fail("storage");
        created=true;
      } catch(error) {
        // A definite rejection cannot have created a message; permit a later retry.
        if((error instanceof DiscordApiError && error.status>=400 && error.status<500) || (error instanceof Error && error.message==="budget_exhausted"))
          await db.prepare("UPDATE discord_decision_approval_messages SET delivery_state='ready' WHERE approval_history_id=? AND delivery_state='sending'").bind(approval.id).run();
        throw error;
      }
      delivery=await db.prepare("SELECT * FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(approval.id).first<Delivery>();
    } else if(delivery.delivery_state==="sending") {
      const found=await recoverMessage(client,thread,bot,s.id,approval,remaining);
      if(!found?.id)fail("approval_delivery_uncertain");
      await db.prepare("UPDATE discord_decision_approval_messages SET message_id=?,delivery_state='sent',updated_at=unixepoch() WHERE approval_history_id=? AND delivery_state='sending'").bind(found.id,approval.id).run();
      delivery=await db.prepare("SELECT * FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(approval.id).first<Delivery>();
    }
    if(!delivery?.message_id)fail("approval_delivery_uncertain");
    const message=await client.get<Message>(`/channels/${thread}/messages/${delivery.message_id}`);
    if(!matchesApprovalMessage(message,s.id,approval,thread,bot))fail("destination_mismatch");
    if(delivery.copy_sha256!==copies.copySha||delivery.translation_sha256!==copies.translationSha) {
      await assertCurrentCopy();
      await client.patch(`/channels/${thread}/messages/${delivery.message_id}`,{embeds:[embed],components,allowed_mentions:{parse:[]}});
      await db.prepare(`UPDATE discord_decision_approval_messages SET copy_sha256=?,translation_sha256=?,copy_json=?,translation_json=?,updated_at=unixepoch()
        WHERE approval_history_id=?`).bind(copies.copySha,copies.translationSha,copies.copyJson,copies.translationJson,approval.id).run();
    }
    if(!message.pinned||delivery.pin_pending) {await assertCurrentCopy();
      await db.prepare("UPDATE discord_decision_approval_messages SET pin_pending=1 WHERE approval_history_id=?").bind(approval.id).run();
      await client.put(`/channels/${thread}/messages/pins/${delivery.message_id}`);
      await db.prepare("UPDATE discord_decision_approval_messages SET managed_pin=1,pin_pending=0 WHERE approval_history_id=?").bind(approval.id).run();}
  }
  // Never unpin by searching general pins: only our own persisted, verified messages.
  const previous=await db.prepare(`SELECT * FROM discord_decision_approval_messages WHERE decision_id=? AND delivery_state='sent'
    AND managed_pin=1 AND (? IS NULL OR approval_history_id<>?)`).bind(s.id,approval?.id??null,approval?.id??null).all<Delivery>();
  for(const old of previous.results) {
    if(old.thread_id!==thread||!old.message_id)fail("destination_mismatch");
    const m=await client.get<Message>(`/channels/${thread}/messages/${old.message_id}`);
    if(!matchesApprovalMessage(m,s.id,{id:old.approval_history_id,revision:old.approval_revision,conclusion:""} as Approval,thread,bot))fail("destination_mismatch");
    if(m.pinned){await assertWrite();await client.delete(`/channels/${thread}/messages/pins/${old.message_id}`);}
    await db.prepare("UPDATE discord_decision_approval_messages SET managed_pin=0 WHERE approval_history_id=?").bind(old.approval_history_id).run();
  }
  return {url:approval&&delivery?.message_id?approvalMessageUrl(guild,thread,delivery.message_id):null,
    archive:!!approval&&!!delivery&&!delivery.archive_completed,approvalId:approval?.id??null,created,
    sourceSha:copies?.sourceSha??null,copySha:copies?.copySha??null,translationSha:copies?.translationSha??null};
}

export async function markApprovalArchived(db:D1Database,approvalId:string,timestamp:string) {
  await db.batch([
    db.prepare("UPDATE discord_decision_approval_messages SET archive_completed=1,updated_at=unixepoch() WHERE approval_history_id=? AND delivery_state='sent'").bind(approvalId),
    db.prepare(`INSERT INTO discord_decision_topic_lifecycle(decision_id,archive_timestamp,updated_at)
      SELECT decision_id,?,unixepoch() FROM discord_decision_approval_messages WHERE approval_history_id=?
      ON CONFLICT(decision_id) DO UPDATE SET archive_timestamp=excluded.archive_timestamp,pending_action=NULL,restore_after_refresh=0,restore_last_message_id=NULL,updated_at=unixepoch()`).bind(timestamp,approvalId)
  ]);
}

/** Read only a verified, previously published bilingual approval snapshot. */
export async function readApprovalTranslation(db:Pick<D1Database,"prepare">,input:{guild:string;forum:string;thread:string;message:string;icon?:string}) {
  const r=await db.prepare(`SELECT m.approval_history_id,m.approval_revision,m.copy_json,m.copy_sha256,m.translation_json,m.translation_sha256,
    d.id,COALESCE((SELECT canonical_id FROM decision_identity_associations a WHERE a.decision_id=d.id LIMIT 1),d.id) AS public_id
    FROM discord_decision_approval_messages m JOIN architecture_decisions d ON d.id=m.decision_id
    JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=d.id AND l.destination_key='discussions'
    WHERE m.delivery_state='sent' AND m.message_id=? AND m.thread_id=? AND l.thread_id=m.thread_id
      AND l.guild_id=? AND l.channel_id=? AND d.visibility='public' AND d.status<>'draft'`)
    .bind(input.message,input.thread,input.guild,input.forum).first<any>();
  if(!r)return null;
  try {
    const correlation=readEmbedCorrelation([{footer:{icon_url:input.icon}}]);
    if(correlation.state!=="valid"||correlation.value.kind!=="event"||correlation.value.entityType!=="decision"||
      correlation.value.entityId!==r.id||correlation.value.sourceId!==r.approval_history_id||
      correlation.value.revision!==String(r.approval_revision)||correlation.value.event!=="approved")return null;
    const en=JSON.parse(r.copy_json),pt=JSON.parse(r.translation_json);
    if(await sha256Json(en)!==r.copy_sha256||await sha256Json(pt)!==r.translation_sha256||
      typeof pt.title!=="string"||typeof pt.conclusion!=="string"||typeof pt.discussion!=="string")return null;
    const content:DecisionEmbedContent={title:pt.title,problem:pt.question,discussion:pt.discussion,conclusion:pt.conclusion,alternatives:pt.alternatives};
    return {id:r.id,publicId:r.public_id,revision:r.approval_revision,content};
  } catch {return null;}
}
