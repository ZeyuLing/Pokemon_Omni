CREATE TABLE matches (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  consent TEXT NOT NULL,
  build TEXT NOT NULL,
  format TEXT NOT NULL,
  manual INTEGER NOT NULL,
  aided INTEGER NOT NULL,
  automatic INTEGER NOT NULL,
  tape TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX matches_created ON matches(created_at);
