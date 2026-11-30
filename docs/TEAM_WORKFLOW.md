# Team Workflow — Final Release Branches

The final release was developed as **6 feature branches**, one per team member, merged into `main` **in order**. Each branch builds on the ones before it, so merging in this order produces no conflicts.

| # | Branch | Owner | Feature | Requirements |
|---|---|---|---|---|
| 1 | `feature/ui-simplify` | Member 1 | Simplified, less cluttered UI (midterm feedback) + automatic API port detection | NFR-1 |
| 2 | `feature/session-progress` | Member 2 | Mark sessions done, missed or delayed; task progress; remaining-hours planning | FR-8 |
| 3 | `feature/goals-subtasks` | Member 3 | Split big tasks into steps (Gemini or template); planner schedules the steps | FR-3 |
| 4 | `feature/replanning` | Member 4 | Plan updates with reasons, review (accept/reject), hand-edited sessions kept, deadline override | FR-9, FR-10, FR-12, UC-5, UC-6 |
| 5 | `feature/progress-insights` | Member 5 | Progress page, plan history, early warnings with suggestions | FR-13, FR-14 |
| 6 | `feature/calendar-reminders` | Member 6 | `.ics` calendar export, reminders, GitHub Actions CI, final docs | FR-15, NFR-7 |

## Rules
1. **Merge strictly in the order 1 → 6.** Create your branch only after the previous branch is merged into `main`.
2. Before opening a pull request, run `npm test` and `npm run build` from the project root.
3. One teammate reviews each pull request, then the owner merges it.
4. Never commit `backend/.env` or `node_modules/`; `.gitignore` already excludes them.

## Steps for each member

```bash
git checkout main
git pull origin main                     # get everything merged so far
git checkout -b feature/<your-branch>

# ...make your changes...

npm test && npm run build                # everything must pass
git add -A
git commit -m "<your commit message>"
git push -u origin feature/<your-branch>
# On GitHub: open a Pull Request into main → review → "Merge pull request"
```

Then tell the next member that `main` is ready for them.

## After the last merge

```bash
git checkout main && git pull
git tag -a v2.0-final -m "StudyMate final release"
git push origin v2.0-final
```

If the midterm was tagged `v1.0-midterm`, comparing the two tags on GitHub shows everything added for the final.
