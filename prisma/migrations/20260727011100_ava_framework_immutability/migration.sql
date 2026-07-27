-- Recorded state transitions, approval decisions, and conversation-memory
-- entries are append-only operating history.
CREATE TRIGGER "ConversationStateTransition_prevent_update"
BEFORE UPDATE ON "ConversationStateTransition"
BEGIN
  SELECT RAISE(ABORT, 'Conversation state transitions are immutable');
END;

CREATE TRIGGER "ConversationStateTransition_prevent_delete"
BEFORE DELETE ON "ConversationStateTransition"
BEGIN
  SELECT RAISE(ABORT, 'Conversation state transitions are immutable');
END;

CREATE TRIGGER "ApprovalDecision_prevent_update"
BEFORE UPDATE ON "ApprovalDecision"
BEGIN
  SELECT RAISE(ABORT, 'Approval decisions are immutable');
END;

CREATE TRIGGER "ApprovalDecision_prevent_delete"
BEFORE DELETE ON "ApprovalDecision"
BEGIN
  SELECT RAISE(ABORT, 'Approval decisions are immutable');
END;

CREATE TRIGGER "ConversationMemoryEntry_prevent_update"
BEFORE UPDATE ON "ConversationMemoryEntry"
BEGIN
  SELECT RAISE(ABORT, 'Conversation memory entries are immutable');
END;

CREATE TRIGGER "ConversationMemoryEntry_prevent_delete"
BEFORE DELETE ON "ConversationMemoryEntry"
BEGIN
  SELECT RAISE(ABORT, 'Conversation memory entries are immutable');
END;
