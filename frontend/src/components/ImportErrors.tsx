import { DataTable } from '@/components/DataTable';
import { useTable, type Column } from '@/lib/useTable';

interface Row {
  sheet: string;
  row: number;
  message: string;
}
const COLUMNS: Column<Row>[] = [
  { id: 'sheet', label: 'Sheet', sort: (e) => e.sheet },
  { id: 'row', label: 'Row', className: 'num', first: 'asc', sort: (e) => e.row },
  { id: 'message', label: 'Problem', sort: (e) => e.message },
];

/** What an Excel file needs before it can be imported. */
export function ImportErrors({ errors }: { errors: Row[] }) {
  const table = useTable('import-errors', errors, COLUMNS);
  return (
    <div className="card card--flush import-errors">
      <DataTable table={table}>
        <tbody>
          {table.rows.map((e, i) => (
            <tr key={i}>
              <td>{e.sheet}</td>
              <td className="num">{e.row}</td>
              <td className="small">{e.message}</td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}
