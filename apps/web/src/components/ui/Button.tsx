'use client';
import Link from 'next/link';
import { useId, type MouseEvent, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { ArrowIcon, PassIcon } from './icons';

export type ButtonProps = {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  /** Primary buttons carry the cobalt arrow square; `check` is for finalize. */
  arrow?: 'arrow' | 'check' | false;
  /** When set, the button stays visible and focusable with aria-disabled and this reason beneath it. */
  disabledReason?: string | null;
  /** Busy: the button is aria-disabled while a request runs (no reason line). */
  busy?: boolean;
  href?: string;
  onClick?: (e: MouseEvent) => void;
  type?: 'button' | 'submit';
  icon?: ReactNode;
  'aria-label'?: string;
  className?: string;
};

/** Button (design-system components/Button). Never uses the `disabled` attribute. */
export function Button({ children, variant = 'secondary', size = 'md', arrow, disabledReason, busy, href, onClick, type = 'button', icon, className, ...rest }: ButtonProps) {
  const reasonId = useId();
  const blocked = Boolean(disabledReason) || Boolean(busy);
  const showArrow = arrow ?? (variant === 'primary' ? 'arrow' : false);
  const cls = cx('mv-btn', `mv-btn--${variant}`, size !== 'md' && `mv-btn--${size}`, className);
  const inner = (
    <>
      {icon}
      {children}
      {variant === 'ghost' && showArrow !== false && <ArrowIcon />}
      {variant === 'primary' && showArrow && (
        <span className="mv-btn__arrow">{showArrow === 'check' ? <PassIcon /> : <ArrowIcon />}</span>
      )}
    </>
  );
  const btn = href && !blocked ? (
    <Link className={cls} href={href} aria-label={rest['aria-label']}>{inner}</Link>
  ) : (
    <button
      className={cls}
      type={type}
      aria-disabled={blocked || undefined}
      aria-busy={busy || undefined}
      aria-describedby={disabledReason ? reasonId : undefined}
      aria-label={rest['aria-label']}
      onClick={(e) => {
        if (blocked) { e.preventDefault(); return; }
        onClick?.(e);
      }}
    >
      {inner}
    </button>
  );
  if (!disabledReason) return btn;
  return (
    <span>
      {btn}
      <span className="mv-btn-reason" id={reasonId}>{disabledReason}</span>
    </span>
  );
}
