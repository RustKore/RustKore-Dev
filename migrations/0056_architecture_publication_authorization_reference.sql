ALTER TABLE discord_architecture_publication_review_history
  ADD COLUMN authorization_reference TEXT NOT NULL DEFAULT '' CHECK (length(authorization_reference)<=500);
