import { Info } from 'lucide-react';

interface BackendNoticeProps {
  title: string;
  description: string;
}

export function BackendNotice({ title, description }: BackendNoticeProps) {
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 px-4 py-3 text-sm"
    >
      <Info
        className="w-4 h-4 mt-0.5 shrink-0 text-blue-600 dark:text-blue-400"
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="font-medium text-slate-900 dark:text-slate-100">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {description}
        </p>
      </div>
    </div>
  );
}
