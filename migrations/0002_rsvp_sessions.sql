-- Only a digest of the random browser token is persisted. No lookup text or IPs.
CREATE TABLE rsvp_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  invitation_id TEXT NOT NULL REFERENCES invitations(invitation_id) ON DELETE CASCADE,
  members TEXT NOT NULL CHECK(json_valid(members)),
  expires INTEGER NOT NULL,
  claim TEXT
);
CREATE INDEX session_expiry ON rsvp_sessions(expires);

CREATE UNIQUE INDEX unique_pending_proposal
  ON response_conflicts(guest_id, proposed_attendance, proposed_notes)
  WHERE resolved_at_utc IS NULL;

CREATE VIEW pending_rsvp_reviews AS
SELECT c.id, g.invitation_id, g.guest_id, g.display_name,
       r.attendance, r.dietary_notes, c.proposed_attendance,
       c.proposed_notes, c.received_at_utc
FROM response_conflicts c JOIN guests g USING(guest_id) JOIN responses r USING(guest_id)
WHERE c.resolved_at_utc IS NULL;
