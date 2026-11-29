import mongoose from 'mongoose';
import { Task, TASK_STATUSES, PRIORITIES } from '../models/Task.js';
import { StudySession } from '../models/StudySession.js';
import { validateTaskInput } from '../validators/index.js';
import { notFound, badRequest, HttpError } from '../utils/httpError.js';
import { suggestSubtasks, MIN_SUBTASKS, MAX_SUBTASKS } from '../services/breakdownService.js';
import { getPlanningAgent } from '../services/aiService.js';
import { markPlanStale, getProgress, getAvailability } from '../services/planStore.js';

function ownedId(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound('Task not found');
  return id;
}

export async function listTasks(req, res) {
  const filter = { userId: req.userId };
  const { status, priority, course } = req.query;
  if (typeof status === 'string' && TASK_STATUSES.includes(status)) filter.status = status;
  if (typeof priority === 'string' && PRIORITIES.includes(priority)) filter.priority = priority;
  if (typeof course === 'string' && course.trim()) filter.course = course.trim();
  const tasks = await Task.find(filter).sort({ status: 1, dueDate: 1 }).lean();
  // Completed tasks sink to the bottom.
  tasks.sort((a, b) => (a.status === 'Completed') - (b.status === 'Completed') || a.dueDate - b.dueDate);
  const progress = await getProgress(req.userId);
  for (const t of tasks) t.completedMinutes = progress[t._id.toString()] || 0;
  const courses = await Task.distinct('course', { userId: req.userId });
  res.json({ tasks, courses: courses.sort((a, b) => a.localeCompare(b)) });
}

export async function getTask(req, res) {
  const task = await Task.findOne({ _id: ownedId(req.params.id), userId: req.userId });
  if (!task) throw notFound('Task not found');
  res.json({ task });
}

export async function createTask(req, res) {
  const data = validateTaskInput(req.body);
  if (data.status === 'Completed') data.completedAt = new Date();
  const task = await Task.create({ ...data, userId: req.userId });
  await markPlanStale(req.userId);
  res.status(201).json({ task });
}

export async function updateTask(req, res) {
  const data = validateTaskInput(req.body, { partial: true });
  const task = await Task.findOne({ _id: ownedId(req.params.id), userId: req.userId });
  if (!task) throw notFound('Task not found');
  if (data.status && data.status !== task.status) data.completedAt = data.status === 'Completed' ? new Date() : null;
  task.set(data);
  await task.save();
  if (data.status) await syncGoalStatus(req.userId, task);
  // Keep denormalised session fields in sync with the task.
  const sync = {};
  if (data.title) sync.taskTitle = data.title;
  if (data.course) sync.course = data.course;
  if (data.priority) sync.priority = data.priority;
  if (Object.keys(sync).length) await StudySession.updateMany({ userId: req.userId, taskId: task._id }, sync);
  await markPlanStale(req.userId);
  res.json({ task });
}

export async function deleteTask(req, res) {
  const task = await Task.findOneAndDelete({ _id: ownedId(req.params.id), userId: req.userId });
  if (!task) throw notFound('Task not found');
  // Deleting a goal deletes its subtasks too.
  const children = await Task.find({ userId: req.userId, parentTaskId: task._id }).select('_id').lean();
  const ids = [task._id, ...children.map((c) => c._id)];
  if (children.length) await Task.deleteMany({ userId: req.userId, parentTaskId: task._id });
  const { deletedCount } = await StudySession.deleteMany({ userId: req.userId, taskId: mongoose.trusted({ $in: ids }) });
  if (task.parentTaskId) await syncGoalStatus(req.userId, task);
  await markPlanStale(req.userId);
  res.json({ ok: true, deletedSessions: deletedCount, deletedSubtasks: children.length });
}

/**
 * Keeps goals and subtasks consistent:
 *  - completing a goal completes its open subtasks
 *  - completing the last open subtask completes the goal
 *  - reopening a subtask reopens a completed goal
 */
async function syncGoalStatus(userId, task) {
  if (!task.parentTaskId) {
    if (task.status === 'Completed') {
      await Task.updateMany(
        { userId, parentTaskId: task._id, status: mongoose.trusted({ $ne: 'Completed' }) },
        { status: 'Completed', completedAt: new Date() }
      );
    }
    return;
  }
  const goal = await Task.findOne({ _id: task.parentTaskId, userId });
  if (!goal) return;
  const siblings = await Task.find({ userId, parentTaskId: goal._id }).select('status').lean();
  const allDone = siblings.length > 0 && siblings.every((s) => s.status === 'Completed');
  if (allDone && goal.status !== 'Completed') goal.set({ status: 'Completed', completedAt: new Date() });
  else if (!allDone && goal.status === 'Completed') goal.set({ status: 'In Progress', completedAt: null });
  else if (!allDone && goal.status === 'Pending' && siblings.some((s) => s.status !== 'Pending')) goal.set({ status: 'In Progress' });
  if (goal.isModified()) await goal.save();
}

async function loadGoal(req) {
  const goal = await Task.findOne({ _id: ownedId(req.params.id), userId: req.userId });
  if (!goal) throw notFound('Task not found');
  if (goal.parentTaskId) throw badRequest('Subtasks can’t be split further — split the main task instead.');
  return goal;
}

/** FR-3: suggest subtasks for a goal (Gemini, or a template when AI is unavailable). Nothing is saved. */
export async function suggestTaskBreakdown(req, res) {
  const goal = await loadGoal(req);
  // Uses the student's study hours (or the default weekday evenings if not saved yet).
  const availability = await getAvailability(req.userId);
  const result = await suggestSubtasks(goal.toObject(), getPlanningAgent(), new Date(), { availability, tzOffset: req.tzOffset });
  res.json(result);
}

/** FR-3: save subtasks for a goal. Body: { subtasks: [{ title, estimatedHours, dueDate }] } */
export async function createSubtasks(req, res) {
  const goal = await loadGoal(req);
  if (goal.status === 'Completed') throw badRequest('This task is already completed.');
  const list = Array.isArray(req.body.subtasks) ? req.body.subtasks : [];
  const existing = await Task.countDocuments({ userId: req.userId, parentTaskId: goal._id });
  if (list.length < 1 || existing + list.length > MAX_SUBTASKS + 4) {
    throw badRequest(`Add between 1 and ${MAX_SUBTASKS} steps.`);
  }
  if (existing === 0 && list.length < MIN_SUBTASKS) throw badRequest(`Split a task into at least ${MIN_SUBTASKS} steps.`);

  const docs = list.map((raw, i) => {
    let data;
    try {
      data = validateTaskInput(
        { title: raw.title, course: goal.course, type: goal.type, priority: goal.priority, estimatedHours: raw.estimatedHours, dueDate: raw.dueDate },
        { now: new Date(Date.now() - 60000) }
      );
    } catch (e) {
      throw new HttpError(400, `Step ${i + 1}: ${Object.values(e.details || {})[0] || e.message}`, { code: 'VALIDATION_ERROR', details: e.details });
    }
    if (data.dueDate > goal.dueDate) throw badRequest(`Step ${i + 1} is due after the main task's deadline.`);
    return { ...data, userId: req.userId, parentTaskId: goal._id, description: '' };
  });

  const subtasks = await Task.insertMany(docs);
  // The goal's own sessions are replaced by the subtasks' sessions on the next plan.
  await StudySession.deleteMany({ userId: req.userId, taskId: goal._id, status: 'scheduled' });
  if (goal.status === 'Pending') {
    goal.status = 'In Progress';
    await goal.save();
  }
  await markPlanStale(req.userId);
  res.status(201).json({ goal, subtasks });
}
