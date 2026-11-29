import { useEffect, useState } from 'react';
import { LogOut, ExternalLink } from 'lucide-react';
import { Button, Card, Field, PageHeader, cx } from '../components/ui/index.jsx';
import { api, errorMessage } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const ERROR_LABELS = {
  RATE_LIMITED: 'free-tier limit reached',
  INVALID_KEY: 'API key rejected',
  MODEL_UNAVAILABLE: 'model not available for this key',
  TIMEOUT: 'request timed out',
  NETWORK: 'network error',
  SERVICE_UNAVAILABLE: 'Gemini temporarily unavailable',
  INVALID_RESPONSE: 'unusable response',
  BLOCKED: 'response blocked',
};

function Section({ title, children, className }) {
  return (
    <section className={cx('p-5 sm:p-6', className)}>
      <h2 className="mb-4 text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState(null);

  useEffect(() => {
    api.get('/ai/status').then((r) => setAi(r.data)).catch(() => {});
  }, []);

  async function saveProfile(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.patch('/auth/me', { name });
      setUser(res.data.user);
      toast.success('Profile updated');
    } catch (err) {
      toast.error('Could not update profile', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl animate-fade-in">
      <PageHeader title="Settings" />
      <Card className="divide-y divide-slate-100">
        <Section title="Profile">
          <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="set-name">
              <input id="set-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            <Field label="Email" htmlFor="set-email">
              <input id="set-email" className="input" value={user?.email || ''} disabled />
            </Field>
            <div>
              <Button type="submit" loading={saving} disabled={!name.trim() || name.trim() === user?.name}>
                Save
              </Button>
            </div>
          </form>
        </Section>

        <Section title="AI planning">
          {!ai ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm text-slate-800">
                <span className={cx('size-2 rounded-full', ai.configured ? 'bg-emerald-500' : 'bg-amber-400')} />
                {ai.configured ? `Gemini connected · ${ai.model} (free tier)` : 'Not connected — using the built-in planner'}
              </p>
              <p className="mt-1.5 text-sm text-slate-500">
                {ai.configured
                  ? 'If Gemini is unavailable or over its free quota, StudyMate switches to the built-in planner automatically.'
                  : 'Add a free Google AI Studio key as GEMINI_API_KEY in backend/.env and restart the server to enable AI planning and the assistant.'}
              </p>
              {ai.lastError && (
                <p className="mt-1.5 text-sm text-rose-600">
                  Last AI error: {ERROR_LABELS[ai.lastError] || ai.lastError} ({new Date(ai.lastErrorAt).toLocaleTimeString()})
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <a className="inline-flex items-center gap-1 text-brand-600 hover:underline" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">
                  Get a free key <ExternalLink className="size-3" />
                </a>
                <a className="inline-flex items-center gap-1 text-brand-600 hover:underline" href="https://aistudio.google.com/usage" target="_blank" rel="noreferrer">
                  Check quota <ExternalLink className="size-3" />
                </a>
              </div>
            </>
          )}
        </Section>

        <Section title="Account" className="flex flex-wrap items-center justify-between gap-3 [&>h2]:mb-0">
          <Button variant="secondary" icon={LogOut} onClick={logout}>
            Log out
          </Button>
        </Section>
      </Card>
      <p className="mt-4 text-xs text-slate-400">StudyMate v2.0 · Software Engineering 14:332:452/567 · Rutgers, Fall 2026</p>
    </div>
  );
}
