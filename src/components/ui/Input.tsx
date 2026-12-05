import { forwardRef, useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import clsx from 'clsx';
import { formatNumber } from '@/lib/currency';

interface FieldShellProps { label?: string; error?: string; hint?: string; required?: boolean; className?: string; htmlFor: string; children: ReactNode }

export function FieldShell({ label, error, hint, required, className, htmlFor, children }: FieldShellProps) {
  return (
    <div className={clsx('min-w-0', className)}>
      {label && (
        <label htmlFor={htmlFor} className="label">
          {label}{required && <span className="text-red-500"> *</span>}
        </label>
      )}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> { label?: string; error?: string; hint?: string; wrapperClassName?: string }

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, wrapperClassName, className, required, id, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={wrapperClassName} htmlFor={fid}>
      <input ref={ref} id={fid} required={required} aria-invalid={!!error} className={clsx('field', error && 'field-error', className)} {...rest} />
    </FieldShell>
  );
});

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> { label?: string; error?: string; wrapperClassName?: string }

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, wrapperClassName, className, id, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} error={error} className={wrapperClassName} htmlFor={fid}>
      <textarea ref={ref} id={fid} rows={3} aria-invalid={!!error} className={clsx('field', error && 'field-error', className)} {...rest} />
    </FieldShell>
  );
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { label?: string; error?: string; hint?: string; wrapperClassName?: string }

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, wrapperClassName, className, required, id, children, ...rest }, ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={wrapperClassName} htmlFor={fid}>
      <select ref={ref} id={fid} aria-invalid={!!error} className={clsx('field appearance-none bg-[length:1rem] pr-9', error && 'field-error', className)} {...rest}>
        {children}
      </select>
    </FieldShell>
  );
});

interface MoneyProps {
  label?: string; error?: string; hint?: string; required?: boolean; wrapperClassName?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  onBlur?: () => void;
  unit?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
}

/** Ô nhập tiền VND: hiển thị 1.200.000 và trả về số nguyên (hoặc null nếu để trống = chưa biết). */
export function MoneyInput({ label, error, hint, required, wrapperClassName, value, onChange, onBlur, unit = 'đ', placeholder, disabled, id }: MoneyProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={wrapperClassName} htmlFor={fid}>
      <div className="relative">
        <input
          id={fid}
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          placeholder={placeholder ?? '0'}
          aria-invalid={!!error}
          className={clsx('field pr-9 text-right tabular-nums', error && 'field-error')}
          value={value == null ? '' : formatNumber(value)}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '');
            onChange(digits === '' ? null : Number.parseInt(digits, 10));
          }}
          onFocus={(e) => e.target.select()}
          onBlur={onBlur}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">{unit}</span>
      </div>
    </FieldShell>
  );
}

interface NumberProps {
  label?: string; error?: string; hint?: string; required?: boolean; wrapperClassName?: string;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  onBlur?: () => void;
  step?: string;
  min?: number;
  suffix?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
}

/**
 * Ô nhập số thập phân/nguyên (CNY, tỷ giá, số lượng, cân nặng). Để trống = null.
 * Dùng type="text" để gõ được cả dấu phẩy: "1,32" tự đổi thành "1.32" (bàn phím điện thoại VN thường chỉ có dấu phẩy).
 */
export function NumberInput({ label, error, hint, required, wrapperClassName, value, onChange, onBlur, min, suffix, placeholder, disabled, id }: NumberProps) {
  const auto = useId();
  const fid = id ?? auto;
  // Giữ chuỗi đang gõ (vd "1." hoặc "0.") để không bị mất dấu chấm giữa chừng; null = hiển thị theo value
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value == null || Number.isNaN(value) ? '' : String(value));
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={wrapperClassName} htmlFor={fid}>
      <div className="relative">
        <input
          id={fid}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          data-min={min}
          disabled={disabled}
          placeholder={placeholder}
          aria-invalid={!!error}
          className={clsx('field tabular-nums', suffix && 'pr-10', error && 'field-error')}
          value={shown}
          onChange={(e) => {
            const raw = e.target.value.replace(/,/g, '.').replace(/\s/g, '');
            if (!/^\d*\.?\d*$/.test(raw)) return; // chỉ nhận số và một dấu thập phân
            setText(raw);
            onChange(raw === '' || raw === '.' ? null : Number(raw));
          }}
          onFocus={(e) => { if (Number(e.target.value) === 0) e.target.select(); }}
          onBlur={() => { setText(null); onBlur?.(); }}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">{suffix}</span>}
      </div>
    </FieldShell>
  );
}
