import mongoose from 'mongoose';
import { findAtRisk, summarise } from '../../src/services/insightsService.js';
import { NOW, TZ, local, makeTask, weekdayEvenings } from '../helpers/fixtures.js';

const session = (task, date, startTime, endTime, status = 'scheduled') => ({
  _id: new mongoose.Types.ObjectId(),
  taskId: task._id,
  taskTitle: task.title,
  course: task.course,
  date,
  startTime,
  endTime,
  duration: (Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3))) - (Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3))),
  status,
});

describe('insightsService (FR-14)', () => {
  it('flags a task that cannot fit even with all free time (error) and suggests fixes', () => {
    const huge = makeTask({ title: 'Thesis chapter', estimatedHours: 12, dueDate: local('2026-11-10', '23:59') });
    const [risk] = findAtRisk({ tasks: [huge], availability: weekdayEvenings, progress: {}, sessions: [], now: NOW, tzOffset: TZ });
    expect(risk.severity).toBe('error');
    expect(risk.shortByHours).toBe(6); // 2 evenings x 3h = 6h available
    expect(risk.suggestions.join(' ')).toContain('Add a study day');
  });

  it('warns when the plan does not cover the remaining work, and suggests what to push back', () => {
    const urgent = makeTask({ title: 'Quiz prep', estimatedHours: 3, priority: 'High', dueDate: local('2026-11-11', '23:59') });
    const later = makeTask({ title: 'Reading', estimatedHours: 3, priority: 'Low', dueDate: local('2026-11-20') });
    const sessions = [session(urgent, '2026-11-09', '18:00', '19:00'), session(later, '2026-11-10', '18:00', '20:00')];
    const risks = findAtRisk({ tasks: [urgent, later], availability: weekdayEvenings, progress: {}, sessions, now: NOW, tzOffset: TZ });
    expect(risks.length).toBe(1);
    expect(risks[0]).toEqual(jasmine.objectContaining({ title: 'Quiz prep', severity: 'warning', plannedHours: 1 }));
    expect(risks[0].suggestions.join(' ')).toContain('Push back “Reading”');
  });

  it('reports nothing when the plan covers the work', () => {
    const t = makeTask({ estimatedHours: 1, dueDate: local('2026-11-11') });
    expect(findAtRisk({ tasks: [t], availability: weekdayEvenings, progress: {}, sessions: [session(t, '2026-11-09', '18:00', '19:00')], now: NOW, tzOffset: TZ })).toEqual([]);
  });

  it('summarises the week: studied time and completion rate', () => {
    const t = makeTask();
    const sessions = [
      session(t, '2026-11-08', '18:00', '19:30', 'completed'),
      session(t, '2026-11-07', '18:00', '19:00', 'missed'),
      session(t, '2026-11-06', '18:00', '19:00', 'scheduled'), // never marked
      session(t, '2026-11-12', '18:00', '19:00', 'scheduled'), // future: not counted
    ];
    const out = summarise({ sessions, tasks: [t], plans: [], now: NOW, tzOffset: TZ });
    expect(out.week.studiedMinutes).toBe(90);
    expect(out.week.completionRate).toBe(33);
    expect(out.week.days.length).toBe(7);
    expect(out.byCourse).toEqual([{ course: 'CS 101', minutes: 90 }]);
  });
});
