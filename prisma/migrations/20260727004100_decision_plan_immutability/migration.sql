-- Decision plans are immutable snapshots. Generating again inserts a new
-- version instead of changing or deleting a prior plan.
CREATE TRIGGER "DecisionPlan_prevent_update"
BEFORE UPDATE ON "DecisionPlan"
BEGIN
  SELECT RAISE(ABORT, 'Decision plans are immutable');
END;

CREATE TRIGGER "DecisionPlan_prevent_delete"
BEFORE DELETE ON "DecisionPlan"
BEGIN
  SELECT RAISE(ABORT, 'Decision plans are immutable');
END;
