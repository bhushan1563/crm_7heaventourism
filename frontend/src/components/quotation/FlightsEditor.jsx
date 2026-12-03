import React from 'react';
import { Plane, Plus, Printer, Trash2 } from 'lucide-react';
import { FLIGHT_TYPES } from '../../config';
import { toInputDate } from '../../utils/dateHelper';
import LazyRichTextEditor from '../LazyRichTextEditor';
import PhotoGallery from '../PhotoGallery';

const blankFlight = (index) => ({
  flightType: index === 0 ? 'Departure' : 'Return',
  departureDate: '',
  route: '',
  cabinClass: 'Economy - Normal',
  airline: 'Indigo',
  flightNumber: '',
  operatedBy: 'Operated by: Indigo',
  fromAirport: '',
  depTime: '',
  depDate: '',
  depTerminal: '',
  duration: '',
  flightStop: 'Non-stop',
  toAirport: '',
  arrTime: '',
  arrDate: '',
  arrTerminal: '',
  baggageCheckIn: '15 kg',
  baggageCabin: '7 kg'
});

/**
 * Shared Flights & Ticket Screenshots editor used by both QuotationBuilderPage and ConfirmationEditorPage.
 */
export const FlightsEditor = ({
  data,
  onChange,
  onPrintVoucher,
  canDownload = true,
  readOnly = false
}) => {
  const flightDetails = data?.flightDetails || [];
  const flightImages = data?.flightImages || [];
  const asPerFlightTicket = Boolean(data?.asPerFlightTicket);

  const handleAddFlight = () => {
    onChange({ flightDetails: [...flightDetails, blankFlight(flightDetails.length)] });
  };

  const handleRemoveFlight = (index) => {
    onChange({ flightDetails: flightDetails.filter((_, i) => i !== index) });
  };

  const handleUpdateFlight = (index, patch) => {
    onChange({ flightDetails: flightDetails.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
  };

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Flight Tickets &amp; Route Configuration
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Configure airline segments or toggle &apos;As per flight ticket&apos; mode
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {onPrintVoucher && (
            <button
              type="button"
              onClick={onPrintVoucher}
              disabled={!canDownload}
              className="btn btn-secondary btn-sm"
              title={canDownload ? 'Print Flight Voucher' : 'You do not have the Download right, so printing is not available'}
            >
              <Printer size={14} />
              <span>Print Voucher</span>
            </button>
          )}

          {!readOnly && !asPerFlightTicket && (
            <button type="button" onClick={handleAddFlight} className="btn btn-outline-azure btn-sm">
              <Plus size={14} />
              <span>Add Segment</span>
            </button>
          )}
        </div>
      </div>

      {/* Screenshots of the flight: pasted or chosen here instead of typing every segment */}
      <div style={{ padding: '14px 16px', borderRadius: '10px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
        <PhotoGallery
          photos={flightImages}
          onChange={(next) => onChange({ flightImages: next })}
          purpose="quotation"
          max={6}
          readOnly={readOnly}
          label="Flight screenshots"
          help="Instead of typing the flight, take a screenshot of the ticket or of the airline's page and paste it here (Ctrl+V), or choose or drop the image. It is shown on the flights page and in its PDF."
        />
      </div>

      {/* Mode Toggle */}
      <div
        style={{
          padding: '12px 16px',
          borderRadius: '10px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px'
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Plane size={15} style={{ color: 'var(--fg-0EA5E9)' }} />
            <span>Flight Presentation Mode</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => onChange({ asPerFlightTicket: false })}
            className={`btn btn-sm ${!asPerFlightTicket ? 'btn-primary' : 'btn-ghost'}`}
          >
            Route Cards ({flightDetails.length})
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => onChange({ asPerFlightTicket: true })}
            className={`btn btn-sm ${asPerFlightTicket ? 'btn-primary' : 'btn-ghost'}`}
          >
            As Per Flight Ticket
          </button>
        </div>
      </div>

      {asPerFlightTicket ? (
        <div
          style={{
            padding: '16px',
            borderRadius: '10px',
            backgroundColor: 'rgba(2, 132, 199, 0.06)',
            border: '1.5px solid #0284c7',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}
        >
          <label className="form-label" style={{ fontWeight: 700, color: 'var(--fg-0284C7)' }}>
            Flight Ticket Statement &amp; Notes to Guest
          </label>
          <LazyRichTextEditor
            value={data?.flightTicketNote || ''}
            onChange={(flightTicketNote) => onChange({ flightTicketNote })}
            maxLength={500}
            minHeight={80}
            disabled={readOnly}
            ariaLabel="Flight ticket statement and notes to guest"
            placeholder="Flight details will be as per confirmed flight ticket."
          />
          <div className="form-group" style={{ marginTop: '6px' }}>
            <label className="form-label">Flight Ticket Document / URL (Optional)</label>
            <input
              type="url"
              className="form-input"
              disabled={readOnly}
              placeholder="https://drive.google.com/file/... or URL to PDF"
              value={data?.flightTicketUrl || ''}
              onChange={(e) => onChange({ flightTicketUrl: e.target.value })}
            />
          </div>
        </div>
      ) : (
        flightDetails.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '30px 16px',
              borderRadius: '10px',
              border: '1px dashed var(--border-subtle)',
              fontSize: '0.85rem',
              color: 'var(--text-muted)'
            }}
          >
            {flightImages.length
              ? "The flights page shows the screenshots above. You can also click 'Add Segment' to type a flight."
              : "No flight segments added. Paste a screenshot above, click 'Add Segment', or switch to 'As per flight ticket' mode."}
          </div>
        ) : (
          flightDetails.map((f, idx) => (
            <div
              key={idx}
              style={{
                padding: '12px',
                borderRadius: '10px',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-F8FAFC)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, color: 'var(--fg-0284C7)', fontSize: '0.85rem' }}>
                  Flight #{idx + 1}: {f.flightType || 'Segment'}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleRemoveFlight(idx)}
                    className="btn btn-danger btn-sm btn-icon"
                    title="Delete Flight"
                    aria-label={`Delete flight ${idx + 1}`}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <div>
                  <label className="form-label">Flight Type</label>
                  <select
                    className="form-select"
                    disabled={readOnly}
                    value={f.flightType || 'Departure'}
                    onChange={(e) => handleUpdateFlight(idx, { flightType: e.target.value })}
                  >
                    {FLIGHT_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="form-label">Airline Name</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    value={f.airline || ''}
                    placeholder="e.g. Indigo"
                    onChange={(e) => handleUpdateFlight(idx, { airline: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Flight Number</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    value={f.flightNumber || ''}
                    placeholder="e.g. 6E 6805"
                    onChange={(e) => handleUpdateFlight(idx, { flightNumber: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <label className="form-label">Departure Airport</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    placeholder="e.g. AMD - Ahmedabad"
                    value={f.fromAirport || ''}
                    onChange={(e) => handleUpdateFlight(idx, { fromAirport: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Arrival Airport</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    placeholder="e.g. VNS - Varanasi"
                    value={f.toAirport || ''}
                    onChange={(e) => handleUpdateFlight(idx, { toAirport: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))', gap: '8px' }}>
                <div>
                  <label className="form-label">Dep. Date</label>
                  <input
                    type="date"
                    className="form-input"
                    disabled={readOnly}
                    value={toInputDate(f.depDate || f.departureDate)}
                    onChange={(e) => handleUpdateFlight(idx, { depDate: e.target.value, departureDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Arr. Date</label>
                  <input
                    type="date"
                    className="form-input"
                    disabled={readOnly}
                    value={toInputDate(f.arrDate)}
                    onChange={(e) => handleUpdateFlight(idx, { arrDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Dep. Time</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    placeholder="11:20"
                    value={f.depTime || ''}
                    onChange={(e) => handleUpdateFlight(idx, { depTime: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Arr. Time</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    placeholder="13:10"
                    value={f.arrTime || ''}
                    onChange={(e) => handleUpdateFlight(idx, { arrTime: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Duration</label>
                  <input
                    type="text"
                    className="form-input"
                    disabled={readOnly}
                    placeholder="01H:50M"
                    value={f.duration || ''}
                    onChange={(e) => handleUpdateFlight(idx, { duration: e.target.value })}
                  />
                </div>
              </div>
            </div>
          ))
        )
      )}
    </div>
  );
};

export default FlightsEditor;

