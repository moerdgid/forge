import { safeSessions, safeRoutines } from "./safeWorkoutData";
import { MuscleMastery } from "./MuscleMastery";
import { gameStats, weeklyChallenges, levelTitle } from "./gamification";
import { progressionFor, weeklyStreak, historicalWorkoutDates, HISTORICAL_DATES_KEY, PRE_FORGE_WORKOUT_DATES, shiftDay, weekStart } from "./trainingInsights";
import { useCalendarDay } from "./useCalendarDay";
import { compareSession } from "./sessionComparison";
import { useEffect, useMemo, useState } from "react";
import type { Exercise } from "./types/exercise";
import "./ProgressDashboard.css";

type SetRecord = {
  completed: boolean;
  reps: string;
  weight: string;
  seconds: string;
  miles: string;
};
type SessionExercise = {
  exerciseId: string;
  name: string;
  type: "reps" | "duration" | "distance";
  sets: SetRecord[];
};
type Session = {
  id: string;
  routineName?: string;
  streakRescueFor?: string;
  startedAt: string;
  finishedAt?: string;
  exercises: SessionExercise[];
};
type Routine = {
  exercises: { exerciseId: string; reps: string; weight: string }[];
};
type Result = {
  id: string;
  name: string;
  type: SessionExercise["type"];
  date: string;
  best: number;
  repsAtBest: number;
  completedSets: number;
  allSets: SetRecord[];
};

const read = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
};
const numeric = (value: string) => Number(value) || 0;
const format = (value: number, type: Result["type"]) =>
  type === "reps"
    ? `${value} lb`
    : type === "duration"
      ? `${value} sec`
      : `${value} mi`;

