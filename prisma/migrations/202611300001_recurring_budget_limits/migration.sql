ALTER TABLE "envelopes" ADD COLUMN "starts_in" TEXT;

CREATE TABLE "envelope_limits" (
  "envelope_id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "is_override" BOOLEAN NOT NULL,
  "budget" REAL NOT NULL CHECK ("budget" > 0),
  PRIMARY KEY ("envelope_id", "month", "is_override"),
  FOREIGN KEY ("envelope_id") REFERENCES "envelopes" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
