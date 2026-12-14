import { progressionFor, weeklyStreak } from "./trainingInsights";
import { useEffect, useMemo, useState } from "react";
import type { Exercise } from "./types/exercise";
import "./ProgressDashboard.css";

type SetRecord = { completed: boolean; reps: string; weight: string; seconds: string; miles: string };
type SessionExercise = { exerciseId: string; name: string; type: "reps" | "duration" | "distance"; sets: SetRecord[] };
type Session = { id: string; routineName?: string; startedAt: string; finishedAt?: string; exercises: SessionExercise[] };
type Routine = { exercises: { exerciseId: string; reps: string; weight: string }[] };
type Result = { id: string; name: string; type: SessionExercise["type"]; date: string; best: number; repsAtBest: number; completedSets: number; allSets: SetRecord[] };

const read = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) || "null") ?? fallback; }
  catch { return fallback; }
};
const numeric = (value: string) => Number(value) || 0;
const format = (value: number, type: Result["type"]) => type === "reps" ? `${value} lb` : type === "duration" ? `${value} sec` : `${value} mi`;

export function ProgressDashboard({ exercises }: { exercises: Exercise[] }) {
  const [history, setHistory] = useState<Session[]>(() => read("forge:workout-history:v1", []));
  const [routines, setRoutines] = useState<Routine[]>(() => read("forge:routines:v1", []));
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openSession, setOpenSession] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const refresh = () => { setHistory(read("forge:workout-history:v1", [])); setRoutines(read("forge:routines:v1", [])); };
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("storage", refresh); };
  }, []);
  const results = useMemo(() => {
    const output: Result[] = [];
    for (const session of [...history].reverse()) {
      for (const exercise of session.exercises) {
        const sets = exercise.sets.filter(set => set.completed);
        if (!sets.length) continue;
        const metric = (set: SetRecord) => exercise.type === "reps" ? numeric(set.weight) : exercise.type === "duration" ? numeric(set.seconds) : numeric(set.miles);
        const best = Math.max(...sets.map(metric));
        const bestSet = sets.find(set => metric(set) === best);
        output.push({ id: exercise.exerciseId, name: exercise.name, type: exercise.type, date: session.finishedAt || session.startedAt, best, repsAtBest: numeric(bestSet?.reps || ""), completedSets: sets.length, allSets: sets });
      }
    }
    return output;
  }, [history]);
  const names = useMemo(() => [...new Map(results.map(result => [result.id, result.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [results]);
  const chosen = selected || names[0]?.[0] || "";
  const series = results.filter(result => result.id === chosen);
  const latest = series.at(-1);
  const record = series.length ? Math.max(...series.map(item => item.best)) : 0;
  const max = Math.max(1, ...series.map(item => item.best));
  const suggestions = names.map(([id]) => progressionFor(id, history, routines)).filter(result => result?.status === "increase");
  const streak = weeklyStreak(history);
  const totalSets = results.reduce((sum, result) => sum + result.completedSets, 0);
  const uniqueWorkouts = history.length;
  const exerciseInfo = exercises.find(exercise => exercise.id === chosen);
  return (
    <section className="forge-progress routines-page">
      <div className="eyebrow">TRAINING / PROGRESS</div>
      <h1>Progress</h1>
      <p className="forge-progress-intro">Your training history, weekly consistency, and performance-based progression cues.</p>
      <div className="forge-progress-stats">
        <div><small>WORKOUTS</small><strong>{uniqueWorkouts}</strong></div>
        <div><small>SETS LOGGED</small><strong>{totalSets}</strong></div>
        <div><small>EXERCISES TRACKED</small><strong>{names.length}</strong></div>
      </div>
      <div className="forge-progress-panel forge-weekly-panel">
        <div className="forge-progress-panel-head"><div><h2>Weekly workout streak</h2><p>Three completed workouts each Sunday–Saturday week. Sessions count on their start date.</p></div><div className="forge-progress-record"><small>CURRENT STREAK</small><strong>{streak.streak} week{streak.streak === 1 ? "" : "s"}</strong></div></div>
        <div className="forge-weekly-summary"><strong>{streak.currentCount} / {streak.target}</strong><span>workouts this week{streak.currentCount >= streak.target ? " · Goal reached" : ""}</span></div>
        <div className="forge-weekly-days">
          {Array.from({ length: 7 }, (_, index) => {
            const today = new Date();
            const sunday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay());
            const day = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + index);
            const count = history.filter(session => {
              const started = new Date(session.startedAt);
              return started.getFullYear() === day.getFullYear() && started.getMonth() === day.getMonth() && started.getDate() === day.getDate() && session.exercises.some(exercise => exercise.sets.some(set => set.completed));
            }).length;
            return <div className="forge-weekly-day" key={index}>
              <small>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][index]}</small>
              <span className={count ? "has-workout" : ""} title={`${count} workouts`}>{count ? "✓" : "·"}</span>
              <small>{day.getDate()}</small>
            </div>;
          })}
        </div>
        <div className="forge-weekly-track"><div style={{ width: `${Math.min(100, streak.currentCount / streak.target * 100)}%` }} /></div>
        <p className="forge-progress-muted">Extra workouts count toward your total and weekly activity. The streak advances once per qualifying week.</p>
      </div>
      {!results.length ? <div className="forge-progress-panel">Finish a workout to start building your progress history.</div> : <>
        <div className="forge-progress-panel">
          <div className="forge-progress-panel-head"><div><h2>Exercise progression</h2><p>Compare your best recorded performance across workouts.</p></div>{latest && <div className="forge-progress-record"><small>PERSONAL BEST</small><strong>{format(record, latest.type)}</strong></div>}</div>
          <div className="forge-progress-search forge-progress-picker">
            <label htmlFor="forge-exercise-combobox">Find an exercise</label>
            <div className="forge-progress-picker-control">
              <input
                id="forge-exercise-combobox"
                role="combobox"
                aria-expanded={pickerOpen}
                aria-controls="forge-progress-options"
                aria-autocomplete="list"
                placeholder={names.find(([id]) => id === chosen)?.[1] || "Choose exercise"}
                value={search}
                onFocus={() => setPickerOpen(true)}
                onChange={(event) => { setSearch(event.target.value); setPickerOpen(true); }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setPickerOpen(false);
                  if (event.key === "Enter") {
                    const match = names.find(([, name]) => name.toLowerCase().includes(search.toLowerCase()));
                    if (match) { setSelected(match[0]); setSearch(""); setPickerOpen(false); }
                  }
                }}
              />
              <button type="button" aria-label="Show exercises" onClick={() => setPickerOpen(!pickerOpen)}>⌄</button>
            </div>
            {pickerOpen && <div id="forge-progress-options" role="listbox" className="forge-progress-options">
              {names.filter(([, name]) => name.toLowerCase().includes(search.toLowerCase())).map(([id, name]) =>
                <button role="option" aria-selected={id === chosen} type="button" key={id} onClick={() => { setSelected(id); setSearch(""); setPickerOpen(false); }}>{name}</button>
              )}
            </div>}
          </div>
          {exerciseInfo && <p className="forge-progress-muted">{exerciseInfo.name_en} · {series.length} logged session{series.length === 1 ? "" : "s"}</p>}
          <div className="forge-progress-chart" role="img" aria-label={`Recorded progression for ${latest?.name || "exercise"}`}>
            {series.slice(-12).map((item, index) => <div className="forge-progress-bar-item" key={`${item.date}-${index}`}><strong>{format(item.best, item.type)}</strong><div className="forge-progress-bar-track"><div style={{ height: `${Math.max(4, (item.best / max) * 100)}%` }} /></div><small>{new Date(item.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</small></div>)}
          </div>
        </div>
        <div className="forge-progress-panel"><h2>Progression recommendations</h2><p>Suggestions require two consistent sessions within 14 days, with recent training and every set meeting your upper rep target.</p>
          {suggestions.length ? <div className="forge-progress-suggestions">{suggestions.map(item => <div key={item.id}><div><strong>{item.name}</strong><small>{item.current} lb · consistent recent sessions</small></div><span>Consider {item.suggested} lb next time</span></div>)}</div> : <p className="forge-progress-muted">No weight increases suggested yet. Keep logging consistent sets and reps to establish a baseline.</p>}
          <p className="forge-progress-muted">Suggestions are optional. Increase only when technique, control, and recovery feel solid. Machine and dumbbell increments vary by equipment.</p>
        </div>
      </>}
      <div className="forge-progress-panel forge-progress-history">
        <h2>Workout history</h2><p>Review previous sessions and individual sets.</p>
        {history.length === 0 ? <p className="forge-progress-muted">Your completed workouts will appear here.</p> :
          [...history].sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()).map(session => {
            const sets = session.exercises.flatMap(exercise => exercise.sets.filter(set => set.completed));
            return <div className="forge-progress-session" key={session.id}>
              <button type="button" onClick={() => setOpenSession(openSession === session.id ? null : session.id)} aria-expanded={openSession === session.id}>
                <span><strong>{session.routineName || "Workout"}</strong><small>{new Date(session.startedAt).toLocaleDateString()} · {sets.length} sets · {session.exercises.length} exercises</small></span><span>{openSession === session.id ? "−" : "+"}</span>
              </button>
              {openSession === session.id && <div className="forge-progress-session-details">{session.exercises.map((exercise, index) => <div key={`${exercise.exerciseId}-${index}`}><strong>{exercise.name}</strong><p>{exercise.sets.filter(set => set.completed).map(set => exercise.type === "reps" ? `${set.reps} reps × ${set.weight || "BW"} lb` : exercise.type === "duration" ? `${set.seconds} sec` : `${set.miles} mi`).join(" · ")}</p></div>)}</div>}
            </div>;
          })}
      </div>
      <footer className="page-footer">FORGE / A FULCRUM PROJECT</footer>
    </section>
  );
}
