// A simple one-hue magnitude list (department headcount, role counts, ...) - bar length is the only encoding that
// varies, so a single color is correct here: identity comes from the direct label beside each bar, not from hue.
export const MagnitudeBarList = ({ rows, color = 'var(--primary, #2563EB)', format = (v) => v }) => {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="hr-mag-bar-list">
      {rows.map((r) => (
        <div className="hr-mag-bar-row" key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <span className="hr-mag-bar-label">{r.label}</span>
          <div className="hr-mag-bar-track">
            <div className="hr-mag-bar-fill" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
          <span className="hr-mag-bar-value" style={format === undefined ? undefined : { flexBasis: 'auto', minWidth: 24, whiteSpace: 'nowrap' }}>{r.display ?? format(r.value)}</span>
        </div>
      ))}
    </div>
  );
};

export default MagnitudeBarList;
