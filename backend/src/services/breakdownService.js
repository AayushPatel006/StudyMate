import { addDays, toInstant, toLocal, toMinutes, weekdayOf } from '../utils/time.js';

/**
 * Goals and subtasks (FR-3).
 *
 * A "goal" is any task that has subtasks. The planner schedules the subtasks,
 * not the goal itself. Subtask suggestions come from Gemini when available and
 * from a deterministic template (by task type) otherwise. Due dates are always
 * computed here — spread over the student's study days up to the goal's deadline — so the AI
 * can never invent a deadline (NFR-8).
 */

export const MIN_SUBTASKS = 2;
export const MAX_SUBTASKS = 6;

const TEMPLATES = {
  Exam: [
    ['Review lecture notes and readings', 0.35],
    ['Practice problems', 0.4],
    ['Mock exam and weak spots', 0.25],
  ],
  Project: [
    ['Plan and research', 0.2],
    ['Build the main part', 0.5],
    ['Test and polish', 0.2],
    ['Prepare the submission', 0.1],
  ],
  Assignment: [
    ['Understand the task and outline', 0.2],
    ['Work through the main part', 0.55],
    ['Check and submit', 0.25],
  ],
  Reading: [
    ['Read the first third', 1 / 3],
    ['Read the second third', 1 / 3],
    ['Finish reading and summarise', 1 / 3],
  ],
  Quiz: [
    ['Review key concepts', 0.6],
    ['Practice questions', 0.4],
  ],
  Other: [
    ['Get started', 0.3],
    ['Main work', 0.4],
    ['Finish up', 0.3],
  ],
};

const quarter = (h) => Math.max(0.25, Math.round(h * 4) / 4);

/** Scale hours so they add up to the goal's estimate (quarter-hour steps). */
export function normaliseHours(weights, totalHours) {
  const sum = weights.reduce((a, w) => a + (w > 0 ? w : 0), 0) || weights.length;
  const hours = weights.map((w) => quarter(((w > 0 ? w : 1) / sum) * totalHours));
  // Put any rounding difference on the largest step so the total matches.
  const diff = Math.round((totalHours - hours.reduce((a, h) => a + h, 0)) * 4) / 4;
  if (diff !== 0) {
    const i = hours.indexOf(Math.max(...hours));
    hours[i] = quarter(hours[i] + diff);
  }
  return hours;
}

/**
 * End of each available study window between now and the goal deadline, so a
 * step is never due before the student has had time to work on it.
 */
export function studyDeadlines(goalDue, now, availability, tzOffset = 0) {
  if (!availability?.availableDays?.length) return [];
  const out = [];
  const end = toMinutes(availability.preferredEndTime);
  const start = toMinutes(availability.preferredStartTime);
  let date = toLocal(now, tzOffset).date;
  for (let i = 0; i < 120; i += 1, date = addDays(date, 1)) {
    const windowStart = toInstant(date, start, tzOffset);
    if (windowStart >= goalDue) break;
    if (!availability.availableDays.includes(weekdayOf(date))) continue;
    const windowEnd = toInstant(date, end, tzOffset);
    if (windowEnd <= now) continue;
    out.push(windowEnd < goalDue ? windowEnd : new Date(goalDue));
  }
  return out;
}

/**
 * Due dates for `count` steps; the last one is always the goal deadline.
 * With availability, steps are spread over the student's study days; otherwise evenly in time.
 */
export function spreadDueDates(count, goalDue, now = new Date(), availability = null, tzOffset = 0) {
  const ends = studyDeadlines(goalDue, now, availability, tzOffset);
  if (ends.length >= count) {
    return Array.from({ length: count }, (_, i) => (i === count - 1 ? new Date(goalDue) : ends[Math.max(0, Math.round(((i + 1) * ends.length) / count) - 1)]));
  }
  const start = Math.min(now.getTime(), goalDue.getTime());
  const span = goalDue.getTime() - start;
  return Array.from({ length: count }, (_, i) => {
    if (i === count - 1) return new Date(goalDue);
    const d = new Date(start + (span * (i + 1)) / count);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0); // tidy to a 15-min mark
    return d.getTime() > goalDue.getTime() ? new Date(goalDue) : d;
  });
}

/** Deterministic suggestion used when Gemini is unavailable. */
export function templateSubtasks(task, now = new Date(), availability = null, tzOffset = 0) {
  const tpl = TEMPLATES[task.type] || TEMPLATES.Other;
  const hours = normaliseHours(tpl.map(([, w]) => w), task.estimatedHours);
  const dues = spreadDueDates(tpl.length, new Date(task.dueDate), now, availability, tzOffset);
  return tpl.map(([title], i) => ({ title, estimatedHours: hours[i], dueDate: dues[i] }));
}

/** Turn the model's ordered steps into full subtask suggestions. */
export function shapeAiSubtasks(aiSteps, task, now = new Date(), availability = null, tzOffset = 0) {
  const steps = (Array.isArray(aiSteps) ? aiSteps : [])
    .filter((s) => s && typeof s.title === 'string' && s.title.trim())
    .slice(0, MAX_SUBTASKS)
    .map((s) => ({ title: s.title.trim().slice(0, 120), weight: Number(s.estimatedHours) }));
  if (steps.length < MIN_SUBTASKS) return null;
  const hours = normaliseHours(steps.map((s) => s.weight), task.estimatedHours);
  const dues = spreadDueDates(steps.length, new Date(task.dueDate), now, availability, tzOffset);
  return steps.map((s, i) => ({ title: s.title, estimatedHours: hours[i], dueDate: dues[i] }));
}

/**
 * Suggest subtasks for a goal. Never throws for AI problems — falls back to the template.
 * @returns {Promise<{ source: 'gemini'|'template', subtasks: object[], fallbackCode?: string }>}
 */
export async function suggestSubtasks(task, agent, now = new Date(), { availability = null, tzOffset = 0 } = {}) {
  if (agent?.isConfigured() && typeof agent.suggestSubtasks === 'function') {
    try {
      const steps = await agent.suggestSubtasks({
        title: task.title,
        course: task.course,
        type: task.type,
        description: task.description,
        estimatedHours: task.estimatedHours,
      });
      const shaped = shapeAiSubtasks(steps, task, now, availability, tzOffset);
      if (shaped) return { source: 'gemini', subtasks: shaped };
      return { source: 'template', subtasks: templateSubtasks(task, now, availability, tzOffset), fallbackCode: 'INVALID_RESPONSE' };
    } catch (err) {
      return { source: 'template', subtasks: templateSubtasks(task, now, availability, tzOffset), fallbackCode: err.code || 'UNKNOWN' };
    }
  }
  return { source: 'template', subtasks: templateSubtasks(task, now, availability, tzOffset), fallbackCode: 'NOT_CONFIGURED' };
}

/** IDs of tasks that have at least one subtask (goals). Goals are not scheduled directly. */
export function goalIds(tasks) {
  return new Set(tasks.filter((t) => t.parentTaskId).map((t) => t.parentTaskId.toString()));
}
