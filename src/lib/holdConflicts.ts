export interface HoldConflictFields {
  status: string;
  hold_conflict_at?: string | null;
}

/** Paid after the hold expired while no capacity was left: payment received, no tickets issued. */
export function isHoldConflict(t: HoldConflictFields): boolean {
  return t.status === "pending" && !!t.hold_conflict_at;
}

export function displayStatus(t: HoldConflictFields): string {
  return isHoldConflict(t) ? "abgleich" : t.status;
}
