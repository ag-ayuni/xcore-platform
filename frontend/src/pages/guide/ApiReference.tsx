import { useEffect, useMemo, useState } from 'react';

import { ChevronDown, ExternalLink } from 'lucide-react';

import { Loading } from '@/components/Loading';
import { SearchBox } from '@/components/ui';

/**
 * The live API reference of the user guide: read from the OpenAPI schema of this installation, so it always lists
 * exactly the endpoints that exist, grouped as in the interactive docs, with who may call each one.
 */

type Schema = {
  $ref?: string;
  type?: string;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
};
interface Param {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
}
interface Operation {
  summary?: string;
  tags?: string[];
  'x-who'?: string;
  parameters?: Param[];
  requestBody?: { content?: Record<string, { schema?: Schema }> };
  responses?: Record<string, { description?: string }>;
}
interface OpenApi {
  info: { version: string };
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, Operation | Param[]>>;
  components?: { schemas?: Record<string, Schema & { properties?: Record<string, Schema & { readOnly?: boolean }> }> };
}
interface Row {
  method: string;
  path: string;
  op: Operation;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

function resolve(doc: OpenApi, s?: Schema): Schema | undefined {
  if (!s) return undefined;
  if (s.$ref) return doc.components?.schemas?.[s.$ref.split('/').pop() ?? ''];
  return s;
}

function bodyFields(doc: OpenApi, op: Operation): { name: string; type: string; required: boolean }[] {
  const content = op.requestBody?.content ?? {};
  const first = content['application/json'] ?? Object.values(content)[0];
  const s = resolve(doc, first?.schema);
  if (!s?.properties) return [];
  return Object.entries(s.properties)
    .filter(([, p]) => !(p as { readOnly?: boolean }).readOnly)
    .map(([name, p]) => ({
      name,
      type: p.$ref ? 'object' : p.type === 'array' ? 'list' : (p.type ?? 'value'),
      required: (s.required ?? []).includes(name),
    }));
}

export function ApiReference() {
  const [doc, setDoc] = useState<OpenApi | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/v1/schema/?format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`The API reference could not be loaded (${r.status}).`)),
      )
      .then((d: OpenApi) => live && setDoc(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const groups = useMemo(() => {
    if (!doc) return [];
    const rows: Row[] = [];
    const paths = Object.entries(doc.paths);
    paths.forEach(([path, ops]) =>
      METHODS.forEach((m) => {
        const op = ops[m] as Operation | undefined;
        if (op) rows.push({ method: m.toUpperCase(), path, op });
      }),
    );
    const needle = q.trim().toLowerCase();
    const shown = needle
      ? rows.filter((r) =>
          `${r.method} ${r.path} ${r.op.summary ?? ''} ${r.op['x-who'] ?? ''}`.toLowerCase().includes(needle),
        )
      : rows;
    const order = (doc.tags ?? []).map((t) => t.name);
    const names = [...new Set([...order, ...shown.map((r) => r.op.tags?.[0] ?? 'Other')])];
    return names
      .map((name) => ({
        name,
        description: doc.tags?.find((t) => t.name === name)?.description ?? '',
        rows: shown.filter((r) => (r.op.tags?.[0] ?? 'Other') === name),
      }))
      .filter((g) => g.rows.length);
  }, [doc, q]);

  if (error) return <div className="guide-callout guide-callout--warn">{error}</div>;
  if (!doc) return <Loading shape="list" rows={6} label="Loading the API reference…" />;
  const total = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <div className="api-ref">
      <div className="api-ref__bar">
        <SearchBox value={q} onChange={setQ} placeholder="Search endpoints — path, purpose or who can call it" />
        <span className="small muted">
          {total} endpoints · API version {doc.info.version}
        </span>
        <a className="btn btn--sm btn--ghost" href="/api/v1/docs/" target="_blank" rel="noreferrer">
          Try it (interactive docs) <ExternalLink size={13} />
        </a>
      </div>
      {groups.map((g) => (
        <section key={g.name} className="api-ref__group">
          <h4>
            {g.name} <span className="muted small">· {g.rows.length}</span>
          </h4>
          {g.description && <p className="small muted">{g.description}</p>}
          <div className="api-ref__list">
            {g.rows.map((r) => {
              const key = `${r.method} ${r.path}`;
              const isOpen = open === key;
              const params = (r.op.parameters ?? []).filter((p) => p.in === 'query' || p.in === 'path');
              const fields = isOpen ? bodyFields(doc, r.op) : [];
              return (
                <div key={key} className={`api-ref__row ${isOpen ? 'is-open' : ''}`}>
                  <button
                    type="button"
                    className="api-ref__head"
                    onClick={() => setOpen(isOpen ? null : key)}
                    aria-expanded={isOpen}
                  >
                    <span className={`api-method api-method--${r.method.toLowerCase()}`}>{r.method}</span>
                    <code className="api-ref__path">{r.path}</code>
                    <span className="api-ref__summary">{r.op.summary}</span>
                    <ChevronDown size={14} className="api-ref__caret" />
                  </button>
                  {isOpen && (
                    <div className="api-ref__body">
                      <div>
                        <strong>Who can call it:</strong> {r.op['x-who'] ?? 'Signed-in users within their access'}
                      </div>
                      {params.length > 0 && (
                        <div>
                          <strong>Parameters:</strong>{' '}
                          {params.map((p) => (
                            <span key={`${p.in}-${p.name}`} className="api-ref__param" title={p.description}>
                              <code>{p.name}</code>
                              <small>
                                {p.in}
                                {p.required ? ' · required' : ''}
                              </small>
                            </span>
                          ))}
                        </div>
                      )}
                      {fields.length > 0 && (
                        <div>
                          <strong>JSON body:</strong>{' '}
                          {fields.map((f) => (
                            <span key={f.name} className="api-ref__param">
                              <code>{f.name}</code>
                              <small>
                                {f.type}
                                {f.required ? ' · required' : ''}
                              </small>
                            </span>
                          ))}
                        </div>
                      )}
                      <div>
                        <strong>Responses:</strong>{' '}
                        {Object.entries(r.op.responses ?? {}).map(([code, v]) => (
                          <span key={code} className="api-ref__param" title={v.description}>
                            <code>{code}</code>
                          </span>
                        ))}
                      </div>
                      <pre className="api-snippet">{`curl -X ${r.method} -H "Authorization: Bearer <token>" \\
  ${window.location.origin}${r.path}`}</pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!groups.length && <p className="small muted">No endpoint matches “{q}”.</p>}
    </div>
  );
}
