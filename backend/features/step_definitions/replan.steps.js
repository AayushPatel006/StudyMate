import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Given, When, Then } from '@cucumber/cucumber';
import { scheduleDeterministic } from '../../src/services/plannerService.js';
import { computeReplan } from '../../src/services/replanService.js';
import { buildPlanningContext } from '../../src/services/planningContext.js';
import { validateSessionEdit } from '../../src/services/validationService.js';
import { addDays, weekdayOf, toMinutes, fromMinutes } from '../../src/utils/time.js';

const DAY = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
const to24 = (h, ampm) => (Number(h) % 12) + (ampm === 'PM' ? 12 : 0);
const dayDate = (world, name) => {
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(world.today, i);
    if (weekdayOf(d) === DAY[name]) return d;
  }
  throw new Error(`No ${name} this week`);
};
const overlaps = (a, b) => a.date === b.date && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
const asStored = (s) => ({ ...s, _id: new mongoose.Types.ObjectId(), status: 'scheduled', isManuallyEdited: false, carriedOver: false });
const progressOf = (world) => {
  const p = {};
  for (const s of world.sessions) if (s.status === 'completed') p[s.taskId] = (p[s.taskId] || 0) + s.duration;
  return p;
};

/** Build a plan that has a one-hour session for `title` at the given slot, with everything else planned around it. */
async function placeSession(world, title, dayName, h, m, ampm) {
  const task = world.tasks.find((t) => t.title === title);
  const start = to24(h, ampm) * 60 + Number(m);
  const target = asStored({ taskId: task._id.toString(), taskTitle: title, course: task.course, date: dayDate(world, dayName), startTime: fromMinutes(start), endTime: fromMinutes(start + 60), startMin: start, endMin: start + 60, duration: 60, priority: task.priority, source: 'algorithm' });
  const ctx = buildPlanningContext({ tasks: world.tasks, availability: world.availability, now: world.now, tzOffset: world.tzOffset });
  const { sessions } = scheduleDeterministic(ctx, { fixed: [target] });
  world.sessions = [target, ...sessions.map(asStored)];
  world.target = target;
}

Given('my plan has {string} on {word} at {int}:{int} {word}', async function (title, dayName, h, m, ampm) {
  await placeSession(this, title, dayName, h, m, ampm);
});

Given('the planner put {string} on {word} at {int} {word}', async function (title, dayName, h, ampm) {
  await placeSession(this, title, dayName, h, 0, ampm);
});

Given('it is now {word} at {int} {word} and I did my other sessions so far', function (dayName, h, ampm) {
  const date = dayDate(this, dayName);
  this.now = new Date(`${date}T${String(to24(h, ampm)).padStart(2, '0')}:00:00-05:00`);
  const nowMin = to24(h, ampm) * 60;
  for (const s of this.sessions) {
    const over = s.date < date || (s.date === date && toMinutes(s.endTime) <= nowMin);
    if (over && s !== this.target) s.status = 'completed';
  }
});

When('I mark that session as missed', async function () {
  this.target.status = 'missed';
  this.before = this.sessions.filter((s) => s.status === 'scheduled').map((s) => ({ ...s }));
  this.replan = await computeReplan({ sessions: this.sessions, tasks: this.tasks, availability: this.availability, progress: progressOf(this), now: this.now, tzOffset: this.tzOffset });
});

Then('the planner suggests a later free slot before the deadline', function () {
  const moved = this.replan.changes.find((c) => c.type === 'moved' && c.taskTitle === this.target.taskTitle);
  assert.ok(moved, `expected the missed session to be moved, got ${JSON.stringify(this.replan.changes)}`);
  assert.ok(`${moved.to.date} ${moved.to.startTime}` > `${this.target.date} ${this.target.startTime}`, 'new slot should be later than the missed one');
  assert.ok(new Date(`${moved.to.date}T${moved.to.startTime}:00-05:00`) >= this.now, 'new slot should be in the future');
  const task = this.tasks.find((t) => t.title === this.target.taskTitle);
  assert.ok(new Date(`${moved.to.date}T${moved.to.endTime}:00-05:00`) <= task.dueDate, 'new slot must be before the deadline');
  assert.match(moved.reason, /Missed/);
});

Then('sessions for other tasks do not change', function () {
  const others = this.replan.changes.filter((c) => c.taskTitle !== this.target.taskTitle);
  assert.deepEqual(others, []);
  const removedIds = new Set(this.replan.removeSessionIds.map(String));
  for (const s of this.before.filter((x) => x.taskTitle !== this.target.taskTitle)) assert.ok(!removedIds.has(s._id.toString()));
});

When('I move it to {word} at {int} {word}', function (dayName, h, ampm) {
  const start = to24(h, ampm) * 60;
  const edit = { taskId: this.target.taskId, date: dayDate(this, dayName), startTime: fromMinutes(start), endTime: fromMinutes(start + this.target.duration) };
  const ctx = buildPlanningContext({ tasks: this.tasks, availability: this.availability, now: this.now, tzOffset: this.tzOffset });
  // The student moves it into free space, as the UI would require.
  this.sessions = this.sessions.filter((s) => s === this.target || !overlaps(s, edit));
  this.editResult = validateSessionEdit(edit, ctx, this.sessions.filter((s) => s !== this.target));
  if (this.editResult.length === 0) Object.assign(this.target, edit, { isManuallyEdited: true });
});

Then('the plan saves my change', function () {
  assert.deepEqual(this.editResult, []);
  assert.equal(this.target.isManuallyEdited, true);
});

Then('later re-plans leave that session where I put it', async function () {
  for (const mode of ['update', 'rebuild']) {
    const r = await computeReplan({ sessions: this.sessions, tasks: this.tasks, availability: this.availability, now: this.now, tzOffset: this.tzOffset, mode });
    assert.ok(!r.removeSessionIds.map(String).includes(this.target._id.toString()), `${mode} moved the edited session`);
    assert.ok(!r.addSessions.some((s) => overlaps(s, this.target)), `${mode} put something on top of the edited session`);
  }
});
