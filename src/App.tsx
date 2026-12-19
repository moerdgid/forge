import { safeSessions } from "./safeWorkoutData";
import { useEffect, useMemo, useState } from "react";
import type { Exercise, ExerciseDataset } from "./types/exercise";
import "./App.css";
import "./forge-redesign.css";
import {
  capture,
  hasSavedData,
  readRemote,
  restore,
  writeRemote,
  SYNC_KEYS,
} from "./forgeSync";
import { RoutineBuilder } from "./RoutineBuilder";
import { WorkoutTracker } from "./WorkoutTracker";
import { ProgressDashboard } from "./ProgressDashboard";
import { gameStats } from "./gamification";

const GROUPS: Record<string, string[]> = {
  Chest: ["pectoralis"],
  Back: ["latissimus", "rhomboid", "trapezius", "teres_major"],
  Shoulders: ["deltoid"],
  Biceps: ["biceps", "brachialis"],
  Triceps: ["triceps"],
  Forearms: ["forearm", "brachioradialis"],
  Core: ["abdominis", "oblique", "serratus", "transverse_abdominis"],
  Quads: ["quadriceps", "rectus_femoris", "vastus"],
  Hamstrings: [
    "hamstring",
    "biceps_femoris",
    "semitendinosus",
    "semimembranosus",
  ],
  Glutes: ["gluteus"],
  Calves: ["gastrocnemius", "soleus", "calf"],
  Hips: ["hip_flexor", "adductor", "abductor", "iliopsoas"],
};
const assetUrl = (path?: string): string | undefined => {
  if (!path) return undefined;
  if (/^https:\/\//i.test(path)) return path;
  return `/${path.replace(/^\/?(?:public\/)?/, "")}`;
};
const movementImages = (
  exercise: Exercise,
): { label: string; url: string }[] => {
  const flat = exercise.images?.flat;
  if (!flat) return [];
  if (typeof flat === "string")
    return [{ label: "Movement", url: assetUrl(flat)! }];
  if (Array.isArray(flat))
    return flat.map((path, i) => ({
      label: `Movement ${i + 1}`,
      url: assetUrl(path)!,
    }));
  const images = Object.entries(flat).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === "string" && !!entry[1],
  );
  const ordered = images.sort(([a], [b]) =>
    a === "start"
      ? -1
      : b === "start"
        ? 1
        : a === "peak"
          ? -1
          : b === "peak"
            ? 1
            : 0,
  );
  return ordered.map(([label, path]) => ({
    label: label === "main" ? "Movement" : label,
    url: assetUrl(path)!,
  }));
};
const muscleImageUrl = (muscle: string) =>
  `/images/muscles/${muscle.replaceAll("_", "-")}.webp`;
const label = (value: string) =>
  value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const belongs = (muscle: string, group: string) =>
  GROUPS[group]?.some((term) => muscle.toLowerCase().includes(term)) ?? false;
const readFavorites = (): string[] => {
  try {
    return JSON.parse(
      localStorage.getItem("forge:favorites") || "[]",
    ) as string[];
  } catch {
    return [];
  }
};

function ExerciseVisual({ exercise }: { exercise: Exercise }) {
  const images = movementImages(exercise);
  return (
    <div className="movement-gallery">
      {images.length ? (
        images.map(({ label: imageLabel, url }) => (
          <div className="movement-frame" key={url}>
            <img
              src={url}
              alt={`${exercise.name_en}: ${imageLabel}`}
              loading="lazy"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
            <span>{label(imageLabel)}</span>
          </div>
        ))
      ) : (
        <div className="image-unavailable">
          No movement illustration available
        </div>
      )}
    </div>
  );
}

