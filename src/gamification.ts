/** Deterministic rewards derived from completed sessions, never a separate XP balance. */
export type GameSet = {
  completed: boolean;
  weight?: string;
  reps?: string;
  seconds?: string;
  miles?: string;
};
export type GameSession = {
  id: string;
  startedAt: string;
  finishedAt?: string;
  exercises: {
    exerciseId: string;
    type: "reps" | "duration" | "distance";
    sets: GameSet[];
  }[];
};

export type Reward = {
  sessionId: string;
  xp: number;
  base: number;
  setBonus: number;
  weeklyBonus: number;
  recordBonus: number;
  varietyBonus: number;
  challengeBonus: number;
  records: number;
};

/** Local Sunday-to-Saturday week identifier (workouts count on their start date). */
const weekStart = (iso: string): string => {
  const date = new Date(iso);
  const sunday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - date.getDay(),
    12,
  );
  return `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, "0")}-${String(sunday.getDate()).padStart(2, "0")}`;
};

const metric = (
  type: GameSession["exercises"][number]["type"],
  set: GameSet,
): number =>
  Number(
    type === "reps"
      ? set.weight
      : type === "duration"
        ? set.seconds
        : set.miles,
  ) || 0;

export function calculateRewards(sessions: GameSession[]): Reward[] {
  const sorted = [...sessions].sort(
    (a, b) =>
      a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
  );
  const weeklyCounts = new Map<string, number>();
  const best = new Map<string, number>();
  const weeklySets = new Map<string, number>();
  const weeklyExercises = new Map<string, Set<string>>();

  return sorted.map((session) => {
    const completed = session.exercises.flatMap((exercise) =>
      exercise.sets
        .filter((set) => set.completed)
        .map((set) => ({ exercise, set })),
    );
    const base = completed.length ? 100 : 0;
    const setBonus = Math.min(100, completed.length * 5);
    const week = weekStart(session.startedAt);
    const count = (weeklyCounts.get(week) ?? 0) + (completed.length ? 1 : 0);
    weeklyCounts.set(week, count);
    const weeklyBonus = completed.length && count === 3 ? 75 : 0;
    let records = 0;
    const sessionBest = new Map<string, number>();
    for (const { exercise, set } of completed) {
      const value = metric(exercise.type, set);
      if (value > 0)
        sessionBest.set(
          exercise.exerciseId,
          Math.max(value, sessionBest.get(exercise.exerciseId) ?? 0),
        );
    }
    for (const [id, value] of sessionBest) {
      const previous = best.get(id);
      if (previous !== undefined && value > previous) records++;
      best.set(id, Math.max(value, previous ?? 0));
    }
    const recordBonus = Math.min(150, records * 50);
    const varietyBonus = completed.length && sessionBest.size >= 4 ? 30 : 0;
    const priorSets = weeklySets.get(week) ?? 0;
    const currentSets = priorSets + completed.length;
    weeklySets.set(week, currentSets);
    const priorExercises = weeklyExercises.get(week) ?? new Set<string>();
    const currentExercises = new Set([
      ...priorExercises,
      ...sessionBest.keys(),
    ]);
    weeklyExercises.set(week, currentExercises);
    // One-time weekly objective rewards; all rewards can be rebuilt from workout history.
    const challengeBonus =
      (priorSets < 30 && currentSets >= 30 ? 100 : 0) +
      (priorExercises.size < 8 && currentExercises.size >= 8 ? 100 : 0);
    return {
      sessionId: session.id,
      xp:
        base +
        setBonus +
        weeklyBonus +
        recordBonus +
        varietyBonus +
        challengeBonus,
      base,
      setBonus,
      weeklyBonus,
      recordBonus,
      varietyBonus,
      challengeBonus,
      records,
    };
  });
}

