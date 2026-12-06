import type { ReactNode } from 'react';

interface MetricCardProps {
  label: string;
  value: string | number;
  sublabel: string;
  tone?: 'neutral' | 'healthy' | 'attention' | 'critical';
  icon?: ReactNode;
  onClick?: () => void;
}

const VALUE_TONE_CLASS: Record<NonNullable<MetricCardProps['tone']>, string> = {
  neutral: 'text-slate-900 dark:text-slate-50',
  healthy: 'text-emerald-700 dark:text-emerald-400',
  attention: 'text-amber-700 dark:text-amber-400',
  critical: 'text-red-700 dark:text-red-400',
};

export function MetricCard({
  label,
  value,
  sublabel,
  tone = 'neutral',
  icon,
  onClick,
}: MetricCardProps) {
  const baseClass =
    'w-full text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 transition-colors duration-150';

  const content = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
          {label}
        </span>
        {icon ? (
          <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      <div
        className={`mt-3 font-mono text-3xl font-semibold tracking-tight tabular-nums ${VALUE_TONE_CLASS[tone]}`}
      >
        {value}
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        {sublabel}
      </p>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} hover:border-slate-300 dark:hover:border-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600`}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
