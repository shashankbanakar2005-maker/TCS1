import * as XLSX from 'xlsx';
import type { ParsedDatasetResult, UploadedRowRaw } from '../types/maintenance';
import { validateUploadedRows } from './diagnosticsEngine';

const SUPPORTED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateFileMetadata(file: File): string | null {
  const lower = file.name.toLowerCase();
  const hasSupportedExt = SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasSupportedExt) {
    return `Unsupported file type. Upload a CSV (.csv) or Excel (.xlsx, .xls) file.`;
  }
  if (file.size === 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return 'File exceeds the 10 MB browser upload limit.';
  }
  return null;
}

export async function parseTelemetryFile(file: File): Promise<ParsedDatasetResult> {
  const metaError = validateFileMetadata(file);
  if (metaError) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      columns: [],
      missingRequiredColumns: [],
      issues: [{ row: 0, field: 'file', severity: 'error', message: metaError }],
      previewRows: [],
      isValid: false,
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      totalRows: 0,
      validRows: 0,
      invalidRows: 0,
      columns: [],
      missingRequiredColumns: [],
      issues: [{ row: 0, field: 'sheet', severity: 'error', message: 'Workbook contains no readable worksheets.' }],
      previewRows: [],
      isValid: false,
    };
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const headerMatrix = XLSX.utils.sheet_to_json<string[]>(worksheet, {
    header: 1,
    blankrows: false,
  });

  const rawColumns = (headerMatrix[0] ?? []).map((cell) => String(cell ?? '').trim()).filter(Boolean);
  const rawRows = XLSX.utils.sheet_to_json<UploadedRowRaw>(worksheet, {
    defval: '',
    blankrows: false,
  });

  return validateUploadedRows(rawRows, rawColumns, file.name, file.size);
}

export function parseCsvString(
  csvText: string,
  fileName = 'sample_plant_telemetry.csv'
): ParsedDatasetResult {
  const workbook = XLSX.read(csvText, { type: 'string' });
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  const headerMatrix = XLSX.utils.sheet_to_json<string[]>(worksheet, {
    header: 1,
    blankrows: false,
  });
  const rawColumns = (headerMatrix[0] ?? []).map((cell) => String(cell ?? '').trim()).filter(Boolean);
  const rawRows = XLSX.utils.sheet_to_json<UploadedRowRaw>(worksheet, {
    defval: '',
    blankrows: false,
  });

  return validateUploadedRows(rawRows, rawColumns, fileName, new Blob([csvText]).size);
}
