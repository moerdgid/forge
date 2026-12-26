import type { TrainingSession, TrainingExercise } from "./trainingInsights";

export type SessionComparison = {
  label: "Heavier" | "Lighter" | "Consistent" | "Mixed";
  message: string;
  higher: number;
  lower: number;
  comparable: number;
};

const positive = (value: string) => Math.max(0, Number(value) || 0);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
function strengthMetrics(exercises: TrainingExercise[]) {
  const merged = new Map<string, { weight: number; sets: number; reps: number }>();
  for (const exercise of exercises) {
    if (exercise.type !== "reps") continue;
    const sets = exercise.sets.filter(set => set.completed && positive(set.reps) > 0);
    if (!sets.length) continue;
    const row = merged.get(exercise.exerciseId) ?? { weight: 0, sets: 0, reps: 0 };
    row.weight += sets.reduce((sum, set) => sum + positive(set.weight), 0);
    row.sets += sets.length;
    row.reps += sets.reduce((sum, set) => sum + positive(set.reps), 0);
    merged.set(exercise.exerciseId, row);
  }
  for (const row of merged.values()) row.weight /= row.sets;
  return merged;
}

/** Compare only like-for-like strength exercises against up to three recent sessions.
 * Each exercise gets one vote; opposing weight and set-count changes are mixed.
 * Reps break ties when weight and set count are unchanged.
 * No history, no label. Past workouts never use future sessions as a baseline.
 */
export function compareSession(session: TrainingSession, history: TrainingSession[]): SessionComparison | null {
  const start = Date.parse(session.startedAt);
  if (!Number.isFinite(start)) return null;
  const recent = history.filter(prior => {
    const date = Date.parse(prior.startedAt);
    return prior.id !== session.id && date < start && start - date <= 30 * 86400000 &&
      (!prior.finishedAt || Date.parse(prior.finishedAt) <= start);
  }).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .map(prior => strengthMetrics(prior.exercises));

  let higher = 0, lower = 0, steady = 0, comparable = 0;
  for (const [id, current] of strengthMetrics(session.exercises)) {
    const previous = recent.flatMap(metrics => {
      const row = metrics.get(id);
      return row ? [row] : [];
    }).slice(0, 3);
    if (!previous.length) continue;
    comparable++;
    // Ignore negligible weight differences caused by averaging sets.
    const weight = current.weight - median(previous.map(row => row.weight));
    const sets = current.sets - median(previous.map(row => row.sets));
    const reps = current.reps - median(previous.map(row => row.reps));
    const votes = [Math.abs(weight) < 0.5 ? 0 : Math.sign(weight), Math.sign(sets)];
    if (votes[0] === 0 && votes[1] === 0) votes.push(Math.sign(reps));
    if (votes.some(v => v > 0) && !votes.some(v => v < 0)) higher++;
    else if (votes.some(v => v < 0) && !votes.some(v => v > 0)) lower++;
    else if (votes.every(v => v === 0)) steady++;
  }
  if (!comparable) return null;
  const label = higher > comparable / 2 ? "Heavier" : lower > comparable / 2 ? "Lighter" :
    steady === comparable ? "Consistent" : "Mixed";
  const message = label === "Heavier" ? "Most comparable lifts were heavier or higher-volume than your recent sessions." :
    label === "Lighter" ? "Most comparable lifts were lighter or lower-volume. Recovery sessions count, too." :
    label === "Consistent" ? "You matched your recent weights, sets and reps." :
    "Some lifts moved up, others held steady or down. A mixed session compared with recent training.";
  return { label, message, higher, lower, comparable };
}
