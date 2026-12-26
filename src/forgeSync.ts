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

// Keep the existing UI storage format. Send only changed groups and new finished workouts.
const fields = ["favorites", "routines", "active", "history", "dates"] as const;
let base: Snapshot | undefined;
let revision = -1;
let owner = "";
let conflict = false;
let pending = Promise.resolve();
const stale = "Another save changed this account. Copy any unsaved edits before reloading.";
export async function readRemote(): Promise<Snapshot> {
  await pending;
  const response = await fetch("/api/sync", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("Could not load Fulcrum data.");
  const { owner: id, state } = await response.json();
  if (!id || !Number.isSafeInteger(state?.revision) ||
      !fields.every(f => f === "active" ? state[f] === null || !!state[f]?.id : Array.isArray(state[f])))
    throw new Error("Unexpected sync response. Check the Worker version.");
  const snapshot = Object.fromEntries(SYNC_KEYS.map((key, i) => {
    const data = state[fields[i]];
    return [key, data === null ? null : JSON.stringify(data)];
  })) as Snapshot;
  base = snapshot;
  owner = id;
  revision = state.revision;
  conflict = false;
  return snapshot;
}

async function persist(next: Snapshot) {
  if (!base || conflict) throw new Error(stale);
  const changes: Record<string, unknown> = {};
  for (const [i, key] of SYNC_KEYS.entries()) {
    if (next[key] === base[key]) continue;
    const field = fields[i];
    if (next[key] == null && field !== "active") throw new Error("Missing local data. Save paused.");
    const value = JSON.parse(next[key] ?? "null");
    if (field === "history") {
      const prior = new Set<string>(JSON.parse(base[key] ?? "[]").map((w: {id:string}) => w.id));
      const added = value.filter((w: {id:string}) => !prior.has(w.id));
      if (added.length) changes.history = added;
    } else {
      changes[field] = value;
    }
  }
  if (Object.keys(changes).length) {
    const response = await fetch("/api/sync", {
      method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner, revision, changes }),
    });
    if (response.status === 409) {
      conflict = true;
      throw new Error(stale);
    }
    if (!response.ok) throw new Error("Save failed. Keep this tab open and check your connection.");
    const result = await response.json();
    if (result.revision !== revision + 1) throw new Error("Unexpected save response.");
    revision = result.revision;
  }
  base = next;
}

export function writeRemote(snapshot: Snapshot): Promise<void> {
  const task = pending.then(() => persist(snapshot));
  pending = task.catch(() => {});
  return task;
}
