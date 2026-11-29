import { connectTestDb, closeTestDb, newStudent, inDays, OPEN_AVAILABILITY } from '../helpers/integrationApp.js';
import { localDateStr } from '../helpers/localDate.js';

describe('Replanning with review (FR-9, FR-10, FR-12, UC-5, UC-6)', () => {
  let api;
  let plan;
  let sessions;
  let soon;

  const active = async () => (await api('get', '/api/plans/active')).body;

  beforeAll(async () => {
    await connectTestDb();
    ({ api } = await newStudent());
    await api('put', '/api/availability').send(OPEN_AVAILABILITY);
    soon = (await api('post', '/api/tasks').send({ title: 'Quiz prep', course: 'MATH', dueDate: inDays(2), estimatedHours: 2, priority: 'High' })).body.task;
    await api('post', '/api/tasks').send({ title: 'Essay', course: 'ENG', dueDate: inDays(6), estimatedHours: 3 });
    ({ plan, sessions } = (await api('post', '/api/plans/generate')).body);
  });
  afterAll(closeTestDb);

  it('says the plan is up to date when nothing changed', async () => {
    const res = await api('post', '/api/plans/replan');
    expect(res.status).toBe(200);
    expect(res.body.upToDate).toBeTrue();
  });

  it('requires a plan before replanning', async () => {
    const other = await newStudent();
    const res = await other.api('post', '/api/plans/replan');
    expect(res.body.error.code).toBe('NO_PLAN');
  });

  it('proposes a move for a delayed session, with a reason, without applying it', async () => {
    const target = sessions.find((s) => s.taskId === soon._id);
    await api('patch', `/api/sessions/${target._id}/status`).send({ status: 'delayed' });
    const res = await api('post', '/api/plans/replan');
    expect(res.status).toBe(201);
    const { proposal } = res.body;
    expect(proposal.status).toBe('proposed');
    const moved = proposal.changes.find((c) => c.type === 'moved');
    expect(moved.reason).toContain('Delayed');
    expect(moved.from).toEqual(jasmine.objectContaining({ date: target.date, startTime: target.startTime }));
    // nothing applied yet
    expect((await active()).plan._id).toBe(plan._id);
    expect((await api('get', '/api/plans/proposal')).body.proposal._id).toBe(proposal._id);
  });

  it('accepting makes the proposal the new plan version and keeps history', async () => {
    const res = await api('post', '/api/plans/proposal/accept');
    expect(res.status).toBe(200);
    expect(res.body.plan.version).toBe(2);
    expect(res.body.plan.stale).toBeFalse();
    const delayed = res.body.sessions.find((s) => s.status === 'delayed');
    expect(delayed.carriedOver).toBeTrue();
    const plans = (await api('get', '/api/plans')).body.plans;
    expect(plans.map((p) => p.status)).toEqual(['active', 'archived']);
    // the delayed work is not rescheduled a second time
    expect((await api('post', '/api/plans/replan')).body.upToDate).toBeTrue();
    ({ plan, sessions } = res.body);
  });

  it('rejecting keeps the current plan (UC-5 2a)', async () => {
    await api('post', '/api/tasks').send({ title: 'Lab', course: 'CS', dueDate: inDays(5), estimatedHours: 1 });
    const proposed = await api('post', '/api/plans/replan');
    expect(proposed.body.proposal.changes.some((c) => c.type === 'added' && c.reason === 'New task added to your plan')).toBeTrue();
    await api('post', '/api/plans/proposal/reject');
    expect((await api('get', '/api/plans/proposal')).body.proposal).toBeNull();
    expect((await active()).plan._id).toBe(plan._id);
  });

  it('expires a proposal when the plan changes before it is accepted', async () => {
    await api('post', '/api/plans/replan');
    const s = (await active()).sessions.find((x) => x.status === 'scheduled');
    await api('delete', `/api/sessions/${s._id}`);
    const res = await api('post', '/api/plans/proposal/accept');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PROPOSAL_EXPIRED');
  });

  it('keeps hand-edited sessions where the student put them (FR-12)', async () => {
    const s = (await active()).sessions.find((x) => x.status === 'scheduled' && x.date > localDateStr(new Date()));
    const edit = await api('patch', `/api/sessions/${s._id}`).send({ date: s.date, startTime: '06:00', endTime: '06:30' });
    expect(edit.status).toBe(200);
    const res = await api('post', '/api/plans/replan').send({ mode: 'rebuild' });
    const touched = res.body.proposal.changes.some((c) => c.from?.date === s.date && c.from?.startTime === '06:00');
    expect(touched).toBeFalse();
    const applied = (await api('post', '/api/plans/proposal/accept')).body;
    expect(applied.sessions.find((x) => x._id === s._id)).toEqual(jasmine.objectContaining({ startTime: '06:00', isManuallyEdited: true }));
  });

  it('warns before moving a session past the deadline, and allows it when confirmed (UC-5 3a)', async () => {
    const s = (await active()).sessions.find((x) => x.taskId === soon._id && x.status === 'scheduled');
    const late = { date: localDateStr(new Date(inDays(4))), startTime: '20:00', endTime: '20:30' };
    const warn = await api('patch', `/api/sessions/${s._id}`).send(late);
    expect(warn.status).toBe(422);
    expect(warn.body.error.code).toBe('DEADLINE_WARNING');
    const ok = await api('patch', `/api/sessions/${s._id}`).send({ ...late, force: true });
    expect(ok.status).toBe(200);
  });

  it('still blocks hard conflicts even with force', async () => {
    const s = (await active()).sessions.find((x) => x.status === 'scheduled');
    const res = await api('patch', `/api/sessions/${s._id}`).send({ date: s.date, startTime: '23:15', endTime: '23:45', force: true });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('SCHEDULE_CONFLICT');
  });
});
