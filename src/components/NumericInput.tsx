import React, { useEffect, useRef, useState } from 'react';

type Props = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'
> & {
  value: number | string | null | undefined;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  /** Lets the operator type a leading minus sign. Off by default. */
  allowNegative?: boolean;
};

const toNum = (s: string): number => (s === '' || s === '-' || s === '.' || s === '-.' ? 0 : Number(s));
const isComplete = (s: string) => s !== '-' && s !== '.' && s !== '-.';

/**
 * Numeric text field.
 *  - Selects its content on focus, so a prefilled 0 is replaced by typing.
 *  - Keeps the raw typed string, so "-", "-." and "1." survive while typing (a native
 *    type="number" reports "" for a lone "-" and the minus is lost).
 *  - onChange only fires for complete values, and e.target.value is always a valid number string or "".
 *  - min/max still block native form submission through setCustomValidity.
 */
export const NumericInput: React.FC<Props> = ({
  value,
  onChange,
  onFocus,
  onBlur,
  allowNegative = false,
  min,
  max,
  step: _step,
  inputMode,
  ...rest
}) => {
  const ref = useRef<HTMLInputElement>(null);
  const shown = value === null || value === undefined ? '' : String(value);
  const [raw, setRaw] = useState(shown);

  // Follow outside changes (reset, clamping, loading a record) but never fight what is being typed.
  useEffect(() => {
    setRaw((cur) => (toNum(cur) === toNum(shown) ? cur : shown));
  }, [shown]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const n = toNum(raw);
    let msg = '';
    if (raw !== '' && isComplete(raw)) {
      if (min !== undefined && n < Number(min)) msg = `Value must be ${min} or more.`;
      else if (max !== undefined && n > Number(max)) msg = `Value must be ${max} or less.`;
    }
    el.setCustomValidity(msg);
  }, [raw, min, max]);

  const justFocused = useRef(false);
  const pattern = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode={inputMode ?? (allowNegative ? 'text' : 'decimal')}
      autoComplete="off"
      value={raw}
      onFocus={(e) => {
        e.target.select();
        justFocused.current = true;
        onFocus?.(e);
      }}
      // A mouse click would otherwise collapse the selection made on focus.
      onMouseUp={(e) => {
        if (justFocused.current) e.preventDefault();
        justFocused.current = false;
        rest.onMouseUp?.(e);
      }}
      // Block invalid characters before they reach the field: a rejected change makes React
      // restore the value, which would drop the selected text.
      onKeyDown={(e) => {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const ok = /\d/.test(e.key) || e.key === '.' || (allowNegative && e.key === '-');
          if (!ok) e.preventDefault();
        }
        rest.onKeyDown?.(e);
      }}
      onChange={(e) => {
        const v = e.target.value;
        if (!pattern.test(v)) return;
        setRaw(v);
        if (isComplete(v)) onChange(e);
      }}
      onBlur={(e) => {
        setRaw(shown);
        onBlur?.(e);
      }}
    />
  );
};
