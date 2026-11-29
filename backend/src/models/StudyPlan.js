import mongoose from 'mongoose';

/**
 * A generated plan. Each generation creates a new version; the previous active
 * plan is archived (not deleted). This is the foundation for Phase 2 plan
 * versioning and replanning history.
 */
const warningSchema = new mongoose.Schema(
  {
    type: { type: String, required: true }, // INSUFFICIENT_TIME | OVERDUE | CARRYOVER | NO_AVAILABILITY | AI_ADJUSTED
    severity: { type: String, enum: ['info', 'warning', 'error'], default: 'warning' },
    message: { type: String, required: true },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', default: null },
    unscheduledHours: { type: Number, default: 0 },
  },
  { _id: false }
);

const prioritySchema = new mongoose.Schema(
  {
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
    title: String,
    course: String,
    rank: Number,
    reason: String,
  },
  { _id: false }
);

const slotSchema = new mongoose.Schema({ date: String, startTime: String, endTime: String }, { _id: false });
const changeSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['moved', 'added', 'removed', 'changed'], required: true },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
    taskTitle: String,
    from: { type: slotSchema, default: null },
    to: { type: slotSchema, default: null },
    reason: String, // FR-10: why this change is suggested
  },
  { _id: false }
);

const studyPlanSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Assigned when a plan becomes active; proposals have no version until accepted.
    version: { type: Number, default: null },
    // proposed = a replan waiting for the student to accept or reject it (UC-5, UC-6).
    status: { type: String, enum: ['active', 'archived', 'proposed'], default: 'active' },
    kind: { type: String, enum: ['initial', 'update', 'rebuild'], default: 'initial' },
    parentPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudyPlan', default: null },
    // Incremented on every change to the active plan; a proposal is only valid for the revision it was built from.
    revision: { type: Number, default: 0 },
    baseRevision: { type: Number, default: null },
    changes: { type: [changeSchema], default: [] },
    counts: { moved: Number, added: Number, removed: Number, changed: Number },
    proposal: {
      removeSessionIds: [{ type: mongoose.Schema.Types.ObjectId }],
      carriedOverIds: [{ type: mongoose.Schema.Types.ObjectId }],
      addSessions: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    },
    generatedBy: { type: String, enum: ['gemini', 'fallback'], required: true },
    model: { type: String, default: null },
    fallbackReason: { type: String, default: null },
    summary: { type: String, default: '' },
    windowStart: { type: String, required: true }, // YYYY-MM-DD (local)
    windowEnd: { type: String, required: true },
    tzOffset: { type: Number, default: 0 },
    priorities: { type: [prioritySchema], default: [] }, // AI/algorithm task ranking
    warnings: { type: [warningSchema], default: [] },
    stats: {
      totalSessions: { type: Number, default: 0 },
      totalMinutes: { type: Number, default: 0 },
      aiProposed: { type: Number, default: 0 },
      aiAccepted: { type: Number, default: 0 },
      aiRejected: { type: Number, default: 0 },
      algorithmFilled: { type: Number, default: 0 },
    },
    // Set when tasks/availability change after generation (UC-2 2a / UC-3 3a).
    stale: { type: Boolean, default: false },
  },
  { timestamps: true }
);

studyPlanSchema.index({ userId: 1, status: 1 });
studyPlanSchema.index({ userId: 1, version: -1 });

export const StudyPlan = mongoose.model('StudyPlan', studyPlanSchema);
