import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TriangleAlert, CircleAlert, TrendingUp, Sparkles, Cpu } from 'lucide-react';
import { Card, EmptyState, PageHeader, PageLoader, cx } from '../components/ui/index.jsx';
import { api, errorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatDateLabel, formatDuration, localDateStr } from '../utils/format.js';

const KIND = { initial: 'First plan', update: 'Updated', rebuild: 'Re-planned week' };

function WeekBars({ days }) {
  const max = Math.max(60, ...days.map((d) => Math.max(d.studiedMinutes, d.plannedMinutes)));
  const today = localDateStr();
  return (
    <div className="flex h-36 items-end gap-2 sm:gap-3" role="img" aria-label="Minutes studied vs planned, last 7 days">
      {days.map((d) => (
        <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
          <div className="relative flex h-28 w-full max-w-10 items-end overflow-hidden rounded-md bg-slate-100" title={`${formatDuration(d.studiedMinutes)} studied of ${formatDuration(d.plannedMinutes)} planned`}>
            <div className="absolute inset-x-0 bottom-0 bg-slate-200" style={{ height: `${(d.plannedMinutes / max) * 100}%` }} />
            <div className="relative w-full rounded-md bg-brand-500" style={{ height: `${(d.studiedMinutes / max) * 100}%` }} />
          </div>
          <span className={cx('text-[11px]', d.date === today ? 'font-semibold text-brand-600' : 'text-slate-400')}>{formatDateLabel(d.date, { weekday: 'short' })}</span>
        </div>
      ))}
    </div>
  );
}

export default function ProgressPage() {
  const toast = useToast();
  const [data, setData] = useState(null);

  useEffect(() => {
    api
      .get('/insights')
      .then((r) => setData(r.data))
      .catch((err) => toast.error('Could not load progress', errorMessage(err)));
  }, [toast]);

  if (!data) return <PageLoader />;
  const { week, totals, byCourse, history, atRisk } = data;
  const courseMax = Math.max(1, ...byCourse.map((c) => c.minutes));
  const nothingYet = totals.studiedMinutes === 0 && history.length === 0;

  return (
    <div className="max-w-4xl animate-fade-in space-y-6">
      <PageHeader title="Progress" description="Mark sessions as done in the planner to track your study time." />

      {atRisk.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Needs attention</h2>
          <Card className="divide-y divide-slate-100">
            {atRisk.map((r) => (
              <div key={r.taskId} className="p-4">
                <p className="flex items-start gap-2 text-sm">
                  {r.severity === 'error' ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-rose-500" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />}
                  <span>
                    <span className="font-medium text-slate-900">{r.title}</span> <span className="text-slate-600">— {r.message}</span>
                  </span>
                </p>
                <ul className="mt-2 ml-6 list-disc space-y-1 text-xs text-slate-600 marker:text-slate-300">
                  {r.suggestions.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            ))}
          </Card>
        </section>
      )}

      {nothingYet ? (
        <Card>
          <EmptyState icon={TrendingUp} title="No progress yet" description="Generate a plan and mark sessions as done — your study time will show up here." action={<Link to="/planner" className="text-sm font-medium text-brand-600 hover:underline">Open the planner →</Link>} />
        </Card>
      ) : (
        <>
          <Card className="grid grid-cols-3 divide-x divide-slate-100">
            {[
              { label: 'Studied this week', value: formatDuration(week.studiedMinutes) },
              { label: 'Sessions done', value: `${week.sessionsDone}${week.sessionsMissed ? ` · ${week.sessionsMissed} missed` : ''}` },
              { label: 'Completion rate', value: week.completionRate == null ? '—' : `${week.completionRate}%` },
            ].map((s) => (
              <div key={s.label} className="px-4 py-4 sm:px-6">
                <p className="text-xs text-slate-500">{s.label}</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">{s.value}</p>
              </div>
            ))}
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Last 7 days</h2>
              <Card className="p-5">
                <WeekBars days={week.days} />
                <p className="mt-3 flex gap-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-brand-500" /> Studied</span>
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-slate-200" /> Planned</span>
                </p>
              </Card>
            </section>

            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Time by course</h2>
              <Card className="p-5">
                {byCourse.length === 0 ? (
                  <p className="text-sm text-slate-400">No completed sessions yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {byCourse.slice(0, 6).map((c) => (
                      <li key={c.course}>
                        <div className="flex justify-between text-sm">
                          <span className="truncate text-slate-700">{c.course}</span>
                          <span className="shrink-0 text-slate-500">{formatDuration(c.minutes)}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-brand-400" style={{ width: `${(c.minutes / courseMax) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-4 text-xs text-slate-500">
                  {totals.tasksCompleted} task{totals.tasksCompleted === 1 ? '' : 's'} completed · {formatDuration(totals.studiedMinutes)} studied in total
                </p>
              </Card>
            </section>
          </div>

          {history.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Plan history</h2>
              <Card>
                <ul className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <li key={h.version} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="w-8 shrink-0 text-slate-400">v{h.version}</span>
                      {h.generatedBy === 'gemini' ? <Sparkles className="size-3.5 shrink-0 text-violet-500" /> : <Cpu className="size-3.5 shrink-0 text-slate-400" />}
                      <span className="flex-1 text-slate-700">
                        {KIND[h.kind] || 'Plan'}
                        {h.counts && (h.counts.moved || h.counts.added || h.counts.removed) ? (
                          <span className="text-slate-400"> · {[h.counts.moved && `${h.counts.moved} moved`, h.counts.added && `${h.counts.added} added`, h.counts.removed && `${h.counts.removed} removed`].filter(Boolean).join(', ')}</span>
                        ) : null}
                      </span>
                      {h.status === 'active' && <span className="text-xs font-medium text-emerald-600">Current</span>}
                      <span className="shrink-0 text-xs text-slate-400">{new Date(h.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}
