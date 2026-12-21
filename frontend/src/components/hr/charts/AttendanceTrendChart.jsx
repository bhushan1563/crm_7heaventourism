import { STATUS_COLOR, STATUS_LABEL } from './statusColors';

const WIDTH = 600;
const HEIGHT = 170;

const fmtAxisDate = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
};

/** A stacked area chart of per-day status counts across a date range - the one chart in Reports with a time
 * dimension rather than a single-range total, reusing the same STATUS_COLOR/STATUS_LABEL every status badge in
 * the app already uses. Direct hover (native <title>, same minimal convention as StackedBar/StatusDonut) carries
 * the exact day's breakdown; the legend below still names every color. */
export const AttendanceTrendChart = ({ rows, statuses }) => {
  if (!rows || rows.length < 2) return null;

  const n = rows.length;
  const maxTotal = Math.max(1, ...rows.map((r) => statuses.reduce((sum, s) => sum + (r[s] || 0), 0)));
  const stepX = WIDTH / (n - 1);
  const scaleY = (v) => HEIGHT - (v / maxTotal) * HEIGHT;

  const cumulative = rows.map((r) => {
    let running = 0;
    return statuses.map((s) => {
      const v = r[s] || 0;
      const from = running;
      running += v;
      return [from, running];
    });
  });

  const bandPath = (statusIdx) => {
    const top = rows.map((_, i) => [i * stepX, scaleY(cumulative[i][statusIdx][1])]);
    const bottom = rows.map((_, i) => [i * stepX, scaleY(cumulative[i][statusIdx][0])]).reverse();
    return `M ${[...top, ...bottom].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L ')} Z`;
  };

  // Three recessive reference lines (0%, 50%, 100% of the day's largest headcount) - a scale to read the bands
  // against, without claiming the precision a numbered axis would.
  const gridFracs = [0, 0.5, 1];

  return (
    <div className="hr-trend-chart">
      <div className="hr-trend-chart-plot">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="hr-trend-chart-svg" role="img" aria-label="Attendance trend over the selected range">
          {gridFracs.map((f) => (
            <line key={f} x1="0" x2={WIDTH} y1={HEIGHT - f * HEIGHT} y2={HEIGHT - f * HEIGHT} className="hr-trend-chart-gridline" />
          ))}
          {statuses.map((status, idx) => (
            <path key={status} d={bandPath(idx)} fill={STATUS_COLOR[status] || 'var(--text-secondary)'} opacity={0.88} />
          ))}
          {rows.map((r, i) => (
            <rect key={r.date} x={Math.max(0, i * stepX - stepX / 2)} y={0} width={stepX || WIDTH} height={HEIGHT} fill="transparent">
              <title>{`${fmtAxisDate(r.date)}\n${statuses.map((s) => `${STATUS_LABEL[s] || s}: ${r[s] || 0}`).join('\n')}`}</title>
            </rect>
          ))}
        </svg>
        <span className="hr-trend-chart-ymax">{maxTotal}</span>
        <span className="hr-trend-chart-ymin">0</span>
      </div>
      <div className="hr-trend-chart-axis">
        <span>{fmtAxisDate(rows[0].date)}</span>
        <span>{fmtAxisDate(rows[n - 1].date)}</span>
      </div>
      <ul className="hr-stacked-bar-legend">
        {statuses.map((status) => (
          <li key={status}>
            <span className="hr-status-donut-swatch" style={{ background: STATUS_COLOR[status] || 'var(--text-secondary)' }} />
            <span>{STATUS_LABEL[status] || status}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default AttendanceTrendChart;
