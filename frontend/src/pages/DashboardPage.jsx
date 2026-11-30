import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { WandSparkles, ArrowRight, Plus, Coffee, Check, ListTodo, TriangleAlert } from 'lucide-react';
import { Button, Card, EmptyState, PageLoader, PriorityDot, cx } from '../components/ui/index.jsx';
import TaskFormModal from '../components/tasks/TaskFormModal.jsx';
import { api, errorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { dueInfo, formatDuration, formatHours, formatTime, greeting, toMinutes } from '../utils/format.js';

function Onboarding({ stats, availabilityConfigured, onAddTask }) {
  const steps = [
    { done: stats.totalTasks > 0, title: 'Add your tasks', action: <Button size="sm" variant="secondary" icon={Plus} onClick={onAddTask}>Add task</Button> },
    { done: availabilityConfigured, title: 'Set when you can study', action: <Link to="/availability"><Button size="sm" variant="secondary">Set hours</Button></Link> },
    { done: false, title: 'Generate your study plan', action: <Link to="/planner"><Button size="sm" variant="secondary">Open planner</Button></Link> },
  ];
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-slate-900">Get started</h2>
      <ol className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3">
            <span className={cx('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold', s.done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600')}>
              {s.done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cx('flex-1 text-sm', s.done ? 'text-slate-400 line-through' : 'text-slate-800')}>{s.title}</span>
            {!s.done && s.action}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default function DashboardPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [addOpen, setAddOpen] = useState(false);

  const load = () =>
    api
      .get('/dashboard')
      .then((r) => setData(r.data))
      .catch((err) => toast.error('Could not load dashboard', errorMessage(err)));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleDone(session) {
    const status = session.status === 'completed' ? 'scheduled' : 'completed';
    try {
      const res = await api.patch(`/sessions/${session._id}/status`, { status });
      if (status === 'completed') toast.success('Session done', res.data.taskProgress?.looksDone ? `You've put in all the estimated time for "${session.taskTitle}". Mark the task complete in My Tasks if it's finished.` : undefined);
      load();
    } catch (err) {
      toast.error('Could not update session', errorMessage(err));
    }
  }

  if (!data) return <PageLoader />;
  const { stats, upcomingTasks, todaySessions, plan, user } = data;
  const firstName = user?.name?.split(' ')[0] || 'there';
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const todayMinutes = todaySessions.reduce((a, s) => a + s.duration, 0);
  const isNew = stats.totalTasks === 0 || !data.availabilityConfigured || !plan;
  const canPlan = stats.activeTasks > 0 && data.availabilityConfigured;

  const summary =
    stats.activeTasks === 0
      ? 'Nothing on your plate yet.'
      : todaySessions.length
        ? `${todaySessions.length} study session${todaySessions.length === 1 ? '' : 's'} today · ${formatDuration(todayMinutes)}`
        : `${stats.dueThisWeek} task${stats.dueThisWeek === 1 ? '' : 's'} due this week`;

  return (
    <div className="animate-fade-in space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-slate-500">{summary}</p>
        </div>
        {plan ? (
          <Button onClick={() => navigate('/planner')} icon={ArrowRight}>
            Open my plan
          </Button>
        ) : (
          <Button variant="brand" icon={WandSparkles} onClick={() => navigate('/planner?generate=1')} disabled={!canPlan}>
            Generate study plan
          </Button>
        )}
      </div>

      <Card className="grid grid-cols-3 divide-x divide-slate-100">
        {[
          { label: 'Active tasks', value: stats.activeTasks },
          { label: 'Due this week', value: stats.dueThisWeek },
          { label: 'Hours of work', value: formatHours(stats.totalEstimatedHours) },
        ].map((s) => (
          <div key={s.label} className="px-4 py-4 sm:px-6">
            <p className="text-xs text-slate-500">{s.label}</p>
            <p className="mt-1 text-xl font-semibold text-slate-900 sm:text-2xl">{s.value}</p>
          </div>
        ))}
      </Card>

      {data.atRisk?.length > 0 && (
        <Link to="/progress" className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100/60">
          <TriangleAlert className="size-4 shrink-0 text-amber-500" />
          <span className="flex-1">
            {data.atRisk.length === 1 ? (
              <>
                <span className="font-medium">{data.atRisk[0].title}</span> may not fit before its deadline.
              </>
            ) : (
              `${data.atRisk.length} tasks may not fit before their deadlines.`
            )}
          </span>
          <span className="shrink-0 font-medium">See options →</span>
        </Link>
      )}

      {isNew && <Onboarding stats={stats} availabilityConfigured={data.availabilityConfigured} onAddTask={() => setAddOpen(true)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Today</h2>
            {plan && (
              <Link to="/planner" className="text-sm text-slate-500 hover:text-slate-900">
                Full week →
              </Link>
            )}
          </div>
          <Card>
            {!plan ? (
              <EmptyState icon={WandSparkles} title="No study plan yet" description="Your sessions for today will appear here." className="py-10" />
            ) : todaySessions.length === 0 ? (
              <EmptyState icon={Coffee} title="Nothing scheduled today" className="py-10" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {todaySessions.map((s) => {
                  const done = s.status === 'completed';
                  const off = s.status === 'missed' || s.status === 'delayed';
                  const past = toMinutes(s.endTime) <= nowMin;
                  return (
                    <li key={s._id} className={cx('flex items-center gap-3 px-4 py-3', (off || (past && !done)) && 'opacity-60')}>
                      <button
                        onClick={() => toggleDone(s)}
                        disabled={off}
                        className={cx('flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition', done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 hover:border-emerald-500')}
                        aria-label={done ? `Undo done for ${s.taskTitle}` : `Mark ${s.taskTitle} session as done`}
                      >
                        {done && <Check className="size-3" strokeWidth={3} />}
                      </button>
                      <span className="w-16 shrink-0 text-sm font-medium text-slate-700">{formatTime(s.startTime)}</span>
                      <div className="min-w-0 flex-1">
                        <p className={cx('truncate text-sm font-medium', done || off ? 'text-slate-400 line-through' : 'text-slate-900')}>{s.taskTitle}</p>
                        <p className="truncate text-xs text-slate-500">
                          {formatDuration(s.duration)}
                          {s.focus ? ` · ${s.focus}` : ''}
                        </p>
                      </div>
                      <PriorityDot priority={s.priority} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Coming up</h2>
            <Link to="/tasks" className="text-sm text-slate-500 hover:text-slate-900">
              All tasks →
            </Link>
          </div>
          <Card>
            {upcomingTasks.length === 0 ? (
              <EmptyState icon={ListTodo} title="No upcoming deadlines" className="py-10" action={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setAddOpen(true)}>Add task</Button>} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {upcomingTasks.map((t) => {
                  const due = dueInfo(t.dueDate);
                  return (
                    <li key={t._id} className="flex items-center gap-3 px-4 py-3">
                      <PriorityDot priority={t.priority} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{t.title}</p>
                        <p className="truncate text-xs text-slate-500">{t.course}</p>
                      </div>
                      <span className={cx('shrink-0 text-xs', due.level === 'overdue' || due.level === 'urgent' ? 'font-medium text-rose-600' : 'text-slate-500')}>{due.label}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </section>
      </div>

      <TaskFormModal open={addOpen} onClose={() => setAddOpen(false)} onSaved={load} />
    </div>
  );
}
