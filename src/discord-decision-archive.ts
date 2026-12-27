import type { DiscordClient } from "../integrations/discord/client.js";

export type DecisionThread = {
  id?:string; guild_id?:string; parent_id?:string; owner_id?:string; type?:number;
  last_message_id?:string|null;
  thread_metadata?:{archived?:boolean;locked?:boolean;archive_timestamp?:string};
};
type Destination = {thread:string;guild:string;forum:string;bot:string};
type Checkpoint = {archiveApprovalId:string|null;attemptTimestamp:string|null;lastMessageId:string|null;responseTimestamp?:string|null};
type ActivityMessage = {id?:string;channel_id?:string;author?:{id?:string};type?:number;message_reference?:{message_id?:string}};

export function sameDecisionArchiveInstant(a:unknown,b:unknown) {
  return typeof a==="string"&&typeof b==="string"&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
}
export function validDecisionThread(t:DecisionThread,d:Destination) {
  return t.id===d.thread&&t.guild_id===d.guild&&t.parent_id===d.forum&&t.owner_id===d.bot&&t.type===11&&
    typeof t.thread_metadata?.archived==="boolean"&&typeof t.thread_metadata.locked==="boolean"&&!t.thread_metadata.locked;
}

// A changed archive timestamp or message is evidence of an intervening action.
// Never infer bot ownership from the official question being closed.
export function decisionArchiveRecovery(t:DecisionThread,checkpoint:Checkpoint,approvalId:string) {
  if(checkpoint.archiveApprovalId!==approvalId||!checkpoint.attemptTimestamp||!checkpoint.lastMessageId)return "hold" as const;
  if(t.last_message_id!==checkpoint.lastMessageId)return "hold" as const;
  if(t.thread_metadata?.archived===true)return "verify" as const;
  if(t.thread_metadata?.archived===false&&
    (sameDecisionArchiveInstant(t.thread_metadata.archive_timestamp,checkpoint.attemptTimestamp)||
     sameDecisionArchiveInstant(t.thread_metadata.archive_timestamp,checkpoint.responseTimestamp)))return "retry" as const;
  return "hold" as const;
}

