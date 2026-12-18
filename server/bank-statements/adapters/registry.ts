import { AdapterError, type StatementAdapter, type StatementInput } from '../types';
import { genericCsvAdapter, genericXlsxAdapter } from './table-adapter';
import { fileExt } from '../parse-utils';

// Policy: only .xlsx and .csv statements, both read by the same strict table checks (table-adapter.ts).
const adapters: StatementAdapter[] = [genericXlsxAdapter, genericCsvAdapter];

export const listAdapters = (): readonly StatementAdapter[] => adapters;

export const getAdapter = (id: string): StatementAdapter | undefined => adapters.find((a) => a.id === id);

export const ACCEPTED_EXTENSIONS = ['xlsx', 'csv'] as const;

/** The adapter for this file: by extension, and only if the real content matches that extension. */
export async function selectAdapter(input: StatementInput): Promise<StatementAdapter> {
  const ext = fileExt(input.filename);
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new AdapterError(
      `Only Excel (.xlsx) and CSV (.csv) statements are accepted${ext ? `, not .${ext}` : ''}. Export the statement from the bank portal as Excel or CSV.`
    );
  }
  const adapter = adapters.find((a) => (a.formats as readonly string[]).includes(ext))!;
  if ((await adapter.detect(input)) < 1) {
    throw new AdapterError(`This file is named .${ext} but its content is not a real ${ext === 'xlsx' ? 'Excel (.xlsx) workbook' : 'CSV text file'}. Re-save it from Excel and try again.`);
  }
  return adapter;
}
