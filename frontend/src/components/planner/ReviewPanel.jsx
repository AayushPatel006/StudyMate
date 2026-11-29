import { ArrowRight, Plus, Minus, Scissors, TriangleAlert, Sparkles, LoaderCircle } from 'lucide-react';
import { Button, Card, cx } from '../ui/index.jsx';
import { formatDateLabel, formatTime } from '../../utils/format.js';

const slotLabel = (s) => `${formatDateLabel(s.date, { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatTime(s.startTime)}`;

const ICONS = {
  moved: { icon: ArrowRight, cls: 'bg-sky-50 text-sky-600' },
  added: { icon: Plus, cls: 'bg-emerald-50 text-emerald-600' },
  removed: { icon: Minus, cls: 'bg-slate-100 text-slate-500' },
  changed: { icon: Scissors, cls: 'bg-amber-50 text-amber-600' },
};

/**
 * UC-5 / UC-6: shows what a re-plan would change and why (FR-10).
 * Nothing changes until the student accepts.
 */
export default function ReviewPanel({ proposal, working, onAccept, onReject, accepting }) {
  if (working) {
    return (
      <Card className="mb-4 flex items-center gap-3 p-5 text-sm text-slate-600">
        <LoaderCircle className="size-4 animate-spin text-brand-500" /> Working out what needs to change…
      </Card>
    );
  }
  if (!proposal) return null;
  const problems = proposal.warnings.filter((w) => w.severity !== 'info');

  return (
    <Card className="mb-4 animate-fade-in overflow-hidden border-brand-200">
      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            Suggested changes
            {proposal.generatedBy === 'gemini' && <Sparkles className="size-3.5 text-violet-500" aria-label="Planned with Gemini" />}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">{proposal.summary}. Sessions you placed yourself stay where they are.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" onClick={onReject} disabled={accepting}>
            Keep current plan
          </Button>
          <Button onClick={onAccept} loading={accepting}>
            Accept changes
          </Button>
        </div>
      </div>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
        {proposal.changes.map((c, i) => {
          const { icon: Icon, cls } = ICONS[c.type];
          return (
            <li key={i} className="flex items-start gap-3 px-5 py-3">
              <span className={cx('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md', cls)}>
                <Icon className="size-3.5" />
              </span>
              <div className="min-w-0 text-sm">
                <p className="font-medium text-slate-900">
                  {c.taskTitle}
                  <span className="ml-2 font-normal text-slate-500">
                    {c.type === 'moved' || c.type === 'changed' ? (
                      <>
                        {slotLabel(c.from)} → {c.type === 'changed' ? `ends ${formatTime(c.to.endTime)}` : slotLabel(c.to)}
                      </>
                    ) : c.type === 'added' ? (
                      slotLabel(c.to)
                    ) : (
                      <span className="line-through">{slotLabel(c.from)}</span>
                    )}
                  </span>
                </p>
                <p className="text-xs text-slate-500">{c.reason}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {problems.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-100 bg-amber-50/50 px-5 py-3">
          {problems.map((w, i) => (
            <p key={i} className="flex gap-2 text-xs text-amber-900">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              {w.message}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
