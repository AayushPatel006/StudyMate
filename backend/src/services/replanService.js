import { buildPlanningContext, rankTasks, SLOT_STEP } from './planningContext.js';
import { validateSessions } from './validationService.js';
import { scheduleDeterministic, buildWarnings, annotate, deterministicPriorities } from './plannerService.js';
import { goalIds } from './breakdownService.js';
import { toLocal, toMinutes, fromMinutes, prettyDate, prettyTime } from '../utils/time.js';

/**
 * Replanning (FR-9, FR-10, FR-12, UC-6).
 *
 * Starts from the current plan and changes only what is affected:
 *  - missed / delayed sessions, and past sessions never marked done, get a new slot
 *  - sessions for finished, deleted or overdue tasks are removed (their time is freed)
 *  - sessions that no longer fit (new hours, new deadline, lower daily limit) are moved
 *  - new tasks, and remaining work, are placed into free time
 *  - sessions the student edited by hand are never moved (NFR-8)
 *  - everything else stays exactly where it was (US-2)
 *
 * The result is a list of changes, each with a reason, for the student to accept or reject.
 * Pure function: no database access.
 */

const FRIENDLY = {
  OUTSIDE_AVAILABILITY: 'Outside your updated study hours',
  DAY_UNAVAILABLE: 'That day is no longer one of your study days',
  AFTER_DEADLINE: 'Now falls after the deadline',
  DAILY_LIMIT_EXCEEDED: 'Over your daily study limit',
  OVERLAP: 'Clashed with a session you placed',
  INVALID_DURATION: 'No longer fits your session length',
  EXCEEDS_TASK_HOURS: 'No longer needed — enough time is already planned',
  UNKNOWN_TASK: 'Task is no longer active',
};

const when = (s) => `${prettyDate(s.date)} ${prettyTime(toMinutes(s.startTime))}`;
const slot = (s) => ({ date: s.date, startTime: s.startTime, endTime: s.endTime });
const byTime = (a, b) => a.date.localeCompare(b.date) || toMinutes(a.startTime) - toMinutes(b.startTime);

function goneReason(session, tasks, now) {
  const task = tasks.find((t) => t._id.toString() === String(session.taskId));
  if (!task) return 'Task was deleted';
  if (task.status === 'Completed') return `“${task.title}” is complete — its time is freed up`;
  if (goalIds(tasks).has(task._id.toString())) return 'Replaced by the steps you split this task into';
  if (new Date(task.dueDate) <= now) return 'Deadline has passed';
  return FRIENDLY.UNKNOWN_TASK;
}

function sourceReason(src) {
  switch (src.kind) {
    case 'missed':
      return `Missed on ${when(src.session)} — moved to a free slot`;
    case 'delayed':
      return `Delayed from ${when(src.session)}`;
    case 'unreported':
      return `Not marked done on ${when(src.session)} — rescheduled`;
    default:
      return src.reason;
  }
}

/**
 * @param {object} p
 * @param {object[]} p.sessions   sessions of the active plan (plain objects)
 * @param {object[]} p.tasks      all tasks of the student
 * @param {object}   p.availability
 * @param {Object<string,number>} p.progress  taskId -> completed minutes
 * @param {'update'|'rebuild'} [p.mode]  'rebuild' re-plans every unlocked session
 */
