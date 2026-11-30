import { toInstant, toMinutes } from '../utils/time.js';

/**
 * FR-15: export the active plan as an iCalendar (.ics) file. Google Calendar,
 * Apple Calendar and Outlook can all import it — no paid API or OAuth needed.
 */

const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escape = (s = '') => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545: lines longer than 75 octets are folded with CRLF + space. */
function fold(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts = [];
  let current = '';
  for (const ch of line) {
    if (Buffer.byteLength(current + ch, 'utf8') > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = ch;
    } else current += ch;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/**
 * @param {object} plan       the active StudyPlan (uses tzOffset)
 * @param {object[]} sessions sessions of that plan
 * @param {object} [opts]     { reminderMinutes: number|null, now: Date }
 */
export function buildIcs(plan, sessions, { reminderMinutes = null, now = new Date() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StudyMate//Study Planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:StudyMate study plan'];
  for (const s of sessions) {
    if (s.status === 'missed' || s.status === 'delayed') continue;
    const start = toInstant(s.date, toMinutes(s.startTime), plan.tzOffset || 0);
    const end = toInstant(s.date, toMinutes(s.endTime), plan.tzOffset || 0);
    const description = [s.focus, s.explanation, s.course && `Course: ${s.course}`].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s._id}@studymate.local`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escape(`Study: ${s.taskTitle}`)}`,
      `DESCRIPTION:${escape(description)}`,
      `CATEGORIES:${escape(s.course || 'Study')}`,
      `STATUS:${s.status === 'completed' ? 'CONFIRMED' : 'TENTATIVE'}`
    );
    if (reminderMinutes && s.status !== 'completed') {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(`Study: ${s.taskTitle}`)}`, `TRIGGER:-PT${reminderMinutes}M`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
