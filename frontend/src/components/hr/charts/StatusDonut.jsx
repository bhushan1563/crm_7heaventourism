import { STATUS_COLOR, STATUS_LABEL } from './statusColors';

// A thick ring (stroke is over half the radius) reads as a solid donut rather than a thin percentage line, and
// leaves no awkward empty gap between the ring and its own bounding box.
const R = 13;
const STROKE = 8;
const C = 2 * Math.PI * R;

// `counts` is a { status: number } map. Every slice always ships with a legend
// row (swatch + label + count) so identity never rides on color alone.
export const StatusDonut = ({ counts, size = 150, title }) => {
  const entries = Object.entries(counts).filter(([, n]) => n > 0);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);

  let offset = 0;
  const segments = entries.map(([status, n]) => {
    const pct = total ? n / total : 0;
    const dash = pct * C;
    const seg = { status, n, pct, dash, offset };
    offset += dash;
    return seg;
  });

  return (
    <div className="hr-status-donut">
      <svg viewBox="0 0 36 36" width={size} height={size} role="img" aria-label={title || 'Status breakdown'}>
        <circle cx="18" cy="18" r={R} fill="none" stroke="var(--border)" strokeWidth={STROKE} />
        {segments.map((seg) => (
          <circle
            key={seg.status}
            cx="18"
            cy="18"
            r={R}
            fill="none"
            strokeWidth={STROKE}
            strokeDasharray={`${seg.dash} ${C - seg.dash}`}
            strokeDashoffset={-seg.offset}
            transform="rotate(-90 18 18)"
            style={{ stroke: STATUS_COLOR[seg.status] || 'var(--text-secondary)' }}
          >
            <title>{`${STATUS_LABEL[seg.status] || seg.status}: ${seg.n} (${Math.round(seg.pct * 100)}%)`}</title>
          </circle>
        ))}
        <text x="18" y="17" textAnchor="middle" className="hr-donut-total-num">{total}</text>
        <text x="18" y="22.5" textAnchor="middle" className="hr-donut-total-label">Total</text>
      </svg>
      <ul className="hr-status-donut-legend">
        {segments.map((seg) => (
          <li key={seg.status}>
            <span className="hr-status-donut-swatch" style={{ background: STATUS_COLOR[seg.status] || 'var(--text-secondary)' }} />
            <span className="hr-status-donut-label">{STATUS_LABEL[seg.status] || seg.status}</span>
            <span className="hr-status-donut-count">{seg.n} ({Math.round(seg.pct * 100)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default StatusDonut;
