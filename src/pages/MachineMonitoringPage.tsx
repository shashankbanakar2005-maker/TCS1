import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpDown, GitBranch, Plus, Search, Wrench, X } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MachineStatusText } from '../components/StatusIndicator';
import { buildMachineTimeSeries } from '../data/sampleData';
import type { CreateMachinePayload } from '../services/api';
import type { MachineStatus, MachineTelemetry, PageId } from '../types/maintenance';
import { evaluateMachineSensors } from '../utils/diagnosticsEngine';

interface MachineMonitoringPageProps {
  machines: MachineTelemetry[];
  selectedMachineId: string | null;
  statusFilter: MachineStatus | 'all';
  theme: 'light' | 'dark';
  onSelectMachine: (machineId: string) => void;
  onStatusFilterChange: (filter: MachineStatus | 'all') => void;
  onAddMachine: (payload: CreateMachinePayload) => Promise<void>;
  onNavigate: (page: PageId) => void;
}

type SortField = 'id' | 'temperature' | 'vibration' | 'pressure' | 'rotationalSpeed' | 'healthIndex';

export function MachineMonitoringPage({
  machines,
  selectedMachineId,
  statusFilter,
  theme,
  onSelectMachine,
  onStatusFilterChange,
  onAddMachine,
  onNavigate,
}: MachineMonitoringPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('healthIndex');
  const [sortAsc, setSortAsc] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [isSavingMachine, setIsSavingMachine] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newMachine, setNewMachine] = useState({
    id: '',
    name: '',
    type: 'Centrifugal Pump',
    location: 'Bay B · Line 2',
    temperature: '68.5',
    vibration: '2.4',
    pressure: '6.8',
    rotationalSpeed: '1800',
  });

  const handleSubmitMachine = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const idTrim = newMachine.id.trim();
    const nameTrim = newMachine.name.trim();
    const temp = Number(newMachine.temperature);
    const vib = Number(newMachine.vibration);
    const pres = Number(newMachine.pressure);
    const rpm = Number(newMachine.rotationalSpeed);

    if (!/^[A-Za-z0-9_-]{2,32}$/.test(idTrim)) {
      setFormError('Machine ID must be 2–32 letters, numbers, hyphens, or underscores.');
      return;
    }
    if (nameTrim.length < 2) {
      setFormError('Please enter a descriptive asset name.');
      return;
    }
    if (!Number.isFinite(temp) || temp < -40 || temp > 250) {
      setFormError('Temperature must be between -40 and 250 °C.');
      return;
    }
    if (!Number.isFinite(vib) || vib < 0 || vib > 100) {
      setFormError('Vibration must be between 0 and 100 mm/s.');
      return;
    }
    if (!Number.isFinite(pres) || pres < 0 || pres > 200) {
      setFormError('Pressure must be between 0 and 200 bar.');
      return;
    }
    if (!Number.isFinite(rpm) || rpm < 0 || rpm > 30000) {
      setFormError('Rotational speed must be between 0 and 30,000 RPM.');
      return;
    }

    setIsSavingMachine(true);
    try {
      await onAddMachine({
        id: idTrim,
        name: nameTrim,
        type: newMachine.type.trim() || 'Industrial Asset',
        location: newMachine.location.trim() || 'Plant Floor',
        temperature: temp,
        vibration: vib,
        pressure: pres,
        rotationalSpeed: Math.round(rpm),
      });
      setNewMachine({
        id: '',
        name: '',
        type: 'Centrifugal Pump',
        location: 'Bay B · Line 2',
        temperature: '68.5',
        vibration: '2.4',
        pressure: '6.8',
        rotationalSpeed: '1800',
      });
      setShowAddForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save machine.');
    } finally {
      setIsSavingMachine(false);
    }
  };

  const filteredMachines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return machines
      .filter((m) => {
        if (statusFilter !== 'all' && m.status !== statusFilter) return false;
        if (!q) return true;
        return (
          m.id.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.type.toLowerCase().includes(q) ||
          m.location.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortAsc ? 1 : -1;
        if (sortField === 'id') return a.id.localeCompare(b.id) * dir;
        return (a[sortField] - b[sortField]) * dir;
      });
  }, [machines, searchQuery, statusFilter, sortField, sortAsc]);

  const activeMachine = useMemo(() => {
    if (selectedMachineId) {
      const found = machines.find((m) => m.id === selectedMachineId);
      if (found) return found;
    }
    return filteredMachines[0] ?? machines[0] ?? null;
  }, [machines, filteredMachines, selectedMachineId]);

  const activeMachineEvaluation = useMemo(
    () => (activeMachine ? evaluateMachineSensors(activeMachine) : null),
    [activeMachine]
  );

  const activeSeries = useMemo(
    () => (activeMachine ? buildMachineTimeSeries(activeMachine) : []),
    [activeMachine]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'id' || field === 'healthIndex');
    }
  };

  const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tickColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const tooltipBg = theme === 'dark' ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = theme === 'dark' ? '#334155' : '#E2E8F0';
  const tooltipText = theme === 'dark' ? '#F8FAFC' : '#0F172A';

  const statusCounts = useMemo(() => {
    return {
      all: machines.length,
      healthy: machines.filter((m) => m.status === 'healthy').length,
      attention: machines.filter((m) => m.status === 'attention').length,
      critical: machines.filter((m) => m.status === 'critical').length,
    };
  }, [machines]);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Machine Monitoring
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Inspect live sensor channels—temperature, vibration, pressure, and rotational speed—for every connected asset.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Search */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="machine-search" className="sr-only">
              Search machines by ID, name, or location
            </label>
            <input
              id="machine-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, asset, or bay..."
              className="w-full sm:w-64 pl-9 pr-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {/* Segmented Status Filter */}
          <div
            role="group"
            aria-label="Filter machines by status"
            className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800 overflow-x-auto"
          >
            {(['all', 'critical', 'attention', 'healthy'] as const).map((statusKey) => {
              const labelMap = {
                all: 'All',
                critical: 'Critical',
                attention: 'Attention',
                healthy: 'Healthy',
              };
              const isSelected = statusFilter === statusKey;
              return (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => onStatusFilterChange(statusKey)}
                  className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    isSelected
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {labelMap[statusKey]}{' '}
                  <span className="font-mono tabular-nums text-slate-400 dark:text-slate-400 ml-1">
                    {statusCounts[statusKey]}
                  </span>
                </button>
              );
            })}
          </div>
          {/* Add Machine CTA */}
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowAddForm((prev) => !prev);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            {showAddForm ? (
              <>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Close Form
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Machine
              </>
            )}
          </button>
        </div>
      </div>

      {/* Add Machine Form (POST /api/machines) */}
      {showAddForm ? (
        <section
          aria-label="Register machine telemetry"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        >
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Register Machine Sensor Telemetry
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saves machine configuration and live telemetry to MongoDB and evaluates threshold alerts.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmitMachine} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="new-machine-id" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Machine ID
                </label>
                <input
                  id="new-machine-id"
                  type="text"
                  required
                  placeholder="e.g. PMP-420"
                  value={newMachine.id}
                  onChange={(e) => setNewMachine((p) => ({ ...p, id: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Asset Name
                </label>
                <input
                  id="new-machine-name"
                  type="text"
                  required
                  placeholder="e.g. Chilled Water Pump 4"
                  value={newMachine.name}
                  onChange={(e) => setNewMachine((p) => ({ ...p, name: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-type" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Equipment Type
                </label>
                <input
                  id="new-machine-type"
                  type="text"
                  value={newMachine.type}
                  onChange={(e) => setNewMachine((p) => ({ ...p, type: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-location" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Plant Location
                </label>
                <input
                  id="new-machine-location"
                  type="text"
                  value={newMachine.location}
                  onChange={(e) => setNewMachine((p) => ({ ...p, location: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-temp" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Temperature (°C)
                </label>
                <input
                  id="new-machine-temp"
                  type="number"
                  step="0.1"
                  required
                  value={newMachine.temperature}
                  onChange={(e) => setNewMachine((p) => ({ ...p, temperature: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-vib" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Vibration (mm/s)
                </label>
                <input
                  id="new-machine-vib"
                  type="number"
                  step="0.01"
                  required
                  value={newMachine.vibration}
                  onChange={(e) => setNewMachine((p) => ({ ...p, vibration: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-pres" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pressure (bar)
                </label>
                <input
                  id="new-machine-pres"
                  type="number"
                  step="0.01"
                  required
                  value={newMachine.pressure}
                  onChange={(e) => setNewMachine((p) => ({ ...p, pressure: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="new-machine-rpm" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Rotational Speed (RPM)
                </label>
                <input
                  id="new-machine-rpm"
                  type="number"
                  step="1"
                  required
                  value={newMachine.rotationalSpeed}
                  onChange={(e) => setNewMachine((p) => ({ ...p, rotationalSpeed: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {formError ? (
              <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-400">
                {formError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingMachine}
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium"
              >
                {isSavingMachine ? 'Saving...' : 'Save Machine'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* Main Split: Telemetry Grid + Selected Machine Detail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Telemetry Table */}
        <section
          aria-label="Machine sensor telemetry table"
          className="xl:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          {filteredMachines.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No machines match the current search or status filter
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Adjust your search term or clear the active status filter to view all assets.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  onStatusFilterChange('all');
                }}
                className="mt-4 px-4 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-5 pr-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('id')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        Machine ID
                        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('temperature')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        Temp (°C)
                        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('vibration')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        Vib (mm/s)
                        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('pressure')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        Press (bar)
                        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 px-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('rotationalSpeed')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                      >
                        Speed (RPM)
                        <ArrowUpDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-3 pl-2.5 pr-5 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filteredMachines.map((machine) => {
                    const isSelected = activeMachine?.id === machine.id;
                    const tempHigh = machine.temperature >= machine.thresholds.temperatureWarn;
                    const vibHigh = machine.vibration >= machine.thresholds.vibrationWarn;
                    const presOut =
                      machine.pressure < machine.thresholds.pressureMin ||
                      machine.pressure > machine.thresholds.pressureMax;

                    return (
                      <tr
                        key={machine.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectMachine(machine.id)}
                            className="text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                          >
                            <div className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 group-hover:underline">
                              {machine.id}
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-300">
                              {machine.name}
                            </div>
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              {machine.location}
                            </div>
                          </button>
                        </td>
                        <td
                          className={`py-3.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                            tempHigh
                              ? 'font-semibold text-red-700 dark:text-red-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {machine.temperature.toFixed(1)}
                        </td>
                        <td
                          className={`py-3.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                            vibHigh
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {machine.vibration.toFixed(2)}
                        </td>
                        <td
                          className={`py-3.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                            presOut
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {machine.pressure.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {machine.rotationalSpeed.toLocaleString()}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <MachineStatusText status={machine.status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Selected Machine Inspector */}
        {activeMachine ? (
          <aside
            aria-label="Selected machine telemetry details"
            className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
          >
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {activeMachine.id}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeMachine.type}</span>
                </div>
                <h2 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-50">
                  {activeMachine.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {activeMachine.location} · Last service {activeMachine.lastMaintenanceDate}
                </p>
              </div>
              <MachineStatusText status={activeMachine.status} />
            </div>

            {/* Operating Envelope Readout */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Temperature</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {activeMachine.temperature.toFixed(1)} °C
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Warn {activeMachine.thresholds.temperatureWarn} °C · Crit {activeMachine.thresholds.temperatureCrit} °C
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Vibration (RMS)</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {activeMachine.vibration.toFixed(2)} mm/s
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Warn {activeMachine.thresholds.vibrationWarn} · Crit {activeMachine.thresholds.vibrationCrit} mm/s
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Pressure</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {activeMachine.pressure.toFixed(2)} bar
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Envelope {activeMachine.thresholds.pressureMin}–{activeMachine.thresholds.pressureMax} bar
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Rotational Speed</p>
                <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                  {activeMachine.rotationalSpeed.toLocaleString()} RPM
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Nominal {activeMachine.thresholds.rpmNominal.toLocaleString()} RPM
                </p>
              </div>
            </div>

            {/* 24h Asset Trend Chart */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-3">
                24-Hour Temperature & Vibration Profile
              </p>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={activeSeries} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="timestamp"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                      interval={2}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: tooltipBorder,
                        borderRadius: '6px',
                        color: tooltipText,
                        fontSize: '12px',
                      }}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="temperature"
                      name="Temp (°C)"
                      stroke="#2563EB"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="vibration"
                      name="Vib (mm/s)"
                      stroke="#D97706"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Active Excursions Summary & Actions */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Threshold Health Index</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {activeMachine.healthIndex} / 100
                </span>
              </div>

              {activeMachineEvaluation && activeMachineEvaluation.abnormalSensors.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {activeMachineEvaluation.abnormalSensors.map((abn) => (
                    <li key={abn.parameter} className="flex items-center justify-between gap-2">
                      <span>{abn.parameter} excursion</span>
                      <span className="font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">
                        +{abn.deviationPercent}% vs limit
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  No abnormal sensor excursions detected on this asset.
                </p>
              )}

              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('rca')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                  Root Cause
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('maintenance')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                >
                  <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                  Maintenance
                </button>
              </div>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
