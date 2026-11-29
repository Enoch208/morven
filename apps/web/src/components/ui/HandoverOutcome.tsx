import type { ReactNode } from 'react';
import { Button } from './Button';
import { PassIcon, TransferIcon } from './icons';

export type OutcomeSide = {
  title: ReactNode;
  body: ReactNode;
  actionLabel: string;
  onAction?: () => void;
  /** Visible-but-disabled with this reason (role, blockers, already finalized). */
  disabledReason?: string | null;
  busy?: boolean;
};

/**
 * HandoverOutcome: transfer open work (dashed amber, secondary) beside close verified (green
 * line, primary). Transfer comes first so it stacks first on mobile. Neither button is ever
 * removed: blocked actions stay visible with a written reason.
 */
export function HandoverOutcome({ transfer, close }: { transfer: OutcomeSide; close: OutcomeSide }) {
  return (
    <div className="mv-outcomes">
      <div className="mv-outcome mv-outcome--transfer">
        <span className="mv-outcome__kind"><TransferIcon />Transfer open work</span>
        <p className="mv-outcome__title">{transfer.title}</p>
        <p className="mv-outcome__body">{transfer.body}</p>
        <div className="mv-outcome__foot">
          <Button variant="secondary" onClick={transfer.onAction} disabledReason={transfer.disabledReason} busy={transfer.busy}>{transfer.actionLabel}</Button>
        </div>
      </div>
      <div className="mv-outcome mv-outcome--close">
        <span className="mv-outcome__kind"><PassIcon />Close verified</span>
        <p className="mv-outcome__title">{close.title}</p>
        <p className="mv-outcome__body">{close.body}</p>
        <div className="mv-outcome__foot">
          <Button variant="primary" arrow="check" onClick={close.onAction} disabledReason={close.disabledReason} busy={close.busy}>{close.actionLabel}</Button>
        </div>
      </div>
    </div>
  );
}
