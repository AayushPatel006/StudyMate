import mongoose from 'mongoose';
import { StudyPlan } from '../models/StudyPlan.js';
import { StudySession } from '../models/StudySession.js';
import { Availability, DEFAULT_AVAILABILITY } from '../models/Availability.js';

/**
 * Minutes already studied per task (sum of completed sessions across all plan versions).
 * @returns {Promise<Object<string, number>>} taskId -> minutes
 */
export async function getProgress(userId) {
  const rows = await StudySession.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), status: 'completed' } },
    { $group: { _id: '$taskId', minutes: { $sum: '$duration' } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id.toString(), r.minutes]));
}

/** Mark the active plan as out of date after tasks/availability change. */
export async function markPlanStale(userId) {
  await StudyPlan.updateOne({ userId, status: 'active' }, { $set: { stale: true }, $inc: { revision: 1 } });
}

/** Any change to the active plan's sessions invalidates an open proposal. */
export async function bumpRevision(userId) {
  await StudyPlan.updateOne({ userId, status: 'active' }, { $inc: { revision: 1 } });
}

export async function getActivePlan(userId) {
  const plan = await StudyPlan.findOne({ userId, status: 'active' }).lean();
  if (!plan) return { plan: null, sessions: [] };
  const sessions = await StudySession.find({ planId: plan._id }).sort({ date: 1, startTime: 1 }).lean();
  return { plan, sessions };
}

/** Returns the stored availability, or defaults (marked configured=false). */
export async function getAvailability(userId) {
  const doc = await Availability.findOne({ userId }).lean();
  if (doc) return { ...doc, configured: true };
  return { ...DEFAULT_AVAILABILITY, configured: false };
}

/**
 * Persist a planning result as a new plan version. The previous active plan is
 * archived, not deleted, so history is preserved for Phase 2.
 */
export async function savePlan(userId, result, { tzOffset }) {
  await StudyPlan.deleteMany({ userId, status: 'proposed' });
  const last = await StudyPlan.findOne({ userId }).sort({ version: -1 }).select('version').lean();
  const version = (last?.version || 0) + 1;

  const plan = await StudyPlan.create({
    userId,
    version,
    status: 'active',
    generatedBy: result.generatedBy,
    model: result.model || null,
    fallbackReason: result.fallbackReason || null,
    summary: result.summary || '',
    windowStart: result.window.start,
    windowEnd: result.window.end,
    tzOffset,
    priorities: result.priorities,
    warnings: result.warnings,
    stats: result.stats,
  });

  await StudyPlan.updateMany({ userId, status: 'active', _id: mongoose.trusted({ $ne: plan._id }) }, { status: 'archived' });

  const docs = result.sessions.map((s) => ({ ...s, userId, planId: plan._id }));
  const sessions = docs.length ? await StudySession.insertMany(docs) : [];
  return { plan: plan.toObject(), sessions: sessions.map((s) => s.toObject()) };
}

// ---------------------------------------------------------------------------
// Replanning proposals (UC-5, UC-6)
// ---------------------------------------------------------------------------

/** Save a replan result as the student's single open proposal. */
export async function createProposal(userId, activePlan, result, { tzOffset, mode }) {
  await StudyPlan.deleteMany({ userId, status: 'proposed' });
  const doc = await StudyPlan.create({
    userId,
    status: 'proposed',
    kind: mode === 'rebuild' ? 'rebuild' : 'update',
    parentPlanId: activePlan._id,
    baseRevision: activePlan.revision || 0,
    generatedBy: result.generatedBy,
    model: result.model,
    fallbackReason: result.fallbackReason,
    summary: result.summary,
    windowStart: result.window.start,
    windowEnd: result.window.end,
    tzOffset,
    priorities: result.priorities,
    warnings: result.warnings,
    stats: result.stats,
    changes: result.changes,
    counts: result.counts,
    proposal: { removeSessionIds: result.removeSessionIds, carriedOverIds: result.carriedOverIds, addSessions: result.addSessions },
  });
  return doc;
}

/** A proposal is valid only while the active plan it was built from hasn't changed since. */
export async function getValidProposal(userId) {
  const proposal = await StudyPlan.findOne({ userId, status: 'proposed' });
  if (!proposal) return { proposal: null, active: null, expired: false };
  const active = await StudyPlan.findOne({ userId, status: 'active' });
  const fresh = active && active._id.equals(proposal.parentPlanId) && (active.revision || 0) === proposal.baseRevision;
  if (!fresh) {
    await proposal.deleteOne();
    return { proposal: null, active, expired: true };
  }
  return { proposal, active, expired: false };
}

/**
 * Accept a proposal: it becomes the new active plan version. Kept and history
 * sessions move to the new version, removed ones are deleted, new ones inserted.
 */
export async function applyProposal(userId, proposal, active) {
  const last = await StudyPlan.findOne({ userId, version: mongoose.trusted({ $ne: null }) }).sort({ version: -1 }).select('version').lean();
  const { removeSessionIds = [], carriedOverIds = [], addSessions = [] } = proposal.proposal || {};

  if (removeSessionIds.length) {
    await StudySession.deleteMany({ userId, planId: active._id, status: 'scheduled', _id: mongoose.trusted({ $in: removeSessionIds }) });
  }
  if (carriedOverIds.length) {
    await StudySession.updateMany({ userId, _id: mongoose.trusted({ $in: carriedOverIds }) }, { carriedOver: true });
  }
  await StudySession.updateMany({ userId, planId: active._id }, { planId: proposal._id });
  if (addSessions.length) {
    await StudySession.insertMany(addSessions.map((s) => ({ ...s, userId, planId: proposal._id, status: 'scheduled', isManuallyEdited: false })));
  }

  active.status = 'archived';
  await active.save();
  proposal.set({ status: 'active', version: (last?.version || 0) + 1, stale: false, revision: 0 });
  await proposal.save();
  return getActivePlan(userId);
}
