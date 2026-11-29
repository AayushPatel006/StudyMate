import { buildPlanningContext } from '../../src/services/planningContext.js';
import { computePlan, scheduleDeterministic } from '../../src/services/plannerService.js';
import { validateSessions } from '../../src/services/validationService.js';
import { NOW, TZ, local, makeTask, weekdayEvenings } from '../helpers/fixtures.js';

describe('progress-aware planning (FR-8)', () => {
  it('subtracts studied time from the work still needed', () => {
    const t = makeTask({ estimatedHours: 4 });
    const ctx = buildPlanningContext({ tasks: [t], availability: weekdayEvenings, now: NOW, tzOffset: TZ, progress: { [t._id.toString()]: 90 } });
    expect(ctx.tasks[0].completedMinutes).toBe(90);
    expect(ctx.tasks[0].remainingMinutes).toBe(150);
  });

  it('plans nothing for a task whose estimate is already studied', async () => {
    const t = makeTask({ estimatedHours: 1, dueDate: local('2026-11-12') });
    const plan = await computePlan({ tasks: [t], availability: weekdayEvenings, now: NOW, tzOffset: TZ, progress: { [t._id.toString()]: 60 } });
    expect(plan.sessions).toEqual([]);
    expect(plan.warnings).toEqual([]);
  });

  it('respects time already used today against the daily limit', () => {
    const t = makeTask({ estimatedHours: 6, dueDate: local('2026-11-20') });
    const ctx = buildPlanningContext({ tasks: [t], availability: weekdayEvenings, now: NOW, tzOffset: TZ, usedMinutesByDate: { '2026-11-09': 120 } });
    expect(ctx.dayMap.get('2026-11-09').capacityMin).toBe(60);
    const { sessions } = scheduleDeterministic(ctx);
    const monday = sessions.filter((s) => s.date === '2026-11-09').reduce((a, s) => a + s.duration, 0);
    expect(monday).toBe(60);
    const { rejected } = validateSessions([{ taskId: t._id.toString(), date: '2026-11-09', startTime: '18:00', endTime: '19:30' }], ctx);
    expect(rejected[0].reasons[0].code).toBe('DAILY_LIMIT_EXCEEDED');
  });
});
