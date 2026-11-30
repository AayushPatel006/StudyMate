import { connectTestDb, closeTestDb, newStudent, inDays, OPEN_AVAILABILITY } from '../helpers/integrationApp.js';

describe('Calendar export and reminders (FR-15)', () => {
  let api;
  beforeAll(async () => {
    await connectTestDb();
    ({ api } = await newStudent());
  });
  afterAll(closeTestDb);

  it('needs a plan before exporting', async () => {
    expect((await api('get', '/api/plans/active/calendar.ics')).status).toBe(404);
  });

  it('exports the active plan as .ics', async () => {
    await api('put', '/api/availability').send(OPEN_AVAILABILITY);
    await api('post', '/api/tasks').send({ title: 'Essay', course: 'ENG', dueDate: inDays(4), estimatedHours: 2 });
    const { sessions } = (await api('post', '/api/plans/generate')).body;
    const res = await api('get', '/api/plans/active/calendar.ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.headers['content-disposition']).toContain('.ics');
    expect(res.text.match(/BEGIN:VEVENT/g).length).toBe(sessions.length);
  });

  it('saves reminder preferences and adds alarms to the export', async () => {
    const bad = await api('patch', '/api/auth/me').send({ preferences: { reminderMinutes: 7 } });
    expect(bad.status).toBe(400);
    const ok = await api('patch', '/api/auth/me').send({ preferences: { remindersEnabled: true, reminderMinutes: 30 } });
    expect(ok.body.user.preferences).toEqual({ remindersEnabled: true, reminderMinutes: 30 });
    const ics = (await api('get', '/api/plans/active/calendar.ics')).text;
    expect(ics).toContain('TRIGGER:-PT30M');
  });

  it('still updates the name on its own', async () => {
    const res = await api('patch', '/api/auth/me').send({ name: 'Renamed' });
    expect(res.body.user.name).toBe('Renamed');
    expect(res.body.user.preferences.remindersEnabled).toBeTrue();
  });
});
