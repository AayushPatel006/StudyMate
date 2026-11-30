# Database Schema — StudyMate v2.0 (MongoDB / Mongoose)

Database: `studymate` (from `MONGODB_URI`). Every collection except `users` has a `userId`, and every query filters on it.

## users

| Field | Type | Notes |
|---|---|---|
| `name` | String, required, ≤ 80 | |
| `email` | String, required, unique, lowercase | |
| `passwordHash` | String, `select: false` | bcrypt |
| `preferences.remindersEnabled` | Boolean, default false | FR-15 |
| `preferences.reminderMinutes` | 5 \| 10 \| 15 \| 30 \| 60, default 10 | minutes before a session |
| `createdAt`, `updatedAt` | Date | |

## tasks

| Field | Type | Notes |
|---|---|---|
| `userId` | ObjectId → users | indexed |
| `title` | String, ≤ 120 | |
| `course` | String, ≤ 80 | |
| `description` | String, ≤ 2000 | |
| `type` | `Assignment, Exam, Quiz, Project, Reading, Other` | |
| `dueDate` | Date | UTC instant |
| `estimatedHours` | Number 0.25–200 | quarter-hour steps |
| `priority` | `High, Medium, Low` | |
| `status` | `Pending, In Progress, Completed` | |
| `completedAt` | Date \| null | |
| `parentTaskId` | ObjectId → tasks \| null | **FR-3**: set on a step; the parent is a "goal". One level only. |

A task with at least one step is a **goal**. Goals are not scheduled directly; their steps are.

## availabilities (one per user)

| Field | Type | Notes |
|---|---|---|
| `availableDays` | [0–6] | 0 = Sunday |
| `preferredStartTime`, `preferredEndTime` | `HH:MM` | window ≥ 30 min |
| `maxStudyHoursPerDay` | 0.5–16 | ≤ window length |
| `maxSessionMinutes` | 30–240, default 90 | |
| `breakMinutes` | 0–60, default 15 | |

## studyplans (versions and proposals)

| Field | Type | Notes |
|---|---|---|
| `version` | Number \| null | assigned when the plan becomes active; proposals have none |
| `status` | `active, archived, proposed` | one active plan and at most one proposal per user |
| `kind` | `initial, update, rebuild` | how the version was created |
| `parentPlanId` | ObjectId \| null | the active plan a proposal was built from |
| `revision` | Number | incremented on every change to the active plan |
| `baseRevision` | Number \| null | a proposal is valid only while `active.revision === baseRevision` |
| `generatedBy` | `gemini, fallback` | |
| `model`, `fallbackReason`, `summary` | String | |
| `windowStart`, `windowEnd` | `YYYY-MM-DD` | local 7-day window |
| `tzOffset` | Number | browser offset in minutes |
| `priorities` | [{ taskId, title, course, rank, reason }] | task ranking |
| `warnings` | [{ type, severity, message, taskId, unscheduledHours }] | `INSUFFICIENT_TIME`, `OVERDUE`, `CARRYOVER`, `NO_AVAILABILITY`, `AI_ADJUSTED`, `EDITED_SESSION_CONFLICT` |
| `changes` | [{ type, taskId, taskTitle, from, to, reason }] | **FR-10**: `moved \| added \| removed \| changed` |
| `counts` | { moved, added, removed, changed } | |
| `proposal` | { removeSessionIds, carriedOverIds, addSessions } | what accepting will do |
| `stats` | { totalSessions, totalMinutes, aiProposed, aiAccepted, aiRejected, algorithmFilled } | |
| `stale` | Boolean | tasks or availability changed since this version |

## studysessions

| Field | Type | Notes |
|---|---|---|
| `planId` | ObjectId → studyplans | moves to the new version when a proposal is accepted |
| `taskId` | ObjectId → tasks | |
| `taskTitle`, `course`, `priority` | denormalised | kept in sync when the task is edited |
| `date` | `YYYY-MM-DD` | local wall clock |
| `startTime`, `endTime` | `HH:MM` | local wall clock |
| `duration` | Number (minutes) | |
| `focus` | String ≤ 160 | concrete step for this session |
| `explanation` | String ≤ 500 | why it was scheduled then |
| `source` | `ai, algorithm` | |
| `status` | `scheduled, completed, missed, delayed` | **FR-8** |
| `statusUpdatedAt` | Date \| null | |
| `isManuallyEdited` | Boolean | **FR-12**: locked during re-plans |
| `carriedOver` | Boolean | missed/delayed/unmarked work that a re-plan has already rescheduled |

Time studied on a task = the sum of `duration` over its `completed` sessions (across all versions). The planner schedules `estimate − studied`.

## Relationships

```
users 1─┬─* tasks 1─* tasks (steps, via parentTaskId)
        │     └───* studysessions *──1 studyplans *──1 users
        └─1 availabilities
```
