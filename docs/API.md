# API Reference — StudyMate v2.0

Base URL: `http://localhost:5000/api` (the frontend calls `/api` and Vite proxies it).

**Headers**
- `Authorization: Bearer <token>`: required everywhere except `/health`, `/auth/register` and `/auth/login`.
- `X-Timezone-Offset: <minutes>`: the browser's `new Date().getTimezoneOffset()` (e.g. `300` for New York in winter). Used for planning and validation.

**Errors** always have this shape:
```json
{ "error": { "message": "Human readable", "code": "MACHINE_CODE", "details": { "field": "message" } } }
```
Common codes: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `EMAIL_TAKEN` (409), `PROPOSAL_EXPIRED` (409), `SCHEDULE_CONFLICT` (422), `DEADLINE_WARNING` (422), `LOCAL_RATE_LIMIT` (429), `AI_NOT_CONFIGURED` (503).

Rate limits per server: auth routes 50 per 15 min. AI routes (`/plans/generate`, `/plans/replan`, `/tasks/:id/breakdown`, `/assistant/chat`) 8 per minute.

---

## Auth
| Method & path | Body | Response |
|---|---|---|
| `POST /auth/register` | `{ name, email, password (≥8) }` | `201 { token, user }` |
| `POST /auth/login` | `{ email, password }` | `{ token, user }` · `401 INVALID_CREDENTIALS` |
| `GET /auth/me` | — | `{ user }` |
| `PATCH /auth/me` | `{ name?, preferences?: { remindersEnabled?: boolean, reminderMinutes?: 5\|10\|15\|30\|60 } }` | `{ user }` |

`user = { id, name, email, createdAt, preferences: { remindersEnabled, reminderMinutes } }`

## Dashboard and insights
| Method & path | Response |
|---|---|
| `GET /dashboard` | `{ user, today, stats: { activeTasks, completedTasks, totalTasks, dueThisWeek, overdue, totalEstimatedHours, plannedHours }, upcomingTasks, todaySessions, plan, availabilityConfigured, atRisk: [{ taskId, title, severity, message }] }`. Goals are counted through their steps. |
| `GET /insights` | `{ week: { days: [{ date, studiedMinutes, plannedMinutes }], studiedMinutes, sessionsDone, sessionsMissed, sessionsDelayed, sessionsUnreported, completionRate }, totals, byCourse, history, atRisk: [{ …, severity: 'error'\|'warning', remainingHours, plannedHours, shortByHours, suggestions: [string] }] }` |

## Tasks
| Method & path | Notes |
|---|---|
| `GET /tasks` | `{ tasks, courses }`. Each task includes `completedMinutes` (time studied) and `parentTaskId` (for steps). |
| `POST /tasks` | `{ title*, course*, dueDate* (ISO, future), estimatedHours* (0.25–200), type, priority, status, description }` → `201 { task }` |
| `GET /tasks/:id` | `{ task }` |
| `PATCH /tasks/:id` | Any subset of the fields. Completing a goal completes its steps; completing the last step completes the goal. |
| `DELETE /tasks/:id` | Deletes the task, its steps and its sessions → `{ ok, deletedSessions, deletedSubtasks }` |
| `POST /tasks/:id/breakdown` | **FR-3.** Suggests steps without saving them → `{ source: 'gemini'\|'template', subtasks: [{ title, estimatedHours, dueDate }], fallbackCode? }` |
| `POST /tasks/:id/subtasks` | `{ subtasks: [{ title, estimatedHours, dueDate }] }` → `201 { goal, subtasks }`. Steps can't be due after the goal, and steps can't be split further. |

Any task change marks the active plan as out of date (`stale: true`).

## Availability
| Method & path | Notes |
|---|---|
| `GET /availability` | `{ availability }`. Defaults with `configured: false` if never saved. |
| `PUT /availability` | `{ availableDays: [0–6], preferredStartTime, preferredEndTime, maxStudyHoursPerDay, maxSessionMinutes?, breakMinutes? }` |

## Plans
| Method & path | Notes |
|---|---|
| `POST /plans/generate` | First plan: built and saved directly. If a plan already exists, re-plans the whole week (keeping hand-edited sessions and history) and applies it immediately. → `201 { plan, sessions, fallbackCode }` |
| `GET /plans/active` | `{ plan \| null, sessions }`. Sessions include history (done, missed, delayed). |
| `GET /plans` | Last 20 plan versions (proposals excluded) |
| `GET /plans/active/calendar.ics` | **FR-15.** `text/calendar` download of the active plan. Includes alarms when reminders are on. |
| `POST /plans/replan` | **FR-9.** `{ mode?: 'update' \| 'rebuild' }`. Returns `{ upToDate: true }` when nothing needs to change, otherwise `201 { upToDate: false, proposal }`. Nothing is applied yet. |
| `GET /plans/proposal` | `{ proposal \| null, expired }` |
| `POST /plans/proposal/accept` | The proposal becomes the next plan version → `{ plan, sessions }`. `409 PROPOSAL_EXPIRED` if the plan changed after the proposal was made. |
| `POST /plans/proposal/reject` | Discards the proposal; the current plan stays active. |

A **proposal** is a `StudyPlan` with `status: 'proposed'`, plus:
```json
{
  "summary": "1 moved · 1 added",
  "changes": [
    { "type": "moved", "taskTitle": "Project slides", "from": { "date": "2026-11-10", "startTime": "19:30", "endTime": "20:30" }, "to": { "date": "2026-11-11", "startTime": "18:00", "endTime": "19:00" }, "reason": "Missed on Tue, Nov 10 7:30 PM — moved to a free slot" },
    { "type": "added", "taskTitle": "Lab", "to": { … }, "reason": "New task added to your plan" }
  ],
  "warnings": [ … ]
}
```
Change types: `moved`, `added`, `removed`, `changed` (shortened).

## Sessions
| Method & path | Notes |
|---|---|
| `PATCH /sessions/:id` | `{ date, startTime, endTime, force? }`. Marks the session `isManuallyEdited` (later re-plans won't move it). `422 SCHEDULE_CONFLICT` for overlaps, outside study hours or over the daily limit. `422 DEADLINE_WARNING` if it would end after the deadline; resend with `force: true` to keep it anyway (UC-5 3a). |
| `PATCH /sessions/:id/status` | **FR-8.** `{ status: 'completed' \| 'missed' \| 'delayed' \| 'scheduled' }` → `{ session, taskProgress: { completedMinutes, estimatedMinutes, status, looksDone } }`. A session can't be marked missed before it starts (`400 NOT_STARTED`). |
| `DELETE /sessions/:id` | `{ ok: true }` |

## AI
| Method & path | Notes |
|---|---|
| `GET /ai/status` | `{ provider, configured, model, lastError, lastErrorAt, lastSuccessAt }`. Never includes the key. |
| `POST /assistant/chat` | `{ message, history? }` → `{ reply, model }`. `503 AI_NOT_CONFIGURED` without a key; `429 AI_RATE_LIMITED` when over the free-tier quota. |
