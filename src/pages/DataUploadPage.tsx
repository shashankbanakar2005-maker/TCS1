import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  UploadCloud,
} from 'lucide-react';
import { MachineStatusText } from '../components/StatusIndicator';
import { SAMPLE_CSV_TEMPLATE } from '../data/sampleData';
import { uploadDatasetApi } from '../services/api';
import type { MachineTelemetry, ParsedDatasetResult } from '../types/maintenance';
import { parseCsvString, parseTelemetryFile } from '../utils/fileParser';

interface DataUploadPageProps {
  isUsingUploadedData: boolean;
  backendConnected: boolean;
  onIngestMachines: (machines: MachineTelemetry[], mode: 'merge' | 'replace', fileName: string) => void;
  onSyncFromBackend: () => Promise<void>;
  onResetToSampleData: () => void;
}

export function DataUploadPage({
  isUsingUploadedData,
  backendConnected,
  onIngestMachines,
  onSyncFromBackend,
  onResetToSampleData,
}: DataUploadPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [parsedResult, setParsedResult] = useState<ParsedDatasetResult | null>(null);
  const [stagedUpload, setStagedUpload] = useState<{ blob: File | Blob; fileName: string } | null>(null);
  const [ingestFeedback, setIngestFeedback] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const runProgressAndParse = async (
    blob: File | Blob,
    fileName: string,
    localFallbackFn: () => Promise<ParsedDatasetResult>
  ) => {
    setIngestFeedback(null);
    setUploadError(null);
    setStagedUpload({ blob, fileName });
    setIsProcessing(true);
    setUploadProgress(22);
    setUploadStage('Reading file stream...');

    try {
      await new Promise((r) => setTimeout(r, 100));
      setUploadProgress(55);
      setUploadStage(
        backendConnected
          ? 'Validating CSV/Excel dataset via FastAPI & Pandas...'
          : 'Validating required sensor columns & numeric ranges...'
      );

      let result: ParsedDatasetResult;
      if (backendConnected) {
        try {
          result = await uploadDatasetApi(blob, fileName, 'preview');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Upload validation failed.';
          setUploadError(msg);
          setUploadProgress(100);
          setUploadStage('Validation failed on server');
          setParsedResult(null);
          setIsProcessing(false);
          return;
        }
      } else {
        result = await localFallbackFn();
      }

      setUploadProgress(88);
      setUploadStage('Computing OEM threshold baselines...');
      await new Promise((r) => setTimeout(r, 100));
      setUploadProgress(100);
      setUploadStage(
        result.isValid ? 'Validation complete — ready to ingest' : 'Validation finished with errors'
      );
      setParsedResult(result);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void runProgressAndParse(file, file.name, () => parseTelemetryFile(file));
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void runProgressAndParse(file, file.name, () => parseTelemetryFile(file));
  };

  const handleLoadSampleCsv = () => {
    const sampleBlob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    void runProgressAndParse(sampleBlob, 'plant_shift_b_telemetry.csv', async () =>
      parseCsvString(SAMPLE_CSV_TEMPLATE, 'plant_shift_b_telemetry.csv')
    );
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'predictive_maintenance_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleApplyToFleet = async (mode: 'merge' | 'replace') => {
    if (!parsedResult || !parsedResult.isValid) return;
    setUploadError(null);

    if (backendConnected && stagedUpload) {
      setIsProcessing(true);
      setUploadStage('Persisting validated telemetry to MongoDB via FastAPI...');
      try {
        await uploadDatasetApi(stagedUpload.blob, stagedUpload.fileName, mode);
        await onSyncFromBackend();
        setIngestFeedback(
          mode === 'merge'
            ? `Persisted and merged ${parsedResult.validRows} validated records from ${parsedResult.fileName} into MongoDB.`
            : `Replaced fleet in MongoDB with ${parsedResult.validRows} validated records from ${parsedResult.fileName}.`
        );
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Failed to store dataset on backend.');
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    onIngestMachines(parsedResult.previewRows, mode, parsedResult.fileName);
    setIngestFeedback(
      mode === 'merge'
        ? `Merged ${parsedResult.validRows} validated records from ${parsedResult.fileName} into the active fleet.`
        : `Replaced active fleet with ${parsedResult.validRows} validated records from ${parsedResult.fileName}.`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Sensor Data Upload
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Import CSV or Excel (.xlsx, .xls) machine telemetry logs, validate required sensor fields, and preview rows before updating the dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download CSV Template
          </button>

          {isUsingUploadedData ? (
            <button
              type="button"
              onClick={() => {
                onResetToSampleData();
                setIngestFeedback('Restored default 12-machine industrial sample fleet.');
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Restore Sample Fleet
            </button>
          ) : null}
        </div>
      </div>

      {/* Upload Dropzone + Schema Requirements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-md border-2 border-dashed p-8 text-center transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40'
            }`}
          >
            <UploadCloud
              className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Drop a CSV or Excel telemetry file here
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Supports .csv, .xlsx, and .xls files up to 10 MB
            </p>

            <input
              ref={fileInputRef}
              id="telemetry-file-input"
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="sr-only"
            />

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                Select File from Computer
              </button>
              <button
                type="button"
                onClick={handleLoadSampleCsv}
                className="px-4 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                Test with Sample Plant CSV
              </button>
            </div>
          </div>

          {/* Progress Indicator */}
          {(isProcessing || uploadProgress > 0) ? (
            <div className="mt-5 space-y-2" aria-live="polite">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {uploadStage}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {uploadProgress}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    parsedResult && !parsedResult.isValid
                      ? 'bg-red-600'
                      : uploadProgress === 100
                      ? 'bg-emerald-600'
                      : 'bg-blue-600'
                  }`}
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : null}

          {uploadError ? (
            <div
              role="alert"
              className="mt-5 flex items-center gap-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-3 text-xs font-medium text-red-800 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          ) : null}

          {ingestFeedback ? (
            <div
              role="status"
              className="mt-5 flex items-center gap-2.5 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{ingestFeedback}</span>
            </div>
          ) : null}
        </div>

        {/* Schema Specification */}
        <aside className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              Expected Column Schema
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Headers are matched case-insensitively. Include these five required columns for automated sensor validation:
          </p>
          <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="font-mono font-medium text-slate-900 dark:text-slate-100">machine_id</dt>
              <dd className="text-slate-500 dark:text-slate-400">Unique asset tag</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="font-mono font-medium text-slate-900 dark:text-slate-100">temperature</dt>
              <dd className="text-slate-500 dark:text-slate-400">-40 to 250 °C</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="font-mono font-medium text-slate-900 dark:text-slate-100">vibration</dt>
              <dd className="text-slate-500 dark:text-slate-400">0 to 100 mm/s RMS</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="font-mono font-medium text-slate-900 dark:text-slate-100">pressure</dt>
              <dd className="text-slate-500 dark:text-slate-400">0 to 200 bar</dd>
            </div>
            <div className="py-2 flex items-center justify-between gap-2">
              <dt className="font-mono font-medium text-slate-900 dark:text-slate-100">rotational_speed</dt>
              <dd className="text-slate-500 dark:text-slate-400">0 to 30,000 RPM</dd>
            </div>
          </dl>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Optional metadata columns: <span className="font-mono">machine_name</span>,{' '}
            <span className="font-mono">machine_type</span>, <span className="font-mono">location</span>.
          </p>
        </aside>
      </div>

      {/* Validation Results & Preview */}
      {parsedResult ? (
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                {parsedResult.isValid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" aria-hidden="true" />
                )}
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Dataset Preview: {parsedResult.fileName}
                </h2>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">{parsedResult.totalRows} total rows</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {parsedResult.validRows} valid
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-red-700 dark:text-red-400">
                  {parsedResult.invalidRows} invalid
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {(parsedResult.fileSizeBytes / 1024).toFixed(1)} KB
                </span>
              </div>
            </div>

            {parsedResult.isValid ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyToFleet('merge')}
                  className="px-3.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  Merge into Fleet
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyToFleet('replace')}
                  className="px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                >
                  Replace Active Fleet
                </button>
              </div>
            ) : null}
          </div>

          {/* Validation Errors List */}
          {parsedResult.issues.length > 0 ? (
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-red-50/60 dark:bg-red-950/20">
              <p className="text-xs font-semibold text-red-800 dark:text-red-300">
                Validation Issues ({parsedResult.issues.length})
              </p>
              <ul className="mt-2 space-y-1 text-xs text-red-700 dark:text-red-300">
                {parsedResult.issues.slice(0, 8).map((issue, idx) => (
                  <li key={`${issue.row}-${issue.field}-${idx}`}>
                    {issue.row > 0 ? `Row ${issue.row} · ` : ''}
                    <span className="font-mono">{issue.field}</span>: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Validated Preview Table */}
          {parsedResult.previewRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 pl-6 pr-3">Machine ID</th>
                    <th className="py-3 px-3">Asset Name</th>
                    <th className="py-3 px-3 text-right">Temp (°C)</th>
                    <th className="py-3 px-3 text-right">Vibration (mm/s)</th>
                    <th className="py-3 px-3 text-right">Pressure (bar)</th>
                    <th className="py-3 px-3 text-right">Speed (RPM)</th>
                    <th className="py-3 pl-3 pr-6 text-right">Evaluated Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {parsedResult.previewRows.slice(0, 20).map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 pl-6 pr-3 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.id}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.name}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {row.temperature.toFixed(1)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {row.vibration.toFixed(2)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {row.pressure.toFixed(2)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                        {row.rotationalSpeed.toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        <MachineStatusText status={row.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
