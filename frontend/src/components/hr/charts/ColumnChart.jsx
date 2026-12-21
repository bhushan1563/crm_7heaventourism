// Vertical bars for a short series (arrivals by time, late arrivals per day, payroll by month, hours per day).
// Each bar is labelled by hover/focus text and the axis shows every n-th label, so a long series stays readable.
export const ColumnChart = ({ data, color = 'var(--primary, #2563EB)', height = 150, format = (v) => String(v), ariaLabel, valueLabels }) => {
  if (!data || data.length === 0) return null;
  const max = Math.max(1, ...data.map((d) => d.value));
  const every = Math.max(1, Math.ceil(data.length / 8));
  const showValues = valueLabels ?? data.length <= 12;
  return (
    <figure className="hr-col-chart" aria-label={ariaLabel}>
      <div className="hr-col-chart-plot" style={{ height }}>
        <span className="hr-col-chart-max">{format(max)}</span>
        {data.map((d, i) => (
          <div className="hr-col-chart-col" key={`${d.label}-${i}`} title={`${d.title || d.label}: ${format(d.value)}`}>
            {showValues && d.value > 0 && <span className="hr-col-chart-val">{format(d.value)}</span>}
            <div className="hr-col-chart-bar" style={{ height: `${Math.max(d.value > 0 ? 3 : 0, (d.value / max) * 100)}%`, background: d.color || color }} />
          </div>
        ))}
      </div>
      <div className="hr-col-chart-axis" aria-hidden="true">
        {data.map((d, i) => <span key={`${d.label}-${i}`}>{i % every === 0 ? d.label : ''}</span>)}
      </div>
    </figure>
  );
};

export default ColumnChart;
