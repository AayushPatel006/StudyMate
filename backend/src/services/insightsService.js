import { buildPlanningContext, latestEndOn, urgencyKey, SLOT_STEP } from './planningContext.js';
import { addDays, toLocal, toMinutes, prettyDate, prettyTime, WEEKDAYS } from '../utils/time.js';

/**
 * Progress insights and proactive "not enough time" warnings (FR-14, UC-6 4a).
 * Pure functions — controllers pass in data loaded from MongoDB.
 */

const hours = (min) => Math.round((min / 60) * 10) / 10;
const RANK = { Low: 0, Medium: 1, High: 2 };

/** Study minutes still available for a task between now and its deadline (ignores other tasks). */
function capacityUntilDue(task, ctx) {
  let total = 0;
  for (const day of ctx.days) {
    const latest = latestEndOn(task, day.date);
    if (latest < 0) break;
    const end = Math.min(day.endMin, latest);
    total += Math.max(0, Math.min(day.capacityMin, end - day.startMin));
  }
  return total;
}

/**
 * Tasks that are at risk of missing their deadline, each with suggestions.
 * - "error":   even all free time before the deadline is not enough
 * - "warning": the current plan doesn't cover the remaining work before the deadline
 */
export function findAtRisk({ tasks, availability, progress, sessions, now, tzOffset }) {
  const ctx = buildPlanningContext({ tasks, availability, now, tzOffset, progress });
  const nowLocal = toLocal(now, tzOffset);
  const upcoming = sessions.filter(
    (s) => s.status === 'scheduled' && (s.date > nowLocal.date || (s.date === nowLocal.date && toMinutes(s.startTime) >= nowLocal.minutes))
  );
  const planned = new Map();
  for (const s of upcoming) planned.set(String(s.taskId), (planned.get(String(s.taskId)) || 0) + s.duration);

  const risks = [];
  for (const task of ctx.tasks) {
    const remaining = task.remainingMinutes;
    if (remaining < SLOT_STEP) continue;
    const dueSoon = task.dueLocal.date <= ctx.window.end;
    const capacity = capacityUntilDue(task, ctx);
    const plannedMin = planned.get(task.id) || 0;
    let severity = null;
    if (remaining > capacity) severity = 'error';
    else if (dueSoon && plannedMin + SLOT_STEP <= remaining) severity = 'warning';
    if (!severity) continue;

    const shortBy = severity === 'error' ? remaining - capacity : remaining - plannedMin;
    const suggestions = [];
    if (severity === 'error') {
      suggestions.push(`Lower the estimate if ${hours(remaining)}h is more than you really need.`);
      const offDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => !availability.availableDays.includes(d));
      if (offDays.length) suggestions.push(`Add a study day (e.g. ${WEEKDAYS[offDays[0]]}) or widen your study hours.`);
      else suggestions.push('Widen your study hours or raise your daily limit.');
    } else {
      // Free (unplanned) study time left before the deadline.
      let free = 0;
      for (const day of ctx.days) {
        const latest = latestEndOn(task, day.date);
        if (latest < 0) break;
        const used = upcoming.filter((s) => s.date === day.date).reduce((a, s) => a + s.duration, 0);
        free += Math.max(0, Math.min(day.capacityMin - used, Math.min(day.endMin, latest) - day.startMin - used));
      }
      if (free >= SLOT_STEP) suggestions.push(`Update your plan — there's about ${hours(free)}h of free study time before the deadline.`);
      else suggestions.push('Your free time before the deadline is already full — lower the estimate or add study time.');
    }
    // Lower-priority work planned before this deadline that could be pushed back.
    const dueAt = task.dueDate.getTime();
    const movable = ctx.tasks
      .filter((o) => o.id !== task.id && RANK[o.priority] <= RANK[task.priority] && urgencyKey(o) > urgencyKey(task) && o.dueDate.getTime() > dueAt)
      .map((o) => ({ o, min: upcoming.filter((s) => String(s.taskId) === o.id && new Date(`${s.date}T00:00:00Z`).getTime() <= Date.parse(`${task.dueLocal.date}T00:00:00Z`)).reduce((a, s) => a + s.duration, 0) }))
      .filter((x) => x.min > 0)
      .sort((a, b) => b.min - a.min);
    if (movable.length) {
      const { o, min } = movable[0];
      suggestions.push(`Push back “${o.title}” (${o.priority.toLowerCase()} priority, due ${prettyDate(o.dueLocal.date)}) — it has ${hours(min)}h planned before this deadline.`);
    }

    risks.push({
      taskId: task.id,
      title: task.title,
      course: task.course,
      severity,
      dueDate: task.dueDate,
      remainingHours: hours(remaining),
      plannedHours: hours(plannedMin),
      shortByHours: hours(shortBy),
      message:
        severity === 'error'
          ? `${hours(remaining)}h left but only ${hours(capacity)}h of study time before it's due ${prettyDate(task.dueLocal.date)} at ${prettyTime(task.dueLocal.minutes)}.`
          : `${hours(remaining)}h left, only ${hours(plannedMin)}h planned before it's due ${prettyDate(task.dueLocal.date)}.`,
      suggestions,
    });
  }
  return risks.sort((a, b) => (a.severity === b.severity ? a.dueDate - b.dueDate : a.severity === 'error' ? -1 : 1));
}

