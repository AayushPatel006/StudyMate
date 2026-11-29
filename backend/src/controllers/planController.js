import mongoose from 'mongoose';
import { Task } from '../models/Task.js';
import { StudySession } from '../models/StudySession.js';
import { StudyPlan } from '../models/StudyPlan.js';
import { computePlan } from '../services/plannerService.js';
import { buildPlanningContext } from '../services/planningContext.js';
import { validateSessionEdit } from '../services/validationService.js';
import { getPlanningAgent } from '../services/aiService.js';
import { getActivePlan, getAvailability, getProgress, savePlan, markPlanStale } from '../services/planStore.js';
import { SESSION_STATUSES } from '../models/StudySession.js';
import { validateSessionEditInput } from '../validators/index.js';
import { HttpError, notFound } from '../utils/httpError.js';
import { toMinutes, toLocal } from '../utils/time.js';

export async function getActive(req, res) {
  res.json(await getActivePlan(req.userId));
}

export async function listPlans(req, res) {
  const plans = await StudyPlan.find({ userId: req.userId })
    .sort({ version: -1 })
    .limit(20)
    .select('version status generatedBy model createdAt stats windowStart windowEnd')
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

  const result = await computePlan({ tasks, availability, progress, now: new Date(), tzOffset: req.tzOffset, agent: getPlanningAgent() });
  const saved = await savePlan(req.userId, result, { tzOffset: req.tzOffset });
  res.status(201).json({ ...saved, fallbackCode: result.fallbackCode });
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
  const reasons = validateSessionEdit({ ...input, taskId: session.taskId.toString() }, ctx, others);
  if (reasons.length) {
    throw new HttpError(422, reasons[0].message, { code: 'SCHEDULE_CONFLICT', details: { reasons } });
  }

  session.set({
    ...input,
    duration: toMinutes(input.endTime) - toMinutes(input.startTime),
    isManuallyEdited: true,
  });
  await session.save();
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
  res.json({ session: session.toObject(), taskProgress });
}

export async function deleteSession(req, res) {
  const session = await loadOwnedSession(req);
  await session.deleteOne();
  res.json({ ok: true });
}