export async function computeReplan({ sessions, tasks, availability, progress = {}, now = new Date(), tzOffset = 0, agent = null, mode = 'update' }) {
  const nowLocal = toLocal(now, tzOffset);
  const isOver = (s) => s.date < nowLocal.date || (s.date === nowLocal.date && toMinutes(s.endTime) <= nowLocal.minutes);
  const hasStarted = (s) => s.date < nowLocal.date || (s.date === nowLocal.date && toMinutes(s.startTime) <= nowLocal.minutes);

  // Time already studied today counts against today's limit.
  const usedMinutesByDate = {};
  for (const s of sessions) {
    if (s.status === 'completed' && s.date === nowLocal.date) usedMinutesByDate[s.date] = (usedMinutesByDate[s.date] || 0) + s.duration;
  }
  const ctx = buildPlanningContext({ tasks, availability, now, tzOffset, progress, usedMinutesByDate });

  const sources = []; // work that needs a new slot: { session, kind, reason? }
  const removed = []; // upcoming sessions that will be removed: { session, reason, kind }
  const locked = []; // never moved: hand-edited and in-progress sessions
  const candidates = []; // other upcoming sessions — kept if still valid
  const warnings = [];

  for (const s of sessions) {
    const taskId = String(s.taskId);
    if (s.status === 'completed') continue;
    if (s.status === 'missed' || s.status === 'delayed') {
      if (!s.carriedOver && ctx.taskMap.has(taskId)) sources.push({ session: s, kind: s.status });
      continue;
    }
    if (isOver(s)) {
      if (!s.carriedOver && ctx.taskMap.has(taskId)) sources.push({ session: s, kind: 'unreported' });
      continue;
    }
    if (!ctx.taskMap.has(taskId)) {
      removed.push({ session: s, reason: goneReason(s, tasks, now), kind: 'gone' });
      continue;
    }
    if (hasStarted(s) || s.isManuallyEdited) {
      locked.push(s);
      continue;
    }
    if (mode === 'rebuild') {
      const reason = 'Re-planned with the rest of your week';
      removed.push({ session: s, reason, kind: 'rebuild' });
      sources.push({ session: s, kind: 'rebuild', reason });
      continue;
    }
    candidates.push(s);
  }

  // Hand-edited sessions stay even if they now break a rule — the student decides (NFR-8).
  const lockedN = locked.map((s) => ({ ...s, taskId: String(s.taskId), startMin: toMinutes(s.startTime), endMin: toMinutes(s.endTime) }));
  for (const s of locked.filter((x) => x.isManuallyEdited)) {
    const { rejected } = validateSessions([{ taskId: String(s.taskId), date: s.date, startTime: s.startTime, endTime: s.endTime }], ctx);
    if (rejected.length) {
      warnings.push({ type: 'EDITED_SESSION_CONFLICT', severity: 'warning', taskId: String(s.taskId), message: `Your edited session for “${s.taskTitle}” on ${when(s)} — ${rejected[0].reasons[0].message.toLowerCase()}. It was kept because you placed it there.` });
    }
  }

  // Re-check the other upcoming sessions; earliest ones win when something must go.
  const check = validateSessions(
    candidates.map((s) => ({ taskId: String(s.taskId), date: s.date, startTime: s.startTime, endTime: s.endTime, focus: s.focus, explanation: s.explanation, ref: s })),
    ctx,
    { existing: lockedN, source: 'algorithm' }
  );
  const fixed = [...lockedN];
  const newSessions = [];
  for (const a of check.accepted) {
    const orig = a.ref;
    if (a.startTime === orig.startTime && a.endTime === orig.endTime) {
      fixed.push(a);
    } else {
      // Shortened because less work is left (or the max session length went down).
      const reason = a.duration < orig.duration ? 'Shortened — less work left on this task' : 'Adjusted to your session settings';
      removed.push({ session: orig, reason, kind: 'shortened' });
      const replacement = { ...a, source: orig.source || 'algorithm', replaces: orig };
      delete replacement.ref;
      fixed.push(replacement);
      newSessions.push(replacement);
    }
  }
  for (const r of check.rejected) {
    const orig = r.session.ref;
    const code = r.reasons[0].code;
    const reason = FRIENDLY[code] || r.reasons[0].message;
    removed.push({ session: orig, reason, kind: code === 'EXCEEDS_TASK_HOURS' ? 'excess' : 'invalid' });
    if (code !== 'EXCEEDS_TASK_HOURS') sources.push({ session: orig, kind: 'invalid', reason });
  }

  // Delayed work goes after the session it was delayed from.
  ctx.notBefore = new Map();
  for (const src of sources.filter((x) => x.kind === 'delayed')) {
    const k = String(src.session.taskId);
    const end = { date: src.session.date, minutes: toMinutes(src.session.endTime) };
    const prev = ctx.notBefore.get(k);
    if (!prev || end.date > prev.date || (end.date === prev.date && end.minutes > prev.minutes)) ctx.notBefore.set(k, end);
  }
  const respectsDelay = (s) => {
    const nb = ctx.notBefore.get(String(s.taskId));
    return !nb || s.date > nb.date || (s.date === nb.date && toMinutes(s.startTime) >= nb.minutes);
  };

  // Place the work that still needs time.
  const covered = new Map();
  for (const f of fixed) covered.set(String(f.taskId), (covered.get(String(f.taskId)) || 0) + f.duration);
  const needing = ctx.tasks.filter((t) => t.remainingMinutes - (covered.get(t.id) || 0) >= SLOT_STEP);

  let generatedBy = 'fallback';
  let fallbackCode = null;
  let fallbackReason = null;
  let aiSummary = '';
  let aiAccepted = [];
  if (needing.length && ctx.days.length && agent?.isConfigured()) {
    try {
      const promptCtx = {
        ...ctx,
        tasks: needing.map((t) => ({ ...t, remainingMinutes: t.remainingMinutes - (covered.get(t.id) || 0) })),
        busy: fixed.map((f) => ({ date: f.date, from: f.startTime, to: f.endTime })),
      };
      const proposal = await agent.proposeSchedule(promptCtx);
      aiAccepted = validateSessions(proposal.sessions.filter(respectsDelay), ctx, { existing: fixed, source: 'ai' }).accepted;
      aiSummary = proposal.summary || '';
      generatedBy = 'gemini';
    } catch (err) {
      fallbackCode = err.code || 'UNKNOWN';
      fallbackReason = err.userMessage || 'The AI planner was unavailable, so StudyMate used its built-in scheduler.';
    }
  } else if (needing.length && !agent?.isConfigured()) {
    fallbackCode = 'NOT_CONFIGURED';
    fallbackReason = 'No Gemini API key is configured, so StudyMate used its built-in scheduler.';
  }
  const fill = scheduleDeterministic(ctx, { fixed: [...fixed, ...aiAccepted] });
  newSessions.push(...aiAccepted, ...fill.sessions);
  annotate([...fixed, ...aiAccepted, ...fill.sessions], ctx);

  // ---- Explain every change (FR-10) ----
  const queues = new Map();
  for (const src of sources.sort((a, b) => byTime(a.session, b.session))) {
    const k = String(src.session.taskId);
    if (!queues.has(k)) queues.set(k, []);
    queues.get(k).push(src);
  }
  const hadSessions = new Set(sessions.map((s) => String(s.taskId)));
  const freedByFinished = removed.some((r) => r.kind === 'gone');
  const changes = [];
  const consumed = new Set();

  for (const n of newSessions.sort(byTime)) {
    const out = { ...slot(n) };
    if (n.replaces) {
      changes.push({ type: 'changed', taskId: n.taskId, taskTitle: n.taskTitle, from: slot(n.replaces), to: out, reason: removed.find((r) => r.session === n.replaces).reason });
      consumed.add(n.replaces);
      continue;
    }
    // A replaced session may be split over several new slots; each piece credits it.
    const q = queues.get(String(n.taskId));
    const src = q?.[0];
    if (src) {
      src.left = (src.left ?? src.session.duration) - n.duration;
      if (src.left < SLOT_STEP) q.shift();
      consumed.add(src.session);
      changes.push({ type: 'moved', taskId: n.taskId, taskTitle: n.taskTitle, from: slot(src.session), to: out, reason: sourceReason(src) });
    } else {
      const reason = !hadSessions.has(String(n.taskId))
        ? 'New task added to your plan'
        : freedByFinished
          ? 'Uses time freed up by finished work'
          : 'Adds time for work that was not scheduled yet';
      changes.push({ type: 'added', taskId: n.taskId, taskTitle: n.taskTitle, to: out, reason });
    }
  }
  for (const r of removed) {
    if (consumed.has(r.session)) continue;
    const extra = r.kind === 'invalid' || r.kind === 'rebuild' ? ' — no free slot before the deadline' : '';
    changes.push({ type: 'removed', taskId: String(r.session.taskId), taskTitle: r.session.taskTitle, from: slot(r.session), reason: `${r.reason}${extra}` });
  }

  const allWarnings = [...warnings, ...buildWarnings(ctx, fill.remaining)];
  const counts = { moved: 0, added: 0, removed: 0, changed: 0 };
  changes.forEach((c) => (counts[c.type] += 1));

  const finalSessions = [...fixed, ...aiAccepted, ...fill.sessions];
  return {
    upToDate: changes.length === 0,
    changes,
    counts,
    removeSessionIds: removed.map((r) => r.session._id),
    // History sessions whose work has now been handled; they won't be rescheduled again.
    carriedOverIds: sources.filter((s) => s.kind === 'missed' || s.kind === 'delayed' || s.kind === 'unreported').map((s) => s.session._id),
    addSessions: newSessions.map(({ startMin, endMin, replaces, ref, ...rest }) => ({ ...rest, startTime: fromMinutes(startMin ?? toMinutes(rest.startTime)), endTime: fromMinutes(endMin ?? toMinutes(rest.endTime)) })),
    warnings: allWarnings,
    generatedBy: newSessions.length ? generatedBy : 'fallback',
    model: generatedBy === 'gemini' ? agent.model : null,
    fallbackCode,
    fallbackReason,
    summary: [
      [counts.moved && `${counts.moved} moved`, counts.added && `${counts.added} added`, counts.changed && `${counts.changed} shortened`, counts.removed && `${counts.removed} removed`].filter(Boolean).join(' · ') || 'No changes needed',
      aiSummary,
    ]
      .filter(Boolean)
      .join('. '),
    priorities: deterministicPriorities({ ...ctx, tasks: rankTasks(ctx.tasks) }),
    stats: {
      totalSessions: finalSessions.length,
      totalMinutes: finalSessions.reduce((a, s) => a + s.duration, 0),
      aiProposed: 0,
      aiAccepted: aiAccepted.length,
      aiRejected: 0,
      algorithmFilled: fill.sessions.length,
    },
    window: ctx.window,
  };
}
