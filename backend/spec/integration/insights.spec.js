import { connectTestDb, closeTestDb, newStudent, inDays } from '../helpers/integrationApp.js';

describe('Insights API (FR-14)', () => {
  let api;
  beforeAll(async () => {
    await connectTestDb();
    ({ api } = await newStudent());
    await api('put', '/api/availability').send({ availableDays: [0, 1, 2, 3, 4, 5, 6], preferredStartTime: '19:00', preferredEndTime: '21:00', maxStudyHoursPerDay: 1 });
    await api('post', '/api/tasks').send({ title: 'Huge project', course: 'CS', dueDate: inDays(2), estimatedHours: 20, priority: 'High' });
    await api('post', '/api/plans/generate');
  });
  afterAll(closeTestDb);

  it('returns weekly progress, history and at-risk tasks', async () => {
    const res = await api('get', '/api/insights');
    expect(res.status).toBe(200);
    expect(res.body.week.days.length).toBe(7);
    expect(res.body.history[0]).toEqual(jasmine.objectContaining({ version: 1, status: 'active' }));
    expect(res.body.atRisk[0]).toEqual(jasmine.objectContaining({ title: 'Huge project', severity: 'error' }));
    expect(res.body.atRisk[0].suggestions.length).toBeGreaterThan(0);
  });

  it('surfaces at-risk tasks on the dashboard', async () => {
    const res = await api('get', '/api/dashboard');
    expect(res.body.atRisk.map((r) => r.title)).toEqual(['Huge project']);
  });
});
