import { gameStats } from "./gamification";
import { progressionFor, weeklyStreak } from "./trainingInsights";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Exercise } from "./types/exercise";
import "./WorkoutTracker.css";

type TrackingType = "reps" | "duration" | "distance";
type RoutineItem = {
  exerciseId: string;
  sets: number;
  reps: string;
  weight: string;
  trackingType?: TrackingType;
  durationSeconds?: number;
  distanceMiles?: number;
};
type Routine = { id: string; name: string; exercises: RoutineItem[] };
type LoggedSet = {
  id: string;
  completed: boolean;
  reps: string;
  weight: string;
  seconds: string;
  miles: string;
  touched?: boolean;
};
type SessionExercise = {
  exerciseId: string;
  name: string;
  type: TrackingType;
  sets: LoggedSet[];
};
type Session = {
  id: string;
  routineId: string;
  routineName: string;
  startedAt: string;
  finishedAt?: string;
  exercises: SessionExercise[];
};


function CelebrationConfetti({ sessionId }: { sessionId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let frame = 0;
    let started = 0;
    const colors = ["#c47e68", "#91a78d", "#e5c9a1", "#d5d2c9", "#e8a77c"];
    const particles = Array.from({ length: 160 }, () => ({
      x: Math.random(),
      y: -Math.random() * 0.85,
      speed: 0.16 + Math.random() * 0.32,
      sway: 12 + Math.random() * 35,
      phase: Math.random() * Math.PI * 2,
      spin: Math.random() * Math.PI * 2,
      spinSpeed: 2 + Math.random() * 8,
      size: 4 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (timestamp: number) => {
      if (!started) started = timestamp;
      const seconds = (timestamp - started) / 1000;
      const width = window.innerWidth;
      const height = window.innerHeight;
      ctx.clearRect(0, 0, width, height);
      for (const particle of particles) {
        const y = (particle.y + seconds * particle.speed) * height;
        if (y < -20 || y > height + 20) continue;
        const x = particle.x * width + Math.sin(seconds * 3 + particle.phase) * particle.sway;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(particle.spin + seconds * particle.spinSpeed);
        ctx.fillStyle = particle.color;
        ctx.globalAlpha = seconds > 3.5 ? Math.max(0, (4.5 - seconds)) : 0.95;
        ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * 1.5);
        ctx.restore();
      }
      if (seconds < 4.5) frame = requestAnimationFrame(draw);
      else ctx.clearRect(0, 0, width, height);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [sessionId]);

  return createPortal(
    <canvas ref={canvasRef} className="forge-confetti-canvas" aria-hidden="true" />,
    document.body,
  );
}

const MUSCLE_LABELS: Record<string, string> = {
  pectoralis_major: "Chest", pectoralis_minor: "Chest", triceps_brachii: "Triceps",
  biceps_brachii: "Biceps", brachialis: "Biceps", brachioradialis: "Forearms",
  latissimus_dorsi: "Back", rhomboids: "Back", trapezius: "Back", erector_spinae: "Back",
  anterior_deltoid: "Shoulders", lateral_deltoid: "Shoulders", posterior_deltoid: "Shoulders",
  rectus_abdominis: "Abs / Core", transverse_abdominis: "Abs / Core", obliques: "Abs / Core",
  quadriceps: "Quads", hamstrings: "Hamstrings", gluteus_maximus: "Glutes",
  gluteus_medius: "Glutes", gluteus_minimus: "Glutes", gastrocnemius: "Calves",
  soleus: "Calves", hip_flexors: "Hips", adductors: "Hips", abductors: "Hips",
};

function lookupForCompletion(exercises: Exercise[]) { return new Map(exercises.map(ex => [ex.id, ex])); }

function completionInsights(session: Session, history: Session[], lookup: Map<string, Exercise>) {
  const coverage = new Map<string, { direct: number; secondary: number }>();
  let volume = 0;
  let distance = 0;
  let duration = 0;
  const improvements: { name: string; before: number; after: number; unit: string; isRecord: boolean }[] = [];
  for (const item of session.exercises) {
    const completed = item.sets.filter(set => set.completed);
    if (!completed.length) continue;
    const info = lookup.get(item.exerciseId);
    const addMuscles = (muscles: string[], kind: "direct" | "secondary") => {
      const labels = new Set(muscles.map(m => MUSCLE_LABELS[m] ?? m.replaceAll("_", " ")));
      for (const label of labels) {
        const entry = coverage.get(label) ?? { direct: 0, secondary: 0 };
        entry[kind] += completed.length;
        coverage.set(label, entry);
      }
    };
    if (info) { addMuscles(info.primary_muscles ?? [], "direct"); addMuscles(info.secondary_muscles ?? [], "secondary"); }
    for (const set of completed) {
      if (item.type === "reps") volume += (Number(set.weight) || 0) * (Number(set.reps) || 0);
      if (item.type === "distance") distance += Number(set.miles) || 0;
      if (item.type === "duration") duration += Number(set.seconds) || 0;
    }
    const metric = (set: LoggedSet) => item.type === "reps" ? Number(set.weight) : item.type === "duration" ? Number(set.seconds) : Number(set.miles);
    const current = Math.max(0, ...completed.map(metric));
    const earlier = history.filter(old => old.id !== session.id && new Date(old.startedAt).getTime() < new Date(session.startedAt).getTime())
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
      .flatMap(old => old.exercises.filter(ex => ex.exerciseId === item.exerciseId && ex.type === item.type));
    const previous = earlier[0];
    const previousBest = previous ? Math.max(0, ...previous.sets.filter(set => set.completed).map(metric)) : 0;
    const allTimeBest = Math.max(0, ...earlier.flatMap(ex => ex.sets.filter(set => set.completed).map(metric)));
    if (current > 0 && previousBest > 0 && current > previousBest) improvements.push({
      name: item.name, before: previousBest, after: current,
      unit: item.type === "reps" ? "lb" : item.type === "duration" ? "sec" : "mi",
      isRecord: current > allTimeBest,
    });
  }
  return {
    muscles: [...coverage.entries()].sort((a, b) => b[1].direct - a[1].direct || b[1].secondary - a[1].secondary).slice(0, 6),
    volume, distance, duration, improvements,
  };
}

const ROUTINES_KEY = "forge:routines:v1";
const ACTIVE_KEY = "forge:active-workout:v1";
const HISTORY_KEY = "forge:workout-history:v1";
const uid = () => crypto.randomUUID();

function readStorage<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function defaultType(exercise?: Exercise): TrackingType {
  if (!exercise) return "reps";
  if (/\b(walk|walking|run|running|jog|jogging|hike|hiking|treadmill)\b/i.test(exercise.name_en)) return "distance";
  if (/plank|wall sit|dead hang|static hold|isometric hold|hollow hold|l-sit|\bhold\b/i.test(exercise.name_en)) return "duration";
  if (exercise.force_type === "static" && exercise.category !== "stretching") return "duration";
  return "reps";
}

function newSession(routine: Routine, lookup: Map<string, Exercise>): Session {
  return {
    id: uid(),
    routineId: routine.id,
    routineName: routine.name,
    startedAt: new Date().toISOString(),
    exercises: routine.exercises.map((item) => {
      const exercise = lookup.get(item.exerciseId);
      const type = item.trackingType ?? defaultType(exercise);
      const suggestedReps = item.reps.match(/\d+/)?.[0] ?? "8";
      return {
        exerciseId: item.exerciseId,
        name: exercise?.name_en ?? "Unknown exercise",
        type,
        sets: Array.from({ length: Math.max(1, item.sets) }, () => ({
          id: uid(),
          completed: false,
          reps: suggestedReps,
          weight: item.weight || "",
          seconds: String(item.durationSeconds ?? 60),
          miles: String(item.distanceMiles ?? 1),
          touched: false,
        })),
      };
    }),
  };
}

export function WorkoutTracker({ exercises, onDone }: { exercises: Exercise[]; mode?: "workout" | "history"; onDone?: () => void }) {
  const [routines, setRoutines] = useState<Routine[]>(() => readStorage(ROUTINES_KEY, []));
  const [active, setActive] = useState<Session | null>(() => readStorage(ACTIVE_KEY, null));
  const [history, setHistory] = useState<Session[]>(() => readStorage(HISTORY_KEY, []));
  const [selectedRoutine, setSelectedRoutine] = useState("");
  const [showExercisePicker, setShowExercisePicker] = useState(false);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [completedSummary, setCompletedSummary] = useState<Session | null>(null);
  const streak = weeklyStreak(history);
  const completionStreak = weeklyStreak(history);
  const game = gameStats(history);
  const completedReward = completedSummary ? game.rewards.find((reward) => reward.sessionId === completedSummary.id) : undefined;
  const completion = completedSummary ? completionInsights(completedSummary, history, lookupForCompletion(exercises)) : null;
  const lookup = useMemo(() => new Map(exercises.map((exercise) => [exercise.id, exercise])), [exercises]);

  useEffect(() => {
    const refresh = () => setRoutines(readStorage(ROUTINES_KEY, []));
    window.addEventListener("focus", refresh);
    window.addEventListener("forge:routines-updated", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("forge:routines-updated", refresh);
    };
  }, []);

  useEffect(() => {
    if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
    else localStorage.removeItem(ACTIVE_KEY);
  }, [active]);

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  }, [history]);

  const completedSets = active?.exercises.reduce((sum, item) => sum + item.sets.filter((set) => set.completed).length, 0) ?? 0;
  const totalSets = active?.exercises.reduce((sum, item) => sum + item.sets.length, 0) ?? 0;

  const previousSets = (exerciseId: string) => history.flatMap(session => session.exercises.filter(item => item.exerciseId === exerciseId)).at(0)?.sets ?? [];
  const availableExercises = exercises.filter(ex => ex.name_en.toLowerCase().includes(exerciseQuery.toLowerCase())).slice(0, 30);

  function startWorkout() {
    const routine = routines.find((item) => item.id === selectedRoutine) ?? routines[0];
    if (!routine || !routine.exercises.length) return;
    const session = newSession(routine, lookup);
    session.exercises.forEach(item => {
      const prior = previousSets(item.exerciseId);
      item.sets.forEach((set, index) => {
        const previous = prior[index] ?? prior.at(-1);
        // Keep prior values as placeholders rather than silently logging them.
        void previous;
        set.reps = "";
        set.weight = "";
        set.seconds = "";
        set.miles = "";
      });
    });
    setActive(session);
  }

  function addSet(exerciseIndex: number) {
    setActive((previous) => previous ? {
      ...previous,
      exercises: previous.exercises.map((exercise, index) => {
        if (index !== exerciseIndex) return exercise;
        return { ...exercise, sets: [...exercise.sets, {
          id: uid(), completed: false, reps: "",
          weight: "", seconds: "", miles: "", touched: false,
        }] };
      }),
    } : null);
  }

  function enterSet(exerciseIndex: number, setId: string, patch: Partial<LoggedSet>) {
    setActive(previous => previous ? {
      ...previous,
      exercises: previous.exercises.map((exercise, index) => index !== exerciseIndex ? exercise : {
        ...exercise,
        sets: exercise.sets.map(set => {
          if (set.id !== setId) return set;
          const next = { ...set, ...patch, touched: true };
          const hasValue = exercise.type === "reps" ? next.reps.trim() !== "" && (next.weight.trim() !== "" || lookup.get(exercise.exerciseId)?.is_bodyweight === true) : exercise.type === "duration" ? Number(next.seconds) > 0 : Number(next.miles) > 0;
          return { ...next, completed: hasValue };
        }),
      }),
    } : null);
  }

  function removeSet(exerciseIndex: number, setId: string) {
    setActive(previous => previous ? {
      ...previous,
      exercises: previous.exercises.map((exercise, index) => index !== exerciseIndex ? exercise : {
        ...exercise, sets: exercise.sets.filter(set => set.id !== setId),
      }),
    } : null);
  }

  function addExercise(exercise: Exercise) {
    setActive(previous => previous ? {
      ...previous,
      exercises: [...previous.exercises, {
        exerciseId: exercise.id, name: exercise.name_en, type: defaultType(exercise),
        sets: Array.from({ length: 3 }, () => ({ id: uid(), completed: false, reps: "", weight: "", seconds: "", miles: "" })),
      }],
    } : null);
    setShowExercisePicker(false);
    setExerciseQuery("");
  }

  function finishWorkout() {
    if (!active || !completedSets) return;
    const completed = { ...active, finishedAt: new Date().toISOString(), exercises: active.exercises.map((exercise) => ({
      ...exercise, sets: exercise.sets.filter((set) => set.completed),
    })).filter((exercise) => exercise.sets.length > 0) };
    setHistory((previous) => [completed, ...previous]);
    setCompletedSummary(completed);
    setActive(null);
  }

  function discardWorkout() {
    if (window.confirm("Discard this workout? Logged sets will be lost.")) setActive(null);
  }

  return <section className="forge-tracker routines-page">
    <div className="forge-tracker-heading">
      <div className="eyebrow">WORKOUT</div>
      <h1>Train</h1>
      <p>Log your actual performance, one set at a time.</p>
    </div>

    {completedSummary ? <div className="forge-celebration-backdrop" role="presentation">
      <div className="forge-tracker-panel forge-complete-summary forge-celebration-modal" role="dialog" aria-modal="true" aria-labelledby="forge-complete-title">
      <CelebrationConfetti sessionId={completedSummary.id} />
      <div className="eyebrow">SESSION SAVED</div>
      <h2 id="forge-complete-title">{completedSummary.routineName} complete.</h2>
      <p>Another workout in the books.</p>
      <div className="forge-complete-stats forge-complete-stats--simple">
        <div><strong>{completionStreak.currentCount} / {completionStreak.target}</strong><span>Workouts this week</span></div>
        <div><strong>{Math.max(1, Math.round((new Date(completedSummary.finishedAt || new Date().toISOString()).getTime() - new Date(completedSummary.startedAt).getTime()) / 60000))} min</strong><span>Duration</span></div>
        <div><strong>+{completedReward?.xp ?? 0}</strong><span>XP earned</span></div>
      </div>
      <section className="forge-complete-section">
        <h3>Muscles trained <small>· coverage points</small></h3>
        {completion?.muscles.length ? <div className="forge-muscle-coverage">{completion.muscles.slice(0, 4).map(([name, sets]) => {
          const points = sets.direct * 10 + sets.secondary * 4;
          const maxPoints = Math.max(1, ...completion.muscles.map(([, v]) => v.direct * 10 + v.secondary * 4));
          return <div className="forge-muscle-row" key={name}>
            <div><strong>{name}</strong><small>{points} pts</small></div>
            <div className="forge-muscle-meter"><span style={{ width: `${points / maxPoints * 100}%` }} /></div>
          </div>;
        })}</div> : <p>Muscle coverage unavailable for this session.</p>}
        <small className="forge-insight-note">Coverage points reflect exercise involvement, not muscle growth.</small>
      </section>
      {completedReward && <section className="forge-reward-breakdown" aria-label="XP earned breakdown">
        <h3>Session rewards</h3>
        {([
          ["Workout completed", completedReward.base],
          ["Completed sets", completedReward.setBonus],
          ["Weekly goal", completedReward.weeklyBonus],
          ["Personal records", completedReward.recordBonus],
          ["Exercise variety", completedReward.varietyBonus],
          ["Weekly challenges", completedReward.challengeBonus],
        ] as const).filter(([,xp]) => xp > 0).map(([label,xp]) => <div key={label}><span>{label}</span><strong>+{xp} XP</strong></div>)}
      </section>}
      <div className="forge-xp-compact" aria-live="polite">
        <div><strong>Level {game.level}</strong><span>{game.progress} / {game.nextLevelXp} XP</span></div>
        <div className="forge-xp-track"><div style={{ width: `${game.progress / game.nextLevelXp * 100}%` }} /></div>
      </div>
      {(() => {
        const before = new Set(gameStats(history.filter(session => session.id !== completedSummary.id)).achievements.filter(a => a.unlocked).map(a => a.id));
        const unlocked = game.achievements.filter(a => a.unlocked && !before.has(a.id));
        return unlocked.length ? <div className="forge-achievement-unlocked" role="status">
          <span className="forge-achievement-icon">✦</span><div><small>ACHIEVEMENT UNLOCKED</small>{unlocked.map(a => <div className="forge-achievement-entry" key={a.id}><strong>{a.title}</strong><p>{a.detail}</p></div>)}</div>
        </div> : null;
      })()}
      <div className="forge-complete-actions">
        <button className="forge-secondary" onClick={() => { setCompletedSummary(null); onDone?.(); }}>View progress</button>
      </div>
    </div></div> : !active ? <div className="forge-tracker-panel forge-tracker-start">
      <div className="eyebrow">START A SESSION</div>
      <h2>Choose a routine</h2>
      <p>Your planned sets become an editable workout log. The original routine stays unchanged.</p>
      <select aria-label="Choose routine" value={selectedRoutine || routines[0]?.id || ""} onChange={(event) => setSelectedRoutine(event.target.value)}>
        {routines.map((routine) => <option key={routine.id} value={routine.id}>{routine.name} ({routine.exercises.length} exercises)</option>)}
      </select>
      <button className="forge-primary" disabled={!routines.some((routine) => routine.exercises.length > 0)} onClick={startWorkout}>Start workout</button>
      {!routines.length && <p>Create a saved routine in My routines first.</p>}
    </div> : <>
      <div className="forge-tracker-panel forge-tracker-session">
        <div><div className="eyebrow">ACTIVE SESSION</div><h2>{active.routineName}</h2><p>Started {new Date(active.startedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p></div>
        <div className="forge-tracker-count"><strong>{completedSets} / {totalSets}</strong><span>sets complete</span></div>
      </div>
      <p className="forge-tracker-note">This week: {streak.currentCount} / 3 workouts · {streak.streak}-week streak. Your workout counts toward the week it started.</p>
      <div className="forge-tracker-progress"><div style={{ width: `${totalSets ? completedSets / totalSets * 100 : 0}%` }} /></div>
      <div className="forge-tracker-list">
        {active.exercises.map((exercise, exerciseIndex) => {
          const image = lookup.get(exercise.exerciseId)?.images?.flat;
          const images = image && typeof image === "object" && !Array.isArray(image) ? [...new Set([image.start, image.peak, image.main].filter((path): path is string => Boolean(path)))].slice(0, 2) : [];
          const prior = previousSets(exercise.exerciseId);
          return <article className="forge-tracker-panel" key={`${exercise.exerciseId}-${exerciseIndex}`}>
            <div className="forge-tracker-exercise-heading">
              <div><div className="eyebrow">EXERCISE {String(exerciseIndex + 1).padStart(2, "0")}</div><h3>{exercise.name}</h3><p>{exercise.sets.filter(set => set.completed).length} of {exercise.sets.length} sets logged</p></div>
              {images.length > 0 && <div className="forge-tracker-illustrations">{images.map((path, index) => <img key={path} src={`/${path.replace(/^\/+/, "")}`} alt={`${exercise.name} position ${index + 1}`} loading="lazy" />)}</div>}
            </div>
            {(() => {
              const advice = progressionFor(exercise.exerciseId, history, routines, new Date(active.startedAt));
              return advice?.status === "increase" ? <div className={`forge-progression-tip ${advice.status}`}>
                <strong>{advice.status === "increase" ? "Progression opportunity" : "Training guidance"}</strong>
                <span>{advice.message}</span>
                {advice.status === "increase" && <button type="button" onClick={() => {
                  setActive(previous => previous ? { ...previous, exercises: previous.exercises.map((item, index) => index !== exerciseIndex ? item : { ...item, sets: item.sets.map(set => set.touched ? set : { ...set, weight: String(advice.suggested), completed: false, touched: false }) }) } : null);
                }}>Use {advice.suggested} lb</button>}
              </div> : null;
            })()}
            {exercise.type === "reps" && /barbell/i.test(`${exercise.name} ${lookup.get(exercise.exerciseId)?.equipment ?? ""}`) && (() => {
              const total = Number(exercise.sets.find(set => Number(set.weight) > 0)?.weight || 0);
              const bar = 45;
              const each = (total - bar) / 2;
              return <div className="forge-barbell-guide"><strong>BARBELL LOAD</strong><span>{total > 0 ? total < bar ? `Target ${total} lb is below the ${bar} lb bar weight` : `${bar} lb bar + ${each.toLocaleString()} lb per side` : `Enter total weight to see plates per side · ${bar} lb bar`}</span></div>;
            })()}
            <div className="forge-tracker-sets">
              {exercise.sets.map((set, index) => {
                const previous = prior[index] ?? prior.at(-1);
                return <div className={`forge-tracker-set ${set.completed ? "is-complete" : ""}`} key={set.id}>
                  <span className="forge-tracker-set-number">{index + 1}</span>
                  {exercise.type === "reps" ? <>
                    <label>WEIGHT (LB)<input inputMode="decimal" type="number" min="0" step="any" placeholder={previous?.weight || "Weight"} value={set.weight} onChange={event => enterSet(exerciseIndex, set.id, { weight: event.target.value })} /></label>
                    <label>REPS<input inputMode="numeric" type="number" min="0" value={set.reps} placeholder={previous?.reps || "8"} onChange={event => enterSet(exerciseIndex, set.id, { reps: event.target.value })} /></label>
                  </> : exercise.type === "duration" ? <>
                    <label>MIN<input inputMode="numeric" type="number" min="0" value={set.seconds === "" ? "" : Math.floor(Number(set.seconds) / 60)} placeholder={previous?.seconds ? String(Math.floor(Number(previous.seconds) / 60)) : "Min"} onChange={event => enterSet(exerciseIndex, set.id, { seconds: String(Math.max(0, Number(event.target.value) || 0) * 60 + Number(set.seconds || 0) % 60) })} /></label>
                    <label>SEC<input inputMode="numeric" type="number" min="0" max="59" value={set.seconds === "" ? "" : Number(set.seconds) % 60} placeholder={previous?.seconds ? String(Number(previous.seconds) % 60) : "Sec"} onChange={event => enterSet(exerciseIndex, set.id, { seconds: String(Math.floor(Number(set.seconds || 0) / 60) * 60 + Math.min(59, Math.max(0, Number(event.target.value) || 0))) })} /></label>
                    <label>LB<input inputMode="decimal" type="number" min="0" placeholder={previous?.weight || "Optional"} value={set.weight} onChange={event => enterSet(exerciseIndex, set.id, { weight: event.target.value })} /></label>
                  </> : <label>DISTANCE (MI)<input inputMode="decimal" type="number" min="0" step="any" value={set.miles} placeholder={previous?.miles || "Miles"} onChange={event => enterSet(exerciseIndex, set.id, { miles: event.target.value })} /></label>}
                  {previous && <button type="button" className="forge-set-use-previous" title="Fill from previous workout" onClick={() => enterSet(exerciseIndex, set.id, exercise.type === "reps" ? { reps: previous.reps, weight: previous.weight } : exercise.type === "duration" ? { seconds: previous.seconds, weight: previous.weight } : { miles: previous.miles })}>↶</button>}
                  <span className="forge-set-status" aria-label={set.completed ? "Logged" : "Not logged"}>{set.completed ? "✓" : ""}</span>
                  <button className="forge-set-remove" title="Remove set" aria-label={`Remove set ${index + 1}`} onClick={() => removeSet(exerciseIndex, set.id)}>×</button>
                </div>;
              })}
            </div>
            <button className="forge-tracker-add" onClick={() => addSet(exerciseIndex)}>+ Add set</button>
          </article>;
        })}
      </div>
      <div className="forge-tracker-extra">
        <button className="forge-tracker-add-exercise" onClick={() => setShowExercisePicker(value => !value)}>{showExercisePicker ? "Close exercise search" : "+ Add exercise to workout"}</button>
        {showExercisePicker && <div className="forge-tracker-picker"><input autoFocus placeholder="Search exercise library..." value={exerciseQuery} onChange={event => setExerciseQuery(event.target.value)} />
          <div>{availableExercises.map(exercise => <button key={exercise.id} onClick={() => addExercise(exercise)}>{exercise.name_en}<span>+</span></button>)}</div>
        </div>}
      </div>
      <div className="forge-tracker-actions"><button className="forge-secondary" onClick={discardWorkout}>Discard</button><button className="forge-primary" disabled={!completedSets} onClick={finishWorkout}>Finish workout ({completedSets} sets)</button></div>
      <p className="forge-tracker-note">Only completed sets count toward your history.</p>
    </>}
    <footer className="page-footer">FORGE / A FULCRUM PROJECT</footer>
  </section>;
}
