import { connectTestDb, closeTestDb, newStudent, inDays, OPEN_AVAILABILITY } from '../helpers/integrationApp.js';

describe('Goals and subtasks API (FR-3)', () => {
  let api;
  let goal;
  let steps;

  beforeAll(async () => {
    await connectTestDb();
    ({ api } = await newStudent());
    await api('put', '/api/availability').send(OPEN_AVAILABILITY);
    goal = (await api('post', '/api/tasks').send({ title: 'Capstone report', course: 'CS 499', type: 'Project', dueDate: inDays(6), estimatedHours: 8, priority: 'High' })).body.task;
  });
  afterAll(closeTestDb);

  it('suggests steps without saving anything (template in fallback mode)', async () => {
    const res = await api('post', `/api/tasks/${goal._id}/breakdown`);
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('template');
    expect(res.body.subtasks.length).toBe(4);
    expect(res.body.subtasks.reduce((a, s) => a + s.estimatedHours, 0)).toBe(8);
    expect((await api('get', '/api/tasks')).body.tasks.length).toBe(1);
    steps = res.body.subtasks;
  });

  it('rejects a step due after the goal deadline', async () => {
    const bad = steps.map((s, i) => (i === 0 ? { ...s, dueDate: inDays(9) } : s));
    const res = await api('post', `/api/tasks/${goal._id}/subtasks`).send({ subtasks: bad });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Step 1');
  });

  it('saves subtasks that inherit course and priority', async () => {
    const res = await api('post', `/api/tasks/${goal._id}/subtasks`).send({ subtasks: steps });
    expect(res.status).toBe(201);
    expect(res.body.subtasks.length).toBe(4);
    res.body.subtasks.forEach((s) => expect(s).toEqual(jasmine.objectContaining({ course: 'CS 499', priority: 'High', parentTaskId: goal._id })));
    expect(res.body.goal.status).toBe('In Progress');
    steps = res.body.subtasks;
  });

  it("doesn't allow splitting a subtask", async () => {
    const res = await api('post', `/api/tasks/${steps[0]._id}/breakdown`);
    expect(res.status).toBe(400);
  });

  it('plans the subtasks, not the goal', async () => {
    const res = await api('post', '/api/plans/generate');
    const ids = new Set(res.body.sessions.map((s) => s.taskId));
    expect(ids.has(goal._id)).toBeFalse();
    expect(steps.some((s) => ids.has(s._id))).toBeTrue();
  });

  it('completes the goal when its last subtask is completed, and reopens it', async () => {
    for (const s of steps) await api('patch', `/api/tasks/${s._id}`).send({ status: 'Completed' });
    let g = (await api('get', `/api/tasks/${goal._id}`)).body.task;
    expect(g.status).toBe('Completed');
    await api('patch', `/api/tasks/${steps[0]._id}`).send({ status: 'Pending' });
    g = (await api('get', `/api/tasks/${goal._id}`)).body.task;
    expect(g.status).toBe('In Progress');
  });

  it('counts subtasks, not goals, on the dashboard', async () => {
    const res = await api('get', '/api/dashboard');
    expect(res.body.stats.totalTasks).toBe(4);
    expect(res.body.stats.activeTasks).toBe(1);
  });

  it('deletes subtasks with their goal', async () => {
    const res = await api('delete', `/api/tasks/${goal._id}`);
    expect(res.body.deletedSubtasks).toBe(4);
    expect((await api('get', '/api/tasks')).body.tasks).toEqual([]);
  });
});
