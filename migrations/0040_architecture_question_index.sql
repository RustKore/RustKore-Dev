PRAGMA foreign_keys = ON;

-- The existing public decision records also back the simpler question index.
-- NULL keeps private drafts and unlinked legacy records out of that index.
ALTER TABLE architecture_decisions
  ADD COLUMN question_state TEXT CHECK(question_state IS NULL OR question_state IN ('open','closed'));

ALTER TABLE architecture_decisions
  ADD COLUMN discord_topic_url TEXT;

CREATE INDEX architecture_questions_public
  ON architecture_decisions(visibility,question_state,updated_at DESC,id)
  WHERE question_state IS NOT NULL;

-- Reuse only public records that already have a persisted Discord topic link.
-- No proposal/comment text is copied and private drafts remain untouched.
UPDATE architecture_decisions
SET question_state=CASE WHEN status='discussion' THEN 'open' ELSE 'closed' END,
    discord_topic_url=(
      SELECT 'https://discord.com/channels/'||l.guild_id||'/'||l.thread_id
      FROM discord_entity_links l
      WHERE l.entity_type='decision'
        AND l.entity_id=architecture_decisions.id
        AND l.destination_key='discussions'
        AND length(l.guild_id) BETWEEN 17 AND 20 AND l.guild_id NOT GLOB '*[^0-9]*'
        AND length(l.thread_id) BETWEEN 17 AND 20 AND l.thread_id NOT GLOB '*[^0-9]*'
      ORDER BY l.updated_at DESC,l.thread_id
      LIMIT 1
    )
WHERE visibility='public'
  AND status<>'draft'
  AND EXISTS (
    SELECT 1 FROM discord_entity_links l
    WHERE l.entity_type='decision'
      AND l.entity_id=architecture_decisions.id
      AND l.destination_key='discussions'
      AND length(l.guild_id) BETWEEN 17 AND 20 AND l.guild_id NOT GLOB '*[^0-9]*'
      AND length(l.thread_id) BETWEEN 17 AND 20 AND l.thread_id NOT GLOB '*[^0-9]*'
  );
