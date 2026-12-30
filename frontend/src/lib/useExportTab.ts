import { useState } from 'react';
import { describeError } from './errors';

/** Milliseconds the `blob:` URL of an export lives; the tab has loaded it by then. */
const EXPORT_URL_LIFETIME = 60_000;

/** Text of the new tab while the export loads, so a slow export does not look like a broken page. */
const EXPORT_LOADING_TEXT = 'Зареждане на експорта…';

/**
 * Writes the loading text into the tab opened for the export. The tab is a same-origin
 * `about:blank`, so its document can be written; when the browser refuses, the tab stays blank.
 */
function showLoading(tab: Window | null) {
  try {
    if (!tab?.document?.body) return;
    tab.document.title = EXPORT_LOADING_TEXT;
    tab.document.body.textContent = EXPORT_LOADING_TEXT;
  } catch {
    // The tab is not ours to write into; it only stays blank until the export arrives.
  }
}

/**
 * Opens an HTML export (F12) in a new tab. The tab is opened during the click, so popup blockers let
 * it through, and gets the export as a `blob:` URL once `load` has fetched it with the login token.
 */
export function useExportTab<A extends unknown[]>(load: (...args: A) => Promise<Blob>) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();

  async function exportToTab(...args: A) {
    const tab = globalThis.open('', '_blank');
    showLoading(tab);
    setExporting(true);
    setExportError(undefined);
    try {
      const blob = await load(...args);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else globalThis.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_LIFETIME);
    } catch (e) {
      tab?.close();
      setExportError(describeError(e));
    } finally {
      setExporting(false);
    }
  }

  return { exportToTab, exporting, exportError, clearExportError: () => setExportError(undefined) };
}
