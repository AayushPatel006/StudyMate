import mongoose from 'mongoose';
import { Task } from '../models/Task.js';
import { StudySession } from '../models/StudySession.js';
import { StudyPlan } from '../models/StudyPlan.js';
import { computePlan } from '../services/plannerService.js';
import { buildPlanningContext } from '../services/planningContext.js';
import { validateSessionEdit } from '../services/validationService.js';
import { getPlanningAgent } from '../services/aiService.js';
import { getActivePlan, getAvailability, getProgress, savePlan, markPlanStale, bumpRevision, createProposal, getValidProposal, applyProposal } from '../services/planStore.js';
import { computeReplan } from '../services/replanService.js';
import { buildIcs } from '../services/calendarService.js';
import { User } from '../models/User.js';
import { SESSION_STATUSES } from '../models/StudySession.js';
import { validateSessionEditInput } from '../validators/index.js';
import { HttpError, notFound } from '../utils/httpError.js';
import { toMinutes, toLocal } from '../utils/time.js';

export async function getActive(req, res) {
  res.json(await getActivePlan(req.userId));
}

export async function listPlans(req, res) {
  const plans = await StudyPlan.find({ userId: req.userId, status: mongoose.trusted({ $ne: 'proposed' }) })
    .sort({ version: -1 })
    .limit(20)
    .select('version status kind generatedBy model createdAt stats counts windowStart windowEnd')
    .lean();
  res.json({ plans });
}

export async function generate(req, res) {
  const [tasks, availability, progress] = await Promise.all([Task.find({ userId: req.userId }).lean(), getAvailability(req.userId), getProgress(req.userId)]);

  const active = tasks.filter((t) => t.status !== 'Completed');
  if (active.length === 0) {
    throw new HttpError(400, 'Add at least one active task before generating a study plan.', { code: 'NO_TASKS' });
  }
  if (!availability.configured) {
    throw new HttpError(400, 'Set your weekly availability before generating a study plan.', { code: 'NO_AVAILABILITY' });
  }

  const current = await StudyPlan.findOne({ userId: req.userId, status: 'active' });
  if (current) {
    // Re-generating an existing plan re-plans the whole week but still keeps
    // hand-edited sessions and progress history (FR-12). Applied immediately.
    const sessions = await StudySession.find({ planId: current._id }).lean();
    const result = await computeReplan({ sessions, tasks, availability, progress, now: new Date(), tzOffset: req.tzOffset, agent: getPlanningAgent(), mode: 'rebuild' });
    const proposal = await createProposal(req.userId, current, result, { tzOffset: req.tzOffset, mode: 'rebuild' });
    const saved = await applyProposal(req.userId, proposal, current);
    return res.status(201).json({ ...saved, fallbackCode: result.fallbackCode });
  }

  const result = await computePlan({ tasks, availability, progress, now: new Date(), tzOffset: req.tzOffset, agent: getPlanningAgent() });
  const saved = await savePlan(req.userId, result, { tzOffset: req.tzOffset });
  res.status(201).json({ ...saved, fallbackCode: result.fallbackCode });
}

/**
 * UC-6: update the plan after progress or changes. Produces a proposal with a
 * reason for every change; nothing is applied until the student accepts it.
 * Body: { mode?: 'update' | 'rebuild' }
 */
export async function replan(req, res) {
  const active = await StudyPlan.findOne({ userId: req.userId, status: 'active' });
  if (!active) throw new HttpError(400, 'Generate a study plan first.', { code: 'NO_PLAN' });
  const mode = req.body?.mode === 'rebuild' ? 'rebuild' : 'update';
  const [tasks, availability, progress, sessions] = await Promise.all([
    Task.find({ userId: req.userId }).lean(),
    getAvailability(req.userId),
    getProgress(req.userId),
    StudySession.find({ planId: active._id }).lean(),
  ]);
  const result = await computeReplan({ sessions, tasks, availability, progress, now: new Date(), tzOffset: req.tzOffset, agent: getPlanningAgent(), mode });
  if (result.upToDate) {
    await StudyPlan.updateOne({ _id: active._id }, { stale: false });
    await StudyPlan.deleteMany({ userId: req.userId, status: 'proposed' });
    return res.json({ upToDate: true, proposal: null, warnings: result.warnings });
  }
  const proposal = await createProposal(req.userId, active, result, { tzOffset: req.tzOffset, mode });
  res.status(201).json({ upToDate: false, proposal, fallbackCode: result.fallbackCode });
}

export async function getProposal(req, res) {
  const { proposal, expired } = await getValidProposal(req.userId);
  res.json({ proposal, expired });
}

/** UC-5 step 4: the student accepts the suggested changes; they become a new plan version. */
export async function acceptProposal(req, res) {
  const { proposal, active, expired } = await getValidProposal(req.userId);
  if (!proposal) {
    throw new HttpError(409, expired ? 'Your plan changed after these suggestions were made. Update the plan again.' : 'There are no suggested changes to accept.', { code: expired ? 'PROPOSAL_EXPIRED' : 'NO_PROPOSAL' });
  }
  res.json(await applyProposal(req.userId, proposal, active));
}

