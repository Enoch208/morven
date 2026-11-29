'use client';
import { useId, type ReactNode } from 'react';

export type FieldControlProps = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true };

/**
 * Field: mono caption → control → help or error. The render prop receives the id and
 * aria wiring so any control (input, textarea, Segment) is labelled and described.
 */
export function Field({ label, help, error, children, as = 'label' }: { label: string; help?: ReactNode; error?: ReactNode; children: (p: FieldControlProps) => ReactNode; as?: 'label' | 'group' }) {
  const id = useId();
  const helpId = `${id}-help`;
  const errId = `${id}-err`;
  const describedBy = [error ? errId : null, help ? helpId : null].filter(Boolean).join(' ') || undefined;
  const control = children({ id, 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true as const } : {}) });
  const inner = (
    <>
      {as === 'label' ? <label className="mv-field__label" htmlFor={id}>{label}</label> : <span className="mv-field__label" id={`${id}-label`}>{label}</span>}
      {control}
      {error ? <span className="mv-field__error" id={errId}>{error}</span> : null}
      {help ? <span className="mv-field__help" id={helpId}>{help}</span> : null}
    </>
  );
  return as === 'label' ? <div className="mv-field">{inner}</div> : <div className="mv-field" role="group" aria-labelledby={`${id}-label`}>{inner}</div>;
}

export type SegmentOption<T extends string> = { value: T; label: string };

/** Segment: single-choice segmented control. Selected = ink fill, aria-pressed. */
export function Segment<T extends string>({ options, value, onChange, ariaLabel, describedBy }: { options: SegmentOption<T>[]; value: T | null; onChange: (v: T) => void; ariaLabel: string; describedBy?: string }) {
  return (
    <div className="mv-segment" role="group" aria-label={ariaLabel} aria-describedby={describedBy}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
