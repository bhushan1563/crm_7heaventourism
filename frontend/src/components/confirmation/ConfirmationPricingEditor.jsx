import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { tablesOf, tableTotal, tableHasData, usesPriceTables, withTables } from '../../utils/priceTables';
import PriceTablesEditor from '../quotation/PriceTablesEditor';
import FormattedLine from '../quotation/FormattedLine';
import LazyRichTextEditor from '../LazyRichTextEditor';
import { noteMismatchWarning } from '../../utils/pricingNote';

const money = (n) => `Rs ${(Number(n) || 0).toLocaleString('en-IN')}`;

const getPaxNumber = (paxStr) => {
  const m = String(paxStr || '').match(/\d+/);
  return m ? Math.max(1, parseInt(m[0], 10)) : 1;
};

/**
 * Editable pricing breakdown shown on the confirmation voucher when "Show the prices on the confirmation voucher" is turned on.
 * Supports both pricing tables (`priceTables`) and legacy per-person price lists (`pricing.items`), plus a button to copy the
 * calculated Grand Total into the Booking Payment total.
 */
export const ConfirmationPricingEditor = ({
  form,
  quotationType = 'Package',
  errors = {},
  onChange,
  readOnly = false
}) => {
  const qd = form.quoteDetails || {};
  const pricing = qd.pricing && typeof qd.pricing === 'object' ? qd.pricing : {};
  const pricingItems = Array.isArray(pricing.items) ? pricing.items : [];
  const virtualQuotation = {
    quotationType,
    duration: form.duration,
    paxDetails: form.paxDetails,
    priceTables: qd.priceTables || []
  };
  const hasTables = usesPriceTables(virtualQuotation);

  const setPricing = (patch) => onChange({ quoteDetails: { ...qd, pricing: { ...pricing, ...patch } } });

  const recalcFromItems = (nextItems) => {
    const pax = getPaxNumber(form.paxDetails);
    const totalPerPerson = nextItems.reduce((sum, item) => sum + (item.isIncluded !== false ? Number(item.costPerPerson) || 0 : 0), 0);
    const grandTotal = Math.round(totalPerPerson * pax * 100) / 100;
    const pkg = nextItems.find((i) => i.id === 'pkg');
    const air = nextItems.find((i) => i.id === 'air');
    const oth = nextItems.find((i) => i.id === 'oth');
    setPricing({
      items: nextItems,
      ...(pkg ? { packageCostPerPerson: Number(pkg.costPerPerson) || 0, packageCostNote: pkg.note || '' } : {}),
      ...(air ? { airfareCostPerPerson: Number(air.costPerPerson) || 0, airfareCostNote: air.note || '' } : {}),
      ...(oth ? { otherCostPerPerson: Number(oth.costPerPerson) || 0, otherCostNote: oth.note || '' } : {}),
      totalCostPerPerson: Math.round(totalPerPerson * 100) / 100,
      grandTotal
    });
  };

  const activeTableTotal = hasTables
    ? tablesOf(virtualQuotation).filter(tableHasData).reduce((sum, t) => sum + tableTotal(t, virtualQuotation), 0)
    : Number(pricing.grandTotal) || 0;

  return (
    <div className="booking-editor animate-fade-in">
      <section className="glass-panel edit-section" aria-labelledby="cp-heading">
        <div className="edit-section-head">
          <div>
            <h3 id="cp-heading" className="edit-section-title">Voucher Pricing Breakdown</h3>
            <p className="edit-hint" style={{ margin: '2px 0 0' }}>
              Printed on the confirmation voucher only when &ldquo;Show the prices on the confirmation voucher&rdquo; is checked on the Booking &amp; Payment tab.
            </p>
          </div>
          {!readOnly && activeTableTotal > 0 && (
            <button
              type="button"
              className="btn btn-outline-azure btn-sm"
              onClick={() => onChange({ payment: { ...form.payment, totalAmount: activeTableTotal } })}
              title="Copy this pricing total into Payment Total amount"
            >
              <span>Sync Payment Total ({money(activeTableTotal)})</span>
            </button>
          )}
        </div>

        {errors['quote-priceTables'] && <p className="field-error" role="alert">{errors['quote-priceTables']}</p>}

        {hasTables ? (
          <div style={{ pointerEvents: readOnly ? 'none' : 'auto', opacity: readOnly ? 0.7 : 1 }}>
            <PriceTablesEditor
              tables={tablesOf(virtualQuotation)}
              quotation={virtualQuotation}
              onChange={(mine) => {
                const nextTables = withTables(virtualQuotation, mine);
                const filled = nextTables.filter((t) => tableHasData(t));
                const nextTotal = filled.length ? tableTotal(filled[0], virtualQuotation) : Number(pricing.grandTotal) || 0;
                onChange({
                  quoteDetails: {
                    ...qd,
                    priceTables: nextTables,
                    pricing: { ...pricing, grandTotal: nextTotal, totalCostNote: `Rs ${nextTotal.toLocaleString('en-IN')}` }
                  }
                });
              }}
            />
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>Pricing Components ({pricingItems.length})</span>
              {!readOnly && (
                <button
                  type="button"
                  className="btn btn-outline-azure btn-sm"
                  onClick={() => recalcFromItems([...pricingItems, { id: `addon_${Date.now()}`, name: 'Extra Service', costPerPerson: 0, note: 'Per person', isIncluded: true, type: 'per_person' }])}
                >
                  <Plus size={13} /> <span>Add Component</span>
                </button>
              )}
            </div>

            {pricingItems.length > 0 ? (
              <div className="be-rows">
                {pricingItems.map((item, idx) => (
                  <div key={item.id || idx} className="be-hotel" style={{ gap: '8px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr auto', gap: '8px', alignItems: 'end' }}>
                      <div>
                        <label className="form-label">Component Name</label>
                        <input type="text" className="form-input" disabled={readOnly} value={item.name || ''} onChange={(e) => recalcFromItems(pricingItems.map((x, k) => (k === idx ? { ...x, name: e.target.value } : x)))} />
                      </div>
                      <div>
                        <label className="form-label">Cost / Person (Rs)</label>
                        <input type="number" min={0} step="any" className="form-input" disabled={readOnly} value={item.costPerPerson ?? 0} onChange={(e) => recalcFromItems(pricingItems.map((x, k) => (k === idx ? { ...x, costPerPerson: Number(e.target.value) || 0 } : x)))} />
                      </div>
                      <div>
                        <label className="form-label">Note</label>
                        <input type="text" className="form-input" disabled={readOnly} value={item.note || ''} onChange={(e) => recalcFromItems(pricingItems.map((x, k) => (k === idx ? { ...x, note: e.target.value } : x)))} />
                      </div>
                      {!readOnly && (
                        <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => recalcFromItems(pricingItems.filter((_, k) => k !== idx))} title="Remove component" aria-label={`Remove pricing component ${idx + 1}`}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="be-pay-grid">
                <div className="form-group">
                  <label className="form-label">Total Per Person (Rs)</label>
                  <input type="number" min={0} step="any" className="form-input" disabled={readOnly} value={pricing.totalCostPerPerson ?? 0} onChange={(e) => setPricing({ totalCostPerPerson: Number(e.target.value) || 0 })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Grand Total (Rs)</label>
                  <input type="number" min={0} step="any" className="form-input" disabled={readOnly} value={pricing.grandTotal ?? 0} onChange={(e) => setPricing({ grandTotal: Number(e.target.value) || 0 })} />
                </div>
              </div>
            )}

            <div className="form-group">
              <label className="form-label">Total Banner Note (Printed in Document)</label>
              <FormattedLine
                value={pricing.totalCostNote || ''}
                placeholder="e.g. Rs 43,000 Per person (Incl of GST)"
                ariaLabel="Total banner note"
                maxLength={300}
                disabled={readOnly}
                onChange={(totalCostNote) => setPricing({ totalCostNote })}
              />
              {noteMismatchWarning(pricing) && (
                <p className="field-error" role="alert" style={{ marginTop: '4px' }}>{noteMismatchWarning(pricing)}</p>
              )}
            </div>

            <div className="form-group">
              <label className="form-label">Pricing Remarks</label>
              <LazyRichTextEditor
                value={pricing.notes || ''}
                onChange={(notes) => setPricing({ notes })}
                maxLength={1000}
                minHeight={70}
                disabled={readOnly}
                ariaLabel="Pricing remarks"
                placeholder="e.g. 50% advance upon confirmation..."
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default ConfirmationPricingEditor;

