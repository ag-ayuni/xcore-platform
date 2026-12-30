import { useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';

import { api } from '@/api/client';
import { JobProgress } from '@/components/Loading';
import { ErrorBox, Modal } from '@/components/ui';
import { notify } from '@/lib/feedback';
import { downloadFile } from '@/lib/files';

interface Result {
  created: number;
  updated: number;
  figures: number;
  errors: { sheet: string; row: number; message: string }[];
  dry_run: boolean;
  ok: boolean;
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<'check' | 'import' | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(dry ? 'check' : 'import');
    setResult(null);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.upload<Result>('/kpis/workbook/', form, dry ? { dry_run: 1 } : undefined);
      setResult(data);
      if (!data.ok)
        notify.warn({
          key: 'check',
          title: dry ? 'The file needs corrections' : 'Nothing was imported',
          text: `${data.errors.length} ${data.errors.length === 1 ? 'row needs' : 'rows need'} attention. They are listed in the window.`,
        });
      else if (dry)
        notify.success({
          key: 'check',
          title: 'The file is in order',
          text: 'Nothing is saved yet: click Import to save it.',
        });
      else {
        notify.success({ key: 'check', title: 'KPIs imported', text: `${data.figures} figures saved.` });
        for (const k of ['kpis', 'measures', 'node', 'index']) void qc.invalidateQueries({ queryKey: [k] });
      }
    } catch (e) {
      setResult(null);
      setError(e);
      notify.error(dry ? 'The file was not checked' : 'The file was not imported', e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      wide
      title="Import KPIs and figures (Excel)"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Close
          </button>
          <button
            className="btn"
            disabled={!file || !!busy}
            aria-busy={busy === 'check'}
            onClick={() => void run(true)}
          >
            {busy === 'check' ? 'Checking…' : 'Check only'}
          </button>
          <button
            className="btn btn--primary"
            disabled={!file || !!busy}
            aria-busy={busy === 'import'}
            onClick={() => void run(false)}
          >
            <Upload size={14} /> {busy === 'import' ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <ol className="small import-steps">
        <li>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => void downloadFile('/kpis/workbook/', 'the KPI library')}
          >
            <Download size={13} /> Download the file
          </button>{' '}
          with the KPIs you can see and a row for every period of this year.
        </li>
        <li>
          Fill in <em>Actual</em> (and <em>Target</em>) on the sheet <strong>Figures</strong>. New KPIs go on the sheet{' '}
          <strong>KPIs</strong>, without a code.
        </li>
        <li>
          Upload it here. Every row is checked; nothing is saved unless all rows pass. An empty cell changes nothing.
        </li>
      </ol>
      <input
        type="file"
        accept=".xlsx"
        aria-label="Excel file"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setResult(null);
        }}
      />
      {busy && (
        <JobProgress title={busy === 'check' ? 'Checking every row of the file' : 'Importing the KPIs and figures'} />
      )}
      <ErrorBox error={error} />
      {result && (
        <div className={`alert ${result.ok ? 'alert--ok' : 'alert--warn'} small`}>
          {result.ok
            ? `${result.dry_run ? 'Check passed, nothing is saved yet: ' : 'Imported: '}${result.created} new KPIs, ${result.updated} changed, ${result.figures} figures.`
            : `${result.errors.length} ${result.errors.length === 1 ? 'row needs' : 'rows need'} attention. Nothing was saved.`}
        </div>
      )}
      {result && result.errors.length > 0 && (
        <div className="card card--flush import-errors">
          <table className="table">
            <thead>
              <tr>
                <th>Sheet</th>
                <th className="num">Row</th>
                <th>Problem</th>
              </tr>
            </thead>
            <tbody>
              {result.errors.map((e, i) => (
                <tr key={i}>
                  <td>{e.sheet}</td>
                  <td className="num">{e.row}</td>
                  <td className="small">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
