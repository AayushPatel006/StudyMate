import { useEffect, useRef } from 'react';
import { api } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatTime, localDateStr, toMinutes } from '../utils/format.js';

/**
 * FR-15: remind the student shortly before a study session starts.
 * Uses the browser's Notification API when allowed, otherwise an in-app toast.
 * Works while StudyMate is open in a tab (no paid push service needed).
 */
export function useReminders(user) {
  const toast = useToast();
  const sessionsRef = useRef([]);
  const firedRef = useRef(new Set());
  const enabled = Boolean(user?.preferences?.remindersEnabled);
  const minutesBefore = user?.preferences?.reminderMinutes || 10;

  useEffect(() => {
    if (!enabled) return undefined;
    let stopped = false;

    const refresh = () =>
      api
        .get('/plans/active')
        .then((r) => {
          if (!stopped) sessionsRef.current = r.data.sessions || [];
        })
        .catch(() => {});

    const check = () => {
      const now = new Date();
      const today = localDateStr(now);
      const nowMin = now.getHours() * 60 + now.getMinutes();
      for (const s of sessionsRef.current) {
        if (s.status !== 'scheduled' || s.date !== today || firedRef.current.has(s._id)) continue;
        const startsIn = toMinutes(s.startTime) - nowMin;
        if (startsIn >= 0 && startsIn <= minutesBefore) {
          firedRef.current.add(s._id);
          const title = `Study session at ${formatTime(s.startTime)}`;
          const body = `${s.taskTitle}${s.focus ? ` — ${s.focus}` : ''}`;
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(title, { body, tag: s._id });
            } catch {
              toast.info(title, body);
            }
          } else {
            toast.info(title, body);
          }
        }
      }
    };

    refresh().then(check);
    const poll = setInterval(refresh, 5 * 60 * 1000);
    const tick = setInterval(check, 30 * 1000);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [enabled, minutesBefore, toast]);
}
