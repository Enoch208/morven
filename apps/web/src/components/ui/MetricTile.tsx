import Link from 'next/link';

/** MetricTile: one count computed from documents actually read. null renders words, never 0. */
export function MetricTile({ label, value, nullWords = 'Not measured', blocking = false, href }: { label: string; value: number | null; nullWords?: string; blocking?: boolean; href?: string }) {
  const body = (
    <>
      <span className="mv-metric__label">{label}</span>
      {value === null ? (
        <span className="mv-metric__value mv-metric__value--null">{nullWords}</span>
      ) : (
        <span className={`mv-metric__value${blocking && value > 0 ? ' mv-metric__value--fail' : ''}`}>{value}</span>
      )}
    </>
  );
  return href ? <Link className="mv-metric mv-metric--link" href={href}>{body}</Link> : <div className="mv-metric">{body}</div>;
}
