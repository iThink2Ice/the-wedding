-- A decision and its effects are one atomic SQLite statement.
CREATE TABLE rsvp_decisions (
  conflict_id INTEGER PRIMARY KEY REFERENCES response_conflicts(id),
  action TEXT NOT NULL CHECK(action IN ('accept','keep')),
  previous_attendance TEXT NOT NULL CHECK(previous_attendance IN ('yes','no')),
  previous_notes TEXT NOT NULL,
  previous_revision INTEGER NOT NULL,
  decided_at_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER apply_rsvp_decision AFTER INSERT ON rsvp_decisions
BEGIN
  UPDATE responses
     SET attendance=(SELECT proposed_attendance FROM response_conflicts WHERE id=NEW.conflict_id),
         dietary_notes=(SELECT proposed_notes FROM response_conflicts WHERE id=NEW.conflict_id),
         revision=revision+1, updated_at_utc=NEW.decided_at_utc
   WHERE NEW.action='accept' AND guest_id=(SELECT guest_id FROM response_conflicts WHERE id=NEW.conflict_id);
  UPDATE response_conflicts SET resolved_at_utc=NEW.decided_at_utc WHERE id=NEW.conflict_id;
END;
