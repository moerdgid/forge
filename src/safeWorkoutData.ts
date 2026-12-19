/** Tolerate incomplete legacy/synced workout records without deleting them. */
export function safeSessions<T extends { exercises: unknown }>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter((session) => session && typeof session === "object").map((session) => ({
    ...session,
    exercises: Array.isArray(session.exercises)
      ? session.exercises.filter((item: unknown) => item && typeof item === "object").map((item: any) => ({
          ...item,
          sets: Array.isArray(item.sets) ? item.sets.filter((set: unknown) => set && typeof set === "object") : [],
        }))
      : [],
  })) as T[];
}
export function safeRoutines<T extends { exercises: unknown }>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && typeof item === "object").map((item) => ({
    ...item,
    exercises: Array.isArray(item.exercises) ? item.exercises : [],
  })) as T[];
}
