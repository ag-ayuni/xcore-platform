/** The Enterprise KPI library: what is measured, the target, and the actual per quarter, half-year or year. */
import { useState } from 'react';
import { FileSpreadsheet, FlaskConical, Gauge, Plus, Upload } from 'lucide-react';

import { api } from '@/api/client';
import { confirmAction } from '@/lib/feedback';
import { useAction, useKpiBoard, useKpis } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { Loading } from '@/components/Loading';
import { Empty, ErrorBox, PageHeader } from '@/components/ui';
import { downloadFile } from '@/lib/files';

import { ImportDialog } from './ImportDialog';
import { KpiForm } from './KpiForm';
import { boardRange } from './periods';
import { Scorecard } from './Scorecard';

export default function KpisPage() {
  const { user } = useAuth();
  const q = useKpis();
  const facts = useKpiBoard({ by: 'year', ...boardRange('year', new Date().getFullYear()) });
  const [form, setForm] = useState(false);
  const [importing, setImporting] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Performance management"
        title="Enterprise KPI Library"
        help="kpis"
        subtitle="The KPIs of the company, its functions, sub-functions and processes: target and actual."
        actions={
          <>
            <button className="btn btn--ghost" onClick={() => void downloadFile('/kpis/workbook/', 'the KPI library')}>
              <FileSpreadsheet size={15} /> Excel
            </button>
            {user?.can_model && (
              <>
                <button className="btn btn--ghost" onClick={() => setImporting(true)}>
                  <Upload size={15} /> Import
                </button>
                <button className="btn btn--primary" onClick={() => setForm(true)}>
                  <Plus size={15} /> New KPI
                </button>
              </>
            )}
          </>
        }
      />
      {facts.data?.samples && <Samples admin={!!user?.is_admin} />}
      {(q.isLoading || facts.isLoading) && <Loading shape="stats" label="Loading the KPIs…" />}
      <ErrorBox
        error={q.error ?? facts.error}
        onRetry={() => Promise.all([q.refetch(), facts.refetch()])}
        retrying={q.isFetching || facts.isFetching}
      />
      {q.data && facts.data && (
        <>
          {q.data.length ? (
            <Scorecard kpis={q.data} years={facts.data.years} />
          ) : (
            <Empty>
              <Gauge size={20} /> There is no KPI yet that you can see.
            </Empty>
          )}
        </>
      )}
      {form && <KpiForm onClose={() => setForm(false)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}

/** Sample figures of an earlier version: marked, and removed with one click. */
function Samples({ admin }: { admin: boolean }) {
  const drop = useAction(() => api.del('/kpis/sample/'), [['kpis']], {
    done: 'Sample KPIs and figures removed',
    failed: 'The sample figures were not removed',
  });
  const ask = async () => {
    const yes = await confirmAction({
      tone: 'danger',
      title: 'Remove the sample KPIs and figures?',
      text: 'Everything marked with “sample” is deleted. Your own KPIs and figures stay.',
      confirm: 'Remove the samples',
    });
    if (yes) drop.mutate(undefined);
  };
  return (
    <div className="alert alert--warn kpi-sample">
      <FlaskConical size={16} />
      <span>
        <strong>Sample figures are shown.</strong> They are not real and are marked with “sample”.
      </span>
      {admin && (
        <button className="btn btn--sm" disabled={drop.isPending} aria-busy={drop.isPending} onClick={() => void ask()}>
          Remove samples
        </button>
      )}
    </div>
  );
}
