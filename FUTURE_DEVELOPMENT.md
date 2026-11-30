# StudyMate — Requirement Status and Future Work

StudyMate was built in two phases of the same codebase: the **midterm MVP** (Phase 1) and the **final release** (Phase 2, v2.0). This file records which requirements from the [original proposal](docs/Agentic_AI_Study_Planner_Proposal.pdf) are met, where they live in the code, and what could come next.

## 1. Functional requirements

| Req. | Requirement (proposal wording, shortened) | Status | Phase | Where |
|---|---|---|---|---|
| FR-1 | Sign up, log in, log out | ✅ Done | 1 | `authController.js`, `AuthPage.jsx` |
| FR-2 | Add, edit, delete tasks with course, deadline, hours, priority | ✅ Done | 1 | `taskController.js`, `TasksPage.jsx` |
| FR-3 | Enter larger goals that can be split into smaller tasks | ✅ Done | 2 | `breakdownService.js`, `BreakdownModal.jsx` |
| FR-4 | Set weekly availability | ✅ Done | 1 | `availabilityController.js`, `AvailabilityPage.jsx` |
| FR-5 | Generate a weekly plan with the planning agent | ✅ Done (Gemini free tier + fallback) | 1 | `plannerService.js`, `aiService.js` |
| FR-6 | Check each session against deadlines and availability | ✅ Done | 1 | `validationService.js` |
| FR-7 | Show the plan as a weekly calendar or list | ✅ Done | 1 | `WeekCalendar.jsx`, `SessionList.jsx` |
| FR-8 | Mark a task or session as complete, delayed or missed | ✅ Done | 2 | `planController.setSessionStatus`, `SessionModal.jsx` |
| FR-9 | Update the remaining schedule after progress changes or a new task | ✅ Done (proposal → accept/reject) | 2 | `replanService.js`, `ReviewPanel.jsx` |
| FR-10 | Give a short reason for each change it suggests | ✅ Done (per session and per change) | 1–2 | `replanService.js` (change reasons) |
| FR-11 | Accept, move, edit or reject any suggested session | ✅ Done | 1–2 | `SessionModal.jsx`, proposal accept/reject |
| FR-12 | Keep hand-edited sessions in place during later re-plans | ✅ Done | 2 | `replanService.js` (locked sessions) |
| FR-13 | Save tasks, availability and plan versions | ✅ Done | 1–2 | `planStore.js`, Progress → Plan history |
| FR-14 | Warn when there isn't enough time before a deadline | ✅ Done (at generation, during updates, and live on the dashboard) | 1–2 | `insightsService.js` |
| FR-15 | (Future) Sync with Google Calendar and send reminders | ✅ Done as `.ics` export + reminders (see §4) | 2 | `calendarService.js`, `useReminders.js` |

## 2. Non-functional requirements

| Req. | How it is met |
|---|---|
| NFR-1 Usability | Simplified UI after midterm feedback: one main action per screen, details behind toggles, clear empty states. |
| NFR-2 Performance | The UI shows progress while planning. The deterministic planner runs in milliseconds; Gemini calls time out after 45 s. |
| NFR-3 Reliability | AI failures fall back to the built-in planner. Proposals are only applied when accepted, and they expire if the plan changed. |
| NFR-4 Security | bcrypt, JWT, per-user queries, helmet, rate limits, NoSQL-injection guards. |
| NFR-5 Privacy | Only planning data goes to Gemini, with short task IDs (`T1`, `T2`). |
| NFR-6 Maintainability | The agent sits behind `{ isConfigured, proposeSchedule, suggestSubtasks, chat }` and is mocked in tests. |
| NFR-7 Testability | Jasmine unit and integration tests, a Cucumber scenario for each user story, and GitHub Actions CI. |
| NFR-8 User control | The AI never changes deadlines or priorities. Hand-edited sessions are locked. Every update needs the student's acceptance. |

## 3. User stories

| Story | Status | Cucumber scenario |
|---|---|---|
| US-1 Create a realistic study plan | ✅ | `features/study_plan.feature` — *Plan fits before the deadline* |
| US-2 Update the plan as I make progress | ✅ | `features/replanning.feature` — *Missed session gets moved* |
| US-3 Stay in control of the suggestions | ✅ | `features/edit_plan.feature`, `features/replanning.feature` — *Moving a suggested session survives later re-plans* |

## 4. Scope decisions

- **Google Calendar.** Two-way sync through the Google Calendar API needs an OAuth consent screen and app verification, which is too heavy for a course project. The `.ics` export works with Google, Apple and Outlook calendars at no cost.
- **Reminders** are shown by the browser while StudyMate is open and are also included as alarms in the exported calendar. Push or email reminders would need a paid service or a background worker.
- **Canvas/LMS import** was not attempted; the proposal marked it "if feasible".
- **Plan updates are suggestions, not automatic changes.** The proposal's UC-6 and NFR-8 require the student to confirm, so every update is a proposal.

## 5. Ideas for future work

1. Live Google Calendar sync (OAuth) and Canvas assignment import.
2. Several study windows per day, and different hours per weekday.
3. Drag-and-drop on the calendar.
4. A planning horizon longer than 7 days, with week navigation.
5. Store an IANA timezone per student so DST changes are handled exactly.
6. Frontend component tests (Vitest + Testing Library) in CI.
7. Push notifications through a service worker, so reminders work with the tab closed.