/** Study summary for the Progress page. */
export function summarise({ sessions, tasks, plans, now, tzOffset }) {
  const today = toLocal(now, tzOffset);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today.date, i - 6));
  const isOver = (s) => s.date < today.date || (s.date === today.date && toMinutes(s.endTime) <= today.minutes);

  const daily = days.map((date) => {
    const mine = sessions.filter((s) => s.date === date);
    return {
      date,
      studiedMinutes: mine.filter((s) => s.status === 'completed').reduce((a, s) => a + s.duration, 0),
      plannedMinutes: mine.filter((s) => s.status !== 'delayed').reduce((a, s) => a + s.duration, 0),
    };
  });

  const recent = sessions.filter((s) => s.date >= days[0] && s.date <= today.date);
  const done = recent.filter((s) => s.status === 'completed').length;
  const missed = recent.filter((s) => s.status === 'missed').length;
  const delayed = recent.filter((s) => s.status === 'delayed').length;
  const unreported = recent.filter((s) => s.status === 'scheduled' && isOver(s)).length;
  const due = done + missed + unreported;

  const byCourseMap = new Map();
  for (const s of sessions.filter((x) => x.status === 'completed')) byCourseMap.set(s.course || 'Other', (byCourseMap.get(s.course || 'Other') || 0) + s.duration);

  const parentIds = new Set(tasks.filter((t) => t.parentTaskId).map((t) => t.parentTaskId.toString()));
  const leaf = tasks.filter((t) => !parentIds.has(t._id.toString()));

  return {
    week: {
      days: daily,
      studiedMinutes: daily.reduce((a, d) => a + d.studiedMinutes, 0),
      sessionsDone: done,
      sessionsMissed: missed,
      sessionsDelayed: delayed,
      sessionsUnreported: unreported,
      // Share of sessions that were due this week and actually got done.
      completionRate: due ? Math.round((done / due) * 100) : null,
    },
    totals: {
      studiedMinutes: sessions.filter((s) => s.status === 'completed').reduce((a, s) => a + s.duration, 0),
      tasksCompleted: leaf.filter((t) => t.status === 'Completed').length,
      tasksActive: leaf.filter((t) => t.status !== 'Completed').length,
    },
    byCourse: [...byCourseMap.entries()].map(([course, minutes]) => ({ course, minutes })).sort((a, b) => b.minutes - a.minutes),
    history: plans.map((p) => ({ version: p.version, kind: p.kind, status: p.status, generatedBy: p.generatedBy, createdAt: p.updatedAt || p.createdAt, counts: p.counts || null })),
  };
}
