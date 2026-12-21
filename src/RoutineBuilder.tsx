import { useEffect, useMemo, useState } from "react";
import type { Exercise } from "./types/exercise";

interface RoutineExercise {
  exerciseId: string;
  sets: number;
  reps: string;
  weight: string;
  rest: number;
  trackingType?: "reps" | "duration" | "distance";
  durationSeconds?: number;
  distanceMiles?: number;
}
interface Routine {
  id: string;
  name: string;
  notes: string;
  exercises: RoutineExercise[];
  updatedAt: string;
}
const STORAGE_KEY = "forge:routines:v1";
const uid = () => crypto.randomUUID();
const nice = (s: string) =>
  s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
// Friendly labels for the UI; the original RepDB muscle identifiers remain unchanged.
const muscleGroups: Record<string, string> = {
  pectoralis_major: "Chest",
  pectoralis_minor: "Chest",
  latissimus_dorsi: "Back",
  rhomboids: "Back",
  trapezius: "Back",
  erector_spinae: "Back",
  teres_major: "Back",
  teres_minor: "Back",
  anterior_deltoid: "Shoulders",
  lateral_deltoid: "Shoulders",
  posterior_deltoid: "Shoulders",
  deltoids: "Shoulders",
  rotator_cuff: "Shoulders",
  supraspinatus: "Shoulders",
  infraspinatus: "Shoulders",
  subscapularis: "Shoulders",
  serratus_anterior: "Shoulders",
  biceps_brachii: "Biceps",
  brachialis: "Biceps",
  brachioradialis: "Biceps",
  triceps_brachii: "Triceps",
  forearm_flexors: "Forearms",
  forearm_extensors: "Forearms",
  quadriceps: "Quads",
  rectus_femoris: "Quads",
  vastus_lateralis: "Quads",
  vastus_medialis: "Quads",
  vastus_intermedius: "Quads",
  hamstrings: "Hamstrings",
  biceps_femoris: "Hamstrings",
  semitendinosus: "Hamstrings",
  semimembranosus: "Hamstrings",
  gluteus_maximus: "Glutes",
  gluteus_medius: "Glutes",
  gluteus_minimus: "Glutes",
  gastrocnemius: "Calves",
  soleus: "Calves",
  calves: "Calves",
  rectus_abdominis: "Abs / Core",
  transverse_abdominis: "Abs / Core",
  obliques: "Abs / Core",
  internal_obliques: "Abs / Core",
  external_obliques: "Abs / Core",
  hip_flexors: "Hips",
  abductors: "Hips",
  adductors: "Adductors",
};
const groupMuscle = (muscle: string) => muscleGroups[muscle] ?? nice(muscle);
const groupMuscles = (muscles: string[] = []) => [
  ...new Set(muscles.map(groupMuscle)),
];
const exerciseGroups = (ex: Exercise) => {
  const primary = groupMuscles(ex.primary_muscles);
  const secondary = groupMuscles(ex.secondary_muscles).filter(
    (group) => !primary.includes(group),
  );
  return { primary, secondary };
};
// Static holds default to duration; users can override per routine exercise.
function defaultTracking(ex?: Exercise): "reps" | "duration" | "distance" {
  if (!ex) return "reps";
  const name = ex.name_en.toLowerCase();
  if (
    /\b(walk|walking|run|running|jog|jogging|hike|hiking|treadmill)\b/.test(
      name,
    )
  )
    return "distance";
  if (
    /plank|wall sit|dead hang|static hold|isometric hold|hollow hold|l-sit|\bhold\b/.test(
      name,
    )
  )
    return "duration";
  if (ex.force_type === "static" && !/stretch/.test(ex.category ?? ""))
    return "duration";
  return "reps";
}
const makeRoutineExercise = (
  exerciseId: string,
  ex?: Exercise,
): RoutineExercise => ({
  exerciseId,
  sets: 3,
  reps: "8",
  weight: "",
  rest: 90,
  trackingType: defaultTracking(ex),
  durationSeconds: 60,
  distanceMiles: 1,
});
function readRoutines(): Routine[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(data) ? (data as Routine[]) : [];
  } catch {
    return [];
  }
}
const makeRoutine = (): Routine => ({
  id: uid(),
  name: "New routine",
  notes: "",
  exercises: [],
  updatedAt: new Date().toISOString(),
});
function movementImages(exercise?: Exercise): string[] {
  const flat = exercise?.images?.flat;
  if (!flat) return [];
  const paths =
    typeof flat === "string"
      ? [flat]
      : Array.isArray(flat)
        ? flat
        : [flat.start, flat.peak, flat.main].filter((v): v is string =>
            Boolean(v),
          );
  return [...new Set(paths)].map((path) => "/" + path.replace(/^\/+/, ""));
}

