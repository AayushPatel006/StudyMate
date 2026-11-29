import { connectTestDb, closeTestDb, newStudent, inDays, OPEN_AVAILABILITY } from '../helpers/integrationApp.js';

describe('Session progress API (FR-8)', () => {
  let api;
  let task;
  let sessions;

  beforeAll(async () => {
    await connectTestDb();
    ({ api } = await newStudent());
    await api('put', '/api/availability').send(OPEN_AVAILABILITY);
    task = (await api('post', '/api/tasks').send({ title: 'Essay', course: 'ENG 101', dueDate: inDays(5), estimatedHours: 3 })).body.task;
    sessions = (await api('post', '/api/plans/generate')).body.sessions;
  });
  afterAll(closeTestDb);

  it('marks a session done and counts it toward the task', async () => {
    const s = sessions[0];
    const res = await api('patch', `/api/sessions/${s._id}/status`).send({ status: 'completed' });
    expect(res.status).toBe(200);
    expect(res.body.session.status).toBe('completed');
    expect(res.body.taskProgress).toEqual(jasmine.objectContaining({ status: 'In Progress', completedMinutes: s.duration, estimatedMinutes: 180 }));
    const list = await api('get', '/api/tasks');
    expect(list.body.tasks[0].completedMinutes).toBe(s.duration);
  });

  it('rejects unknown statuses', async () => {
    const res = await api('patch', `/api/sessions/${sessions[1]._id}/status`).send({ status: 'skipped' });
    expect(res.status).toBe(400);
  });

  it("won't mark a future session as missed, but allows delaying it", async () => {
    const future = sessions[sessions.length - 1];
    const missed = await api('patch', `/api/sessions/${future._id}/status`).send({ status: 'missed' });
    expect(missed.status).toBe(400);
    expect(missed.body.error.code).toBe('NOT_STARTED');
    const delayed = await api('patch', `/api/sessions/${future._id}/status`).send({ status: 'delayed' });
    expect(delayed.body.session.status).toBe('delayed');
    expect((await api('get', '/api/plans/active')).body.plan.stale).toBeTrue();
  });

  it('can undo a status', async () => {
    const res = await api('patch', `/api/sessions/${sessions[0]._id}/status`).send({ status: 'scheduled' });
    expect(res.body.taskProgress.completedMinutes).toBe(0);
  });

  it('suggests finishing the task once all estimated time is studied', async () => {
    let last;
    for (const s of sessions) last = await api('patch', `/api/sessions/${s._id}/status`).send({ status: 'completed' });
    expect(last.body.taskProgress.looksDone).toBeTrue();
  });

  it('plans only the remaining work afterwards', async () => {
    const t2 = (await api('post', '/api/tasks').send({ title: 'Lab', course: 'CS', dueDate: inDays(6), estimatedHours: 2 })).body.task;
    const res = await api('post', '/api/plans/generate');
    const essay = res.body.sessions.filter((s) => s.taskId === task._id);
    expect(essay.every((s) => s.status === 'completed')).toBeTrue(); // history kept, nothing new planned
    expect(res.body.sessions.filter((s) => s.taskId === t2._id).reduce((a, s) => a + s.duration, 0)).toBe(120);
  });
});