export function gameStats(sessions: GameSession[]) {
  const rewards = calculateRewards(sessions);
  const xp = rewards.reduce((sum, reward) => sum + reward.xp, 0);
  const level = Math.floor(xp / 500) + 1;
  const progress = xp % 500;
  const qualifiedWeeks = new Map<string, number>();
  for (const session of sessions) {
    if (
      !session.exercises.some((exercise) =>
        exercise.sets.some((set) => set.completed),
      )
    )
      continue;
    const week = weekStart(session.startedAt);
    qualifiedWeeks.set(week, (qualifiedWeeks.get(week) ?? 0) + 1);
  }
  const valid = [...sessions]
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .filter((s) => s.exercises.some((e) => e.sets.some((x) => x.completed)));
  const allSets = valid.flatMap((s) =>
    s.exercises.flatMap((e) => e.sets.filter((x) => x.completed)),
  );
  const unique = new Set(
    valid.flatMap((s) =>
      s.exercises
        .filter((e) => e.sets.some((x) => x.completed))
        .map((e) => e.exerciseId),
    ),
  );
  const totalMiles = valid.reduce(
    (n, s) =>
      n +
      s.exercises
        .filter((e) => e.type === "distance")
        .flatMap((e) => e.sets.filter((x) => x.completed))
        .reduce((a, x) => a + (Number(x.miles) || 0), 0),
    0,
  );
  const late = valid.filter(
    (s) => new Date(s.startedAt).getHours() >= 21,
  ).length;
  const early = valid.filter(
    (s) => new Date(s.startedAt).getHours() < 7,
  ).length;
  const weekend = valid.filter((s) =>
    [0, 6].includes(new Date(s.startedAt).getDay()),
  ).length;
  const planks = valid.filter((s) =>
    s.exercises.some(
      (e) => /plank/i.test(e.exerciseId) && e.sets.some((x) => x.completed),
    ),
  ).length;
  const totalDuration = allSets.reduce(
    (n, x) => n + (Number(x.seconds) || 0),
    0,
  );
  const prs = rewards.filter((r) => r.recordBonus > 0).length;
  const qualifyingWeeks = [...qualifiedWeeks.values()].filter(
    (n) => n >= 3,
  ).length;
  const achievements = [
    ...[
      [1, "First Rep"],
      [5, "Finding Your Feet"],
      [10, "Regular Customer"],
      [25, "Habit Forming"],
      [50, "Half Century"],
      [100, "Built Different"],
      [250, "Iron Routine"],
      [500, "Living Legend"],
    ].map(([n, title]) => ({
      id: `workout-${n}`,
      title: String(title),
      detail: `Complete ${n} workouts`,
      unlocked: valid.length >= Number(n),
      category: "Training",
    })),
    ...[
      [25, "Getting Reps"],
      [100, "Century Club"],
      [250, "Set Collector"],
      [500, "Five Hundred"],
      [1000, "One Thousand Sets"],
    ].map(([n, title]) => ({
      id: `sets-${n}`,
      title: String(title),
      detail: `Log ${n} completed sets`,
      unlocked: allSets.length >= Number(n),
      category: "Training",
    })),
    ...[
      [5, "Explorer"],
      [10, "Variety Pack"],
      [25, "Jack of All Trades"],
      [50, "Movement Library"],
    ].map(([n, title]) => ({
      id: `unique-${n}`,
      title: String(title),
      detail: `Log ${n} different exercises`,
      unlocked: unique.size >= Number(n),
      category: "Variety",
    })),
    ...[
      [1, "Three-Peat"],
      [4, "Creature of Habit"],
      [12, "Unstoppable"],
      [26, "Half-Year Hero"],
      [52, "Year of Iron"],
    ].map(([n, title]) => ({
      id: `weeks-${n}`,
      title: String(title),
      detail: `Reach the weekly goal in ${n} weeks`,
      unlocked: qualifyingWeeks >= Number(n),
      category: "Consistency",
    })),
    ...[
      [1, "New Territory"],
      [5, "Record Breaker"],
      [10, "Progressive Overlord"],
      [25, "Plate Collector"],
    ].map(([n, title]) => ({
      id: `pr-${n}`,
      title: String(title),
      detail: `Complete ${n} workouts with a new weight or duration record`,
      unlocked: prs >= Number(n),
      category: "Strength",
    })),
    ...[
      [1, "Moonlight Shift"],
      [10, "Night Owl"],
      [25, "Midnight Department"],
    ].map(([n, title]) => ({
      id: `late-${n}`,
      title: String(title),
      detail: `Start ${n} workouts after 9 PM`,
      unlocked: late >= Number(n),
      category: "Hidden",
    })),
    ...[
      [1, "Early Bird"],
      [10, "Before the World Wakes"],
    ].map(([n, title]) => ({
      id: `early-${n}`,
      title: String(title),
      detail: `Start ${n} workouts before 7 AM`,
      unlocked: early >= Number(n),
      category: "Hidden",
    })),
    ...[
      [5, "Weekend Warrior"],
      [25, "Saturday Is Leg Day"],
    ].map(([n, title]) => ({
      id: `weekend-${n}`,
      title: String(title),
      detail: `Complete ${n} weekend workouts`,
      unlocked: weekend >= Number(n),
      category: "Hidden",
    })),
    ...[
      [1, "The Floor Is Lava"],
      [10, "Floor Inspector"],
      [25, "Plankton"],
    ].map(([n, title]) => ({
      id: `plank-${n}`,
      title: String(title),
      detail: `Complete ${n} sessions containing planks`,
      unlocked: planks >= Number(n),
      category: "Variety",
    })),
    ...[
      [1, "First Mile"],
      [10, "Road Work"],
      [25, "Road Trip"],
      [100, "Long Haul"],
    ].map(([n, title]) => ({
      id: `miles-${n}`,
      title: String(title),
      detail: `Log ${n} miles`,
      unlocked: totalMiles >= Number(n),
      category: "Endurance",
    })),
    ...[
      [300, "Five Minutes of Stillness"],
      [1800, "Half Hour Hero"],
      [3600, "Time Under Tension"],
    ].map(([n, title]) => ({
      id: `seconds-${n}`,
      title: String(title),
      detail: `Log ${Math.round(Number(n) / 60)} total minutes of timed exercises`,
      unlocked: totalDuration >= Number(n),
      category: "Endurance",
    })),
    ...[
      [2, "Level Two"],
      [5, "Level Five"],
      [10, "Double Digits"],
      [20, "Veteran"],
    ].map(([n, title]) => ({
      id: `level-${n}`,
      title: String(title),
      detail: `Reach level ${n}`,
      unlocked: level >= Number(n),
      category: "Levels",
    })),
  ];
  const achieved = achievements;
  return {
    xp,
    level,
    progress,
    nextLevelXp: 500,
    rewards,
    achievements: achieved,
  };
}

