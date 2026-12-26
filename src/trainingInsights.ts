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
  routineId?: string;
  streakRescueFor?: string;
  startedAt: string;
  finishedAt?: string;
  exercises: TrainingExercise[];
};
export type PlannedRoutine = {
  exercises: { exerciseId: string; reps: string; weight: string }[];
};

// Calendar keys use local time, including across daylight saving changes.
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return localDay(date);
}
export function weekStart(timestamp: string): string {
  const date = new Date(timestamp);
  return shiftDay(localDay(date), -date.getDay());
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

type WeeklySession = {
  id: string;
  startedAt: string;
  finishedAt?: string;
  streakRescueFor?: string;
  exercises: { sets: { completed: boolean }[] }[];
};

export function hasCompletedSets(session: WeeklySession): boolean {
  return session.exercises.some(exercise => exercise.sets.some(set => set.completed));
}

/** One shared week ledger. A valid Sunday rescue receives exactly one credit, in the previous week. */
export function workoutWeeks(history: WeeklySession[], imported = historicalWorkoutDates()) {
  const weeks = new Map<string, number>();
  const days = new Map<string, number>();
  const sessionWeeks = new Map<string, string>();
  const rescues = new Map<string, string>(); // session ID -> week rescued
  const rescuedWeeks = new Set<string>();
  const valid = history.filter(session =>
    Number.isFinite(Date.parse(session.startedAt)) && hasCompletedSets(session)
  ).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id.localeCompare(b.id));
  const actualDates = new Set(valid.map(session => localDay(new Date(session.startedAt))));
  const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const date of new Set(imported)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T12:00:00`)) || actualDates.has(date)) continue;
    add(days, date);
    add(weeks, weekStart(`${date}T12:00:00`));
  }
  const eligible = (priorWeek: string) =>
    weeks.get(priorWeek) === 2 &&
    (days.get(shiftDay(priorWeek, 6)) ?? 0) > 0 &&
    !rescuedWeeks.has(priorWeek);

  for (const session of valid) {
    if (sessionWeeks.has(session.id)) continue;
    const start = new Date(session.startedAt);
    const date = localDay(start);
    const normalWeek = weekStart(session.startedAt);
    const previous = shiftDay(normalWeek, -7);
    const finish = session.finishedAt ? new Date(session.finishedAt) : null;
    const rescued = session.streakRescueFor === previous &&
      start.getDay() === 0 && finish !== null &&
      Number.isFinite(finish.getTime()) && finish.getTime() >= start.getTime() &&
      localDay(finish) === date && eligible(previous);
    const creditedWeek = rescued ? previous : normalWeek;
    sessionWeeks.set(session.id, creditedWeek);
    add(weeks, creditedWeek);
    if (rescued) {
      rescues.set(session.id, previous);
      rescuedWeeks.add(previous);
    } else {
      add(days, date);
    }
  }
  return { weeks, days, sessionWeeks, rescues, rescuedWeeks, eligible };
}

export function weeklyStreak(history: WeeklySession[], now = new Date(), target = 3, imported = historicalWorkoutDates()) {
  const ledger = workoutWeeks(history, imported);
  const current = weekStart(now.toISOString());
  const previous = shiftDay(current, -7);
  const currentCount = ledger.weeks.get(current) ?? 0;
  const rescueOffer = target === 3 && now.getDay() === 0 && ledger.eligible(previous) ? previous : null;
  // The current week is in progress. During a Sunday rescue window, keep the
  // earlier streak visible as at risk, without counting the missed week yet.
  let cursor = currentCount >= target ? current : previous;
  if (rescueOffer && cursor === previous) cursor = shiftDay(previous, -7);
  let streak = 0;
  while (streak < 520 && (ledger.weeks.get(cursor) ?? 0) >= target) {
    streak++;
    cursor = shiftDay(cursor, -7);
  }
  return { ...ledger, streak, currentCount, target, current, rescueOffer };
}

export function routineDoneThisWeek(
  routine: { id: string; name: string },
  history: TrainingSession[],
  week: string,
  assignments: ReadonlyMap<string, string>,
): boolean {
  return history.some(session => assignments.get(session.id) === week &&
    (session.routineId ? session.routineId === routine.id : session.routineName === routine.name));
}

type ExerciseEquipment = { name_en?: string; equipment?: string | string[] };
export function overloadIncrement(exercise?: ExerciseEquipment, fallbackName = ""): number {
  const equipment = [exercise?.equipment].flat().filter(Boolean).join(" ");
  return /\bbarbell\b/i.test(equipment || exercise?.name_en || fallbackName) ? 10 : 5;
}

export function progressionFor(
  exerciseId: string,
  history: TrainingSession[],
  routines: PlannedRoutine[],
  now = new Date(),
  exercise?: ExerciseEquipment,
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
  const increment = overloadIncrement(exercise, latest.exercise.name);
  return {
    ...base,
    status: "increase" as const,
    suggested: lastWeight + increment,
    message: `Two recent sessions met ${target}+ reps on every set. Consider ${lastWeight + increment} lb if form and recovery feel good.`,
  };
}
