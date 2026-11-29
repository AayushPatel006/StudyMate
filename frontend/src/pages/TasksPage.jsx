import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ListTodo, Pencil, Trash2, Search, Check, SlidersHorizontal, Split, ChevronRight } from 'lucide-react';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, PageLoader, PriorityDot, Segmented, cx } from '../components/ui/index.jsx';
import TaskFormModal from '../components/tasks/TaskFormModal.jsx';
import BreakdownModal from '../components/tasks/BreakdownModal.jsx';
import { api, errorMessage } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { PRIORITIES, dueInfo, formatDue, formatHours } from '../utils/format.js';

const URGENCY = {
  overdue: 'text-rose-600 font-medium',
  urgent: 'text-rose-600',
  soon: 'text-amber-600',
  later: 'text-slate-500',
};

function TaskRow({ task: t, kids = [], open, onToggleOpen, onToggleDone, onEdit, onDelete, onSplit }) {
  const done = t.status === 'Completed';
  const due = dueInfo(t.dueDate);
  const isGoal = kids.length > 0;
  const doneKids = kids.filter((k) => k.status === 'Completed').length;
  const kidHours = kids.reduce((a, k) => a + k.estimatedHours, 0);
  return (
    <div className="group flex items-center gap-3 px-4 py-3 sm:gap-4">
      <button
        onClick={() => onToggleDone(t)}
        className={cx('flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition', done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 hover:border-emerald-500')}
        aria-label={done ? `Mark ${t.title} as not completed` : `Mark ${t.title} as completed`}
      >
        {done && <Check className="size-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        {isGoal ? (
          <button onClick={onToggleOpen} className="flex max-w-full items-center gap-1 text-left" aria-expanded={open}>
            <span className={cx('truncate text-sm font-medium', done ? 'text-slate-400 line-through' : 'text-slate-900')}>{t.title}</span>
            <ChevronRight className={cx('size-4 shrink-0 text-slate-400 transition', open && 'rotate-90')} />
          </button>
        ) : (
          <p className={cx('truncate text-sm font-medium', done ? 'text-slate-400 line-through' : 'text-slate-900')}>{t.title}</p>
        )}
        <p className="truncate text-xs text-slate-500">
          {isGoal
            ? `${t.course} · ${doneKids} of ${kids.length} steps done · ${formatHours(kidHours)}`
            : `${t.course} · ${t.type} · ${t.completedMinutes > 0 && !done ? `${formatHours(Math.round((t.completedMinutes / 60) * 100) / 100)} of ${formatHours(t.estimatedHours)} studied` : formatHours(t.estimatedHours)}`}
          {t.status === 'In Progress' && !isGoal && <span className="text-sky-600"> · In progress</span>}
        </p>
      </div>
      <div className="hidden w-40 shrink-0 text-right sm:block">
        <p className="text-xs text-slate-600">{formatDue(t.dueDate)}</p>
        {!done && <p className={cx('text-xs', URGENCY[due.level])}>{due.label}</p>}
      </div>
      <span className={cx('shrink-0 text-xs sm:hidden', done ? 'text-slate-400' : URGENCY[due.level])}>{done ? 'Done' : due.label}</span>
      <PriorityDot priority={t.priority} />
      <div className="flex shrink-0 justify-end gap-0.5 sm:w-[104px] sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
        {onSplit && !isGoal && !done && (
          <button onClick={() => onSplit(t)} className="hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 sm:block" aria-label={`Split ${t.title} into steps`} title="Split into steps">
            <Split className="size-4" />
          </button>
        )}
        <button onClick={() => onEdit(t)} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900" aria-label={`Edit ${t.title}`}>
          <Pencil className="size-4" />
        </button>
        <button onClick={() => onDelete(t)} className="hidden rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 sm:block" aria-label={`Delete ${t.title}`}>
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  );
}

export default function TasksPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [view, setView] = useState('active');
  const [q, setQ] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({ course: '', priority: '' });
  const [modal, setModal] = useState({ open: false, task: null });
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [splitting, setSplitting] = useState(null);
  const [expanded, setExpanded] = useState({});

  const load = useCallback(async () => {
    try {
      const res = await api.get('/tasks');
      setData(res.data);
    } catch (err) {
      toast.error('Could not load tasks', errorMessage(err));
      setData((d) => d || { tasks: [], courses: [] });
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  // Subtasks are listed under their goal (FR-3).
  const childrenOf = useMemo(() => {
    const map = {};
    for (const t of data?.tasks || []) if (t.parentTaskId) (map[t.parentTaskId] ||= []).push(t);
    return map;
  }, [data]);

  const tasks = useMemo(() => {
    if (!data) return [];
    const term = q.trim().toLowerCase();
    const ids = new Set(data.tasks.map((t) => t._id));
    return data.tasks.filter((t) => {
      if (t.parentTaskId && ids.has(t.parentTaskId)) return false; // shown under its goal
      if (view === 'active' && t.status === 'Completed') return false;
      if (view === 'completed' && t.status !== 'Completed') return false;
      if (filters.course && t.course !== filters.course) return false;
      if (filters.priority && t.priority !== filters.priority) return false;
      const kids = childrenOf[t._id] || [];
      if (term && ![t, ...kids].some((x) => `${x.title} ${x.course} ${x.description}`.toLowerCase().includes(term))) return false;
      return true;
    });
  }, [data, view, q, filters, childrenOf]);

  async function toggleDone(task) {
    const status = task.status === 'Completed' ? 'Pending' : 'Completed';
    setData((d) => ({ ...d, tasks: d.tasks.map((t) => (t._id === task._id ? { ...t, status } : t)) }));
    try {
      await api.patch(`/tasks/${task._id}`, { status });
      if (status === 'Completed') toast.success('Task completed');
      load();
    } catch (err) {
      toast.error('Could not update task', errorMessage(err));
      load();
    }
  }

  async function doDelete() {
    setDeleting(true);
    try {
      await api.delete(`/tasks/${confirm._id}`);
      toast.success('Task deleted');
      setConfirm(null);
      load();
    } catch (err) {
      toast.error('Could not delete task', errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const activeFilterCount = (filters.course ? 1 : 0) + (filters.priority ? 1 : 0);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="My Tasks"
        actions={
          <Button icon={Plus} onClick={() => setModal({ open: true, task: null })}>
            New task
          </Button>
        }
      />

      {!data ? (
        <PageLoader />
      ) : data.tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={ListTodo}
            title="No tasks yet"
            description="Add assignments, exams and readings with a deadline and an hour estimate."
            action={
              <Button icon={Plus} onClick={() => setModal({ open: true, task: null })}>
                Add your first task
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'completed', label: 'Completed' },
                { value: 'all', label: 'All' },
              ]}
            />
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
            </div>
            <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
              Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
            </Button>
          </div>
          {showFilters && (
            <div className="mb-3 flex animate-fade-in flex-wrap gap-2">
              <select className="input w-auto" value={filters.course} onChange={(e) => setFilters((f) => ({ ...f, course: e.target.value }))} aria-label="Filter by course">
                <option value="">All courses</option>
                {data.courses.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select className="input w-auto" value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))} aria-label="Filter by priority">
                <option value="">All priorities</option>
                {PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              {activeFilterCount > 0 && (
                <Button variant="ghost" onClick={() => setFilters({ course: '', priority: '' })}>
                  Clear
                </Button>
              )}
            </div>
          )}

          <Card>
            {tasks.length === 0 ? (
              <EmptyState icon={Search} title={view === 'completed' ? 'No completed tasks yet' : 'No matching tasks'} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {tasks.map((t) => {
                  const kids = childrenOf[t._id] || [];
                  const open = expanded[t._id] ?? Boolean(q.trim());
                  return (
                    <li key={t._id}>
                      <TaskRow
                        task={t}
                        kids={kids}
                        open={open}
                        onToggleOpen={() => setExpanded((e) => ({ ...e, [t._id]: !open }))}
                        onToggleDone={toggleDone}
                        onEdit={(task) => setModal({ open: true, task })}
                        onDelete={setConfirm}
                        onSplit={setSplitting}
                      />
                      {kids.length > 0 && open && (
                        <ul className="border-t border-slate-100 bg-slate-50/50">
                          {kids.map((k) => (
                            <li key={k._id} className="pl-8">
                              <TaskRow task={k} onToggleDone={toggleDone} onEdit={(task) => setModal({ open: true, task })} onDelete={setConfirm} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}

      <TaskFormModal
        open={modal.open}
        task={modal.task}
        courses={data?.courses}
        onClose={() => setModal({ open: false, task: null })}
        onSaved={load}
        onDelete={(t) => {
          setModal({ open: false, task: null });
          setConfirm(t);
        }}
        onSplit={
          modal.task && !modal.task.parentTaskId && !childrenOf[modal.task._id]?.length && modal.task.status !== 'Completed'
            ? (t) => {
                setModal({ open: false, task: null });
                setSplitting(t);
              }
            : undefined
        }
      />
      {splitting && <BreakdownModal task={splitting} onClose={() => setSplitting(null)} onSaved={() => { setExpanded((e) => ({ ...e, [splitting._id]: true })); load(); }} />}
      <ConfirmDialog
        open={Boolean(confirm)}
        title="Delete this task?"
        description={
          confirm
            ? `"${confirm.title}"${childrenOf[confirm._id]?.length ? `, its ${childrenOf[confirm._id].length} steps` : ''} and its planned study sessions will be removed. This can't be undone.`
            : ''
        }
        onCancel={() => setConfirm(null)}
        onConfirm={doDelete}
        loading={deleting}
      />
    </div>
  );
}
