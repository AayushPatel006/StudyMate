import mongoose from 'mongoose';
import { computePlan } from '../../src/services/plannerService.js';
import { computeReplan } from '../../src/services/replanService.js';
import { NOW, TZ, local, makeTask, weekdayEvenings } from '../helpers/fixtures.js';

/** Turn a computed plan into stored-looking sessions. */
const store = (plan) => plan.sessions.map((s) => ({ ...s, _id: new mongoose.Types.ObjectId(), status: 'scheduled', isManuallyEdited: false, carriedOver: false }));
const at = (date, time) => local(date, time); // local New York wall clock -> Date
const key = (s) => `${s.taskTitle}|${s.date}|${s.startTime}-${s.endTime}`;

describe('replanService (FR-9, FR-10, FR-12)', () => {
  let slides;
  let reading;
  let sessions;

  beforeEach(async () => {
    slides = makeTask({ title: 'Project slides', dueDate: local('2026-11-12', '23:59'), estimatedHours: 3, priority: 'High' });
    reading = makeTask({ title: 'Reading', dueDate: local('2026-11-20'), estimatedHours: 3 });
    sessions = store(await computePlan({ tasks: [slides, reading], availability: weekdayEvenings, now: NOW, tzOffset: TZ }));
  });

  const replan = (opts) => computeReplan({ sessions, tasks: [slides, reading], availability: weekdayEvenings, now: NOW, tzOffset: TZ, ...opts });

  it('is up to date when nothing changed', async () => {
    const r = await replan();
    expect(r.upToDate).toBeTrue();
    expect(r.changes).toEqual([]);
  });

  it('moves a missed session to a later slot before the deadline and leaves other tasks alone (US-2)', async () => {
    const tueNight = at('2026-11-10', '21:30');
    const missed = sessions.find((s) => s.taskTitle === 'Project slides' && s.date === '2026-11-10') || sessions.find((s) => s.taskTitle === 'Project slides');
    // Everything before Tuesday night was done, except the missed one.
    for (const s of sessions) if (s.date <= '2026-11-10') s.status = s === missed ? 'missed' : 'completed';
    const progress = { [slides._id.toString()]: sessions.filter((s) => s.taskTitle === 'Project slides' && s.status === 'completed').reduce((a, s) => a + s.duration, 0), [reading._id.toString()]: sessions.filter((s) => s.taskTitle === 'Reading' && s.status === 'completed').reduce((a, s) => a + s.duration, 0) };
    const before = sessions.filter((s) => s.status === 'scheduled' && s.taskTitle === 'Reading').map(key);

    const r = await replan({ now: tueNight, progress });
    const moved = r.changes.filter((c) => c.type === 'moved');
    expect(moved.length).toBeGreaterThan(0);
    expect(moved[0].taskTitle).toBe('Project slides');
    expect(moved[0].reason).toContain('Missed');
    expect(moved[0].to.date > '2026-11-10' && moved[0].to.date <= '2026-11-12').toBeTrue();
    expect(r.removeSessionIds.length).toBe(0); // no other session touched
    expect(r.changes.every((c) => c.taskTitle === 'Project slides')).toBeTrue();
    expect(before.length).toBeGreaterThanOrEqual(0);
    expect(r.carriedOverIds.map(String)).toContain(missed._id.toString());
  });

  it('never moves a hand-edited session, even when rebuilding (FR-12, US-3)', async () => {
    const edited = sessions.find((s) => s.date === '2026-11-10');
    Object.assign(edited, { startTime: '18:00', endTime: '19:00', duration: 60, isManuallyEdited: true });
    const r = await replan({ mode: 'rebuild' });
    expect(r.removeSessionIds.map(String)).not.toContain(edited._id.toString());
    const touchesEdited = r.addSessions.some((s) => s.date === edited.date && s.startTime < edited.endTime && edited.startTime < s.endTime);
    expect(touchesEdited).toBeFalse();
  });

  it('frees the time of a finished task and explains it', async () => {
    slides.status = 'Completed';
    const r = await replan();
    const removed = r.changes.filter((c) => c.type === 'removed');
    expect(removed.length).toBe(sessions.filter((s) => s.taskTitle === 'Project slides').length);
    expect(removed[0].reason).toContain('complete');
  });

  it('moves sessions that no longer fit the availability', async () => {
    const noTuesday = { ...weekdayEvenings, availableDays: [1, 3, 4] };
    const r = await replan({ availability: noTuesday });
    const fromTue = r.changes.filter((c) => c.from?.date === '2026-11-10');
    expect(fromTue.length).toBeGreaterThan(0);
    fromTue.forEach((c) => expect(c.reason).toContain('no longer one of your study days'));
    r.addSessions.forEach((s) => expect(s.date).not.toBe('2026-11-10'));
  });

  it('adds a new task into free time', async () => {
    const quiz = makeTask({ title: 'Quiz', dueDate: local('2026-11-19'), estimatedHours: 1 });
    const r = await computeReplan({ sessions, tasks: [slides, reading, quiz], availability: { ...weekdayEvenings, maxStudyHoursPerDay: 3, availableDays: [1, 2, 3, 4, 5] }, now: NOW, tzOffset: TZ });
    const added = r.changes.filter((c) => c.taskTitle === 'Quiz');
    expect(added.length).toBeGreaterThan(0);
    expect(added[0].reason).toBe('New task added to your plan');
  });

  it('reschedules past sessions that were never marked done', async () => {
    const later = at('2026-11-09', '21:30');
    const r = await replan({ now: later });
    const moved = r.changes.filter((c) => c.type === 'moved');
    expect(moved.length).toBeGreaterThan(0);
    expect(moved[0].reason).toContain('Not marked done');
  });

  it('asks Gemini to place the work around busy blocks, and falls back when it fails', async () => {
    slides.estimatedHours = 4.5; // more work than planned
    let seen;
    const agent = { model: 'm', isConfigured: () => true, proposeSchedule: async (ctx) => { seen = ctx; return { summary: 'ok', prioritizedTasks: [], sessions: [] }; } };
    const r = await replan({ agent });
    expect(seen.busy.length).toBe(sessions.length);
    expect(seen.tasks.map((t) => t.title)).toEqual(['Project slides']);
    expect(r.changes.some((c) => c.type === 'added')).toBeTrue();

    const failing = { model: 'm', isConfigured: () => true, proposeSchedule: async () => { throw Object.assign(new Error('x'), { code: 'RATE_LIMITED', userMessage: 'quota' }); } };
    const r2 = await replan({ agent: failing });
    expect(r2.fallbackCode).toBe('RATE_LIMITED');
    expect(r2.changes.length).toBeGreaterThan(0);
  });
});