function MuscleVisual({ muscle }: { muscle: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="muscle-visual">
      {!failed && (
        <img
          src={muscleImageUrl(muscle)}
          alt={`${label(muscle)} anatomy`}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
      <span>{label(muscle)}</span>
    </div>
  );
}

function App() {
  const [auth, setAuth] = useState<"loading" | "signed-in" | "signed-out">(
    "loading",
  );
  const [account, setAccount] = useState<{
    id: string;
    name: string;
    email: string;
  } | null>(null);
  const [setupAvailable, setSetupAvailable] = useState(false);
  const [syncError, setSyncError] = useState("");
  const [syncReady, setSyncReady] = useState(false);
  const [syncGeneration, setSyncGeneration] = useState(0);
  const [syncStatus, setSyncStatus] = useState("Loading…");
  // Load remote data before mounting any workout components.
  async function hydrateAccount() {
    setSyncReady(false);
    setSyncStatus("Loading…");
    const remote = await readRemote();
    const local = capture();
    if (remote && hasSavedData(remote)) {
      restore(remote);
    } else if (hasSavedData(local)) {
      // First-use migration: don't replace real local data with an empty cloud snapshot.
      await writeRemote(local);
    } else if (remote) {
      restore(remote);
    } else {
      // No data anywhere: wait for the first real change before creating a cloud record.
      for (const key of SYNC_KEYS) localStorage.removeItem(key);
    }
    try {
      const saved = JSON.parse(localStorage.getItem("forge:favorites") || "[]");
      setFavorites(Array.isArray(saved) ? saved : []);
    } catch {
      setFavorites([]);
    }
    setSyncGeneration((g) => g + 1);
    setSyncReady(true);
    setSyncStatus("Synced");
    setSyncError("");
  }
  useEffect(() => {
    if (auth !== "signed-in" || !syncReady) return;
    let lastSaved = JSON.stringify(capture());
    let busy = false;
    let stopped = false;
    const save = async () => {
      if (busy || stopped) return;
      const current = capture();
      const serialized = JSON.stringify(current);
      if (serialized === lastSaved) return;
      // Do not overwrite cloud data with an entirely empty browser snapshot.
      if (!hasSavedData(current)) {
        setSyncError("Local data is empty. Cloud data was not overwritten.");
        return;
      }
      busy = true;
      setSyncStatus("Saving…");
      try {
        await writeRemote(current);
        lastSaved = serialized;
        if (!stopped) {
          setSyncStatus("Synced");
          setSyncError("");
        }
      } catch {
        if (!stopped) {
          setSyncStatus("Not synced");
          setSyncError(
            "Changes are only saved in this browser. Check your connection.",
          );
        }
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => {
      void save();
    }, 1500);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void save();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [auth, syncReady, syncGeneration]);
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [setupKey, setSetupKey] = useState("");
  useEffect(() => {
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Not signed in");
        const data = await response.json();
        if (!data.user?.id) throw new Error("Invalid session");
        setAccount(data.user);
        await hydrateAccount();
        setAuth("signed-in");
      })
      .catch(() => {
        setAuth("signed-out");
        fetch("/api/auth/setup-status")
          .then((r) => r.json())
          .then((data) => setSetupAvailable(data.setupAvailable === true))
          .catch(() => {});
      });
  }, []);
  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await fetch(
        `/api/auth/${setupAvailable ? "register" : "login"}`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password, setupKey }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.user?.id)
        throw new Error(data.error || "Unable to sign in");
      setAccount(data.user);
      await hydrateAccount();
      setPassword("");
      setSetupKey("");
      setAuth("signed-in");
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Unable to sign in",
      );
    } finally {
      setAuthBusy(false);
    }
  }
  async function signOut() {
    // Save pending edits before revoking the session.
    try {
      if (hasSavedData(capture())) await writeRemote(capture());
    } catch {
      setSyncError(
        "Could not sync changes. Please retry signing out when online.",
      );
      return;
    }
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    for (const key of SYNC_KEYS) localStorage.removeItem(key);
    setSyncReady(false);
    setAccount(null);
    setAuth("signed-out");
  }

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("All muscles");
  const [difficulty, setDifficulty] = useState("All levels");
  const [category, setCategory] = useState("All types");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);
  const [selected, setSelected] = useState<Exercise | null>(null);
  const [visible, setVisible] = useState(24);
  const [page, setPage] = useState<
    "library" | "routines" | "workout" | "progress"
  >("progress");
  const navigate = (
    destination: "library" | "routines" | "workout" | "progress",
  ) => {
    setPage(destination);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const [addExercise, setAddExercise] = useState<string | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [game, setGame] = useState({ level: 1, xp: 0 });
  useEffect(() => {
    if (!syncReady) return;
    const updateGame = () => {
      try {
        const history = JSON.parse(
          localStorage.getItem("forge:workout-history:v1") || "[]",
        );
        const stats = gameStats(safeSessions(history));
        setGame({ level: stats.level, xp: stats.xp });
      } catch {
        setGame({ level: 1, xp: 0 });
      }
    };
    updateGame();
    window.addEventListener("focus", updateGame);
    window.addEventListener("storage", updateGame);
    // Workout history is saved locally by the tracker and synced separately.
    const poll = window.setInterval(updateGame, 2500);
    return () => {
      window.removeEventListener("focus", updateGame);
      window.removeEventListener("storage", updateGame);
      window.clearInterval(poll);
    };
  }, [syncReady]);

  useEffect(() => {
    let active = true;
    fetch("/data/exercises.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<ExerciseDataset>;
      })
      .then((data) => {
        if (!Array.isArray(data.exercises))
          throw new Error("Invalid exercise dataset");
        if (active) setExercises(data.exercises);
      })
      .catch((err) => {
        if (active)
          setError(`Could not load exercises: ${String(err.message || err)}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (auth === "signed-in" && syncReady) {
      localStorage.setItem("forge:favorites", JSON.stringify(favorites));
    }
  }, [favorites, auth, syncReady]);
  useEffect(() => {
    setVisible(24);
  }, [search, group, difficulty, category, favoritesOnly]);
  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const categories = useMemo(
    () =>
      [
        ...new Set(
          exercises
            .map((e) => e.category)
            .filter((x): x is string => Boolean(x)),
        ),
      ].sort(),
    [exercises],
  );
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return exercises.filter(
      (e) =>
        (!q ||
          [
            e.name_en,
            e.description_en || "",
            ...(e.primary_muscles || []),
            ...(e.secondary_muscles || []),
          ]
            .join(" ")
            .toLowerCase()
            .includes(q)) &&
        (group === "All muscles" ||
          [...(e.primary_muscles || []), ...(e.secondary_muscles || [])].some(
            (m) => belongs(m, group),
          )) &&
        (difficulty === "All levels" || e.difficulty === difficulty) &&
        (category === "All types" || e.category === category) &&
        (!favoritesOnly || favorites.includes(e.id)),
    );
  }, [
    exercises,
    search,
    group,
    difficulty,
    category,
    favoritesOnly,
    favorites,
  ]);
  const toggleFavorite = (id: string) =>
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  const reset = () => {
    setSearch("");
    setGroup("All muscles");
    setDifficulty("All levels");
    setCategory("All types");
    setFavoritesOnly(false);
  };

  if (auth !== "signed-in" || !syncReady)
    return (
      <main className="forge-auth">
        <div className="forge-auth__grid" aria-hidden="true" />
        <div className="forge-auth__panel">
          <div className="forge-auth__top">
            <img src="/forge-logo.svg" alt="Forge" />
            <span>FULCRUM / TRAINING</span>
          </div>
          <div className="forge-auth__eyebrow">YOUR TRAINING WORKSPACE</div>
          <h1>
            Built to get
            <br />
            <span>stronger.</span>
          </h1>
          <p>Log your sessions. Build consistency. See your progress.</p>
          {auth === "loading" || (auth === "signed-in" && !syncReady) ? (
            <p>Loading your training data…</p>
          ) : (
            <form className="forge-auth__form" onSubmit={submitAuth}>
              <h2>
                {setupAvailable
                  ? "Create your Forge account"
                  : "Sign in to Forge"}
              </h2>
              {setupAvailable && (
                <label>
                  Name
                  <input
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={100}
                  />
                </label>
              )}
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete={
                    setupAvailable ? "new-password" : "current-password"
                  }
                  minLength={setupAvailable ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              {setupAvailable && (
                <>
                  <label>
                    Setup key
                    <input
                      type="password"
                      autoComplete="off"
                      value={setupKey}
                      onChange={(e) => setSetupKey(e.target.value)}
                      required
                    />
                  </label>
                  <small>
                    Use at least 8 characters. Registration closes after the
                    first account.
                  </small>
                </>
              )}
              {authError && (
                <div className="forge-auth__error" role="alert">
                  {authError}
                </div>
              )}
              <button type="submit" disabled={authBusy}>
                {authBusy
                  ? "Please wait…"
                  : setupAvailable
                    ? "Create account"
                    : "Sign in"}
                <span>
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M7 17 17 7M7 7h10v10" />
                  </svg>
                </span>
              </button>
            </form>
          )}
          <div className="forge-auth__foot">FORGE / A FULCRUM PROJECT</div>
        </div>
      </main>
    );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/forge-logo.svg" alt="Forge" />
        </div>
        <div className="sidebar-section">WORKSPACE</div>
        <button
          className={`nav-link ${page === "progress" ? "active" : ""}`}
          type="button"
          onClick={() => setPage("progress")}
        >
          <span>▥</span> Progress
        </button>
        <button
          className={`nav-link ${page === "library" ? "active" : ""}`}
          type="button"
          onClick={() => setPage("library")}
        >
          <span>▦</span> Exercise library
        </button>
        <button
          className={`nav-link ${page === "routines" ? "active" : ""}`}
          type="button"
          onClick={() => setPage("routines")}
        >
          <span>◫</span> My routines
        </button>
        <button
          className={`nav-link ${page === "workout" ? "active" : ""}`}
          type="button"
          onClick={() => setPage("workout")}
        >
          <span>▷</span> Train
        </button>
        {syncError && (
          <p role="alert" style={{ color: "#C47E68", padding: "0 12px" }}>
            {syncError}
          </p>
        )}
        <div className="sidebar-bottom">
          <div className="status-dot" /> FORGE / {syncStatus.toUpperCase()}{" "}
          <p>Build strength. Track progress.</p>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar forge-account-header">
          <img
            className="forge-header-mobile-logo"
            src="/forge-logo.svg"
            alt="Forge"
          />
          <div className="forge-header-account">
            <div className="forge-account-details">
              <strong>{account?.name || "Forge"}</strong>
              <span>
                LEVEL {game.level} <span aria-hidden="true">·</span>{" "}
                {game.xp.toLocaleString()} XP
              </span>
            </div>
            <div className="forge-account-menu">
              <button
                type="button"
                className="forge-account-menu-toggle"
                aria-label="Account options"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="5" r="1" />
                  <circle cx="12" cy="12" r="1" />
                  <circle cx="12" cy="19" r="1" />
                </svg>
              </button>
              {accountMenuOpen && (
                <div className="forge-account-dropdown">
                  <button type="button" onClick={signOut}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        {page === "library" ? (
          <>
            <section className="library-section">
              <div className="section-heading">
                <div>
                  <div className="eyebrow">BROWSE MOVEMENTS</div>
                  <h2>Find an exercise</h2>
                </div>
                <span className="result-count">
                  {loading ? "LOADING" : `${filtered.length} RESULTS`}
                </span>
              </div>
              <div className="toolbar">
                <label className="search-field">
                  <span aria-hidden="true">⌕</span>
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search exercises or muscles..."
                    aria-label="Search exercises"
                  />
                </label>
                <button
                  type="button"
                  className={`favorites-filter ${favoritesOnly ? "on" : ""}`}
                  onClick={() => setFavoritesOnly((v) => !v)}
                  aria-pressed={favoritesOnly}
                >
                  ☆ <span>Saved only</span>
                </button>
              </div>
              <div className="filters">
                <label>
                  {" "}
                  MUSCLE GROUP
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                  >
                    <option>All muscles</option>
                    {Object.keys(GROUPS).map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
                <label>
                  DIFFICULTY
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                  >
                    <option>All levels</option>
                    {["beginner", "intermediate", "advanced"].map((d) => (
                      <option key={d} value={d}>
                        {label(d)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  EXERCISE TYPE
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <option>All types</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {label(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="clear-button" onClick={reset}>
                  Clear filters{" "}
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M7 17 17 7M7 7h10v10" />
                  </svg>
                </button>
              </div>
              {loading ? (
                <div className="empty-state">
                  Loading the exercise database…
                </div>
              ) : error ? (
                <div className="empty-state error">
                  {error}
                  <p>
                    Make sure <code>public/data/exercises.json</code> exists.
                  </p>
                </div>
              ) : filtered.length === 0 ? (
                <div className="empty-state">
                  No matching exercises.
                  <p>Try another search or clear your filters.</p>
                  <button type="button" onClick={reset}>
                    Reset filters
                  </button>
                </div>
              ) : (
                <>
                  <div className="exercise-grid">
                    {filtered.slice(0, visible).map((exercise) => (
                      <article className="exercise-card" key={exercise.id}>
                        <div className="card-top">
                          <span className="card-number">
                            {label(exercise.category || "Exercise")}
                          </span>
                          <button
                            type="button"
                            className={`favorite-button ${favorites.includes(exercise.id) ? "saved" : ""}`}
                            aria-label={
                              favorites.includes(exercise.id)
                                ? "Remove from saved"
                                : "Save exercise"
                            }
                            onClick={() => toggleFavorite(exercise.id)}
                          >
                            {favorites.includes(exercise.id) ? "★" : "☆"}
                          </button>
                        </div>
                        <button
                          className="card-main"
                          type="button"
                          onClick={() => setSelected(exercise)}
                        >
                          <div className="category-tag">
                            {label(exercise.body_part || "Movement")}
                          </div>
                          <h3>{exercise.name_en}</h3>
                          <div className="muscle-list">
                            {(exercise.primary_muscles || [])
                              .slice(0, 3)
                              .map((m) => (
                                <span key={m}>{label(m)}</span>
                              ))}
                          </div>
                          <div className="card-footer">
                            <span>
                              {label(exercise.difficulty || "Unspecified")}
                            </span>
                            <span className="view-detail">
                              DETAILS{" "}
                              <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M7 17 17 7M7 7h10v10" />
                              </svg>
                            </span>
                          </div>
                        </button>
                      </article>
                    ))}
                  </div>
                  {visible < filtered.length && (
                    <button
                      className="load-more"
                      type="button"
                      onClick={() => setVisible((v) => v + 24)}
                    >
                      Load more exercises <span>↓</span>
                    </button>
                  )}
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
          </>
        ) : page === "progress" ? (
          <>
            {!sessionStorage.getItem("forge:hide-home-hero") && (
              <section className="forge-home-action" aria-label="Quick workout">
                <div className="forge-home-copy">
                  <div className="forge-hero-topline">
                    <span className="forge-home-kicker">TRAINING / READY</span>
                    <span className="forge-hero-status">
                      <span className="forge-live-dot" /> ONLINE
                    </span>
                  </div>
                  <h2>
                    Make your
                    <br />
                    <em>next move.</em>
                  </h2>
                  <p>Pick up where you left off. The next session is yours.</p>
                  <div className="forge-hero-meter">
                    <span>LVL {game.level}</span>
                    <div className="forge-hero-meter-track">
                      <span style={{ width: `${(game.xp % 500) / 5}%` }} />
                    </div>
                    <span>{game.xp.toLocaleString()} XP</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.removeItem("forge:hide-home-hero");
                    navigate("workout");
                  }}
                >
                  Begin session{" "}
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </button>
              </section>
            )}
            <ProgressDashboard exercises={exercises} />
          </>
        ) : page === "workout" ? (
          <WorkoutTracker
            exercises={exercises}
            mode="workout"
            onDone={() => {
              sessionStorage.setItem("forge:hide-home-hero", "1");
              navigate("progress");
            }}
          />
        ) : (
          <RoutineBuilder
            exercises={exercises}
            addExerciseId={addExercise}
            onAddHandled={() => setAddExercise(null)}
          />
        )}
      </main>
      <nav className="forge-mobile-nav" aria-label="Main navigation">
        <button
          type="button"
          aria-current={page === "progress" ? "page" : undefined}
          onClick={() => navigate("progress")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="3" y="14" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
          </svg>
          <small>Home</small>
        </button>
        <button
          type="button"
          aria-current={page === "routines" ? "page" : undefined}
          onClick={() => navigate("routines")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <path d="M9 4v16M12 9h5M12 13h5" />
          </svg>
          <small>Routines</small>
        </button>
        <button
          type="button"
          className="forge-mobile-train"
          aria-current={page === "workout" ? "page" : undefined}
          onClick={() => navigate("workout")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m8 5 11 7-11 7V5Z" />
          </svg>
          <small>Train</small>
        </button>
        <button
          type="button"
          aria-current={page === "library" ? "page" : undefined}
          onClick={() => navigate("library")}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m16 16 5 5" />
          </svg>
          <small>Library</small>
        </button>
      </nav>
      {selected && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <section
            className="detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-title"
          >
            <div className="modal-top">
              <span>EXERCISE / {selected.id.toUpperCase()}</span>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close details"
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <div className="detail-visual">
                <h3>MOVEMENT DEMONSTRATION</h3>
                <ExerciseVisual exercise={selected} />
              </div>
              <div className="eyebrow">MOVEMENT DETAILS</div>
              <h2 id="detail-title">{selected.name_en}</h2>
              <div className="detail-tags">
                <span>{label(selected.category || "Exercise")}</span>
                <span>{label(selected.difficulty || "Unspecified")}</span>
                {selected.is_bodyweight && <span>Bodyweight</span>}
                {selected.is_unilateral && <span>Unilateral</span>}
              </div>
              {selected.description_en && (
                <p className="detail-description">{selected.description_en}</p>
              )}
              <div className="muscle-illustrations">
                <h3>MUSCLES TARGETED</h3>
                <div className="muscle-image-grid">
                  {[
                    ...new Set([
                      ...(selected.primary_muscles || []),
                      ...(selected.secondary_muscles || []),
                    ]),
                  ].map((m) => (
                    <MuscleVisual key={m} muscle={m} />
                  ))}
                </div>
              </div>
              <div className="detail-columns">
                <div>
                  <h3>PRIMARY MUSCLES</h3>
                  <div className="detail-muscles">
                    {(selected.primary_muscles || []).map((m) => (
                      <span key={m}>{label(m)}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <h3>SECONDARY MUSCLES</h3>
                  <div className="detail-muscles secondary">
                    {(selected.secondary_muscles || []).map((m) => (
                      <span key={m}>{label(m)}</span>
                    ))}
                  </div>
                </div>
              </div>
              {Boolean(selected.instructions_en?.length) && (
                <div className="instructions">
                  <h3>HOW TO PERFORM</h3>
                  <ol>
                    {selected.instructions_en?.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
              {Boolean(selected.tips_en?.length) && (
                <div className="instructions">
                  <h3>TECHNIQUE NOTES</h3>
                  <ul>
                    {selected.tips_en?.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
              <button
                type="button"
                className="modal-save"
                onClick={() => {
                  setAddExercise(selected.id);
                  setSelected(null);
                  setPage("routines");
                }}
              >
                ＋ Add to routine
              </button>
              <button
                type="button"
                className="modal-save"
                onClick={() => toggleFavorite(selected.id)}
              >
                {favorites.includes(selected.id)
                  ? "★ Saved to favorites"
                  : "☆ Save exercise"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
export default App;
