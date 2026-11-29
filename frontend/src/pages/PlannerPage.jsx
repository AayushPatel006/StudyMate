import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { WandSparkles, CalendarDays, List, Sparkles, Cpu, TriangleAlert, RefreshCw, CircleCheck, Circle } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, PageLoader, Segmented, cx } from '../components/ui/index.jsx';
import WeekCalendar from '../components/planner/WeekCalendar.jsx';
import SessionList from '../components/planner/SessionList.jsx';
import SessionModal from '../components/planner/SessionModal.jsx';
import GeneratingState from '../components/planner/GeneratingState.jsx';
import PlanDetails from '../components/planner/PlanDetails.jsx';
import { api, errorMessage, errorCode } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatDateLabel, formatDuration } from '../utils/format.js';

export default function PlannerPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(null); // { plan, sessions }
  const [readiness, setReadiness] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [aiStatus, setAiStatus] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [view, setView] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'calendar'));
  const [selected, setSelected] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const autoRan = useRef(false);

  const load = useCallback(async () => {
    try {
      const [planRes, dashRes, availRes, aiRes] = await Promise.all([api.get('/plans/active'), api.get('/dashboard'), api.get('/availability'), api.get('/ai/status')]);
      setState(planRes.data);
      setReadiness({ tasks: dashRes.data.stats.activeTasks, availability: dashRes.data.availabilityConfigured });
      setAvailability(availRes.data.availability);
      setAiStatus(aiRes.data);
    } catch (err) {
      toast.error('Could not load your plan', errorMessage(err));
      setState((s) => s || { plan: null, sessions: [] });
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const generate = useCallback(async () => {
    setGenerating(true);
    try {
      const res = await api.post('/plans/generate');
      setState({ plan: res.data.plan, sessions: res.data.sessions });
      const { plan } = res.data;
      if (plan.generatedBy === 'gemini') toast.success('Your study plan is ready', `${plan.stats.totalSessions} sessions planned with Gemini.`);
      else toast.info('Plan ready', 'Made with the built-in planner because AI was unavailable.');
      load();
    } catch (err) {
      toast.error('Could not generate a plan', errorMessage(err));
      if (errorCode(err) === 'NO_AVAILABILITY') navigate('/availability');
    } finally {
      setGenerating(false);
    }
  }, [toast, load, navigate]);

  // Dashboard quick action: /planner?generate=1
  useEffect(() => {
    if (params.get('generate') === '1' && readiness && !autoRan.current) {
      autoRan.current = true;
      setParams({}, { replace: true });
      if (readiness.tasks && readiness.availability) generate();
    }
  }, [params, readiness, generate, setParams]);

  if (!state || !readiness) return <PageLoader />;

  const { plan, sessions } = state;
  const ready = readiness.tasks > 0 && readiness.availability;
  const totalMinutes = sessions.reduce((a, s) => a + s.duration, 0);
  const problems = plan?.warnings.filter((w) => w.severity !== 'info') || [];

  if (generating) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Study Planner" />
        <GeneratingState aiEnabled={aiStatus?.configured} />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Study Planner" />
        <Card className="mx-auto max-w-lg px-6 py-12 text-center">
          <div className="ai-gradient mx-auto flex size-12 items-center justify-center rounded-xl text-white">
            <WandSparkles className="size-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">Plan your week in seconds</h2>
          <p className="mt-1.5 text-sm text-slate-500">StudyMate fits your tasks into your free time, most urgent first, and checks every session against your deadlines.</p>
          <ul className="mx-auto mt-6 max-w-xs space-y-2 text-left text-sm">
            <li>
              <Link to="/tasks" className="flex items-center gap-2.5 text-slate-700 hover:text-slate-900">
                {readiness.tasks > 0 ? <CircleCheck className="size-5 text-emerald-500" /> : <Circle className="size-5 text-slate-300" />}
                {readiness.tasks > 0 ? `${readiness.tasks} active task${readiness.tasks === 1 ? '' : 's'}` : 'Add at least one task'}
              </Link>
            </li>
            <li>
              <Link to="/availability" className="flex items-center gap-2.5 text-slate-700 hover:text-slate-900">
                {readiness.availability ? <CircleCheck className="size-5 text-emerald-500" /> : <Circle className="size-5 text-slate-300" />}
                {readiness.availability ? 'Availability saved' : 'Set your weekly availability'}
              </Link>
            </li>
          </ul>
          <Button variant="brand" size="lg" icon={WandSparkles} className="mt-7" onClick={generate} disabled={!ready}>
            Generate My Study Plan
          </Button>
        </Card>
      </div>
    );
  }

  const ai = plan.generatedBy === 'gemini';

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Study Planner"
        description={`${formatDateLabel(plan.windowStart, { month: 'short', day: 'numeric' })} – ${formatDateLabel(plan.windowEnd, { month: 'short', day: 'numeric' })}`}
        actions={
          <>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'calendar', label: 'Week', icon: CalendarDays },
                { value: 'list', label: 'List', icon: List },
              ]}
            />
            <Button variant="secondary" icon={RefreshCw} onClick={generate}>
              Regenerate
            </Button>
          </>
        }
      />

      {/* One quiet status line instead of several banners */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-1.5 text-slate-700">
          {ai ? <Sparkles className="size-4 text-violet-500" /> : <Cpu className="size-4 text-slate-400" />}
          {ai ? 'Planned by Gemini' : 'Planned by the built-in planner'}
        </span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-500">
          {sessions.length} sessions · {formatDuration(totalMinutes)}
        </span>
        {problems.length > 0 && (
          <button onClick={() => setShowDetails(true)} className="inline-flex items-center gap-1 font-medium text-amber-700 hover:text-amber-800">
            <TriangleAlert className="size-4" /> {problems.length} {problems.length === 1 ? 'task doesn’t' : 'tasks don’t'} fit
          </button>
        )}
        {plan.stale && (
          <button onClick={generate} className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-800">
            <RefreshCw className="size-3.5" /> Tasks changed — update plan
          </button>
        )}
        <button onClick={() => setShowDetails((v) => !v)} className="ml-auto text-slate-500 hover:text-slate-900" aria-expanded={showDetails}>
          {showDetails ? 'Hide details' : 'Details'}
        </button>
      </div>

      {showDetails && <PlanDetails plan={plan} sessions={sessions} />}

      <Card className="min-w-0 overflow-hidden">
        {sessions.length === 0 ? (
          <EmptyState icon={CalendarDays} title="No sessions this week" description="There wasn't enough free time before your deadlines. Open Details to see why." />
        ) : view === 'calendar' ? (
          <WeekCalendar windowStart={plan.windowStart} sessions={sessions} availability={availability} onSelect={setSelected} />
        ) : (
          <SessionList windowStart={plan.windowStart} sessions={sessions} onSelect={setSelected} />
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-400">Click a session to move, edit or delete it.</p>

      <SessionModal session={selected} onClose={() => setSelected(null)} onChanged={load} />
    </div>
  );
}
