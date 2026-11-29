import { ChevronRight } from 'lucide-react';
import { PriorityDot, cx } from '../ui/index.jsx';
import { STATUS_LABEL } from './SessionModal.jsx';
import { PRIORITY_STYLES, addDaysStr, formatDateLabel, formatDuration, formatTime, localDateStr } from '../../utils/format.js';

export default function SessionList({ windowStart, sessions, onSelect }) {
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(windowStart, i));
  const today = localDateStr();
  return (
    <div className="divide-y divide-slate-100">
      {days.map((d) => {
        const items = sessions.filter((s) => s.date === d);
        const total = items.filter((s) => s.status !== 'missed' && s.status !== 'delayed').reduce((a, s) => a + s.duration, 0);
        return (
          <section key={d} className="px-4 py-3 sm:px-5">
            <div className="mb-2.5 flex items-baseline justify-between">
              <h3 className={cx('text-sm font-semibold', d === today ? 'text-brand-700' : 'text-slate-800')}>
                {formatDateLabel(d, { weekday: 'long', month: 'short', day: 'numeric' })}
                {d === today && <span className="ml-2 text-xs font-medium text-brand-600">Today</span>}
              </h3>
              <span className="text-xs text-slate-400">{items.length ? formatDuration(total) : ''}</span>
            </div>
            {items.length === 0 ? (
              <p className="text-sm text-slate-400">Free</p>
            ) : (
              <ul className="-mx-2">
                {items.map((s) => (
                  <li key={s._id}>
                    <button onClick={() => onSelect(s)} className="group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-slate-50">
                      <span className="w-[76px] shrink-0 text-sm text-slate-600">{formatTime(s.startTime)}</span>
                      <PriorityDot priority={s.priority} />
                      <div className="min-w-0 flex-1">
                        <p className={cx('truncate text-sm font-medium', s.status === 'missed' || s.status === 'delayed' ? 'text-slate-400 line-through' : 'text-slate-900')}>{s.taskTitle}</p>
                        <p className="truncate text-xs text-slate-500">
                          {formatDuration(s.duration)}
                          {s.focus ? ` · ${s.focus}` : ''}
                        </p>
                      </div>
                      {s.status && s.status !== 'scheduled' && (
                        <span className={cx('shrink-0 text-xs font-medium', s.status === 'completed' ? 'text-emerald-600' : 'text-slate-400')}>{STATUS_LABEL[s.status]}</span>
                      )}
                      <ChevronRight className="size-4 shrink-0 text-slate-300 group-hover:text-slate-500" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
