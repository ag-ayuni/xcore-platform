/**
 * Form kit: one consistent way to edit records with client-side validation that mirrors the API,
 * plus server field errors shown under the matching inputs.
 */
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

import { ApiError, errorText } from '@/api/client';
import { notify } from '@/lib/feedback';

export type Rule<V> = (value: unknown, all: V) => string | null;
export type Rules<V> = Partial<Record<keyof V & string, Rule<V>[]>>;

const empty = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

export const required =
  <V,>(msg = 'Required.'): Rule<V> =>
  (v) =>
    empty(v) ? msg : null;
export const pattern =
  <V,>(re: RegExp, msg: string): Rule<V> =>
  (v) =>
    empty(v) || re.test(String(v)) ? null : msg;
export const minLen =
  <V,>(n: number): Rule<V> =>
  (v) =>
    empty(v) || String(v).trim().length >= n ? null : `At least ${n} characters.`;
export const maxLen =
  <V,>(n: number): Rule<V> =>
  (v) =>
    empty(v) || String(v).length <= n ? null : `At most ${n} characters.`;
export const range =
  <V,>(min: number, max: number, msg?: string): Rule<V> =>
  (v) => {
    if (empty(v)) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? null : (msg ?? `Enter a number from ${min} to ${max}.`);
  };
export const httpsUrl = <V,>(): Rule<V> => pattern(/^https:\/\/\S+$/, 'Use a full https:// link.');

/** Field errors from the API error envelope ({details: {field: [msg]}}). */
export function serverFieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || !e.details || typeof e.details !== 'object' || Array.isArray(e.details)) return {};
  return Object.fromEntries(
    Object.entries(e.details as Record<string, unknown>).map(([k, v]) => [
      k,
      Array.isArray(v) ? v.map(String).join(' ') : String(v),
    ]),
  );
}

export function useForm<V extends Record<string, unknown>>(initial: V, rules: Rules<V> = {}) {
  const [values, setValues] = useState<V>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // refs keep `set` / `check` stable across renders (rules are usually declared inline)
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const touched = useRef(false);

  const validateAll = useCallback((v: V) => {
    const out: Record<string, string> = {};
    for (const [field, list] of Object.entries(rulesRef.current) as [string, Rule<V>[]][]) {
      for (const rule of list) {
        const msg = rule(v[field], v);
        if (msg) {
          out[field] = msg;
          break;
        }
      }
    }
    return out;
  }, []);

  const set = useCallback(
    <K extends keyof V>(key: K, value: V[K]) => {
      setValues((prev) => {
        if (prev[key] === value) return prev;
        const next = { ...prev, [key]: value };
        if (touched.current) setErrors(validateAll(next));
        else setErrors((e) => (e[key as string] ? { ...e, [key as string]: '' } : e));
        return next;
      });
    },
    [validateAll],
  );

  const valuesRef = useRef(values);
  valuesRef.current = values;
  /** Returns true when valid; otherwise shows every error. */
  const check = useCallback(() => {
    touched.current = true;
    const found = validateAll(valuesRef.current);
    setErrors(found);
    const n = Object.values(found).filter(Boolean).length;
    if (n)
      notify.warn({
        key: 'form',
        title: 'Not saved yet',
        text:
          n === 1
            ? 'One field needs your attention. It is marked in red.'
            : `${n} fields need your attention. They are marked in red.`,
      });
    return !n;
  }, [validateAll]);

  const clearErrors = useCallback(() => setErrors({}), []);
  const applyServer = useCallback((e: unknown) => setErrors((prev) => ({ ...prev, ...serverFieldErrors(e) })), []);
  const bind = (key: keyof V & string) => ({
    value: (values[key] ?? '') as string,
    onChange: (e: { target: { value: string } }) => set(key, e.target.value as V[typeof key]),
    'aria-invalid': errors[key] ? true : undefined,
  });
  const errorCount = Object.values(errors).filter(Boolean).length;
  return { values, setValues, set, errors, check, applyServer, clearErrors, bind, errorCount };
}

export function Field({
  label,
  error,
  hint,
  required: req,
  children,
  span,
}: {
  label: string;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  span?: 1 | 2 | 3;
}) {
  return (
    <label className={`field ${error ? 'field--error' : ''}`} style={span ? { gridColumn: `span ${span}` } : undefined}>
      <span>
        {label}
        {req && (
          <b className="req" aria-hidden>
            {' '}
            *
          </b>
        )}
      </span>
      {children}
      {error ? (
        <em className="field__error" role="alert">
          <AlertCircle size={12} /> {error}
        </em>
      ) : (
        hint && <small className="field__hint">{hint}</small>
      )}
    </label>
  );
}

export function FormSection({
  title,
  children,
  description,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="form-section">
      <legend>{title}</legend>
      {description && <p className="small muted">{description}</p>}
      <div className="form-grid">{children}</div>
    </fieldset>
  );
}

export function FormErrorSummary({ count, error }: { count: number; error?: unknown }) {
  if (!count && !error) return null;
  const fields = error instanceof ApiError && Object.keys(serverFieldErrors(error)).length > 0;
  const general = error && !fields ? errorText(error) : null;
  return (
    <div className="alert alert--error" role="alert">
      <AlertCircle size={16} />
      {general ?? `Please fix ${count || 'the'} highlighted field${count === 1 ? '' : 's'}.`}
    </div>
  );
}

/** Multi-select as a row of toggle chips. */
export function ChipSelect({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="chip-group">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            type="button"
            key={o.value}
            className={`chip ${on ? 'is-on' : ''}`}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  title,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  children?: ReactNode;
}) {
  return (
    <label className="toggle-row">
      <span className={`switch ${checked ? 'is-on' : ''}`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <i />
      </span>
      <span>
        <strong>{title}</strong>
        {children && <span className="small muted">{children}</span>}
      </span>
    </label>
  );
}
