# StudyMate
### An Agentic AI-Powered Study Planner and Task Management Assistant

**Plan smarter. Study better. Achieve more.**

StudyMate turns a student's assignments, exams and free time into a realistic weekly study plan, and keeps that plan up to date as the week goes on. When a session is missed or delayed, a task is finished early, or a new task arrives, StudyMate suggests changes to only the affected sessions, explains each one, and waits for the student to accept. AI planning runs on the **Google Gemini API free tier**. Every AI suggestion is checked by deterministic backend code, and a built-in scheduler takes over whenever the AI is unavailable.

> **Status: Final release (v2.0).** Software Engineering (14:332:452/567), Rutgers University, Fall 2026.
> Original proposal: [`docs/Agentic_AI_Study_Planner_Proposal.pdf`](docs/Agentic_AI_Study_Planner_Proposal.pdf) · Requirement status: [`FUTURE_DEVELOPMENT.md`](FUTURE_DEVELOPMENT.md) · Team branches: [`docs/TEAM_WORKFLOW.md`](docs/TEAM_WORKFLOW.md)

---

## Contents
1. [Features](#features)
2. [Technology stack](#technology-stack)
3. [Architecture](#architecture)
4. [Quick start](#quick-start)
5. [MongoDB setup](#mongodb-setup)
6. [Gemini API setup (free tier)](#gemini-api-setup-free-tier)
7. [Fallback mode](#fallback-mode-no-api-key)
8. [Free-tier limits](#free-tier-limits-and-quota-monitoring)
9. [Commands](#commands)
10. [Testing and CI](#testing-and-ci)
11. [Project structure](#project-structure)
12. [Known limitations](#known-limitations)
13. [Troubleshooting](#troubleshooting)

---

## Features

| Area | What the student can do | Req. |
|---|---|---|
| **Accounts** | Sign up, log in, log out. bcrypt-hashed passwords, JWT-protected API, private data per student. | FR-1, NFR-4 |
| **Tasks** | Add, edit, delete and complete assignments, exams, quizzes, projects and readings. Search, filter by course or priority, see deadline urgency. | FR-2 |
| **Goals and steps** | Split a big task into 2–6 steps. Gemini suggests them, or a template does when AI is off. The planner schedules the steps, and the goal completes when its last step does. | FR-3 |
| **Availability** | Choose study days, hours, a daily limit, the longest session and the break length. | FR-4 |
| **AI study plan** | One click: Gemini ranks tasks, splits work into focused sessions and explains each one. The backend checks every session against your rules. | FR-5, FR-6, FR-10 |
| **Weekly schedule** | Week and list views. Click a session to move it, delete it, or mark it done, missed or delayed. | FR-7, FR-8, FR-11 |
| **Plan updates** | "Update plan" (or marking a session missed or delayed) proposes changes with a reason for each. Accept them or keep your current plan. Sessions you moved yourself are never touched. | FR-9, FR-10, FR-12, UC-5, UC-6 |
| **Progress** | Time studied this week, completion rate, time per course, and plan version history. | FR-8, FR-13 |
| **Early warnings** | Tasks that won't fit before their deadline are flagged on the dashboard, with concrete suggestions: what to shorten, which study time to add, which lower-priority work to push back. | FR-14 |
| **Calendar and reminders** | Export the plan as an `.ics` file for Google, Apple or Outlook calendar. Optional reminders before each session. | FR-15 |
| **AI assistant** | Ask "What should I study today?" and similar questions. Answers use your tasks, availability and plan. | — |

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, React Router, Axios, Lucide icons |
| Backend | Node.js ≥ 20, Express 5, Mongoose 9, bcryptjs, jsonwebtoken, helmet, express-rate-limit |
| Database | MongoDB (local or Atlas) |
| AI | Google Gemini API via `@google/genai`, free tier only, structured JSON output |
| Testing | Jasmine (unit + API integration with Supertest), Cucumber (user-story scenarios), GitHub Actions CI |

## Architecture

```
React (Vite, :5173) ──/api proxy──▶ Express API (:5000) ──▶ MongoDB
                                        │
                                        ├─ plannerService      first plan + deterministic scheduler
                                        ├─ replanService       updates that move only affected sessions
                                        ├─ validationService   hard rules — AI output is never trusted
                                        ├─ breakdownService    goals → steps
                                        ├─ insightsService     progress + at-risk warnings
                                        ├─ calendarService     .ics export
                                        └─ aiService           Gemini free tier behind one agent interface
```

**Plan update flow (UC-6):**
1. Lock what must not move: completed history, sessions in progress, and sessions the student placed by hand.
2. Collect work that needs a new slot: missed, delayed, or never-marked sessions, plus sessions that no longer fit (new hours, new deadline, lower daily limit).
3. Remove sessions for finished, deleted or overdue tasks, which frees their time.
4. Ask Gemini to place the needed work around the locked "busy" blocks. The validator drops anything that breaks a rule, and the deterministic scheduler fills the rest.
5. Build a list of changes (moved, added, removed, shortened), each with a reason.
6. Save it as a **proposal**. Accepting it makes it the next plan version. Rejecting it keeps the current plan. A proposal expires if the plan changes first.

Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) · [`docs/API.md`](docs/API.md) · [`docs/DEVELOPMENT_NOTES.md`](docs/DEVELOPMENT_NOTES.md)

## Quick start

Prerequisites: **Node.js 20+** (22 LTS recommended), **npm**, **MongoDB** (local or Atlas), and optionally a free **Google AI Studio** API key.

```bash
unzip StudyMate_Final.zip && cd StudyMate     # or: git clone <your repo> && cd StudyMate
npm run install:all      # root + backend + frontend dependencies
npm run setup            # creates backend/.env with a random JWT secret (never overwrites)
npm run seed             # optional demo account: demo@studymate.app / demo1234
npm run dev              # starts backend and frontend together
```

Open **http://localhost:5173**. The API runs on **http://localhost:5000** (health check: `/api/health`).

## MongoDB setup

Set `MONGODB_URI` in `backend/.env`.

- **Local:** install MongoDB Community Server (macOS: `brew install mongodb-community && brew services start mongodb-community`) and keep `mongodb://127.0.0.1:27017/studymate`.
- **Atlas (free M0):** create a cluster, add a database user, allow your IP under *Network Access*, then paste the connection string: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/studymate?retryWrites=true&w=majority`.

## Gemini API setup (free tier)

1. Open https://aistudio.google.com/app/apikey and click **Create API key**. Do **not** set up billing.
2. In `backend/.env`:
   ```env
   GEMINI_API_KEY=your_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```
3. Restart the backend. It prints `[ai] Gemini enabled`, and Settings → AI planning shows **Gemini connected**.

`gemini-2.5-flash` was listed as free on the [official pricing page](https://ai.google.dev/gemini-api/docs/pricing) when this was built. `gemini-2.5-flash-lite` is also free and usually has higher quotas. Before changing models, check the model is still marked **Free of charge**. StudyMate never enables billing and never uses OpenAI or Anthropic.

The key stays in `backend/.env` (git-ignored) and is never sent to the browser. Only planning data is sent to Gemini: task titles, courses, types, deadlines, estimates, short descriptions and availability. Names, emails and passwords are never sent.

## Fallback mode (no API key)

Everything works without a key:
- **Plans and plan updates** use the deterministic scheduler, and the planner says "Planned by the built-in planner".
- **Splitting a task into steps** uses a template based on its type (Exam, Project and so on).
- **The assistant** shows a clear "not connected" message. It never fakes an answer.

The same fallback happens automatically per request when Gemini hits a rate limit (HTTP 429), times out, rejects the key, can't find the model, or returns invalid output.

## Free-tier limits and quota monitoring

- Limits apply per Google Cloud project (requests per minute, tokens per minute, requests per day) and change over time. Daily quotas reset at midnight Pacific time. Check yours at https://aistudio.google.com/usage.
- Gemini calls: generating a plan = 1, updating a plan = 1 (0 when nothing needs placing), splitting a task = 1, each assistant message = 1.
- StudyMate protects your quota: no automatic retries on 429, a local limit of 8 AI requests per minute, a 45-second timeout, and fallback instead of retrying.

## Commands

| Command (from the root folder) | What it does |
|---|---|
| `npm run install:all` | Install all dependencies |
| `npm run setup` | Create `backend/.env` from the example |
| `npm run dev` | Backend (auto-reload) + frontend |
| `npm start` | Backend (plain node) + frontend |
| `npm run seed` | Reset the demo account `demo@studymate.app` / `demo1234` |
| `npm test` | All backend tests: unit → integration → acceptance |
| `npm run test:unit` / `test:integration` / `test:acceptance` | One suite |
| `npm run build` | Production build of the frontend |

## Testing and CI

```bash
npm test
```

| Suite | Tool | Covers |
|---|---|---|
| Unit (74 specs) | Jasmine | validation rules, scheduler, replanning (missed, delayed, finished early, availability changes, manual edits kept), subtask suggestions, at-risk warnings, `.ics` export, Gemini parsing and error mapping (mocked) |
| Integration (57 specs) | Jasmine + Supertest + real MongoDB | every API route: auth, tasks, subtasks, availability, plans, session status, proposals (accept, reject, expire), deadline override, insights, calendar, reminder settings |
| Acceptance (8 scenarios) | Cucumber | the proposal's user stories: US-1 *Plan fits before the deadline*, US-2 *Missed session gets moved*, US-3 *Moving a suggested session survives later re-plans*, plus fallback and validation scenarios |

Integration tests use `MONGODB_URI_TEST` (default `mongodb://127.0.0.1:27017/studymate_test`) and drop that database afterwards. Tests never call the real Gemini API.

**CI:** `.github/workflows/ci.yml` runs all three suites against a MongoDB service, and builds the frontend, on every push to `main` and every pull request.

## Project structure

```
StudyMate/
├── .github/workflows/ci.yml
├── package.json · README.md · FUTURE_DEVELOPMENT.md · scripts/setup.mjs
├── docs/                        proposal, architecture, schema, API, dev notes, team workflow
├── backend/
│   ├── src/
│   │   ├── models/              User, Task, Availability, StudyPlan, StudySession
│   │   ├── controllers/         auth, tasks, availability, plans, dashboard, insights, assistant
│   │   ├── services/            planner, replan, validation, breakdown, insights, calendar, ai, planStore
│   │   ├── routes/ · middleware/ · validators/ · utils/ · config/
│   ├── spec/                    Jasmine unit + integration tests
│   ├── features/                Cucumber scenarios
│   └── scripts/seed.js
└── frontend/src/
    ├── pages/                   Dashboard, Tasks, Planner, Availability, Progress, Assistant, Settings, Auth
    ├── components/              ui/, layout/, tasks/, planner/
    ├── hooks/useReminders.js · api/ · context/ · utils/
```

## Known limitations

- **Reminders only show while StudyMate is open in a browser tab.** For reminders when it's closed, export the plan to your phone's calendar; the `.ics` file includes alarms when reminders are on.
- **Calendar sync is one-way export (`.ics`).** Live two-way Google Calendar sync would need OAuth app verification, and Canvas/LMS import was out of scope.
- **The planning window is the next 7 days.** Work due later is planned as time allows; the rest shows as "carry-over".
- **One study window per day,** with the same hours on every selected day.
- **Unmarked past sessions count as not done.** A plan update reschedules them ("Not marked done"), so mark sessions done to keep the plan accurate.
- **Timezones:** sessions are stored as local wall-clock times. A daylight-saving change inside the week can shift deadline checks by one hour.
- **The assistant is advisory.** It can't change your data.
- **No automated frontend tests;** the frontend is checked by a production build in CI.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Could not connect to MongoDB` | Start MongoDB or fix `MONGODB_URI`. For Atlas, check the IP allow-list and URL-encode special characters in the password. |
| `Port 5000 is already in use` (macOS AirPlay) | Turn off AirPlay Receiver, or set e.g. `PORT=3500` in `backend/.env`. The frontend follows it automatically (Vite prints `API proxy: /api → …`). |
| `Port 5173 is already in use` | An old frontend is still running: `lsof -ti :5173 \| xargs kill`, then `npm run dev`. |
| "Cannot reach the StudyMate server" | The backend isn't running; check the `api` output in the terminal. |
| Logged out after every restart | Run `npm run setup` to create a persistent `JWT_SECRET`. |
| Always "built-in planner" | Check `GEMINI_API_KEY`, restart, and look at Settings → AI planning for the last AI error. |
| "Your plan changed after these suggestions were made" | You edited the plan while a proposal was open. Click **Update plan** again. |
| Integration tests can't connect | Set `MONGODB_URI_TEST` if MongoDB isn't at `127.0.0.1:27017`. |
