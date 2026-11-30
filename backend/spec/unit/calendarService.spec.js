import mongoose from 'mongoose';
import { buildIcs } from '../../src/services/calendarService.js';

const s = (o) => ({ _id: new mongoose.Types.ObjectId(), taskTitle: 'Essay, part 1; draft', course: 'ENG 101', date: '2026-11-10', startTime: '18:00', endTime: '19:30', status: 'scheduled', focus: 'Outline', explanation: '', ...o });

describe('calendarService (FR-15)', () => {
  const plan = { tzOffset: 300 }; // New York

  it('creates one event per planned session, in UTC, with escaped text', () => {
    const ics = buildIcs(plan, [s(), s({ status: 'missed' }), s({ status: 'delayed' })]);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBeTrue();
    expect(ics.match(/BEGIN:VEVENT/g).length).toBe(1);
    expect(ics).toContain('DTSTART:20261110T230000Z');
    expect(ics).toContain('DTEND:20261111T003000Z');
    expect(ics).toContain('SUMMARY:Study: Essay\\, part 1\; draft');
  });

  it('adds an alarm only when reminders are on', () => {
    expect(buildIcs(plan, [s()])).not.toContain('VALARM');
    expect(buildIcs(plan, [s()], { reminderMinutes: 15 })).toContain('TRIGGER:-PT15M');
  });

  it('folds long lines to 75 octets', () => {
    const ics = buildIcs(plan, [s({ focus: 'x'.repeat(300) })]);
    ics.split('\r\n').forEach((line) => expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75));
  });
});
