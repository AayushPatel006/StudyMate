import { useEffect, useState } from 'react';
import { Trash2, TriangleAlert, Check, X, Clock, RotateCcw } from 'lucide-react';
import { Button, Modal, PriorityDot } from '../ui/index.jsx';
import { api, errorMessage, errorCode } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { addDaysStr, formatDateLabel, formatDuration, formatTime, localDateStr, toMinutes } from '../../utils/format.js';

export const STATUS_LABEL = { completed: 'Done', missed: 'Missed', delayed: 'Delayed' };

export default function SessionModal({ session, onClose, onChanged, onStatusChanged }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [deadlineWarning, setDeadlineWarning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (session) {
      setForm({ date: session.date, startTime: session.startTime, endTime: session.endTime });
      setError('');
      setDeadlineWarning(false);
      setConfirmDelete(false);
    }
  }, [session]);

  if (!session || !form) return null;

  const today = localDateStr();
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const started = session.date < today || (session.date === today && toMinutes(session.startTime) <= nowMin);
  const dateOptions = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i));
  if (!dateOptions.includes(session.date)) dateOptions.unshift(session.date);

  const duration = toMinutes(form.endTime || '00:00') - toMinutes(form.startTime || '00:00');
  const changed = form.date !== session.date || form.startTime !== session.startTime || form.endTime !== session.endTime;
  const status = session.status || 'scheduled';

  async function setStatus(next) {
    setStatusBusy(next);
    try {
      const res = await api.patch(`/sessions/${session._id}/status`, { status: next });
      if (next === 'completed') toast.success('Nice work — session done');
      else if (next === 'scheduled') toast.info('Status cleared');
      else toast.info(next === 'missed' ? 'Marked as missed' : 'Marked as delayed', 'Update your plan to find a new time for it.');
      onChanged();
      onStatusChanged?.(next, res.data);
      onClose();
    } catch (err) {
      toast.error('Could not update session', errorMessage(err));
    } finally {
      setStatusBusy(null);
    }
  }

  async function save(force = false) {
    if (duration <= 0) return setError('End time must be after start time.');
    setSaving(true);
    setError('');
    setDeadlineWarning(false);
    try {
      await api.patch(`/sessions/${session._id}`, { ...form, force });
      toast.success('Session updated');
      onChanged();
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not update session'));
      // UC-5 3a: after-deadline is a warning the student can override.
      setDeadlineWarning(errorCode(err) === 'DEADLINE_WARNING');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      await api.delete(`/sessions/${session._id}`);
      toast.success('Session removed');
      onChanged();
      onClose();
    } catch (err) {
      toast.error('Could not delete session', errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={session.taskTitle}
      description={`${formatDateLabel(session.date, { weekday: 'long', month: 'short', day: 'numeric' })} · ${formatTime(session.startTime)}–${formatTime(session.endTime)}`}
      footer={
        confirmDelete ? (
          <div className="flex w-full items-center justify-between gap-3">
            <p className="text-sm text-slate-600">Remove this session?</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
              <Button variant="danger" onClick={remove} loading={deleting}>
                Delete
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" icon={Trash2} className="text-slate-500 hover:text-rose-600" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
              <Button onClick={() => save(false)} loading={saving} disabled={!changed}>
                Save time
              </Button>
            </div>
          </div>
        )
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <PriorityDot priority={session.priority} withLabel />
          <span className="text-slate-300">·</span>
          <span>{session.course}</span>
          {session.isManuallyEdited && (
            <>
              <span className="text-slate-300">·</span>
              <span>Edited by you</span>
            </>
          )}
        </div>

        {(session.focus || session.explanation) && (
          <div className="text-sm">
            {session.focus && <p className="font-medium text-slate-800">{session.focus}</p>}
            {session.explanation && <p className="mt-0.5 text-slate-500">{session.explanation}</p>}
          </div>
        )}

        {/* FR-8: progress */}
        <div>
          <p className="label">How did it go?</p>
          {status !== 'scheduled' ? (
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
              <span className="font-medium text-slate-800">Marked as {STATUS_LABEL[status].toLowerCase()}</span>
              <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setStatus('scheduled')} loading={statusBusy === 'scheduled'}>
                Undo
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <Button variant="secondary" icon={Check} onClick={() => setStatus('completed')} loading={statusBusy === 'completed'} className="hover:border-emerald-300 hover:text-emerald-700">
                Done
              </Button>
              <Button variant="secondary" icon={X} onClick={() => setStatus('missed')} loading={statusBusy === 'missed'} disabled={!started} title={started ? undefined : "This session hasn't started yet"}>
                Missed
              </Button>
              <Button variant="secondary" icon={Clock} onClick={() => setStatus('delayed')} loading={statusBusy === 'delayed'}>
                Delay
              </Button>
            </div>
          )}
        </div>

        {status === 'scheduled' && (
          <div>
            <p className="label">Move it</p>
            <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
              <select className="input" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} aria-label="Day">
                {dateOptions.map((d) => (
                  <option key={d} value={d}>
                    {formatDateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' })}
                    {d === today ? ' (today)' : ''}
                  </option>
                ))}
              </select>
              <input type="time" step="300" className="input" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} aria-label="Start time" />
              <input type="time" step="300" className="input" value={form.endTime} onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))} aria-label="End time" />
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{duration > 0 ? formatDuration(duration) : '—'} · checked against your hours, daily limit, deadline and other sessions</p>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-700" role="alert">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="flex-1">{error}</span>
            {deadlineWarning && (
              <button onClick={() => save(true)} className="shrink-0 font-medium underline hover:no-underline">
                Keep anyway
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

