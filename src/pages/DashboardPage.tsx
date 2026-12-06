import { useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MetricCard } from '../components/MetricCard';
import { MachineStatusText } from '../components/StatusIndicator';
import { FLEET_SENSOR_TREND_24H } from '../data/sampleData';
import type {
  FleetAlert,
  MachineStatus,
  MachineTelemetry,
  PageId,
  TimeSeriesPoint,
} from '../types/maintenance';
import { computeFleetSummary } from '../utils/diagnosticsEngine';

interface DashboardPageProps {
  machines: MachineTelemetry[];
  alerts: FleetAlert[];
  sensorTrend24h?: TimeSeriesPoint[];
  theme: 'light' | 'dark';
  onAcknowledgeAlert: (alertId: string) => void;
  onInspectMachine: (machineId: string) => void;
  onNavigateWithFilter: (page: PageId, statusFilter?: MachineStatus | 'all') => void;
}

type SensorChartMetric = 'temperature' | 'vibration' | 'pressure' | 'rotationalSpeed';

const METRIC_META: Record<
  SensorChartMetric,
  { label: string; shortLabel: string; unit: string; color: string; domain?: [number, number] }
> = {
  temperature: { label: 'Temperature', shortLabel: 'Temp', unit: '°C', color: '#2563EB' },
  vibration: { label: 'Vibration', shortLabel: 'Vibration', unit: 'mm/s', color: '#D97706' },
  pressure: { label: 'Pressure', shortLabel: 'Pressure', unit: 'bar', color: '#0D9488' },
  rotationalSpeed: { label: 'Rotational Speed', shortLabel: 'RPM', unit: 'RPM', color: '#4F46E5' },
};