export function RoutineBuilder({
  exercises,
  addExerciseId,
  onAddHandled,
}: {
  exercises: Exercise[];
  addExerciseId: string | null;
  onAddHandled: () => void;
}) {
  const [routines, setRoutines] = useState<Routine[]>(readRoutines);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const lookup = useMemo(
    () => new Map(exercises.map((e) => [e.id, e])),
    [exercises],
  );
  const current = routines.find((r) => r.id === editingId);
  const results = useMemo(
    () =>
      exercises
        .filter((e) =>
          [
            e.name_en,
            ...(e.primary_muscles || []),
            ...(e.secondary_muscles || []),
            ...groupMuscles([
              ...(e.primary_muscles || []),
              ...(e.secondary_muscles || []),
            ]),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
        )
        .slice(0, 35),
    [exercises, query],
  );
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(routines));
    window.dispatchEvent(new Event("forge:routines-updated"));
  }, [routines]);
  useEffect(() => {
    if (!addExerciseId) return;
    if (!lookup.has(addExerciseId)) {
      onAddHandled();
      return;
    }
    const target =
      editingId && routines.some((r) => r.id === editingId)
        ? editingId
        : routines[0]?.id;
    const item = makeRoutineExercise(addExerciseId, lookup.get(addExerciseId));
    if (target) {
      setRoutines((prev) =>
        prev.map((r) =>
          r.id === target &&
          !r.exercises.some((e) => e.exerciseId === addExerciseId)
            ? {
                ...r,
                updatedAt: new Date().toISOString(),
                exercises: [...r.exercises, item],
              }
            : r,
        ),
      );
      setEditingId(target);
    } else {
      const r = makeRoutine();
      r.exercises.push(item);
      setRoutines((prev) => [...prev, r]);
      setEditingId(r.id);
    }
    onAddHandled();
  }, [addExerciseId, lookup, editingId, routines, onAddHandled]);
  const create = () => {
    const r = makeRoutine();
    setRoutines((prev) => [...prev, r]);
    setEditingId(r.id);
    setShowPicker(false);
  };
  const update = (id: string, patch: Partial<Routine>) =>
    setRoutines((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, ...patch, updatedAt: new Date().toISOString() }
          : r,
      ),
    );
  const updateExercise = (index: number, patch: Partial<RoutineExercise>) => {
    if (current)
      update(current.id, {
        exercises: current.exercises.map((e, i) =>
          i === index ? { ...e, ...patch } : e,
        ),
      });
  };
  const add = (id: string) => {
    if (!current || current.exercises.some((e) => e.exerciseId === id)) return;
    update(current.id, {
      exercises: [
        ...current.exercises,
        makeRoutineExercise(id, lookup.get(id)),
      ],
    });
    setShowPicker(false);
    setQuery("");
  };
  const duplicate = () => {
    if (!current) return;
    const copy = {
      ...current,
      id: uid(),
      name: `${current.name} (copy)`,
      exercises: current.exercises.map((e) => ({ ...e })),
      updatedAt: new Date().toISOString(),
    };
    setRoutines((prev) => [...prev, copy]);
    setEditingId(copy.id);
  };
  const remove = () => {
    if (
      !current ||
      !window.confirm(`Delete “${current.name}”? This cannot be undone.`)
    )
      return;
    const remaining = routines.filter((r) => r.id !== current.id);
    setRoutines(remaining);
    setEditingId(null);
  };
  const move = (index: number, offset: number) => {
    if (
      !current ||
      index + offset < 0 ||
      index + offset >= current.exercises.length
    )
      return;
    const next = [...current.exercises];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    update(current.id, { exercises: next });
  };
  const organizeRoutine = () => {
    if (!current) return;
    const priority = (item: RoutineExercise) => {
      const ex = lookup.get(item.exerciseId);
      const name = (ex?.name_en ?? "").toLowerCase();
      const category = String(ex?.category ?? "").toLowerCase();
      const equipment = `${[ex?.equipment].flat().join(" ")} ${name}`.toLowerCase();
      const mobility =
        /stretch|mobility|warm.?up|foam roll|90\/90|dynamic/.test(name) ||
        /stretch|mobility/.test(category);
      const cardio =
        /bike|treadmill|running|jog|elliptical|rowing machine|jump rope|cardio/.test(name) ||
        /cardio/.test(category);
      const equipmentOrder = /barbell/.test(equipment)
        ? 0
        : /dumbbell/.test(equipment)
          ? 1
          : /cable/.test(equipment)
            ? 2
            : /machine/.test(equipment)
              ? 3
              : 4;
      // Count each muscle group once, including both primary and secondary targets.
      const groups = ex ? exerciseGroups(ex) : { primary: [], secondary: [] };
      const muscleCount = groups.primary.length + groups.secondary.length;
      return { categoryOrder: mobility ? 0 : cardio ? 2 : 1, muscleCount, equipmentOrder };
    };
    update(current.id, {
      exercises: [...current.exercises].sort((a, b) => {
        const first = priority(a);
        const second = priority(b);
        return first.categoryOrder - second.categoryOrder ||
          (first.categoryOrder === 1 ? second.muscleCount - first.muscleCount : 0) ||
          first.equipmentOrder - second.equipmentOrder;
      }),
    });
  };
  const coverage = useMemo(() => {
    const map = new Map<string, { direct: number; secondary: number }>();
    if (!current) return [];
    for (const item of current.exercises) {
      const ex = lookup.get(item.exerciseId);
      if (!ex || ex.category !== "strength") continue;
      const { primary, secondary } = exerciseGroups(ex);
      for (const m of primary) {
        const row = map.get(m) || { direct: 0, secondary: 0 };
        row.direct += item.sets;
        map.set(m, row);
      }
      for (const m of secondary) {
        const row = map.get(m) || { direct: 0, secondary: 0 };
        row.secondary += item.sets;
        map.set(m, row);
      }
    }
    return [...map.entries()].sort(
      (a, b) => b[1].direct - a[1].direct || b[1].secondary - a[1].secondary,
    );
  }, [current, lookup]);
  return (
    <section className="routines-page routine-v2">
      <div className="routine-heading">
        <div>
          <h1>My routines</h1>
          <p>Create and edit your training sessions.</p>
        </div>
        <button className="forge-primary" onClick={create}>
          + New routine
        </button>
      </div>
      <div className="routine-switcher">
        <div className="routine-switcher-title">
          <strong>Saved routines</strong>
          <span>{routines.length}</span>
        </div>
        <div className="routine-switcher-items">
          {routines.map((r) => (
            <button
              key={r.id}
              className={`routine-chip ${editingId === r.id ? "selected" : ""}`}
              onClick={() => {
                setEditingId(editingId === r.id ? null : r.id);
                setShowPicker(false);
              }}
            >
              <strong>{r.name}</strong>
              <small>
                {r.exercises.length} exercises ·{" "}
                {r.exercises.reduce((total, item) => total + item.sets, 0)} sets
                · {editingId === r.id ? "Close" : "Open to edit"}
              </small>
            </button>
          ))}
          {!routines.length && (
            <span className="routine-empty-inline">
              Create your first routine to get started.
            </span>
          )}
        </div>
      </div>
      {!current ? (
        <div className="routine-empty editor-empty">
          <h2>Choose a routine</h2>
          <p>
            Tap a saved routine above to open its editor, or create a new one.
          </p>
        </div>
      ) : (
        <>
          <div className="routine-focus-header">
            <div className="routine-focus-copy">
              <label
                className="routine-name-label"
                htmlFor="forge-routine-name"
              >
                ROUTINE NAME · TAP TO EDIT
              </label>
              <input
                id="forge-routine-name"
                aria-label="Routine name"
                className="routine-title-input"
                value={current.name}
                maxLength={80}
                onChange={(e) => update(current.id, { name: e.target.value })}
                placeholder="Routine name"
              />
            </div>
            <details className="routine-edit-actions">
              <summary>Routine options</summary>
              <div className="routine-focus-actions">
                <button className="forge-secondary" onClick={duplicate}>
                  Duplicate
                </button>
                <button className="routine-delete" onClick={remove}>
                  Delete
                </button>
              </div>
            </details>
          </div>
          <div className="routine-workspace">
            <div className="routine-main-column">
              <div className="routine-section-head">
                <h2>Exercises</h2>
                <button
                  type="button"
                  className="forge-organize-routine"
                  onClick={organizeRoutine}
                  title="Put compound movements first, then isolation, grouped by equipment"
                >
                  Organize order
                </button>
              </div>
              {current.exercises.map((item, index) => {
                const ex = lookup.get(item.exerciseId);
                const images = movementImages(ex);
                return (
                  <article
                    className="routine-exercise"
                    key={`${item.exerciseId}-${index}`}
                  >
                    <div className="routine-exercise-head">
                      <span className="routine-index">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div className="routine-exercise-info">
                        <div className="routine-exercise-name">
                          {ex?.name_en || "Unknown exercise"}
                        </div>
                        <div className="routine-exercise-type">
                          {nice(ex?.category || "Exercise")} ·{" "}
                          {nice(ex?.body_part || "Full body")}
                        </div>
                      </div>
                      <div className="routine-move">
                        <button
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                          aria-label="Move exercise up"
                        >
                          ↑
                        </button>
                        <button
                          disabled={index === current.exercises.length - 1}
                          onClick={() => move(index, 1)}
                          aria-label="Move exercise down"
                        >
                          ↓
                        </button>
                        <button
                          onClick={() =>
                            update(current.id, {
                              exercises: current.exercises.filter(
                                (_, i) => i !== index,
                              ),
                            })
                          }
                          aria-label="Remove exercise"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div className="routine-exercise-content routine-exercise-content-v3">
                      <div className="routine-positions">
                        {images.length ? (
                          images.slice(0, 2).map((url, i) => (
                            <figure className="routine-position" key={url}>
                              <div className="routine-position-image">
                                <img
                                  src={url}
                                  alt={`${ex?.name_en} ${images.length > 1 ? (i === 0 ? "start" : "finish") : "demonstration"}`}
                                  loading="lazy"
                                />
                              </div>
                              {images.length > 1 && (
                                <figcaption>
                                  {i === 0 ? "Start" : "Finish"}
                                </figcaption>
                              )}
                            </figure>
                          ))
                        ) : (
                          <div className="routine-image-missing">
                            No movement illustration available
                          </div>
                        )}
                      </div>
                      <div className="routine-muscles-compact">
                        <div className="routine-muscle-group">
                          <strong>Primary</strong>
                          <div>
                            {ex?.primary_muscles?.length ? (
                              exerciseGroups(ex).primary.map((m) => (
                                <span className="routine-muscle-tag" key={m}>
                                  {m}
                                </span>
                              ))
                            ) : (
                              <span className="routine-muted">
                                Not specified
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="routine-muscle-group secondary">
                          <strong>Secondary</strong>
                          <div>
                            {ex?.secondary_muscles?.length ? (
                              exerciseGroups(ex).secondary.map((m) => (
                                <span className="routine-muscle-tag" key={m}>
                                  {m}
                                </span>
                              ))
                            ) : (
                              <span className="routine-muted">None listed</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="routine-tracking-select">
                        <label htmlFor={`tracking-${index}`}>TRACK BY</label>
                        <select
                          id={`tracking-${index}`}
                          value={item.trackingType ?? defaultTracking(ex)}
                          onChange={(e) =>
                            updateExercise(index, {
                              trackingType: e.target.value as
                                | "reps"
                                | "duration"
                                | "distance",
                            })
                          }
                        >
                          <option value="reps">Repetitions</option>
                          <option value="duration">Duration</option>
                          <option value="distance">Distance</option>
                        </select>
                      </div>
                      <div className="routine-values routine-values-v3">
                        <label>
                          SETS
                          <input
                            type="number"
                            min="1"
                            max="20"
                            value={item.sets}
                            onChange={(e) =>
                              updateExercise(index, {
                                sets: Math.max(
                                  1,
                                  Math.min(20, Number(e.target.value) || 1),
                                ),
                              })
                            }
                          />
                        </label>
                        {(item.trackingType ?? defaultTracking(ex)) ===
                        "duration" ? (
                          <>
                            <label>
                              MINUTES
                              <input
                                type="number"
                                min="0"
                                max="999"
                                value={Math.floor(
                                  (item.durationSeconds ?? 60) / 60,
                                )}
                                onChange={(e) =>
                                  updateExercise(index, {
                                    durationSeconds: Math.max(
                                      0,
                                      Math.min(
                                        999 * 60 + 59,
                                        (Number(e.target.value) || 0) * 60 +
                                          ((item.durationSeconds ?? 60) % 60),
                                      ),
                                    ),
                                  })
                                }
                              />
                            </label>
                            <label>
                              SECONDS
                              <input
                                type="number"
                                min="0"
                                max="59"
                                value={(item.durationSeconds ?? 60) % 60}
                                onChange={(e) =>
                                  updateExercise(index, {
                                    durationSeconds:
                                      Math.floor(
                                        (item.durationSeconds ?? 60) / 60,
                                      ) *
                                        60 +
                                      Math.max(
                                        0,
                                        Math.min(
                                          59,
                                          Number(e.target.value) || 0,
                                        ),
                                      ),
                                  })
                                }
                              />
                            </label>
                          </>
                        ) : (item.trackingType ?? defaultTracking(ex)) ===
                          "distance" ? (
                          <>
                            <label>
                              DISTANCE (MI)
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={item.distanceMiles ?? 1}
                                onChange={(e) =>
                                  updateExercise(index, {
                                    distanceMiles: Math.max(
                                      0,
                                      Number(e.target.value) || 0,
                                    ),
                                  })
                                }
                              />
                            </label>
                          </>
                        ) : (
                          <label>
                            TARGET REPS
                            <input
                              value={item.reps}
                              maxLength={20}
                              onChange={(e) =>
                                updateExercise(index, { reps: e.target.value })
                              }
                              placeholder="8"
                            />
                          </label>
                        )}
                        {(item.trackingType ?? defaultTracking(ex)) !==
                          "distance" && (
                          <label>
                            WEIGHT (LB)
                            <input
                              type="number"
                              min="0"
                              step="2.5"
                              value={item.weight}
                              onChange={(e) =>
                                updateExercise(index, {
                                  weight: e.target.value,
                                })
                              }
                              placeholder="Optional"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
              <button
                className="routine-add-bottom"
                onClick={() => setShowPicker((v) => !v)}
              >
                {showPicker ? "× Close exercise search" : "+ Add exercise"}
              </button>
              {showPicker && (
                <div className="routine-picker">
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search exercises or muscles…"
                    aria-label="Search exercises"
                  />
                  <div className="routine-picker-results">
                    {results.map((e) => (
                      <button
                        key={e.id}
                        disabled={current.exercises.some(
                          (x) => x.exerciseId === e.id,
                        )}
                        onClick={() => add(e.id)}
                      >
                        <span>
                          {e.name_en}
                          <small>
                            {groupMuscles(e.primary_muscles || [])
                              .slice(0, 3)
                              .join(" · ")}
                          </small>
                        </span>
                        <b>
                          {current.exercises.some((x) => x.exerciseId === e.id)
                            ? "Added"
                            : "+"}
                        </b>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <details className="routine-extra-details">
              <summary>Muscle coverage & notes</summary>
              <aside className="routine-insights routine-insights-v3">
                <div className="routine-insights-head">
                  <span className="eyebrow">ROUTINE COVERAGE</span>
                  <h2>Muscle coverage</h2>
                  <p>
                    Primary work across this routine. Secondary involvement is
                    listed separately.
                  </p>
                </div>
                {coverage.length ? (
                  <>
                    <div className="routine-coverage-list">
                      {coverage
                        .filter(([, amount]) => amount.direct > 0)
                        .slice(0, 8)
                        .map(([muscle, amount]) => (
                          <div className="routine-coverage-row" key={muscle}>
                            <span className="routine-coverage-name">
                              {muscle}
                            </span>
                            <strong>{amount.direct} sets</strong>
                          </div>
                        ))}
                    </div>
                    {coverage.some(([, amount]) => amount.secondary > 0) && (
                      <details className="routine-secondary-details">
                        <summary>
                          Secondary groups (
                          {
                            coverage.filter(
                              ([, amount]) => amount.secondary > 0,
                            ).length
                          }
                          )
                        </summary>
                        <div>
                          {coverage
                            .filter(([, amount]) => amount.secondary > 0)
                            .map(([muscle, amount]) => (
                              <div key={muscle}>
                                <span>{muscle}</span>
                                <span>{amount.secondary} sets involved</span>
                              </div>
                            ))}
                        </div>
                      </details>
                    )}
                    <p className="routine-coverage-note">
                      Estimated from exercise mappings. These counts do not
                      measure recovery or growth.
                    </p>
                  </>
                ) : (
                  <div className="routine-empty">
                    Add strength exercises to see muscle coverage.
                  </div>
                )}
                <label className="routine-notes-label">
                  ROUTINE NOTES
                  <textarea
                    rows={3}
                    value={current.notes}
                    onChange={(e) =>
                      update(current.id, { notes: e.target.value })
                    }
                    placeholder="Optional focus or reminders"
                  />
                </label>
              </aside>
            </details>
          </div>
        </>
      )}
      <footer className="page-footer">
        FORGE / A FULCRUM PROJECT{" "}
        <span>
          EXERCISE DATA BY{" "}
          <a href="https://repdb.co" target="_blank" rel="noreferrer">
            REPDB
          </a>
        </span>
      </footer>
    </section>
  );
}