export function ProgressDashboard({ exercises }: { exercises: Exercise[] }) {
  const [history, setHistory] = useState<Session[]>(() =>
    safeSessions<Session>(read("forge:workout-history:v1", [])),
  );
  const [routines, setRoutines] = useState<Routine[]>(() =>
    safeRoutines<Routine>(read("forge:routines:v1", [])),
  );
  const [importedDates, setImportedDates] = useState<string[]>(historicalWorkoutDates);
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openSession, setOpenSession] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const refresh = () => {
      setHistory(safeSessions<Session>(read("forge:workout-history:v1", [])));
      setRoutines(safeRoutines<Routine>(read("forge:routines:v1", [])));
      setImportedDates(historicalWorkoutDates());
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const results = useMemo(() => {
    const output: Result[] = [];
    for (const session of [...history].reverse()) {
      for (const exercise of session.exercises) {
        const sets = exercise.sets.filter((set) => set.completed);
        if (!sets.length) continue;
        const metric = (set: SetRecord) =>
          exercise.type === "reps"
            ? numeric(set.weight)
            : exercise.type === "duration"
              ? numeric(set.seconds)
              : numeric(set.miles);
        const best = Math.max(...sets.map(metric));
        const bestSet = sets.find((set) => metric(set) === best);
        output.push({
          id: exercise.exerciseId,
          name: exercise.name,
          type: exercise.type,
          date: session.finishedAt || session.startedAt,
          best,
          repsAtBest: numeric(bestSet?.reps || ""),
          completedSets: sets.length,
          allSets: sets,
        });
      }
    }
    return output;
  }, [history]);
  const names = useMemo(
    () =>
      [
        ...new Map(results.map((result) => [result.id, result.name])).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1])),
    [results],
  );
  const chosen = selected || names[0]?.[0] || "";
  const series = results.filter((result) => result.id === chosen);
  const latest = series.at(-1);
  const record = series.length
    ? Math.max(...series.map((item) => item.best))
    : 0;
  const max = Math.max(1, ...series.map((item) => item.best));
  const suggestions = names
    .map(([id]) => progressionFor(id, history, routines, new Date(), exercises.find(exercise => exercise.id === id)))
    .filter((result) => result?.status === "increase");
  const todayKey = useCalendarDay();
  const now = new Date();
  const streak = weeklyStreak(history, now, 3, importedDates);
  const comparisons = useMemo(() => new Map(history.map(session => [session.id, compareSession(session, history)])), [history]);
  const importPreForgeDates = () => {
    const merged = [...new Set([...historicalWorkoutDates(), ...PRE_FORGE_WORKOUT_DATES])];
    localStorage.setItem(HISTORICAL_DATES_KEY, JSON.stringify(merged));
    setImportedDates(merged);
  };
  const game = gameStats(history);
  const challenges = weeklyChallenges(history);
  const totalSets = results.reduce(
    (sum, result) => sum + result.completedSets,
    0,
  );
  const uniqueWorkouts = history.length;
  const exerciseInfo = exercises.find((exercise) => exercise.id === chosen);
  const completedSessions = history.filter((s) =>
    s.exercises.some((e) => e.sets.some((x) => x.completed)),
  );
  const workoutMinutes = (session: Session) =>
    session.finishedAt
      ? Math.max(
          1,
          Math.round(
            (new Date(session.finishedAt).getTime() -
              new Date(session.startedAt).getTime()) /
              60000,
          ),
        )
      : null;
  const timedSessions = completedSessions
    .map(workoutMinutes)
    .filter((minutes): minutes is number => minutes !== null);
  const averageWorkoutMinutes = timedSessions.length
    ? Math.round(
        timedSessions.reduce((sum, minutes) => sum + minutes, 0) /
          timedSessions.length,
      )
    : null;
  const counts = new Map<string, number>();
  const exerciseCounts = new Map<string, number>();
  const hours = Array.from({ length: 24 }, () => 0);
  const days = Array.from({ length: 7 }, () => 0);
  let volume = 0,
    miles = 0,
    timed = 0;
  const muscleCounts = new Map<string, number>();
  const muscleLabels: Record<string, string> = {
    pectoralis_major: "Chest",
    pectoralis_minor: "Chest",
    triceps_brachii: "Triceps",
    biceps_brachii: "Biceps",
    latissimus_dorsi: "Back",
    rhomboids: "Back",
    trapezius: "Back",
    anterior_deltoid: "Shoulders",
    lateral_deltoid: "Shoulders",
    posterior_deltoid: "Shoulders",
    rectus_abdominis: "Abs / Core",
    obliques: "Abs / Core",
    quadriceps: "Quads",
    hamstrings: "Hamstrings",
    gluteus_maximus: "Glutes",
    gluteus_medius: "Glutes",
    gastrocnemius: "Calves",
    soleus: "Calves",
  };
  for (const session of completedSessions) {
    const date = new Date(session.startedAt);
    if (!Number.isNaN(date.getTime())) {
      hours[date.getHours()]++;
      days[date.getDay()]++;
    }
    const name = session.routineName || "Workout";
    counts.set(name, (counts.get(name) || 0) + 1);
    for (const item of session.exercises) {
      const done = item.sets.filter((x) => x.completed);
      if (!done.length) continue;
      exerciseCounts.set(item.name, (exerciseCounts.get(item.name) || 0) + 1);
      for (const set of done) {
        volume +=
          (Number(set.weight) || 0) *
          (Number(set.reps) || 0) *
          (item.type === "reps" ? 1 : 0);
        miles += item.type === "distance" ? Number(set.miles) || 0 : 0;
        timed += item.type === "duration" ? Number(set.seconds) || 0 : 0;
      }
      const info = exercises.find((x) => x.id === item.exerciseId);
      const muscles = new Set(
        (info?.primary_muscles || []).map(
          (m) => muscleLabels[m] || m.replaceAll("_", " "),
        ),
      );
      for (const muscle of muscles)
        muscleCounts.set(muscle, (muscleCounts.get(muscle) || 0) + done.length);
    }
  }
  const favorite = [...counts].sort((a, b) => b[1] - a[1])[0];
  const favoriteExercise = [...exerciseCounts].sort((a, b) => b[1] - a[1])[0];
  const busiestDay = days.indexOf(Math.max(...days));
  const busiestHour = hours.indexOf(Math.max(...hours));
  const muscleRanking = [...muscleCounts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);
  const maxMuscle = Math.max(1, ...muscleRanking.map((x) => x[1]));
  const weekCounts = Array.from({ length: 8 }, (_, i) => {
    const now = new Date();
    const sunday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - now.getDay() - (7 - i) * 7,
    );
    return {
      label: `W${i + 1}`,
      value: streak.weeks.get(weekStart(sunday.toISOString())) ?? 0,
    };
  });
  const maxWeek = Math.max(1, ...weekCounts.map((w) => w.value));
  const [achievementCategory, setAchievementCategory] = useState("All");
  const [showAchievements, setShowAchievements] = useState(false);
  const visibleAchievements = game.achievements.filter(
    (a) => achievementCategory === "All" || a.category === achievementCategory,
  );
  const unlocked = game.achievements.filter((a) => a.unlocked);
  return (
    <section className="forge-progress routines-page">
      <h1>Progress</h1>
      <p className="forge-progress-intro">
        Your activity, strength and consistency in one place.
      </p>
      <div className="forge-progress-panel forge-weekly-panel">
        <div className="forge-progress-panel-head">
          <div>
            <h2>Weekly workout streak</h2>
            <p>Three sessions per week.</p>
          </div>
          <div className="forge-progress-record">
            <small>CURRENT STREAK</small>
            <strong>
              {streak.streak} week{streak.streak === 1 ? "" : "s"}
            </strong>
          </div>
        </div>
        {PRE_FORGE_WORKOUT_DATES.some((date) => !importedDates.includes(date)) && (
          <button type="button" className="forge-history-import" onClick={importPreForgeDates}>
            Add my 9 pre-Forge workouts (Nov 29 – Dec 16)
          </button>
        )}
        <div className="forge-weekly-summary">
          <strong>
            {streak.currentCount} / {streak.target}
          </strong>
          <span>
            workouts this week
            {streak.currentCount >= streak.target ? " · Goal reached" : ""}
          </span>
        </div>
        <div className="forge-weekly-days">
          {Array.from({ length: 7 }, (_, index) => {
            const dateKey = shiftDay(streak.current, index);
            const day = new Date(`${dateKey}T12:00:00`);
            const count = streak.days.get(dateKey) ?? 0;
            const isToday = dateKey === todayKey;
            const rescued = index === 0 && streak.rescuedWeeks.has(shiftDay(dateKey, -7));
            return (
              <div className={`forge-weekly-day${isToday ? " is-today" : ""}`} key={dateKey} aria-current={isToday ? "date" : undefined}>
                <small>
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][index]}
                </small>
                <span
                  className={count ? "has-workout" : rescued ? "rescue-day" : ""}
                  title={rescued ? "Sunday rescue credited to last week" : `${count} workouts`}
                >
                  {count ? "✓" : rescued ? "R" : "·"}
                </span>
                <small>{day.getDate()}</small>
              </div>
            );
          })}
        </div>
        <div className="forge-weekly-track">
          <div
            style={{
              width: `${Math.min(100, (streak.currentCount / streak.target) * 100)}%`,
            }}
          />
        </div>
        {streak.rescueOffer && <p className="forge-rescue-result"><strong>Streak at risk.</strong> Start a Sunday rescue in Train today to save last week.</p>}
        {streak.rescuedWeeks.has(shiftDay(streak.current, -7)) && <p className="forge-rescue-result">Sunday rescue saved last week. It does not count toward this week's total.</p>}
        {now.getDay() === 6 && streak.eligible(streak.current) && <p className="forge-rescue-result">Sunday rescue is available tomorrow if you finish this week at 2 of 3.</p>}
      </div>

      <MuscleMastery history={history} exercises={exercises} />
      <div className="forge-progress-stats">
        <div>
          <small>WORKOUTS</small>
          <strong>{uniqueWorkouts}</strong>
        </div>
        <div>
          <small>SETS LOGGED</small>
          <strong>{totalSets}</strong>
        </div>
        <div>
          <small>AVG SESSION</small>
          <strong>
            {averageWorkoutMinutes === null
              ? "—"
              : `${averageWorkoutMinutes} min`}
          </strong>
        </div>
      </div>
      <details className="forge-progress-more">
        <summary>More training insights</summary>
        <div className="forge-insight-grid">
          <div className="forge-insight-card terracotta">
            <small>FAVORITE ROUTINE</small>
            <strong>{favorite?.[0] || "Not yet"}</strong>
            <span>
              {favorite
                ? `${favorite[1]} sessions logged`
                : "Complete a workout to discover it"}
            </span>
          </div>
          <div className="forge-insight-card slate">
            <small>FAVORITE EXERCISE</small>
            <strong>{favoriteExercise?.[0] || "Not yet"}</strong>
            <span>
              {favoriteExercise
                ? `${favoriteExercise[1]} workout appearances`
                : "No exercise history yet"}
            </span>
          </div>
          <div className="forge-insight-card sage">
            <small>YOUR TRAINING HOUR</small>
            <strong>
              {completedSessions.length
                ? new Date(2026, 0, 1, busiestHour).toLocaleTimeString([], {
                    hour: "numeric",
                  })
                : "—"}
            </strong>
            <span>
              {completedSessions.length
                ? `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][busiestDay]} is your most active day`
                : "Waiting for your first session"}
            </span>
          </div>
        </div>
      </details>
      <section className="forge-progress-panel forge-challenges">
        <div className="forge-progress-panel-head">
          <div>
            <div className="eyebrow">WEEKLY OBJECTIVES</div>
            <h2>Challenges</h2>
            <p>Progress resets each Sunday. Rewards are automatic.</p>
          </div>
          <strong>
            {challenges.filter((c) => c.current >= c.target).length} /{" "}
            {challenges.length}
          </strong>
        </div>
        <div className="forge-challenge-list">
          {challenges.map((challenge) => (
            <div className="forge-challenge" key={challenge.id}>
              <div className="forge-challenge-top">
                <strong>{challenge.title}</strong>
                <span>
                  {Math.min(challenge.current, challenge.target)} /{" "}
                  {challenge.target} · +{challenge.xp} XP
                </span>
              </div>
              <div className="forge-challenge-track">
                <span
                  style={{
                    width: `${Math.min(100, (challenge.current / challenge.target) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
      <div className="forge-dashboard-split">
        <section className="forge-progress-panel forge-activity-panel">
          <h2>Training activity</h2>
          <p>Completed workouts over the last eight Sunday–Saturday weeks.</p>
          <div className="forge-activity-bars">
            {weekCounts.map((w) => (
              <div className="forge-activity-column" key={w.label}>
                <strong>{w.value}</strong>
                <div>
                  <span
                    style={{
                      height: `${Math.max(w.value ? 8 : 2, (w.value / maxWeek) * 100)}%`,
                    }}
                  />
                </div>
                <small>{w.label}</small>
              </div>
            ))}
          </div>
        </section>
        <section className="forge-progress-panel forge-game-panel">
          <div className="forge-progress-panel-head">
            <div>
              <div className="eyebrow">YOUR TRAINING LEVEL</div>
              <h2>
                Level {game.level}{" "}
                <span className="forge-rank-title">
                  {levelTitle(game.level)}
                </span>
              </h2>
              <p>{game.xp.toLocaleString()} lifetime XP</p>
            </div>
            <strong className="forge-level-accent">
              {unlocked.length} / {game.achievements.length}
            </strong>
          </div>
          <div className="forge-xp-track">
            <div
              style={{ width: `${(game.progress / game.nextLevelXp) * 100}%` }}
            />
          </div>
          <small>
            {game.nextLevelXp - game.progress} XP to next level · Achievements
            unlocked
          </small>
          <div className="forge-recent-achievements">
            {unlocked
              .slice(-3)
              .reverse()
              .map((a) => (
                <div key={a.id}>
                  <span>◆</span>
                  <strong>{a.title}</strong>
                </div>
              ))}
          </div>
          <button
            type="button"
            className="forge-achievements-toggle"
            onClick={() => setShowAchievements(!showAchievements)}
          >
            {showAchievements ? "Hide achievements" : "View all achievements"} →
          </button>
        </section>
      </div>
      {showAchievements && (
        <section className="forge-progress-panel forge-achievement-library">
          <div className="forge-progress-panel-head">
            <div>
              <h2>Achievements</h2>
              <p>
                {unlocked.length} of {game.achievements.length} unlocked · All
                milestones are calculated from saved workouts.
              </p>
            </div>
          </div>
          <div className="forge-achievement-filters">
            {[
              "All",
              "Training",
              "Consistency",
              "Strength",
              "Variety",
              "Endurance",
              "Hidden",
              "Levels",
            ].map((cat) => (
              <button
                key={cat}
                type="button"
                className={achievementCategory === cat ? "selected" : ""}
                onClick={() => setAchievementCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="forge-achievements">
            {visibleAchievements.map((a) => (
              <div
                key={a.id}
                className={`forge-achievement ${a.unlocked ? "unlocked" : ""}`}
              >
                <span aria-hidden="true">{a.unlocked ? "◆" : "◇"}</span>
                <div>
                  <strong>{a.title}</strong>
                  <small>{a.detail}</small>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="forge-dashboard-split">
        <section className="forge-progress-panel forge-muscle-panel">
          <h2>Muscle balance</h2>
          <p>
            Completed primary-muscle set involvements, not a measure of muscle
            growth.
          </p>
          {muscleRanking.length ? (
            muscleRanking.map(([name, count]) => (
              <div className="forge-muscle-stat" key={name}>
                <div>
                  <span>{name}</span>
                  <strong>{count} sets</strong>
                </div>
                <div className="forge-muscle-stat-track">
                  <span style={{ width: `${(count / maxMuscle) * 100}%` }} />
                </div>
              </div>
            ))
          ) : (
            <p className="forge-progress-muted">
              Your muscle breakdown will appear after a workout.
            </p>
          )}
        </section>
        <section className="forge-progress-panel forge-numbers-panel">
          <h2>By the numbers</h2>
          <p>Lifetime totals from completed workout logs.</p>
          <div>
            <span>
              Training volume <small>Weight × reps</small>
            </span>
            <strong>{Math.round(volume).toLocaleString()} lb</strong>
          </div>
          <div>
            <span>Cardio distance</span>
            <strong>{Number(miles.toFixed(2))} mi</strong>
          </div>
          <div>
            <span>Timed exercises</span>
            <strong>{Math.round(timed / 60)} min</strong>
          </div>
          <div>
            <span>Average sets / workout</span>
            <strong>
              {completedSessions.length
                ? (totalSets / completedSessions.length).toFixed(1)
                : "0"}
            </strong>
          </div>
        </section>
      </div>
      {!results.length ? (
        <div className="forge-progress-panel">
          Finish a workout to start building your progress history.
        </div>
      ) : (
        <>
          <div className="forge-progress-panel">
            <div className="forge-progress-panel-head">
              <div>
                <h2>Exercise progression</h2>
                <p>Compare your best recorded performance across workouts.</p>
              </div>
              {latest && (
                <div className="forge-progress-record">
                  <small>PERSONAL BEST</small>
                  <strong>{format(record, latest.type)}</strong>
                </div>
              )}
            </div>
            <div className="forge-progress-search forge-progress-picker">
              <label htmlFor="forge-exercise-combobox">Find an exercise</label>
              <div className="forge-progress-picker-control">
                <input
                  id="forge-exercise-combobox"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-controls="forge-progress-options"
                  aria-autocomplete="list"
                  placeholder={
                    names.find(([id]) => id === chosen)?.[1] ||
                    "Choose exercise"
                  }
                  value={search}
                  onFocus={() => setPickerOpen(true)}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPickerOpen(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setPickerOpen(false);
                    if (event.key === "Enter") {
                      const match = names.find(([, name]) =>
                        name.toLowerCase().includes(search.toLowerCase()),
                      );
                      if (match) {
                        setSelected(match[0]);
                        setSearch("");
                        setPickerOpen(false);
                      }
                    }
                  }}
                />
                <button
                  type="button"
                  aria-label="Show exercises"
                  onClick={() => setPickerOpen(!pickerOpen)}
                >
                  ⌄
                </button>
              </div>
              {pickerOpen && (
                <div
                  id="forge-progress-options"
                  role="listbox"
                  className="forge-progress-options"
                >
                  {names
                    .filter(([, name]) =>
                      name.toLowerCase().includes(search.toLowerCase()),
                    )
                    .map(([id, name]) => (
                      <button
                        role="option"
                        aria-selected={id === chosen}
                        type="button"
                        key={id}
                        onClick={() => {
                          setSelected(id);
                          setSearch("");
                          setPickerOpen(false);
                        }}
                      >
                        {name}
                      </button>
                    ))}
                </div>
              )}
            </div>
            {exerciseInfo && (
              <p className="forge-progress-muted">
                {exerciseInfo.name_en} · {series.length} logged session
                {series.length === 1 ? "" : "s"}
              </p>
            )}
            <div
              className="forge-progress-chart"
              role="img"
              aria-label={`Recorded progression for ${latest?.name || "exercise"}`}
            >
              {series.slice(-12).map((item, index) => (
                <div
                  className="forge-progress-bar-item"
                  key={`${item.date}-${index}`}
                >
                  <strong>{format(item.best, item.type)}</strong>
                  <div className="forge-progress-bar-track">
                    <div
                      style={{
                        height: `${Math.max(4, (item.best / max) * 100)}%`,
                      }}
                    />
                  </div>
                  <small>
                    {new Date(item.date).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </small>
                </div>
              ))}
            </div>
          </div>
          {suggestions.length > 0 && (
            <div className="forge-progress-panel">
              <h2>Progression recommendations</h2>
              <p>
                Suggestions require two consistent sessions within 14 days, with
                recent training and every set meeting your upper rep target.
              </p>
              <div className="forge-progress-suggestions">
                {suggestions.map((item) => (
                  <div key={item.exerciseId}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {item.current} lb · consistent recent sessions
                      </small>
                    </div>
                    <span>Consider {item.suggested} lb next time</span>
                  </div>
                ))}
              </div>
              <p className="forge-progress-muted">
                Suggestions are optional. Increase only when technique, control,
                and recovery feel solid. The default suggestion is +5 lb; adjust
                to the equipment and your comfort.
              </p>
            </div>
          )}
        </>
      )}
      <details className="forge-progress-history-collapsible">
        <summary>
          Workout history <span>{history.length} sessions · View details</span>
        </summary>
        <div className="forge-progress-panel forge-progress-history">
          <h2>Workout history</h2>
          <p>Review previous sessions and individual sets.</p>
          {history.length === 0 ? (
            <p className="forge-progress-muted">
              Your completed workouts will appear here.
            </p>
          ) : (
            [...history]
              .sort(
                (a, b) =>
                  new Date(b.startedAt).getTime() -
                  new Date(a.startedAt).getTime(),
              )
              .map((session) => {
                const sets = session.exercises.flatMap((exercise) =>
                  exercise.sets.filter((set) => set.completed),
                );
                const comparison = comparisons.get(session.id);
                const rescued = streak.rescues.has(session.id);
                return (
                  <div className="forge-progress-session" key={session.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSession(
                          openSession === session.id ? null : session.id,
                        )
                      }
                      aria-expanded={openSession === session.id}
                    >
                      <span>
                        <strong>{session.routineName || "Workout"}</strong>
                        {(comparison || rescued) && (
                          <span className="forge-history-labels">
                            {comparison && <span className={`forge-comparison-label ${comparison.label.toLowerCase()}`}>{comparison.label}</span>}
                            {rescued && <span className="forge-comparison-label rescue">Streak rescue</span>}
                          </span>
                        )}
                        <small>
                          {new Date(session.startedAt).toLocaleDateString()} ·{" "}
                          {sets.length} sets · {session.exercises.length}{" "}
                          exercises ·{" "}
                          {workoutMinutes(session) === null
                            ? "Duration unavailable"
                            : `${workoutMinutes(session)} min`}
                        </small>
                      </span>
                      <span>{openSession === session.id ? "−" : "+"}</span>
                    </button>
                    {openSession === session.id && (
                      <div className="forge-progress-session-details">
                        {session.exercises.map((exercise, index) => (
                          <div key={`${exercise.exerciseId}-${index}`}>
                            <strong>{exercise.name}</strong>
                            <p>
                              {exercise.sets
                                .filter((set) => set.completed)
                                .map((set) =>
                                  exercise.type === "reps"
                                    ? `${set.reps} reps × ${set.weight || "BW"} lb`
                                    : exercise.type === "duration"
                                      ? `${set.seconds} sec`
                                      : `${set.miles} mi`,
                                )
                                .join(" · ")}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
          )}
        </div>
      </details>
      <footer className="page-footer">FORGE / A FULCRUM PROJECT</footer>
    </section>
  );
}
