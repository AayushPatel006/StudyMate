import mongoose from 'mongoose';
import { Task } from '../models/Task.js';
import { StudySession } from '../models/StudySession.js';
import { StudyPlan } from '../models/StudyPlan.js';
import { getActivePlan, getAvailability, getProgress } from '../services/planStore.js';
import { findAtRisk, summarise } from '../services/insightsService.js';

/** Progress page data: study summary, at-risk tasks and plan history (FR-8, FR-13, FR-14). */
export async function getInsights(req, res) {
  const now = new Date();
  const [tasks, availability, progress, { sessions: activeSessions }, allSessions, plans] = await Promise.all([
    Task.find({ userId: req.userId }).lean(),
    getAvailability(req.userId),
    getProgress(req.userId),
    getActivePlan(req.userId),
    StudySession.find({ userId: req.userId }).lean(),
    StudyPlan.find({ userId: req.userId, status: mongoose.trusted({ $ne: 'proposed' }) })
      .sort({ version: -1 })
      .limit(15)
      .select('version kind status generatedBy createdAt updatedAt counts')
      .lean(),
  ]);
  const atRisk = availability.configured ? findAtRisk({ tasks, availability, progress, sessions: activeSessions, now, tzOffset: req.tzOffset }) : [];
  res.json({ ...summarise({ sessions: allSessions, tasks, plans, now, tzOffset: req.tzOffset }), atRisk });
}
