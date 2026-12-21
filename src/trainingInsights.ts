export type TrainingSet = {
  completed: boolean;
  reps: string;
  weight: string;
  seconds: string;
  miles: string;
};
export type TrainingExercise = {
  exerciseId: string;
  name: string;
  type: "reps" | "duration" | "distance";
  sets: TrainingSet[];
};
export type TrainingSession = {
  id: string;
  routineName?: string;
  startedAt: string;
  finishedAt?: string;
  exercises: TrainingExercise[];
};
export type PlannedRoutine = {
  exercises: { exerciseId: string; reps: string; weight: string }[];
};

// The workout belongs to the local calendar date when it STARTED, even if it ends after midnight.
export function weekStart(timestamp: string): string {
  const date = new Date(timestamp);
  const day = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - date.getDay(),
  );
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

// Dates recorded before Forge existed. These affect consistency only, not XP or exercise stats.
export const HISTORICAL_DATES_KEY = "forge:historical-workout-dates:v1";
export const PRE_FORGE_WORKOUT_DATES = [
  "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-05",
  "2026-12-07", "2026-12-08", "2026-12-11", "2026-12-15", "2026-12-16",
] as const;

export function historicalWorkoutDates(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(HISTORICAL_DATES_KEY) || "[]");
    return Array.isArray(saved)
      ? [...new Set(saved.filter((date): date is string =>
          typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          !Number.isNaN(new Date(`${date}T12:00:00`).getTime())
        ))]
      : [];
  } catch { return []; }
}

export function weeklyStreak(
  history: TrainingSession[],
  now = new Date(),
  target = 3,
) {
  const weeks = new Map<string, number>();
  for (const session of history) {
    if (!Number.isFinite(new Date(session.startedAt).getTime())) continue;
    if (
      !session.exercises.some((exercise) =>
        exercise.sets.some((set) => set.completed),
      )
    )
      continue;
    const key = weekStart(session.startedAt);
    weeks.set(key, (weeks.get(key) ?? 0) + 1);
  }
  // Count imported dates as activity without creating fictional workout sessions.
  // Skip dates already represented by an actual workout to avoid double counting.
  const actualDates = new Set(history.filter((session) =>
    Number.isFinite(new Date(session.startedAt).getTime()) &&
    session.exercises.some((exercise) => exercise.sets.some((set) => set.completed))
  ).map((session) => {
    const date = new Date(session.startedAt);
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
  }));
  for (const date of historicalWorkoutDates()) {
    if (actualDates.has(date)) continue;
    const key = weekStart(`${date}T12:00:00`);
    weeks.set(key, (weeks.get(key) ?? 0) + 1);
  }
  const current = weekStart(now.toISOString());
  const currentCount = weeks.get(current) ?? 0;
  let cursor = new Date(`${current}T12:00:00`);
  // The current week is still in progress; do not break the streak prematurely.
  if (currentCount < target) cursor.setDate(cursor.getDate() - 7);
  let streak = 0;
  while (streak < 520) {
    const key = weekStart(cursor.toISOString());
    if ((weeks.get(key) ?? 0) < target) break;
    streak++;
    cursor.setDate(cursor.getDate() - 7);
  }
  return { streak, currentCount, target, weeks, current };
}

export function progressionFor(
  exerciseId: string,
  history: TrainingSession[],
  routines: PlannedRoutine[],
  now = new Date(),
) {
  const entries = history
    .flatMap((session) =>
      session.exercises
        .filter(
          (exercise) =>
            exercise.exerciseId === exerciseId && exercise.type === "reps",
        )
        .map((exercise) => ({
          session,
          exercise,
          sets: exercise.sets.filter((set) => set.completed),
        })),
    )
    .filter((entry) => entry.sets.length > 0)
    .sort(
      (a, b) =>
        new Date(b.session.startedAt).getTime() -
        new Date(a.session.startedAt).getTime(),
    );
  if (!entries.length) return null;
  const latest = entries[0];
  const ageDays =
    (now.getTime() - new Date(latest.session.startedAt).getTime()) / 86400000;
  const lastWeight = Math.max(
    ...latest.sets.map((set) => Number(set.weight) || 0),
  );
  if (lastWeight <= 0) return null;
  const base = { exerciseId, name: latest.exercise.name, current: lastWeight };
  if (ageDays > 30)
    return {
      ...base,
      status: "return" as const,
      message: `Last trained ${Math.floor(ageDays)} days ago. Rebuild comfortably before increasing weight.`,
    };
  if (ageDays > 14)
    return {
      ...base,
      status: "hold" as const,
      message:
        "It's been over two weeks. Repeat your previous weight and reassess.",
    };
  if (entries.length < 2)
    return {
      ...base,
      status: "hold" as const,
      message: "Log another consistent session before increasing weight.",
    };
  const previous = entries[1];
  const spacingDays =
    (new Date(latest.session.startedAt).getTime() -
      new Date(previous.session.startedAt).getTime()) /
    86400000;
  if (spacingDays < 1 || spacingDays > 14)
    return {
      ...base,
      status: "hold" as const,
      message:
        "Recent sessions are too close together or too far apart to recommend an increase.",
    };
  const target = routines
    .flatMap((routine) => routine.exercises)
    .find((item) => item.exerciseId === exerciseId)
    ?.reps.match(/\d+/g)
    ?.map(Number)
    .at(-1);
  if (!target)
    return {
      ...base,
      status: "hold" as const,
      message:
        "Set a target rep range in your routine to unlock progression suggestions.",
    };
  const successful = [latest, previous].every(
    (entry) =>
      entry.sets.length > 0 &&
      entry.sets.every(
        (set) =>
          Number(set.weight) === lastWeight && Number(set.reps) >= target,
      ),
  );
  if (!successful)
    return {
      ...base,
      status: "hold" as const,
      message:
        "Keep your current weight until you consistently hit the upper rep target.",
    };
  const increment = 5;
  return {
    ...base,
    status: "increase" as const,
    suggested: lastWeight + increment,
    message: `Two recent sessions met ${target}+ reps on every set. Consider ${lastWeight + increment} lb if form and recovery feel good.`,
  };
}
