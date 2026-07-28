CREATE TRIGGER "AvaPolicy_prevent_active_content_update"
BEFORE UPDATE ON "AvaPolicy"
WHEN OLD."status" = 'ACTIVE' AND (
  NEW."stableKey" IS NOT OLD."stableKey" OR
  NEW."version" IS NOT OLD."version" OR
  NEW."category" IS NOT OLD."category" OR
  NEW."title" IS NOT OLD."title" OR
  NEW."description" IS NOT OLD."description" OR
  NEW."configuration" IS NOT OLD."configuration" OR
  NEW."effectiveDate" IS NOT OLD."effectiveDate" OR
  NEW."expirationDate" IS NOT OLD."expirationDate"
)
BEGIN
  SELECT RAISE(ABORT, 'Active policy content is immutable; create a new version');
END;

CREATE TRIGGER "ObjectionPolicyRule_prevent_active_update"
BEFORE UPDATE ON "ObjectionPolicyRule"
WHEN EXISTS (
  SELECT 1 FROM "AvaPolicy"
  WHERE "AvaPolicy"."id" = OLD."policyId"
    AND "AvaPolicy"."status" = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'Active objection policy rules are immutable');
END;

CREATE TRIGGER "ObjectionPolicyRule_prevent_active_delete"
BEFORE DELETE ON "ObjectionPolicyRule"
WHEN EXISTS (
  SELECT 1 FROM "AvaPolicy"
  WHERE "AvaPolicy"."id" = OLD."policyId"
    AND "AvaPolicy"."status" = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'Active objection policy rules are immutable');
END;

CREATE TRIGGER "PolicyLifecycleEvent_prevent_update"
BEFORE UPDATE ON "PolicyLifecycleEvent"
BEGIN
  SELECT RAISE(ABORT, 'Policy lifecycle events are immutable');
END;

CREATE TRIGGER "PolicyLifecycleEvent_prevent_delete"
BEFORE DELETE ON "PolicyLifecycleEvent"
BEGIN
  SELECT RAISE(ABORT, 'Policy lifecycle events are immutable');
END;

CREATE TRIGGER "PolicyImpactPreview_prevent_update"
BEFORE UPDATE ON "PolicyImpactPreview"
BEGIN
  SELECT RAISE(ABORT, 'Policy impact previews are immutable');
END;

CREATE TRIGGER "PolicyImpactPreview_prevent_delete"
BEFORE DELETE ON "PolicyImpactPreview"
BEGIN
  SELECT RAISE(ABORT, 'Policy impact previews are immutable');
END;

CREATE TRIGGER "QueueOperatorEvent_prevent_update"
BEFORE UPDATE ON "QueueOperatorEvent"
BEGIN
  SELECT RAISE(ABORT, 'Queue operator events are immutable');
END;

CREATE TRIGGER "QueueOperatorEvent_prevent_delete"
BEFORE DELETE ON "QueueOperatorEvent"
BEGIN
  SELECT RAISE(ABORT, 'Queue operator events are immutable');
END;

CREATE TRIGGER "HandoffDispositionEvent_prevent_update"
BEFORE UPDATE ON "HandoffDispositionEvent"
BEGIN
  SELECT RAISE(ABORT, 'Handoff disposition events are immutable');
END;

CREATE TRIGGER "HandoffDispositionEvent_prevent_delete"
BEFORE DELETE ON "HandoffDispositionEvent"
BEGIN
  SELECT RAISE(ABORT, 'Handoff disposition events are immutable');
END;

CREATE TRIGGER "CallbackStatusEvent_prevent_update"
BEFORE UPDATE ON "CallbackStatusEvent"
BEGIN
  SELECT RAISE(ABORT, 'Callback status events are immutable');
END;

CREATE TRIGGER "CallbackStatusEvent_prevent_delete"
BEFORE DELETE ON "CallbackStatusEvent"
BEGIN
  SELECT RAISE(ABORT, 'Callback status events are immutable');
END;

CREATE TRIGGER "CallbackAttempt_prevent_update"
BEFORE UPDATE ON "CallbackAttempt"
BEGIN
  SELECT RAISE(ABORT, 'Callback attempts are immutable');
END;

CREATE TRIGGER "CallbackAttempt_prevent_delete"
BEFORE DELETE ON "CallbackAttempt"
BEGIN
  SELECT RAISE(ABORT, 'Callback attempts are immutable');
END;

CREATE TRIGGER "StructuredCrmNote_prevent_update"
BEFORE UPDATE ON "StructuredCrmNote"
BEGIN
  SELECT RAISE(ABORT, 'Structured CRM notes are immutable');
END;

CREATE TRIGGER "StructuredCrmNote_prevent_delete"
BEFORE DELETE ON "StructuredCrmNote"
BEGIN
  SELECT RAISE(ABORT, 'Structured CRM notes are immutable');
END;

CREATE TRIGGER "ProviderEvent_prevent_update"
BEFORE UPDATE ON "ProviderEvent"
BEGIN
  SELECT RAISE(ABORT, 'Provider events are immutable');
END;

CREATE TRIGGER "ProviderEvent_prevent_delete"
BEFORE DELETE ON "ProviderEvent"
BEGIN
  SELECT RAISE(ABORT, 'Provider events are immutable');
END;

CREATE TRIGGER "SimulatedProviderSession_prevent_update"
BEFORE UPDATE ON "SimulatedProviderSession"
BEGIN
  SELECT RAISE(ABORT, 'Completed simulated provider sessions are immutable');
END;

CREATE TRIGGER "SimulatedProviderSession_prevent_delete"
BEFORE DELETE ON "SimulatedProviderSession"
BEGIN
  SELECT RAISE(ABORT, 'Simulated provider sessions are immutable');
END;

CREATE TRIGGER "RetentionEligibilityPreview_prevent_update"
BEFORE UPDATE ON "RetentionEligibilityPreview"
BEGIN
  SELECT RAISE(ABORT, 'Retention eligibility previews are immutable');
END;

CREATE TRIGGER "RetentionEligibilityPreview_prevent_delete"
BEFORE DELETE ON "RetentionEligibilityPreview"
BEGIN
  SELECT RAISE(ABORT, 'Retention eligibility previews are immutable');
END;
