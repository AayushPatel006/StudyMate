import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Disclosure, Field, PageHeader, PageLoader, cx } from '../components/ui/index.jsx';
import { api, errorMessage, fieldErrors } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { WEEKDAYS_SHORT, WEEKDAYS, toMinutes, formatHours } from '../utils/format.js';

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon → Sun

export default function AvailabilityPage() {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [configured, setConfigured] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [more, setMore] = useState(false);

  useEffect(() => {
    api
      .get('/availability')
      .then((r) => {
        const a = r.data.availability;
        setConfigured(a.configured);
        setForm({
          availableDays: a.availableDays,
          preferredStartTime: a.preferredStartTime,
          preferredEndTime: a.preferredEndTime,
          maxStudyHoursPerDay: a.maxStudyHoursPerDay,
          maxSessionMinutes: a.maxSessionMinutes,
          breakMinutes: a.breakMinutes,
        });
      })
      .catch((err) => toast.error('Could not load availability', errorMessage(err)));
  }, [toast]);

  const update = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };

  // Mirrors the backend validation for instant feedback.
  const clientErrors = useMemo(() => {
    if (!form) return {};
    const e = {};
    if (!form.availableDays.length) e.availableDays = 'Pick at least one day';
    const windowMin = toMinutes(form.preferredEndTime || '00:00') - toMinutes(form.preferredStartTime || '00:00');
    if (!form.preferredStartTime || !form.preferredEndTime) e.preferredEndTime = 'Set a start and end time';
    else if (windowMin <= 0) e.preferredEndTime = 'End must be after start';
    else if (windowMin < 30) e.preferredEndTime = 'At least 30 minutes';
    const max = Number(form.maxStudyHoursPerDay);
    if (!max || max < 0.5 || max > 16) e.maxStudyHoursPerDay = 'Between 0.5 and 16 hours';
    else if (windowMin > 0 && max * 60 > windowMin) e.maxStudyHoursPerDay = `At most ${formatHours(windowMin / 60)}`;
    return e;
  }, [form]);

  const shown = { ...errors, ...clientErrors };

  async function save() {
    if (Object.keys(clientErrors).length) return;
    setSaving(true);
    setErrors({});
    try {
      await api.put('/availability', { ...form, maxStudyHoursPerDay: Number(form.maxStudyHoursPerDay) });
      setConfigured(true);
      setDirty(false);
      toast.success('Availability saved');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error('Could not save availability', errorMessage(err));
    }
    setSaving(false);
  }

  if (!form) return <PageLoader />;

  const windowMin = Math.max(0, toMinutes(form.preferredEndTime || '00:00') - toMinutes(form.preferredStartTime || '00:00'));
  const weekly = Math.min(windowMin / 60, Number(form.maxStudyHoursPerDay) || 0) * form.availableDays.length;
  const toggleDay = (d) => update({ availableDays: form.availableDays.includes(d) ? form.availableDays.filter((x) => x !== d) : [...form.availableDays, d].sort() });

  return (
    <div className="max-w-2xl animate-fade-in">
      <PageHeader title="Availability" description="StudyMate only schedules study sessions inside these hours." />

      <Card className="divide-y divide-slate-100">
        <div className="p-5 sm:p-6">
          <p className="label">Study days</p>
          <div className="grid grid-cols-7 gap-1.5">
            {ORDER.map((d) => {
              const on = form.availableDays.includes(d);
              return (
                <button
                  key={d}
                  onClick={() => toggleDay(d)}
                  aria-pressed={on}
                  aria-label={WEEKDAYS[d]}
                  className={cx('h-10 rounded-lg border text-sm font-medium transition', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-500 hover:border-slate-300')}
                >
                  {WEEKDAYS_SHORT[d]}
                </button>
              );
            })}
          </div>
          {shown.availableDays && <p className="mt-2 text-xs font-medium text-rose-600">{shown.availableDays}</p>}
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
          <Field label="From" htmlFor="a-start" error={shown.preferredStartTime}>
            <input id="a-start" type="time" step="900" className={cx('input', shown.preferredStartTime && 'input-error')} value={form.preferredStartTime} onChange={(e) => update({ preferredStartTime: e.target.value })} />
          </Field>
          <Field label="To" htmlFor="a-end" error={shown.preferredEndTime}>
            <input id="a-end" type="time" step="900" className={cx('input', shown.preferredEndTime && 'input-error')} value={form.preferredEndTime} onChange={(e) => update({ preferredEndTime: e.target.value })} />
          </Field>
          <Field label="Max hours a day" htmlFor="a-max" error={shown.maxStudyHoursPerDay}>
            <input id="a-max" type="number" min="0.5" max="16" step="0.5" className={cx('input', shown.maxStudyHoursPerDay && 'input-error')} value={form.maxStudyHoursPerDay} onChange={(e) => update({ maxStudyHoursPerDay: e.target.value })} />
          </Field>
        </div>

        <div className="p-5 sm:p-6">
          <Disclosure label="Session length and breaks" open={more} onToggle={() => setMore((v) => !v)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Longest session" htmlFor="a-sess">
                <select id="a-sess" className="input" value={form.maxSessionMinutes} onChange={(e) => update({ maxSessionMinutes: Number(e.target.value) })}>
                  {[30, 45, 60, 75, 90, 120, 150, 180].map((m) => (
                    <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? '' : 's'}`}</option>
                  ))}
                </select>
              </Field>
              <Field label="Break between sessions" htmlFor="a-break">
                <select id="a-break" className="input" value={form.breakMinutes} onChange={(e) => update({ breakMinutes: Number(e.target.value) })}>
                  {[0, 5, 10, 15, 20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>{m === 0 ? 'No break' : `${m} minutes`}</option>
                  ))}
                </select>
              </Field>
            </div>
          </Disclosure>
        </div>

        <div className="flex items-center justify-between gap-4 bg-slate-50/60 px-5 py-4 sm:px-6">
          <p className="text-sm text-slate-500">
            Up to <span className="font-semibold text-slate-900">{formatHours(weekly)}</span> of study a week
          </p>
          <Button onClick={save} loading={saving} disabled={configured && !dirty}>
            {configured ? (dirty ? 'Save changes' : 'Saved') : 'Save availability'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