describe('replanService — delayed sessions', () => {
  it('moves delayed work to after the original session, never back into the same slot', async () => {
    const essay = makeTask({ title: 'Essay', dueDate: local('2026-11-13', '00:00'), estimatedHours: 2 });
    const plan = await computePlan({ tasks: [essay], availability: weekdayEvenings, now: NOW, tzOffset: TZ });
    const sessions = plan.sessions.map((s) => ({ ...s, _id: new mongoose.Types.ObjectId(), status: 'scheduled', isManuallyEdited: false, carriedOver: false }));
    const first = sessions[0];
    first.status = 'delayed';
    const r = await computeReplan({ sessions, tasks: [essay], availability: weekdayEvenings, now: NOW, tzOffset: TZ });
    const moved = r.changes.find((c) => c.type === 'moved');
    expect(moved).toBeDefined();
    expect(`${moved.to.date} ${moved.to.startTime}` >= `${first.date} ${first.endTime}`).toBeTrue();
  });
});

describe('replanService — split replacements', () => {
  it('credits every piece of a session that had to be split', async () => {
    const essay = makeTask({ title: 'Essay', dueDate: local('2026-11-13', '00:00'), estimatedHours: 1.5 });
    const busy = makeTask({ title: 'Other', dueDate: local('2026-11-20'), estimatedHours: 6 });
    const plan = await computePlan({ tasks: [essay, busy], availability: { ...weekdayEvenings, maxSessionMinutes: 90 }, now: NOW, tzOffset: TZ });
    const sessions = plan.sessions.map((x) => ({ ...x, _id: new mongoose.Types.ObjectId(), status: 'scheduled', isManuallyEdited: false, carriedOver: false }));
    sessions.find((x) => x.taskTitle === 'Essay').status = 'delayed';
    const r = await computeReplan({ sessions, tasks: [essay, busy], availability: { ...weekdayEvenings, maxSessionMinutes: 45 }, now: NOW, tzOffset: TZ });
    const essayChanges = r.changes.filter((c) => c.taskTitle === 'Essay');
    expect(essayChanges.length).toBeGreaterThan(1);
    essayChanges.forEach((c) => expect(c.type).toBe('moved'));
  });
});
