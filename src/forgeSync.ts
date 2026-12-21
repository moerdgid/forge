// D1-backed snapshot syncing. The existing components still read/write localStorage.
// Hydrate before mounting them, then periodically persist changes to D1.
export const SYNC_KEYS = [
  "forge:favorites",
  "forge:routines:v1",
  "forge:active-workout:v1",
  "forge:workout-history:v1",
  "forge:historical-workout-dates:v1",
] as const;
export type Snapshot = Record<(typeof SYNC_KEYS)[number], string | null>;
export function capture(): Snapshot {
  return Object.fromEntries(
    SYNC_KEYS.map((key) => [key, localStorage.getItem(key)]),
  ) as Snapshot;
}
export function hasSavedData(snapshot: Snapshot): boolean {
  return SYNC_KEYS.some((key) => {
    const value = snapshot[key];
    return (
      value !== null &&
      value !== undefined &&
      value !== "[]" &&
      value !== "null"
    );
  });
}
export function restore(snapshot: Snapshot): void {
  for (const key of SYNC_KEYS) {
    const value = snapshot[key];
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
}
export async function readRemote(): Promise<Snapshot | null> {
  const response = await fetch("/api/sync", {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`Could not load saved data (${response.status})`);
  const result = (await response.json()) as { snapshot: Snapshot | null };
  return result.snapshot;
}
export async function writeRemote(snapshot: Snapshot): Promise<void> {
  const response = await fetch("/api/sync", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });
  if (!response.ok) throw new Error(`Could not save data (${response.status})`);
}
