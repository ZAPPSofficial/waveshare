/** Validate an admin-chosen duration; calculate expiry from the current instant. */
export function suspensionUntil(days: number, now = Date.now()): string {
  if (!Number.isInteger(days) || days < 1 || days > 36500) throw new Error("Choose a whole number of days from 1 to 36500.");
  return new Date(now + days * 86400000).toISOString();
}
export function suspensionActive(until: string | null, now = Date.now()): boolean {
  return !!until && Date.parse(until) > now;
}
