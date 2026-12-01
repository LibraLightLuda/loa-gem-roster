CREATE TABLE visit_browsers (
  token_hash TEXT PRIMARY KEY NOT NULL,
  last_day TEXT NOT NULL
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX visit_browsers_last_day ON visit_browsers (last_day);
