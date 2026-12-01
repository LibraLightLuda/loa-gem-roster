CREATE TABLE visit_days (
  day TEXT PRIMARY KEY NOT NULL,
  visits INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE visit_keys (
  day TEXT NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY (day, token)
) WITHOUT ROWID;
