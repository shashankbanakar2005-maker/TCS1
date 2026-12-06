import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type {
  MachineStatus,
  MaintenancePriority,
  RiskLevel,
  TaskProgressStatus,
} from '../types/maintenance';

export function MachineStatusText({ status }: { status: MachineStatus }) {
  if (status === 'critical') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
        <AlertOctagon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Critical
      </span>
    );
  }
  if (status === 'attention') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Attention
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Healthy
    </span>
  );
}

export function RiskLevelText({ level }: { level: RiskLevel }) {
  if (level === 'critical') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Critical Risk
      </span>
    );
  }
  if (level === 'high') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        High Risk
      </span>
    );
  }
  if (level === 'moderate') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Moderate Risk
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Low Risk
    </span>
  );
}

export function PriorityText({ priority }: { priority: MaintenancePriority }) {
  if (priority === 'immediate') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
        <AlertOctagon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Immediate
      </span>
    );
  }
  if (priority === 'scheduled') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
        <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Scheduled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      Preventive
    </span>
  );
}

export function TaskProgressText({ status }: { status: TaskProgressStatus }) {
  if (status === 'completed') {
    return (
      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        Completed
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap">
        In Progress
      </span>
    );
  }
  return (
    <span className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
      Pending
    </span>
  );
}
