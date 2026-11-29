import mongoose from 'mongoose';
import { PRIORITIES } from './Task.js';

export const SESSION_STATUSES = ['scheduled', 'completed', 'missed', 'delayed'];

const studySessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'StudyPlan', required: true, index: true },
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true },
    taskTitle: { type: String, required: true },
    course: { type: String, default: '' },
    date: { type: String, required: true }, // YYYY-MM-DD, local wall clock
    startTime: { type: String, required: true }, // HH:MM
    endTime: { type: String, required: true }, // HH:MM
    duration: { type: Number, required: true }, // minutes
    priority: { type: String, enum: PRIORITIES, default: 'Medium' },
    focus: { type: String, default: '', maxlength: 160 }, // what to work on (task breakdown)
    explanation: { type: String, default: '', maxlength: 500 },
    // Who produced the session: Gemini, the deterministic algorithm, or the student.
    source: { type: String, enum: ['ai', 'algorithm'], default: 'algorithm' },
    // Progress (FR-8): the student marks each session as done, missed or delayed.
    status: { type: String, enum: SESSION_STATUSES, default: 'scheduled' },
    statusUpdatedAt: { type: Date, default: null },
    // A missed/delayed/unreported session whose work has already been rescheduled by a replan.
    carriedOver: { type: Boolean, default: false },
    // Preserve hand edits during replans (FR-12).
    isManuallyEdited: { type: Boolean, default: false },
  },
  { timestamps: true }
);

studySessionSchema.index({ planId: 1, date: 1, startTime: 1 });

export const StudySession = mongoose.model('StudySession', studySessionSchema);
