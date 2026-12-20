# Forge

My personal workout tracker, built as part of my Fulcrum projects.

Forge is a mobile-first web app for planning workouts, logging sets, tracking progress, and making going to the gym a little more rewarding. The goal is to keep everything simple enough to actually use during a workout, while still having useful stats and some gamification.

**Live:** https://forge.moerdyk.dev  
**GitHub:** https://github.com/moerdgid/forge

## Tech stack

- React + TypeScript + Vite
- CSS for styling
- Cloudflare Workers for the backend
- Cloudflare D1 for the database
- RepDB exercise library
- Progressive Web App (PWA), installable on iPhone

## What it does

- **Routines:** Create and save workouts with exercises, sets, and targets.
- **Workout tracking:** Log weight, reps, distance, and duration.
- **Exercise library:** Search exercises, see muscle groups, and view exercise images.
- **Progress:** View workout history, weekly consistency, and training stats.
- **Muscle Mastery:** Track which muscle groups are getting the most attention.
- **Gamification:** Earn XP, level up, unlock achievements, and complete weekly challenges.
- **Progressive overload:** Get suggestions for increasing weight based on previous workouts.

### Muscle Mastery

Muscles earn points based on completed sets:

- Primary muscle: **10 points per set**
- Secondary muscle: **4 points per set**

The same scoring applies to every muscle group. It's meant to show training emphasis, not measure actual muscle growth.

### Weekly streaks

The weekly goal is **3 workouts**, counted Sunday through Saturday.

Workouts count toward the day they started, even if they finish after midnight.

## Running locally

```bash
npm install
npm run dev
```

The frontend runs through Vite.

For the local Cloudflare backend:

```bash
npx wrangler dev --port 8788
```

Local and production D1 databases are separate. Production accounts and workout history won't automatically appear locally.

### Building and deploying

```bash
npm run build
npx wrangler deploy
```

The Cloudflare deployment serves the built frontend and backend.

**Important:** Don't casually reset or overwrite the production D1 database. That's where actual workout history lives.

## Project structure

| Location | Purpose |
|---|---|
| `src/` | React components, workout logic, and styling |
| `src/WorkoutTracker.tsx` | Active workout tracking |
| `src/ProgressDashboard.tsx` | Progress and workout history |
| `src/gamification.ts` | XP and achievement logic |
| `src/muscleMasteryLogic.ts` | Muscle scoring calculations |
| `public/` | Exercise images, icons, and static assets |
| `worker/` | Cloudflare backend and database migrations |
| `wrangler.jsonc` | Cloudflare configuration, if using JSONC |

## Design

Forge uses a dark, retro-futuristic look with charcoal, forest green, sage, cream, and terracotta.

The idea is to feel like a polished fitness app without looking like every other generic gym tracker.

Mobile usability comes first. Big enough controls, minimal clutter, useful information, and as little unnecessary tapping as possible.

## Things to remember

- Workout history and account data are stored in Cloudflare D1.
- Local development uses a separate database.
- The iPhone Home Screen app uses the PWA manifest and Apple Touch Icon.
- Duration exercises use routine targets for their countdown timers.
- Muscle points are for comparing training coverage, not strength.
- Progressive overload suggestions are guidance, not automatic increases.
- Keep database migrations and deployment changes intentional.

## Future ideas

- Better workout analytics and strength trends
- More achievements and challenges
- Apple Health integration
- Improved exercise recommendations
- More personalized progression tracking
- General UI cleanup as I keep using it

---

Built for myself, because apparently having a gym membership wasn't enough of a project.
