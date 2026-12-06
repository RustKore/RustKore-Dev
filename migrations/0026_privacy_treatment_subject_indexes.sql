-- Privacy treatment must resolve one collaborator's credentials and submissions
-- without scanning unrelated contributors' rows.
CREATE INDEX tokens_agent_id ON tokens(agent_id) WHERE agent_id IS NOT NULL;
CREATE INDEX submissions_agent_id ON submissions(agent_id);
