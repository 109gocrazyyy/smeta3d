import { useEffect, useState } from 'react';

interface Props {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  integer?: boolean;
  min?: number;
  max?: number;
  id?: string;
  suffix?: string;
}

/** Числовое поле с локальной строкой ввода (поддерживает запятую и пустое значение). */
export function NumField({ value, onChange, placeholder, integer, min, max, id, suffix }: Props) {
  const [text, setText] = useState(value == null ? '' : String(value));

  useEffect(() => {
    const parsed = parseFloat(text.replace(',', '.'));
    const current = Number.isNaN(parsed) ? null : parsed;
    if (current !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className="relative">
      <input
        id={id}
        className="field num"
        style={suffix ? { paddingRight: 28 } : undefined}
        inputMode={integer ? 'numeric' : 'decimal'}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          const raw = e.target.value;
          if (!/^[0-9]*[.,]?[0-9]*$/.test(raw)) return;
          setText(raw);
          if (raw === '' || raw === '.' || raw === ',') {
            onChange(null);
            return;
          }
          let n = parseFloat(raw.replace(',', '.'));
          if (integer) n = Math.floor(n);
          if (max != null && n > max) n = max;
          if (min != null && n < min && min <= 0) n = min;
          onChange(n);
        }}
      />
      {suffix && (
        <span
          className="num pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          {suffix}
        </span>
      )}
    </div>
  );
}
