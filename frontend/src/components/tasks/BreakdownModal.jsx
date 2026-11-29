import { useEffect, useState } from 'react';
import { Plus, X, Sparkles, LoaderCircle } from 'lucide-react';
import { Button, Modal } from '../ui/index.jsx';
import { api, errorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { formatHours, toDateTimeLocal } from '../../utils/format.js';

/**
 * FR-3: split a large task (goal) into smaller steps.
 * Suggestions come from Gemini, or from a template when AI is off. The student edits them before saving.
 */
export default function BreakdownModal({ task, onClose, onSaved }) {
  const toast = useToast();
  const [steps, setSteps] = useState(null);
  const [source, setSource] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!task) return;
    setSteps(null);
    setError('');
    api
      .post(`/tasks/${task._id}/breakdown`)
      .then((r) => {
        setSource(r.data.source);
        setSteps(r.data.subtasks.map((s) => ({ ...s, dueDate: toDateTimeLocal(s.dueDate) })));
      })
      .catch((err) => {
        setError(errorMessage(err, 'Could not suggest steps'));
        setSteps([]);
      });
  }, [task]);

  if (!task) return null;

  const update = (i, patch) => setSteps((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const total = (steps || []).reduce((a, s) => a + (Number(s.estimatedHours) || 0), 0);

  async function save() {
    setSaving(true);
    setError('');
    try {
      const payload = steps.map((s) => ({ title: s.title, estimatedHours: Number(s.estimatedHours), dueDate: new Date(s.dueDate).toISOString() }));
      await api.post(`/tasks/${task._id}/subtasks`, { subtasks: payload });
      toast.success('Task split into steps', 'Update your plan to schedule them.');
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not save steps'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Split “${task.title}” into steps`}
      description="Smaller steps are easier to schedule and to start. Edit anything before saving."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!steps || steps.length < 2 || steps.some((s) => !s.title.trim())}>
            Save {steps?.length || ''} steps
          </Button>
        </>
      }
    >
      {!steps ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
          <LoaderCircle className="size-4 animate-spin" /> Suggesting steps…
        </div>
      ) : (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            {source === 'gemini' ? <Sparkles className="size-3.5 text-violet-500" /> : null}
            {source === 'gemini' ? 'Suggested by Gemini' : 'Suggested from a template (AI unavailable)'} · {formatHours(total)} of {formatHours(task.estimatedHours)}
          </p>
          <div className="hidden grid-cols-[1fr_90px_190px_32px] gap-2 text-xs font-medium text-slate-500 sm:grid">
            <span>Step</span>
            <span>Hours</span>
            <span>Due</span>
          </div>
          {steps.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_32px] gap-2 sm:grid-cols-[1fr_90px_190px_32px]">
              <input className="input" value={s.title} onChange={(e) => update(i, { title: e.target.value })} placeholder={`Step ${i + 1}`} maxLength={120} aria-label={`Step ${i + 1} title`} />
              <button onClick={() => setSteps((l) => l.filter((_, j) => j !== i))} className="flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 sm:order-last" aria-label={`Remove step ${i + 1}`}>
                <X className="size-4" />
              </button>
              <input className="input" type="number" min="0.25" step="0.25" value={s.estimatedHours} onChange={(e) => update(i, { estimatedHours: e.target.value })} aria-label={`Step ${i + 1} hours`} />
              <input className="input" type="datetime-local" value={s.dueDate} onChange={(e) => update(i, { dueDate: e.target.value })} aria-label={`Step ${i + 1} due`} />
            </div>
          ))}
          {steps.length < 6 && (
            <Button
              variant="ghost"
              size="sm"
              icon={Plus}
              onClick={() => setSteps((l) => [...l, { title: '', estimatedHours: 1, dueDate: toDateTimeLocal(task.dueDate) }])}
            >
              Add step
            </Button>
          )}
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
