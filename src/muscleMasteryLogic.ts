import type { Exercise } from "./types/exercise";
import type { GameSession } from "./gamification";

export const MUSCLE_GROUPS = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Core",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

const aliases: Record<string, MuscleGroup> = {
  pectoralis_major: "Chest",
  pectoralis_minor: "Chest",
  chest: "Chest",
  latissimus_dorsi: "Back",
  rhomboids: "Back",
  trapezius: "Back",
  erector_spinae: "Back",
  back: "Back",
  anterior_deltoid: "Shoulders",
  lateral_deltoid: "Shoulders",
  posterior_deltoid: "Shoulders",
  deltoids: "Shoulders",
  shoulders: "Shoulders",
  biceps_brachii: "Biceps",
  brachialis: "Biceps",
  brachioradialis: "Biceps",
  biceps: "Biceps",
  triceps_brachii: "Triceps",
  triceps: "Triceps",
  rectus_abdominis: "Core",
  obliques: "Core",
  transverse_abdominis: "Core",
  abdominals: "Core",
  abs: "Core",
  core: "Core",
  quadriceps: "Quads",
  rectus_femoris: "Quads",
  vastus_lateralis: "Quads",
  vastus_medialis: "Quads",
  hamstrings: "Hamstrings",
  biceps_femoris: "Hamstrings",
  gluteus_maximus: "Glutes",
  gluteus_medius: "Glutes",
  gluteus_minimus: "Glutes",
  glutes: "Glutes",
  gastrocnemius: "Calves",
  soleus: "Calves",
  calves: "Calves",
};
const normalize = (muscle: string): MuscleGroup | undefined =>
  aliases[muscle.toLowerCase().replace(/[\s/-]+/g, "_")];

export type Mastery = {
  group: MuscleGroup;
  xp: number;
  level: number;
  progress: number;
  nextLevelXp: number;
  primarySets: number;
  secondarySets: number;
};
const LEVEL_XP = 150;

/** Deterministic activity-based mastery. Multiple anatomy labels within a group count only once per set. */
export function calculateMuscleMastery(
  history: GameSession[],
  exercises: Exercise[],
): Mastery[] {
  const catalog = new Map((exercises ?? []).map((exercise) => [exercise.id, exercise]));
  const totals = new Map<
    MuscleGroup,
    { xp: number; primarySets: number; secondarySets: number }
  >();
  for (const group of MUSCLE_GROUPS)
    totals.set(group, { xp: 0, primarySets: 0, secondarySets: 0 });

  for (const session of history ?? []) {
    for (const entry of session.exercises ?? []) {
      const completedSets = (entry.sets ?? []).filter((set) => set.completed).length;
      if (!completedSets) continue;
      const exercise = catalog.get(entry.exerciseId);
      if (!exercise) continue;
      const primary = new Set(
        (exercise.primary_muscles ?? [])
          .map(normalize)
          .filter((group): group is MuscleGroup => Boolean(group)),
      );
      const secondary = new Set(
        (exercise.secondary_muscles ?? [])
          .map(normalize)
          .filter((group): group is MuscleGroup => Boolean(group)),
      );
      for (const group of primary) {
        const item = totals.get(group)!;
        item.xp += completedSets * 12;
        item.primarySets += completedSets;
      }
      for (const group of secondary) {
        if (primary.has(group)) continue;
        const item = totals.get(group)!;
        item.xp += completedSets * 5;
        item.secondarySets += completedSets;
      }
    }
  }
  return MUSCLE_GROUPS.map((group) => {
    const item = totals.get(group)!;
    return {
      group,
      ...item,
      level: Math.floor(item.xp / LEVEL_XP) + 1,
      progress: item.xp % LEVEL_XP,
      nextLevelXp: LEVEL_XP,
    };
  });
}
