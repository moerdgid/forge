import { useMemo, useState } from "react";
import type { Exercise } from "./types/exercise";
import type { GameSession } from "./gamification";
import { calculateMuscleMastery, type MuscleGroup } from "./muscleMasteryLogic";
import "./MuscleMastery.css";

type Props = { history: GameSession[]; exercises: Exercise[] };
type Region = { group: MuscleGroup; front?: boolean; d: string };
const regions: Region[] = [
  {
    group: "Shoulders",
    front: true,
    d: "M48 47 Q34 47 30 66 L42 88 L53 74 Z M92 47 Q106 47 110 66 L98 88 L87 74 Z",
  },
  {
    group: "Chest",
    front: true,
    d: "M55 51 L69 57 L69 88 L48 83 L43 66 Z M71 57 L85 51 L97 66 L92 83 L71 88 Z",
  },
  {
    group: "Biceps",
    front: true,
    d: "M28 72 L41 89 L34 119 L22 112 Z M112 72 L99 89 L106 119 L118 112 Z",
  },
  {
    group: "Core",
    front: true,
    d: "M50 91 L69 95 L69 150 L56 143 L47 120 Z M71 95 L90 91 L93 120 L84 143 L71 150 Z",
  },
  {
    group: "Quads",
    front: true,
    d: "M49 155 L69 162 L67 227 L51 223 L44 186 Z M71 162 L91 155 L96 186 L89 223 L73 227 Z",
  },
  {
    group: "Calves",
    front: true,
    d: "M52 237 L66 238 L65 291 L57 303 L50 285 Z M74 238 L88 237 L90 285 L83 303 L75 291 Z",
  },
  {
    group: "Shoulders",
    d: "M48 47 L32 58 L41 87 L54 72 Z M92 47 L108 58 L99 87 L86 72 Z",
  },
  {
    group: "Back",
    d: "M56 51 L69 61 L69 143 L51 133 L42 92 Z M71 61 L84 51 L98 92 L89 133 L71 143 Z",
  },
  {
    group: "Triceps",
    d: "M30 74 L42 89 L34 122 L22 114 Z M110 74 L98 89 L106 122 L118 114 Z",
  },
  {
    group: "Glutes",
    d: "M50 146 L69 150 L69 177 L53 184 L43 166 Z M71 150 L90 146 L97 166 L87 184 L71 177 Z",
  },
  {
    group: "Hamstrings",
    d: "M50 186 L68 183 L66 228 L51 232 L44 208 Z M72 183 L90 186 L96 208 L89 232 L74 228 Z",
  },
  {
    group: "Calves",
    d: "M52 237 L66 238 L65 291 L57 303 L50 285 Z M74 238 L88 237 L90 285 L83 303 L75 291 Z",
  },
];
function Figure({
  front,
  selected,
  levels,
  select,
}: {
  front: boolean;
  selected: MuscleGroup;
  levels: Map<MuscleGroup, number>;
  select: (group: MuscleGroup) => void;
}) {
  return (
    <svg
      className="forge-anatomy"
      viewBox="0 0 140 320"
      role="img"
      aria-label={front ? "Front muscle map" : "Back muscle map"}
    >
      <path
        className="forge-body-outline"
        d="M70 5 C54 5 52 18 55 32 L59 42 L46 47 Q31 49 25 64 L13 120 L9 148 L19 154 L27 125 L37 95 L43 144 L40 188 L49 236 L47 291 L53 315 L66 315 L70 241 L74 315 L87 315 L93 291 L91 236 L100 188 L97 144 L103 95 L113 125 L121 154 L131 148 L127 120 L115 64 Q109 49 94 47 L81 42 L85 32 C88 18 86 5 70 5 Z"
      />
      {regions
        .filter((region) => Boolean(region.front) === front)
        .map((region, index) => (
          <path
            key={index}
            className={`forge-anatomy-region ${selected === region.group ? "selected" : ""}`}
            style={{
              opacity:
                levels.get(region.group) === 1
                  ? 0.42
                  : 0.65 +
                    Math.min(0.35, (levels.get(region.group) ?? 1) * 0.025),
            }}
            d={region.d}
            onClick={() => select(region.group)}
          >
            <title>
              {region.group} · level {levels.get(region.group) ?? 1}
            </title>
          </path>
        ))}
    </svg>
  );
}
export function MuscleMastery({ history, exercises }: Props) {
  const mastery = useMemo(
    () => calculateMuscleMastery(history, exercises),
    [history, exercises],
  );
  const [selected, setSelected] = useState<MuscleGroup>("Chest");
  const current = mastery.find((item) => item.group === selected)!;
  const levels = new Map(mastery.map((item) => [item.group, item.level]));
  const trained = mastery.filter((item) => item.xp > 0).length;
  return (
    <section className="forge-progress-panel forge-mastery">
      <div className="forge-mastery-heading">
        <div>
          <div className="eyebrow">TRAINING PROFILE / MUSCLE MASTERY</div>
          <h2>Muscle mastery</h2>
          <p>Each muscle group levels up as you train it.</p>
        </div>
        <div className="forge-mastery-count">
          <strong>
            {trained}
            <span> / 10</span>
          </strong>
          <small>GROUPS TRAINED</small>
        </div>
      </div>
      <div className="forge-mastery-figures">
        <div>
          <Figure
            front
            selected={selected}
            levels={levels}
            select={setSelected}
          />
          <small>FRONT</small>
        </div>
        <div>
          <Figure
            front={false}
            selected={selected}
            levels={levels}
            select={setSelected}
          />
          <small>BACK</small>
        </div>
      </div>
      <div className="forge-mastery-selected">
        <div className="forge-mastery-selected-top">
          <div>
            <small>SELECTED GROUP</small>
            <h3>{current.group}</h3>
          </div>
          <div className="forge-mastery-level">LVL {current.level}</div>
        </div>
        <div className="forge-mastery-track">
          <span
            style={{
              width: `${(current.progress / current.nextLevelXp) * 100}%`,
            }}
          />
        </div>
        <div className="forge-mastery-meta">
          <span>{current.xp} mastery XP</span>
          <span>{current.nextLevelXp - current.progress} to next level</span>
        </div>
        <p>
          {current.primarySets} primary sets · {current.secondarySets} secondary
          sets
        </p>
      </div>
      <div className="forge-mastery-grid">
        {mastery.map((item) => (
          <button
            type="button"
            key={item.group}
            className={selected === item.group ? "active" : ""}
            onClick={() => setSelected(item.group)}
          >
            <span>{item.group}</span>
            <strong>LVL {item.level}</strong>
            <span className="forge-mastery-mini">
              <span
                style={{
                  width: `${(item.progress / item.nextLevelXp) * 100}%`,
                }}
              />
            </span>
          </button>
        ))}
      </div>
      <p className="forge-mastery-disclaimer">
        12 XP per primary set · 5 XP per secondary set. Mastery measures logged
        training, not muscle growth or strength.
      </p>
    </section>
  );
}
