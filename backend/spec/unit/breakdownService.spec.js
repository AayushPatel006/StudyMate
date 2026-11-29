import mongoose from 'mongoose';
import { normaliseHours, spreadDueDates, templateSubtasks, shapeAiSubtasks, suggestSubtasks } from '../../src/services/breakdownService.js';
import { buildPlanningContext } from '../../src/services/planningContext.js';
import { NOW, TZ, local, makeTask, weekdayEvenings } from '../helpers/fixtures.js';

const sum = (xs) => xs.reduce((a, x) => a + x, 0);

describe('breakdownService (FR-3)', () => {
  it('scales step hours to the goal estimate in quarter hours', () => {
    const h = normaliseHours([1, 1, 1], 5);
    expect(sum(h)).toBe(5);
    h.forEach((x) => expect(x * 4).toBe(Math.round(x * 4)));
  });

  it('spreads due dates up to, and ending exactly at, the goal deadline', () => {
    const due = local('2026-11-16', '23:59');
    const dates = spreadDueDates(4, due, NOW);
    expect(dates[3].getTime()).toBe(due.getTime());
    for (let i = 1; i < dates.length; i += 1) expect(dates[i] >= dates[i - 1]).toBeTrue();
    expect(dates[0] > NOW).toBeTrue();
  });

  it('uses a type-specific template when AI is unavailable', async () => {
    const exam = makeTask({ type: 'Exam', estimatedHours: 6, dueDate: local('2026-11-16') });
    const out = await suggestSubtasks(exam, null, NOW);
    expect(out.source).toBe('template');
    expect(out.fallbackCode).toBe('NOT_CONFIGURED');
    expect(out.subtasks.map((s) => s.title)).toContain('Practice problems');
    expect(sum(out.subtasks.map((s) => s.estimatedHours))).toBe(6);
    expect(templateSubtasks(makeTask({ type: 'Project' }), NOW).length).toBe(4);
  });

  it('uses Gemini steps when valid, with backend-computed hours and dates', async () => {
    const goal = makeTask({ estimatedHours: 4, dueDate: local('2026-11-14') });
    const agent = { isConfigured: () => true, suggestSubtasks: async () => [{ title: 'Derive backprop', estimatedHours: 1 }, { title: 'Implement MLP', estimatedHours: 3 }] };
    const out = await suggestSubtasks(goal, agent, NOW);
    expect(out.source).toBe('gemini');
    expect(out.subtasks.map((s) => s.estimatedHours)).toEqual([1, 3]);
    expect(out.subtasks[1].dueDate.getTime()).toBe(goal.dueDate.getTime());
  });

  it('falls back to the template on AI errors or too few steps', async () => {
    const goal = makeTask({ estimatedHours: 3 });
    const failing = { isConfigured: () => true, suggestSubtasks: async () => { throw Object.assign(new Error('429'), { code: 'RATE_LIMITED' }); } };
    expect((await suggestSubtasks(goal, failing, NOW)).fallbackCode).toBe('RATE_LIMITED');
    expect(shapeAiSubtasks([{ title: 'only one', estimatedHours: 3 }], goal, NOW)).toBeNull();
  });

  it('plans subtasks instead of their goal', () => {
    const goal = makeTask({ title: 'Capstone', estimatedHours: 10 });
    const step = makeTask({ title: 'Capstone: outline', estimatedHours: 2, parentTaskId: goal._id });
    const other = makeTask({ title: 'Unrelated' });
    const ctx = buildPlanningContext({ tasks: [goal, step, other], availability: weekdayEvenings, now: NOW, tzOffset: TZ });
    expect(ctx.tasks.map((t) => t.title).sort()).toEqual(['Capstone: outline', 'Unrelated']);
    expect(ctx.taskMap.get(step._id.toString()).parentTaskId).toBe(goal._id.toString());
    expect(mongoose.isValidObjectId(ctx.tasks[0].id)).toBeTrue();
  });
});

describe('breakdownService — study-day deadlines', () => {
  it('puts step deadlines at the end of study windows, never before the first one', () => {
    // Monday 09:00; free Mon–Thu 18:00–21:00; goal due Friday 23:59.
    const goal = makeTask({ type: 'Exam', estimatedHours: 6, dueDate: local('2026-11-13', '23:59') });
    const steps = templateSubtasks(goal, NOW, weekdayEvenings, TZ);
    expect(steps.length).toBe(3);
    const ends = steps.map((s) => s.dueDate.toISOString());
    expect(ends[0]).toBe(local('2026-11-09', '21:00').toISOString()); // Mon 9 PM — first study evening
    expect(ends[1]).toBe(local('2026-11-11', '21:00').toISOString()); // Wed 9 PM
    expect(ends[2]).toBe(goal.dueDate.toISOString());
  });

  it('falls back to an even spread when there are fewer study days than steps', () => {
    const goal = makeTask({ type: 'Project', estimatedHours: 4, dueDate: local('2026-11-10', '12:00') });
    const steps = templateSubtasks(goal, NOW, weekdayEvenings, TZ);
    expect(steps.length).toBe(4);
    expect(steps[3].dueDate.getTime()).toBe(goal.dueDate.getTime());
    for (let i = 1; i < 4; i += 1) expect(steps[i].dueDate >= steps[i - 1].dueDate).toBeTrue();
  });
});
