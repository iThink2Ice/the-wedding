CREATE TABLE invitations (
  invitation_id TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
CREATE TABLE lookup_names (
  normalized_name TEXT PRIMARY KEY NOT NULL,
  invitation_id TEXT NOT NULL REFERENCES invitations(invitation_id)
);
CREATE TABLE guests (
  guest_id TEXT PRIMARY KEY NOT NULL,
  invitation_id TEXT NOT NULL REFERENCES invitations(invitation_id),
  display_name TEXT NOT NULL CHECK(length(trim(display_name))>0),
  age_group TEXT NOT NULL CHECK(age_group IN ('Por definir','Adulto','Criança','Bebé'))
);
CREATE INDEX household_members ON guests(invitation_id);
CREATE TABLE responses (
  guest_id TEXT PRIMARY KEY NOT NULL REFERENCES guests(guest_id),
  attendance TEXT NOT NULL CHECK(attendance IN ('yes','no')),
  dietary_notes TEXT NOT NULL DEFAULT '',
  updated_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE VIEW sheet_responses AS
SELECT guest_id, invitation_id, attendance, dietary_notes, updated_at_utc, revision
FROM responses JOIN guests USING(guest_id);

CREATE TABLE response_conflicts (
  id INTEGER PRIMARY KEY,
  guest_id TEXT NOT NULL REFERENCES responses(guest_id),
  proposed_attendance TEXT NOT NULL CHECK(proposed_attendance IN ('yes','no')),
  proposed_notes TEXT NOT NULL DEFAULT '',
  received_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at_utc TEXT
);