export async function archiveDecisionTopic(input:{
  db:D1Database;client:DiscordClient;destination:Destination;decisionId:string;approvalId:string;
  assertCurrent:()=>Promise<void>; restoreLastMessageId?:string|null; approvalMessageId?:string|null;
  isManagedActivity?:(message:ActivityMessage)=>boolean;
}) {
  const {db,client,destination:d,decisionId,approvalId,assertCurrent}=input;
  const path=`/channels/${d.thread}`;
  const live=await client.get<DecisionThread>(path);
  if(!validDecisionThread(live,d))throw new Error("destination_mismatch");
  const checkpoint=await db.prepare(`SELECT archive_approval_id AS archiveApprovalId,
    archive_attempt_timestamp AS attemptTimestamp,archive_attempt_last_message_id AS lastMessageId,
    archive_response_timestamp AS responseTimestamp,pending_action AS pendingAction FROM discord_decision_topic_lifecycle WHERE decision_id=?`)
    .bind(decisionId).first<Checkpoint & {pendingAction:string|null}>();
  if(checkpoint?.pendingAction==="archive"&&!checkpoint.archiveApprovalId&&input.restoreLastMessageId===undefined)
    throw new Error("archive_intervention");
  const pending=checkpoint?.pendingAction==="archive"&&checkpoint.archiveApprovalId===approvalId;
  if(pending) {
    const recovery=decisionArchiveRecovery(live,checkpoint!,approvalId);
    if(recovery==="hold")throw new Error("archive_intervention");
    if(recovery==="verify") {
      // A lost PATCH response cannot establish bot ownership of the archive.
      await assertCurrent();
      const owned=sameDecisionArchiveInstant(live.thread_metadata?.archive_timestamp,checkpoint?.responseTimestamp);
      await db.batch([
        db.prepare(`UPDATE discord_entity_links SET archive_state=?,updated_at=unixepoch()
          WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND thread_id=?`).bind(owned?"closed_by_bot":null,decisionId,d.thread),
        db.prepare("UPDATE discord_decision_approval_messages SET archive_completed=1,updated_at=unixepoch() WHERE approval_history_id=? AND decision_id=? AND delivery_state='sent'").bind(approvalId,decisionId),
        db.prepare(`UPDATE discord_decision_topic_lifecycle SET pending_action=NULL,restore_after_refresh=0,
          restore_last_message_id=NULL,archive_approval_id=NULL,archive_attempt_timestamp=NULL,
          archive_attempt_last_message_id=NULL,archive_response_timestamp=NULL,archive_timestamp=?,verified_last_message_id=?,
          archive_observation='verified',last_archive_check_at=unixepoch(),updated_at=unixepoch()
          WHERE decision_id=? AND archive_approval_id=?`).bind(live.thread_metadata?.archive_timestamp??null,owned?live.last_message_id??null:null,decisionId,approvalId)
      ]);
      return {thread:live,owned};
    }
    await db.prepare("UPDATE discord_decision_topic_lifecycle SET archive_response_timestamp=NULL WHERE decision_id=? AND archive_approval_id=? AND pending_action='archive'")
      .bind(decisionId,approvalId).run();
  } else {
    if(live.thread_metadata?.archived||!live.thread_metadata?.archive_timestamp||!live.last_message_id)throw new Error("archive_intervention");
    if(input.restoreLastMessageId!==undefined) {
      const baseline=input.restoreLastMessageId;
      if(!baseline||!/^\d{17,20}$/.test(baseline))throw new Error("archive_intervention");
      if(live.last_message_id!==baseline) {
        const messages=await client.get<ActivityMessage[]>(`${path}/messages?after=${baseline}&limit=100`);
        const managed=Array.isArray(messages)&&messages.length>0&&messages.length<100&&messages.some(m=>m.id===live.last_message_id)&&
          messages.every(m=>m.channel_id===d.thread&&m.author?.id===d.bot&&typeof m.id==="string"&&/^\d{17,20}$/.test(m.id)&&BigInt(m.id)>BigInt(baseline)&&
            (m.id===input.approvalMessageId||m.type===6&&m.message_reference?.message_id===input.approvalMessageId||input.isManagedActivity?.(m)===true));
        if(!managed)throw new Error("archive_intervention");
      }
    }
    await assertCurrent();
    await db.prepare(`INSERT INTO discord_decision_topic_lifecycle
      (decision_id,pending_action,archive_approval_id,archive_attempt_timestamp,archive_attempt_last_message_id,updated_at)
      VALUES(?,'archive',?,?,?,unixepoch()) ON CONFLICT(decision_id) DO UPDATE SET
      pending_action='archive',archive_approval_id=excluded.archive_approval_id,
      archive_attempt_timestamp=excluded.archive_attempt_timestamp,
      archive_attempt_last_message_id=excluded.archive_attempt_last_message_id,archive_response_timestamp=NULL,updated_at=unixepoch()`)
      .bind(decisionId,approvalId,live.thread_metadata.archive_timestamp,live.last_message_id).run();
  }
  await assertCurrent();
  const patched=await client.patch<DecisionThread>(path,{archived:true});
  if(!validDecisionThread(patched,d)||patched.thread_metadata?.archived!==true||!patched.thread_metadata.archive_timestamp)
    throw new Error("archive_verification_pending");
  await db.prepare("UPDATE discord_decision_topic_lifecycle SET archive_response_timestamp=? WHERE decision_id=? AND archive_approval_id=? AND pending_action='archive'")
    .bind(patched.thread_metadata.archive_timestamp,decisionId,approvalId).run();
  const verified=await client.get<DecisionThread>(path);
  if(!validDecisionThread(verified,d)||verified.thread_metadata?.archived!==true||
    !sameDecisionArchiveInstant(verified.thread_metadata.archive_timestamp,patched.thread_metadata.archive_timestamp))
    throw new Error("archive_verification_pending");
  if(verified.last_message_id!==live.last_message_id)throw new Error("archive_intervention");
  await assertCurrent();
  const result=await db.batch([
    db.prepare(`UPDATE discord_entity_links SET archive_state='closed_by_bot',updated_at=unixepoch()
      WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND thread_id=?`).bind(decisionId,d.thread),
    db.prepare(`UPDATE discord_decision_approval_messages SET archive_completed=1,updated_at=unixepoch()
      WHERE approval_history_id=? AND decision_id=? AND thread_id=? AND delivery_state='sent'`).bind(approvalId,decisionId,d.thread),
    db.prepare(`UPDATE discord_decision_topic_lifecycle SET archive_timestamp=?,pending_action=NULL,
      restore_after_refresh=0,restore_last_message_id=NULL,archive_approval_id=NULL,archive_attempt_timestamp=NULL,
      archive_attempt_last_message_id=NULL,archive_response_timestamp=NULL,verified_last_message_id=?,archive_observation='verified',last_archive_check_at=unixepoch(),updated_at=unixepoch()
      WHERE decision_id=? AND archive_approval_id=?`).bind(verified.thread_metadata.archive_timestamp,verified.last_message_id??null,decisionId,approvalId)
  ]);
  if(result.some(r=>r.meta.changes!==1))throw new Error("storage");
  return {thread:verified,owned:true};
}
