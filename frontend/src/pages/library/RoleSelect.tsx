import { useState } from 'react';
import { Check, X } from 'lucide-react';

import { roleColor } from './RoleForm';

/** Role (swimlane) dropdown with "+ New role…" that adds a swimlane. */
export function RoleSelect({
  value,
  roles,
  onChange,
  disabled,
  allowNew = true,
  placeholder = 'Choose a role…',
  id,
}: {
  value: string;
  roles: string[];
  onChange: (role: string, isNew: boolean) => void;
  disabled?: boolean;
  allowNew?: boolean;
  placeholder?: string;
  id?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const known = roles.some((r) => r.toLowerCase() === value.toLowerCase());
  if (adding)
    return (
      <span className="role-new">
        <input
          autoFocus
          value={name}
          placeholder="New role, e.g. Site Engineer"
          maxLength={150}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) {
              onChange(name.trim(), true);
              setAdding(false);
              setName('');
            }
            if (e.key === 'Escape') setAdding(false);
          }}
        />
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          aria-label="Add role"
          disabled={!name.trim()}
          onClick={() => {
            onChange(name.trim(), true);
            setAdding(false);
            setName('');
          }}
        >
          <Check size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn--sm" aria-label="Cancel" onClick={() => setAdding(false)}>
          <X size={14} />
        </button>
      </span>
    );
  return (
    <span className="role-select">
      <i style={{ background: value ? roleColor(roles.indexOf(value)) : 'transparent' }} />
      <select
        id={id}
        value={known || !value ? value : `__other:${value}`}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === '__new') setAdding(true);
          else if (!e.target.value.startsWith('__other:')) onChange(e.target.value, false);
        }}
      >
        {!value && <option value="">{placeholder}</option>}
        {value && !known && <option value={`__other:${value}`}>{value} (not a swimlane)</option>}
        {roles.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
        {allowNew && <option value="__new">+ New role…</option>}
      </select>
    </span>
  );
}