export function DashboardPage({
  machines,
  alerts,
  sensorTrend24h,
  theme,
  onAcknowledgeAlert,
  onInspectMachine,
  onNavigateWithFilter,
}: DashboardPageProps) {
  const [activeMetric, setActiveMetric] = useState<SensorChartMetric>('temperature');
  const trendData = sensorTrend24h && sensorTrend24h.length > 0 ? sensorTrend24h : FLEET_SENSOR_TREND_24H;

  const summary = useMemo(() => computeFleetSummary(machines), [machines]);

  const healthOverviewData = useMemo(() => {
    return [...machines]
      .sort((a, b) => a.healthIndex - b.healthIndex)
      .slice(0, 8)
      .map((m) => ({
        id: m.id,
        name: m.name,
        healthIndex: m.healthIndex,
        status: m.status,
      }));
  }, [machines]);

  const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tickColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const tooltipBg = theme === 'dark' ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = theme === 'dark' ? '#334155' : '#E2E8F0';
  const tooltipText = theme === 'dark' ? '#F8FAFC' : '#0F172A';

  const currentMetricMeta = METRIC_META[activeMetric];

  return (
    <div className="space-y-8">
      {/* Page heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Plant Reliability Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Fleet health summary, 24-hour sensor telemetry trends, and active threshold alerts across{' '}
            <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
              {summary.total}
            </span>{' '}
            monitored machines.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 whitespace-nowrap">
          <span>Average Health Index</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
            {summary.averageHealthIndex} / 100
          </span>
        </div>
      </div>

      {/* 4-column Fleet KPI Strip */}
      <section aria-label="Fleet status summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Total Machines"
          value={summary.total}
          sublabel="Monitored rotating & hydraulic assets"
          tone="neutral"
          icon={<Cpu className="w-4 h-4" />}
          onClick={() => onNavigateWithFilter('monitoring', 'all')}
        />
        <MetricCard
          label="Healthy Machines"
          value={summary.healthy}
          sublabel={`${summary.total ? Math.round((summary.healthy / summary.total) * 100) : 0}% operating within OEM limits`}
          tone="healthy"
          icon={<CheckCircle2 className="w-4 h-4" />}
          onClick={() => onNavigateWithFilter('monitoring', 'healthy')}
        />
        <MetricCard
          label="Requiring Attention"
          value={summary.attention}
          sublabel="Warning threshold excursions detected"
          tone="attention"
          icon={<AlertTriangle className="w-4 h-4" />}
          onClick={() => onNavigateWithFilter('monitoring', 'attention')}
        />
        <MetricCard
          label="Critical Machines"
          value={summary.critical}
          sublabel="Immediate inspection recommended"
          tone="critical"
          icon={<AlertOctagon className="w-4 h-4" />}
          onClick={() => onNavigateWithFilter('monitoring', 'critical')}
        />
      </section>

      {/* Charts Row: Sensor Monitoring + Machine Health Overview */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Sensor Monitoring Trend Chart */}
        <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Fleet Sensor Monitoring (24h Average)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Aggregated telemetry trend across active production lines
              </p>
            </div>

            <div
              role="group"
              aria-label="Select sensor metric"
              className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0"
            >
              {(Object.keys(METRIC_META) as SensorChartMetric[]).map((metricKey) => {
                const isSelected = activeMetric === metricKey;
                return (
                  <button
                    key={metricKey}
                    type="button"
                    aria-label={METRIC_META[metricKey].label}
                    onClick={() => setActiveMetric(metricKey)}
                    className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      isSelected
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {METRIC_META[metricKey].shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 h-72 w-full" data-testid="dashboard-sensor-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <defs>
                  <linearGradient id="sensorFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={currentMetricMeta.color} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={currentMetricMeta.color} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    color: tooltipText,
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown) => [
                    `${value} ${currentMetricMeta.unit}`,
                    currentMetricMeta.label,
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey={activeMetric}
                  stroke={currentMetricMeta.color}
                  strokeWidth={2}
                  fill="url(#sensorFill)"
                  activeDot={{ r: 4 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Machine Health Overview Chart */}
        <div className="xl:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                Machine Health Overview
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Lowest health index assets ranked for priority attention
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateWithFilter('monitoring', 'all')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              All machines
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 h-72 w-full" data-testid="dashboard-health-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={healthOverviewData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="id"
                  tick={{ fill: tickColor, fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    color: tooltipText,
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown) => [`${value} / 100`, 'Health Index']}
                />
                <Bar dataKey="healthIndex" radius={[0, 4, 4, 0]} barSize={18}>
                  {healthOverviewData.map((entry) => (
                    <Cell
                      key={entry.id}
                      fill={
                        entry.status === 'critical'
                          ? '#DC2626'
                          : entry.status === 'attention'
                          ? '#D97706'
                          : '#16A34A'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Recent Alerts Table */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Recent Sensor Alerts
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Threshold excursions detected across temperature, vibration, pressure, and speed channels
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              {alerts.filter((a) => !a.acknowledged).length} unacknowledged
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onNavigateWithFilter('rca')}
              className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Root Cause Analysis
            </button>
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Activity className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-slate-900 dark:text-slate-100">
              All monitored sensors are within nominal operating bounds
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Upload new plant telemetry or inspect individual assets on the Machine Monitoring page.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-5 sm:pl-6 pr-3">Machine</th>
                  <th className="py-3 px-3">Severity</th>
                  <th className="py-3 px-3">Parameter</th>
                  <th className="py-3 px-3 text-right">Reading</th>
                  <th className="py-3 px-3 text-right">Nominal Limit</th>
                  <th className="py-3 px-3">Timestamp</th>
                  <th className="py-3 pl-3 pr-5 sm:pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {alerts.slice(0, 8).map((alert) => (
                  <tr
                    key={alert.id}
                    className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      alert.acknowledged ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="py-3.5 pl-5 sm:pl-6 pr-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {alert.machineId}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {alert.machineName}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <MachineStatusText status={alert.severity} />
                    </td>
                    <td className="py-3.5 px-3 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {alert.parameter}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {alert.reading}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {alert.threshold}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {alert.timestamp}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 sm:pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onAcknowledgeAlert(alert.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          {alert.acknowledged ? 'Acknowledged' : 'Acknowledge'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectMachine(alert.machineId)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Inspect
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
