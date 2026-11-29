/**
 * Shared setup for API integration specs: connects to the test MongoDB,
 * builds the Express app and registers a fresh student.
 */
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { setPlanningAgent, createGeminiAgent } from '../../src/services/aiService.js';

export const TEST_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/studymate_test';
export const TZ = String(new Date().getTimezoneOffset());

export const inDays = (d, h = 23, m = 59) => {
  const x = new Date();
  x.setDate(x.getDate() + d);
  x.setHours(h, m, 0, 0);
  return x.toISOString();
};

export async function connectTestDb() {
  if (mongoose.connection.readyState !== 1) {
    try {
      await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 4000 });
    } catch (e) {
      throw new Error(`Integration tests need MongoDB at ${TEST_URI} (set MONGODB_URI_TEST). ${e.message}`);
    }
  }
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function closeTestDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

/** Registers a new student and returns { app, api, token }. AI runs in fallback mode. */
export async function newStudent(app = createApp()) {
  setPlanningAgent(createGeminiAgent({ apiKey: '' }));
  const email = `s${Date.now()}${Math.floor(Math.random() * 1e6)}@test.dev`;
  const res = await request(app).post('/api/auth/register').send({ name: 'Test Student', email, password: 'password123' });
  const { token } = res.body;
  const api = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`).set('X-Timezone-Offset', TZ);
  return { app, api, token };
}

/** Every day, 06:00–23:00, 4h/day — leaves room for any test plan. */
export const OPEN_AVAILABILITY = { availableDays: [0, 1, 2, 3, 4, 5, 6], preferredStartTime: '06:00', preferredEndTime: '23:00', maxStudyHoursPerDay: 4, maxSessionMinutes: 90, breakMinutes: 15 };