/** UC-5 alternate flow 2a: reject the suggestions; the current plan stays active. */
export async function rejectProposal(req, res) {
  await StudyPlan.deleteMany({ userId: req.userId, status: 'proposed' });
  res.json({ ok: true });
}

async function loadOwnedSession(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFound('Session not found');
  const session = await StudySession.findOne({ _id: req.params.id, userId: req.userId });
  if (!session) throw notFound('Session not found');
  return session;
}

export async function updateSession(req, res) {
  const session = await loadOwnedSession(req);
  const input = validateSessionEditInput(req.body);

  const [tasks, availability, allOthers] = await Promise.all([
    Task.find({ userId: req.userId }).lean(),
    getAvailability(req.userId),
    StudySession.find({ planId: session.planId, _id: mongoose.trusted({ $ne: session._id }) }).lean(),
  ]);
  // Missed/delayed sessions no longer occupy their time slot.
  const others = allOthers.filter((o) => o.status !== 'missed' && o.status !== 'delayed');
  const ctx = buildPlanningContext({ tasks, availability, now: new Date(), tzOffset: req.tzOffset });
  let reasons = validateSessionEdit({ ...input, taskId: session.taskId.toString() }, ctx, others);
  // UC-5 3a: a session after the deadline is a warning the student may override.
  if (reasons.length && reasons.every((r) => r.code === 'AFTER_DEADLINE')) {
    if (req.body.force === true) reasons = [];
    else throw new HttpError(422, `${reasons[0].message}. Keep it anyway?`, { code: 'DEADLINE_WARNING', details: { reasons } });
  }
  if (reasons.length) {
    throw new HttpError(422, reasons[0].message, { code: 'SCHEDULE_CONFLICT', details: { reasons } });
  }

  session.set({
    ...input,
    duration: toMinutes(input.endTime) - toMinutes(input.startTime),
    isManuallyEdited: true,
  });
  await session.save();
  await bumpRevision(req.userId);
  res.json({ session: session.toObject() });
}

/**
 * FR-8: mark a session as completed, missed or delayed (or back to scheduled).
 * Completing a session counts its time toward the task; missed/delayed sessions
 * free their slot and their work is picked up by the next plan update.
 */
export async function setSessionStatus(req, res) {
  const session = await loadOwnedSession(req);
  const { status } = req.body;
  if (!SESSION_STATUSES.includes(status)) {
    throw new HttpError(400, `Status must be one of: ${SESSION_STATUSES.join(', ')}`, { code: 'VALIDATION_ERROR' });
  }
  if (status === 'missed') {
    const now = toLocal(new Date(), req.tzOffset);
    const started = session.date < now.date || (session.date === now.date && toMinutes(session.startTime) <= now.minutes);
    if (!started) throw new HttpError(400, "This session hasn't started yet — use Delay to push it back.", { code: 'NOT_STARTED' });
  }
  session.status = status;
  session.statusUpdatedAt = new Date();
  await session.save();

  const task = await Task.findOne({ _id: session.taskId, userId: req.userId });
  let taskProgress = null;
  if (task) {
    // Studying a pending task moves it to "In Progress".
    if (status === 'completed' && task.status === 'Pending') {
      task.status = 'In Progress';
      await task.save();
    }
    const progress = await getProgress(req.userId);
    const completedMinutes = progress[task._id.toString()] || 0;
    taskProgress = {
      taskId: task._id,
      status: task.status,
      completedMinutes,
      estimatedMinutes: Math.round(task.estimatedHours * 60),
      // Hint for the UI: all estimated time is done — ask if the task is finished.
      looksDone: task.status !== 'Completed' && completedMinutes >= Math.round(task.estimatedHours * 60),
    };
  }
  if (status === 'missed' || status === 'delayed') await markPlanStale(req.userId);
  else await bumpRevision(req.userId);
  res.json({ session: session.toObject(), taskProgress });
}

export async function deleteSession(req, res) {
  const session = await loadOwnedSession(req);
  await session.deleteOne();
  await bumpRevision(req.userId);
  res.json({ ok: true });
}

/** FR-15: download the active plan as an .ics file (import into Google/Apple/Outlook calendar). */
export async function exportCalendar(req, res) {
  const { plan, sessions } = await getActivePlan(req.userId);
  if (!plan) throw new HttpError(404, 'Generate a study plan first.', { code: 'NO_PLAN' });
  const user = await User.findById(req.userId).lean();
  const reminderMinutes = user?.preferences?.remindersEnabled ? user.preferences.reminderMinutes : null;
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="studymate-plan-${plan.windowStart}.ics"`);
  res.send(buildIcs(plan, sessions, { reminderMinutes }));
}
