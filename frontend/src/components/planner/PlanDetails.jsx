import { TriangleAlert, CircleAlert, Info } from 'lucide-react';
import { Card, PriorityDot, cx } from '../ui/index.jsx';
import { formatDuration } from '../../utils/format.js';

const ICON = {
  error: <CircleAlert className="mt-0.5 size-4 shrink-0 text-rose-500" />,
  warning: <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-slate-400" />,
};

/** Secondary plan information, hidden behind "Details" to keep the planner calm. */
export default function PlanDetails({ plan, sessions, onRebuild }) {
  const ai = plan.generatedBy === 'gemini';
  return (
    <Card className="mb-4 grid animate-fade-in gap-6 p-5 md:grid-cols-2">
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">About this plan</h3>
          <p className="mt-1.5 text-sm text-slate-700">{ai ? plan.summary : plan.fallbackReason || plan.summary}</p>
          <p className="mt-1 text-xs text-slate-400">
            Version {plan.version} · {ai ? plan.model : 'built-in planner'} · {new Date(plan.updatedAt || plan.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </p>
          {onRebuild && (
            <button onClick={onRebuild} className="mt-2 text-xs font-medium text-brand-600 hover:underline">
              Re-plan the whole week (keeps sessions you moved yourself)
            </button>
          )}
        </div>
        {plan.warnings.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Notes</h3>
            <ul className="mt-1.5 space-y-2">
              {plan.warnings.map((w, i) => (
                <li key={i} className={cx('flex gap-2 text-sm', w.severity === 'info' ? 'text-slate-500' : 'text-slate-700')}>
                  {ICON[w.severity]}
                  {w.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Priority order</h3>
        <ol className="mt-1.5 space-y-2.5">
          {plan.priorities.map((p) => {
            const mine = sessions.filter((s) => s.taskId === p.taskId);
            return (
              <li key={p.taskId} className="flex gap-3 text-sm">
                <span className="w-4 shrink-0 text-right text-slate-400">{p.rank}</span>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-medium text-slate-800">
                    {mine[0] && <PriorityDot priority={mine[0].priority} />}
                    <span className="truncate">{p.title}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {p.reason}
                    {mine.length ? ` · ${formatDuration(mine.reduce((a, s) => a + s.duration, 0))} planned` : ' · not scheduled this week'}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </Card>
  );
}
