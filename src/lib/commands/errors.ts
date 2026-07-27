export class AuthorizationError extends Error {
  constructor(message = "You are not authorized to perform this operation.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export class DuplicateLeadError extends Error {
  readonly leadId: string;

  constructor(leadId: string) {
    super("A matching active lead already exists for this agency.");
    this.name = "DuplicateLeadError";
    this.leadId = leadId;
  }
}

export class NotFoundError extends Error {
  constructor(message = "The requested record was not found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  constructor(message = "This record changed since it was loaded.") {
    super(message);
    this.name = "ConflictError";
  }
}

export class InvalidTransitionError extends Error {
  constructor(message = "The requested state transition is not allowed.") {
    super(message);
    this.name = "InvalidTransitionError";
  }
}

export class InvalidApprovalDecisionError extends Error {
  constructor(message = "The requested approval decision is not allowed.") {
    super(message);
    this.name = "InvalidApprovalDecisionError";
  }
}
