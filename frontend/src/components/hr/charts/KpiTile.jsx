import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import Sparkline from './Sparkline';

/**
 * A headline metric card: label, big value, an optional delta badge ("+2 vs last month", "+3%"), and an optional
 * trend sparkline - the Keka/Zoho-style KPI tile, reused on both the dashboard and Reports so the same metric
 * always looks the same way. `deltaGoodDirection` ('up' | 'down') colors a rise green or red; omit it for a
 * metric with no inherent "good" direction (e.g. leave rate) and the badge stays neutral gray either way - color
 * is never the only signal, the arrow glyph and +/- sign carry the same meaning.
 */
export const KpiTile = ({ label, value, sub, delta, deltaSuffix = '%', deltaGoodDirection, sparkValues, color = 'var(--primary, #2563EB)', icon: Icon }) => {
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta);
  const isFlat = hasDelta && delta === 0;
  const isUp = hasDelta && delta > 0;
  const isGood = hasDelta && !isFlat && deltaGoodDirection && (deltaGoodDirection === 'up' ? delta > 0 : delta < 0);
  const deltaClass = isFlat || !deltaGoodDirection ? 'is-flat' : isGood ? 'is-good' : 'is-bad';

  return (
    <div className="hr-kpi-tile">
      <div className="hr-kpi-tile-top">
        <span className="hr-kpi-tile-label">
          {Icon && (
            <span className="hr-kpi-tile-icon" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}>
              <Icon size={14} />
            </span>
          )}
          {label}
        </span>
        {hasDelta && (
          <span className={`hr-kpi-tile-delta ${deltaClass}`}>
            {!isFlat && (isUp ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />)}
            {isUp && '+'}{delta}{deltaSuffix}
          </span>
        )}
      </div>
      <div className="hr-kpi-tile-value">{value}</div>
      <div className="hr-kpi-tile-bottom">
        {sub && <span className="hr-kpi-tile-sub">{sub}</span>}
        {sparkValues && <Sparkline values={sparkValues} color={color} />}
      </div>
    </div>
  );
};

export default KpiTile;
