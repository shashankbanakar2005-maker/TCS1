import { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Wrench } from 'lucide-react';
import { MetricCard } from '../components/MetricCard';
import { PriorityText, TaskProgressText } from '../components/StatusIndicator';
import type {
  MaintenancePriority,
  MaintenanceRecommendation,
  TaskProgressStatus,
} from '../types/maintenance';

interface MaintenancePageProps {
  recommendations: MaintenanceRecommendation[];
  onUpdateTaskStatus: (taskId: string, nextStatus: TaskProgressStatus) => void;
  onInspectMachine: (machineId: string) => void;
}

const PREVENTIVE_GUIDELINES = [
  {
    interval: 'Every 500 Operating Hours',
    scope: 'Lubrication & Thermal Inspection',
    guidance:
      'Verify bearing grease replenishment volumes, clean heat-exchanger intake screens, and record baseline infrared temperatures under steady-state load.',
  },
  {
    interval: 'Every 2,500 Operating Hours',
    scope: 'Vibration Spectrum & Oil Sampling',
    guidance:
      'Capture tri-axial FFT vibration spectra on drive-end and non-drive-end bearings; submit gear/hydraulic oil samples for viscosity and wear-metal analysis.',
  },
  {
    interval: 'Every 5,000 Operating Hours',
    scope: 'Precision Alignment & Seal Audit',
    guidance:
      'Perform laser shaft alignment check, inspect elastomeric coupling inserts, torque baseplate anchor bolts, and verify mechanical seal leak-off rates.',
  },
];

export function MaintenancePage({
  recommendations,
  onUpdateTaskStatus,
  onInspectMachine,
}: MaintenancePageProps) {
  const [priorityFilter, setPriorityFilter] = useState<MaintenancePriority | 'all'>('all');

  const filteredTasks = useMemo(() => {
    if (priorityFilter === 'all') return recommendations;
    return recommendations.filter((r) => r.priority === priorityFilter);
  }, [recommendations, priorityFilter]);

  const stats = useMemo(() => {
    const immediate = recommendations.filter((r) => r.priority === 'immediate').length;
    const scheduled = recommendations.filter((r) => r.priority === 'scheduled').length;
    const completed = recommendations.filter((r) => r.status === 'completed').length;
    const estHours = recommendations
      .filter((r) => r.status !== 'completed')
      .reduce((sum, r) => sum + r.estimatedDowntimeHours, 0);
    return { immediate, scheduled, completed, estHours };
  }, [recommendations]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Maintenance Recommendations
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Prioritized corrective work orders, execution tracking, and preventive maintenance schedules derived from active telemetry.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter maintenance tasks by priority"
          className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800 overflow-x-auto"
        >
          {(['all', 'immediate', 'scheduled', 'preventive'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setPriorityFilter(key)}
              className={`px-3 py-1.5 rounded text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                priorityFilter === key
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Immediate Priority"
          value={stats.immediate}
          sublabel="Requires inspection within 24 hours"
          tone={stats.immediate > 0 ? 'critical' : 'healthy'}
          icon={<Wrench className="w-4 h-4" />}
        />
        <MetricCard
          label="Scheduled Actions"
          value={stats.scheduled}
          sublabel="Plan during next shift changeover"
          tone={stats.scheduled > 0 ? 'attention' : 'neutral'}
          icon={<CalendarClock className="w-4 h-4" />}
        />
        <MetricCard
          label="Completed Tasks"
          value={stats.completed}
          sublabel={`Out of ${recommendations.length} active recommendations`}
          tone="healthy"
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
        <MetricCard
          label="Open Est. Downtime"
          value={`${stats.estHours.toFixed(1)} h`}
          sublabel="Cumulative planned service duration"
          tone="neutral"
          icon={<Clock className="w-4 h-4" />}
        />
      </section>

      {/* Recommended Actions List */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Recommended Maintenance Actions
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Update task progress as technicians dispatch and verify repairs
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {filteredTasks.length} item{filteredTasks.length === 1 ? '' : 's'}
          </span>
        </div>

        {filteredTasks.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No maintenance recommendations match the selected priority filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredTasks.map((task) => (
              <article
                key={task.id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="space-y-2 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() => onInspectMachine(task.machineId)}
                      className="font-mono font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      {task.machineId}
                    </button>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {task.machineName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <PriorityText priority={task.priority} />
                    {task.failureCategory ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {task.failureCategory}
                        </span>
                      </>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span>Window: {task.suggestedWindow}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Est. {task.estimatedDowntimeHours} h
                    </span>
                  </div>

                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    {task.title}
                  </h3>

                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {task.actionSummary}
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Preventive guidance:
                    </span>{' '}
                    {task.preventiveTip}
                  </p>
                </div>

                <div className="flex sm:flex-row lg:flex-col items-start sm:items-center lg:items-end justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-400 dark:text-slate-500">Status:</span>
                    <TaskProgressText status={task.status} />
                  </div>

                  <div
                    role="group"
                    aria-label={`Set status for ${task.machineId} maintenance task`}
                    className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800"
                  >
                    {(
                      [
                        { key: 'pending', label: 'Pending' },
                        { key: 'in_progress', label: 'In Progress' },
                        { key: 'completed', label: 'Completed' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => onUpdateTaskStatus(task.id, opt.key)}
                        className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                          task.status === opt.key
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Preventive Maintenance Program Suggestions */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
          Preventive Maintenance Cadence Recommendations
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Standard reliability intervals for rotating machinery, hydraulic systems, and compressed-air utilities
        </p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-6 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
          {PREVENTIVE_GUIDELINES.map((item, idx) => (
            <div key={item.interval} className={idx > 0 ? 'pt-5 md:pt-0 md:pl-6' : ''}>
              <p className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                {item.interval}
              </p>
              <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-50">
                {item.scope}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {item.guidance}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
