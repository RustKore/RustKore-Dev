-- Persistent, editable Discord classification for public architectural questions.
-- Theme labels are presentation metadata; they do not change architectural state.
CREATE TABLE architecture_question_discord_classification (
  decision_id TEXT PRIMARY KEY REFERENCES architecture_decisions(id) ON DELETE CASCADE,
  primary_theme TEXT NOT NULL CHECK(primary_theme IN ('ai_runtime','navigation','configuration','network_protocol','gameplay','data_resources','security_safety','quality_testing','platform_distribution','product_ux')),
  secondary_theme TEXT CHECK(secondary_theme IS NULL OR secondary_theme IN ('ai_runtime','navigation','configuration','network_protocol','gameplay','data_resources','security_safety','quality_testing','platform_distribution','product_ux')),
  updated_by TEXT REFERENCES collaborators(id),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch()),
  CHECK(secondary_theme IS NULL OR secondary_theme<>primary_theme)
);

CREATE INDEX architecture_question_discord_classification_theme
  ON architecture_question_discord_classification(primary_theme,secondary_theme,decision_id);

WITH classifications(canonical_id,primary_theme,secondary_theme) AS (VALUES
  ('D01','product_ux',NULL),('D02','ai_runtime',NULL),('D03','ai_runtime','security_safety'),
  ('D04','ai_runtime','quality_testing'),('D05','ai_runtime','security_safety'),('D06','navigation',NULL),
  ('D07','navigation','quality_testing'),('D08','network_protocol',NULL),('D09','ai_runtime','platform_distribution'),
  ('D10','ai_runtime','quality_testing'),('D11','platform_distribution','network_protocol'),('D12','network_protocol','security_safety'),
  ('D13','ai_runtime','quality_testing'),('D14','configuration',NULL),('D15','product_ux','ai_runtime'),
  ('D16','ai_runtime','platform_distribution'),('D17','product_ux','ai_runtime'),('D18','product_ux',NULL),
  ('D19','configuration','platform_distribution'),('D20','configuration','platform_distribution'),('D21','platform_distribution',NULL),
  ('D22','platform_distribution','quality_testing'),('D23','quality_testing',NULL),('D26','quality_testing','ai_runtime'),
  ('D27','data_resources','navigation'),('D28','platform_distribution',NULL),('D29','quality_testing','ai_runtime'),
  ('D30','network_protocol','quality_testing'),('D31','product_ux',NULL),('D32','product_ux','quality_testing'),
  ('D34','platform_distribution','security_safety'),('D37','data_resources','security_safety'),('D38','network_protocol','gameplay'),
  ('D41','gameplay','ai_runtime'),('D42','gameplay','data_resources'),('D43','security_safety','gameplay'),
  ('D44','gameplay',NULL),('D45','gameplay','network_protocol'),('D46','network_protocol','data_resources'),
  ('D47','security_safety','ai_runtime'),('D48','quality_testing','platform_distribution'),('D49','configuration',NULL),
  ('D50','configuration','product_ux'),('D51','configuration',NULL),('D52','configuration','ai_runtime'),
  ('D53','configuration','product_ux'),('D54','configuration','platform_distribution'),('D55','product_ux','configuration'),
  ('D56','quality_testing','product_ux'),('D58','security_safety','ai_runtime'),('D60','ai_runtime','quality_testing'),
  ('D61','quality_testing','product_ux'),('D62','quality_testing','platform_distribution')
)
INSERT INTO architecture_question_discord_classification(decision_id,primary_theme,secondary_theme)
SELECT a.decision_id,c.primary_theme,c.secondary_theme
FROM classifications c JOIN decision_identity_associations a ON a.canonical_id=c.canonical_id
JOIN architecture_decisions d ON d.id=a.decision_id
WHERE d.visibility='public' AND d.question_state IS NOT NULL;