/** Weekly challenges are derived from the same completed sessions used for XP. */
export function weeklyChallenges(sessions: GameSession[], today = new Date()) {
  const sunday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - today.getDay(),
  );
  const nextSunday = new Date(sunday);
  nextSunday.setDate(nextSunday.getDate() + 7);
  const thisWeek = sessions.filter((session) => {
    const date = new Date(session.startedAt);
    return date >= sunday && date < nextSunday;
  });
  const active = thisWeek.filter((session) =>
    session.exercises.some((exercise) =>
      exercise.sets.some((set) => set.completed),
    ),
  );
  const sets = active.reduce(
    (total, session) =>
      total +
      session.exercises.reduce(
        (sum, exercise) =>
          sum + exercise.sets.filter((set) => set.completed).length,
        0,
      ),
    0,
  );
  const exercises = new Set(
    active.flatMap((session) =>
      session.exercises
        .filter((exercise) => exercise.sets.some((set) => set.completed))
        .map((exercise) => exercise.exerciseId),
    ),
  ).size;
  return [
    {
      id: "sessions",
      title: "Complete three sessions",
      current: active.length,
      target: 3,
      xp: 75,
    },
    {
      id: "sets",
      title: "Log 30 working sets",
      current: sets,
      target: 30,
      xp: 100,
    },
    {
      id: "variety",
      title: "Train eight different exercises",
      current: exercises,
      target: 8,
      xp: 100,
    },
  ];
}

export const LEVEL_TITLES: { level: number; title: string }[] = [
  { level: 1, title: "Initiate" },
  { level: 5, title: "Regular" },
  { level: 10, title: "Operator" },
  { level: 20, title: "Specialist" },
  { level: 35, title: "Veteran" },
  { level: 50, title: "Master" },
];
export function levelTitle(level: number) {
  return (
    [...LEVEL_TITLES].reverse().find((tier) => level >= tier.level)?.title ??
    "Initiate"
  );
}
