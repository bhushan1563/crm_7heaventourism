import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Ban, Building2, Calendar, Car, ClipboardList, Eye, IndianRupee, Lock, Plane, RefreshCw, Save, Send, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import confirmationService from '../services/confirmationService';
import { getErrorMessage } from '../services/api';
import ConfirmDialog from '../components/ConfirmDialog';
import PageLoader from '../components/PageLoader';
import BookingEditor from '../components/confirmation/BookingEditor';
import ConfirmationHotelsEditor from '../components/confirmation/ConfirmationHotelsEditor';
import ConfirmationPricingEditor from '../components/confirmation/ConfirmationPricingEditor';
import CancelBookingDialog from '../components/confirmation/CancelBookingDialog';
import ConfirmationPreview from '../components/confirmation/ConfirmationPreview';
import ShareConfirmationDialog from '../components/confirmation/ShareConfirmationDialog';
import ItineraryEditor from '../components/quotation/ItineraryEditor';
import FlightsEditor from '../components/quotation/FlightsEditor';
import VehiclesEditor from '../components/quotation/VehiclesEditor';
import VisaEditor from '../components/quotation/VisaEditor';
import ItineraryPicker from '../components/itinerary/ItineraryPicker';
import { insertItinerary, mergeLines, plainLines } from '../utils/itineraryInsert';
import { printFlightVoucher } from '../utils/quotationPdfGenerator';
import { isLandService } from '../utils/landService';
import { isVisa } from '../utils/visa';
import { balanceOf, bookingErrors, bookingPayload, durationText, firstErrorKey, formFromConfirmation, quotationOf } from '../utils/confirmation';
import { formatDate } from '../utils/dateHelper';
import { addressLine } from '../utils/hotelStay';
import './itineraries.css';
import '../components/confirmation/confirmation.css';

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

const tabsForConfirmation = (record) => {
  const type = record?.quotationType || record?.quote?.quotationType || 'Package';
  if (isLandService({ quotationType: type })) {
    return [
      { id: 'booking', label: 'Booking & Payment', icon: ClipboardList },
      { id: 'vehicles', label: 'Vehicles & Rates', icon: Car },
      { id: 'itinerary', label: 'Itinerary', icon: Calendar },
      { id: 'flights', label: 'Flights', icon: Plane }
    ];
  }
  if (isVisa({ quotationType: type })) {
    return [
      { id: 'booking', label: 'Booking & Payment', icon: ClipboardList },
      { id: 'visa', label: 'Visa & Documents', icon: ShieldAlert },
      { id: 'visaFees', label: 'Visa Fees & Inclusions', icon: IndianRupee }
    ];
  }
  return [
    { id: 'booking', label: 'Booking & Payment', icon: ClipboardList },
    { id: 'hotels', label: 'Hotels & Inclusions', icon: Building2 },
    { id: 'itinerary', label: 'Itinerary', icon: Calendar },
    { id: 'flights', label: 'Flights', icon: Plane },
    { id: 'pricing', label: 'Pricing Breakdown', icon: IndianRupee }
  ];
};

const tabOfError = (key) => {
  if (key === 'quote-priceTables') return 'pricing';
  if (key === 'quote-landService') return 'vehicles';
  if (key === 'quote-visa') return 'visa';
  return 'booking';
};

export const ConfirmationEditorPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, can, canEditRecord } = useAuth();
  const { showToast } = useToast();

  const [record, setRecord] = useState(null);
  const [form, setForm] = useState(() => formFromConfirmation(null));
  const [snapshot, setSnapshot] = useState('');
  const [activeTab, setActiveTab] = useState('booking');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [dialog, setDialog] = useState(null); // 'leave' | 'reload' | 'cancel'
  const [previewing, setPreviewing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [itineraryPickerOpen, setItineraryPickerOpen] = useState(false);
  const heldId = useRef(null);

  const quotationType = record?.quotationType || record?.quote?.quotationType || 'Package';

  const apply = useCallback((data) => {
    heldId.current = data._id;
    const next = formFromConfirmation(data);
    const qType = data.quotationType || data.quote?.quotationType || 'Package';
    setRecord(data);
    setForm(next);
    setSnapshot(JSON.stringify(bookingPayload(next, qType)));
    setErrors({});
    setServerError('');
    setConflict(false);
  }, []);

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await confirmationService.get(id);
      if (res.success) apply(res.data);
      else setLoadError(res.message || 'This confirmation could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'This confirmation could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [id, apply]);

  useEffect(() => {
    if (heldId.current !== id) loadRecord();
  }, [id, loadRecord]);

  const dirty = useMemo(() => Boolean(record) && JSON.stringify(bookingPayload(form, quotationType)) !== snapshot, [form, snapshot, record, quotationType]);

  // The browser's own "leave this page?" prompt covers closing the tab and reloading.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const cancelled = record?.status === 'Cancelled';
  const readOnly = !record || cancelled || !canEditRecord('confirmations', record);

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    if (Object.keys(errors).length) setErrors({}); // the next save checks everything again
  };

  const setQuoteDetails = (patch) => {
    setForm((f) => ({ ...f, quoteDetails: { ...(f.quoteDetails || {}), ...patch } }));
    if (Object.keys(errors).length) setErrors({});
  };

  const handleInsertItinerary = (itinerary, { mode, copyLists }) => {
    const qd = form.quoteDetails || {};
    const result = insertItinerary(qd.itinerary || [], itinerary, mode);
    if (!result.ok) return result;
    const pd = qd.packageDetails || {};
    const qn = form.quoteNotes || {};
    setForm((f) => ({
      ...f,
      quoteDetails: {
        ...(f.quoteDetails || {}),
        itinerary: result.days,
        ...(copyLists ? { packageDetails: { ...pd, inclusions: mergeLines(pd.inclusions, plainLines(itinerary.inclusions)) } } : {})
      },
      ...(copyLists ? { quoteNotes: { ...qn, exclusions: mergeLines(qn.exclusions, plainLines(itinerary.exclusions)) } } : {})
    }));
    showToast(`Added ${result.added} ${result.added === 1 ? 'day' : 'days'} from "${itinerary.title}".`, 'success');
    return { ok: true };
  };

  const save = async () => {
    const found = bookingErrors(form, quotationType);
    setErrors(found);
    const count = Object.keys(found).length;
    if (count) {
      showToast(count === 1 ? 'Please fix the highlighted field before saving.' : `Please fix the ${count} highlighted fields before saving.`, 'warning');
      const key = firstErrorKey(found, form);
      if (key) {
        const targetTab = tabOfError(key);
        if (targetTab !== activeTab) setActiveTab(targetTab);
        setTimeout(() => document.getElementById(key)?.focus(), 0);
      }
      return;
    }
    setSaving(true);
    setServerError('');
    try {
      const res = await confirmationService.update(id, { ...bookingPayload(form, quotationType), updatedAt: record.updatedAt });
      if (res.success) {
        showToast(res.message || 'Booking details saved.', 'success');
        apply(res.data);
      } else {
        setServerError(res.message || 'The booking details could not be saved.');
        if (/while you were editing/i.test(res.message || '')) setConflict(true);
        showToast(res.message || 'The booking details could not be saved.', 'error');
      }
    } catch (err) {
      const message = getErrorMessage(err, 'The booking details could not be saved. Your changes are still on this page; please try again.');
      setServerError(message);
      showToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const cancelBooking = async (reason) => {
    setCancelling(true);
    try {
      const res = await confirmationService.cancel(id, reason);
      if (res.success) {
        showToast(res.message || 'The booking was cancelled.', 'success');
        apply(res.data);
        setDialog(null);
      } else {
        showToast(res.message || 'The booking could not be cancelled.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'The booking could not be cancelled.'), 'error');
    } finally {
      setCancelling(false);
    }
  };

  const goBack = () => (dirty ? setDialog('leave') : navigate('/confirmations'));

  if (loading) return <PageLoader label="Loading the booking…" />;
  if (loadError || !record) {
    return (
      <div className="itin-state" role="alert">
        <AlertCircle size={32} aria-hidden="true" />
        <h3>This booking cannot be opened</h3>
        <p>{loadError || 'It could not be loaded.'}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-outline" onClick={() => navigate('/confirmations')}>
            <ArrowLeft size={14} /> Back to confirmations
          </button>
          <button type="button" className="btn btn-outline" onClick={loadRecord}>
            <RefreshCw size={14} /> Try again
          </button>
        </div>
      </div>
    );
  }

  const balance = balanceOf(form.payment);
  const lockedForYou = !cancelled && !canEditRecord('confirmations', record);
  const qd = form.quoteDetails || {};
  const liveHotels = Array.isArray(qd.packageDetails?.hotels) ? qd.packageDetails.hotels : [];
  const liveInclusions = (Array.isArray(qd.packageDetails?.inclusions) ? qd.packageDetails.inclusions : []).filter(Boolean);
  const liveItinerary = Array.isArray(qd.itinerary) ? qd.itinerary : [];
  const livePricing = qd.pricing || record.quote?.pricing || {};
  const tabs = tabsForConfirmation(record);
  const tabErrors = new Set(Object.keys(errors).map(tabOfError));
  const virtualQuotation = { ...(record.quote || {}), quotationType, duration: form.duration, paxDetails: form.paxDetails, ...qd };

  return (
    <div className="itin-page itin-editor">
      <div className="page-header animate-fade-in">
        <div className="page-header-text">
          <button type="button" className="itin-back" onClick={goBack}>
            <ArrowLeft size={14} /> Confirmations
          </button>
          <div className="page-title-row">
            <h2 className="page-title">{record.confirmationNo}</h2>
            <span className={`cf-badge ${cancelled ? 'is-cancelled' : 'is-confirmed'}`}>{record.status}</span>
            {dirty && <span className="itin-dirty">Unsaved changes</span>}
          </div>
          <p className="page-subtitle">{form.clientName || record.clientName} · {form.destination || record.destination}</p>
        </div>
        <div className="page-actions">
          {!isVisa({ quotationType }) && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setActiveTab('itinerary')}
              title="Edit the day-by-day tour itinerary"
            >
              <Calendar size={15} /> <span>Edit Itinerary</span>
            </button>
          )}
          <button type="button" className="btn btn-outline-azure" onClick={() => setPreviewing(true)}>
            <Eye size={15} /> <span>Preview &amp; PDF</span>
          </button>
          {!cancelled && can('confirmations', 'canDownload') && (
            <button type="button" className="btn btn-primary" onClick={() => setSharing(true)} disabled={dirty} title={dirty ? 'Save your changes first, so the client gets what is on this page' : 'Send the confirmation to the client by WhatsApp or e-mail'}>
              <Send size={15} /> <span>Send to client</span>
            </button>
          )}
          {!cancelled && !readOnly && can('confirmations', 'canUpdate') && (
            <button type="button" className="btn btn-outline cf-cancel-btn" onClick={() => setDialog('cancel')}>
              <Ban size={15} /> <span>Cancel booking</span>
            </button>
          )}
        </div>
      </div>

      {cancelled && (
        <div className="cf-banner is-cancelled" role="status">
          <Ban size={16} aria-hidden="true" />
          <span>
            Cancelled{record.cancelledAt ? ` on ${formatDate(record.cancelledAt)}` : ''}{record.cancelledByName ? ` by ${record.cancelledByName}` : ''}: {record.cancelReason}. This record is kept for reference and can no longer be changed.
          </span>
        </div>
      )}
      {lockedForYou && (
        <div className="itin-alert" role="status">
          <Lock size={16} aria-hidden="true" />
          <span>Confirmed bookings can only be changed by the people assigned to them, or an Admin. You can look at everything here.</span>
        </div>
      )}
      {serverError && (
        <div className="itin-alert cf-alert-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{serverError}</span>
          {conflict && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setDialog('reload')}>
              <RefreshCw size={13} /> Load the latest version
            </button>
          )}
        </div>
      )}

      <dl className="glass-panel cf-summary">
        <div><dt>Client</dt><dd>{form.clientName || record.clientName}</dd></div>
        <div><dt>Guests</dt><dd>{form.paxDetails || '–'}</dd></div>
        <div><dt>Destination</dt><dd>{form.destination || record.destination}{form.optionName ? ` (${form.optionName})` : ''}</dd></div>
        {form.duration && <div><dt>Duration</dt><dd>{durationText(form.duration)}</dd></div>}
        <div><dt>Travel date</dt><dd>{form.travelDate ? formatDate(form.travelDate) : 'Not set'}</dd></div>
        <div><dt>Quotation</dt><dd>{can('quotations', 'canRead') ? <Link to={`/quotations/${record.quotationId}/edit`}>{record.quotationNo}</Link> : record.quotationNo}</dd></div>
        {!isVisa({ quotationType }) && <div><dt>Itinerary</dt><dd><button type="button" className="cf-link" onClick={() => setActiveTab('itinerary')}>{liveItinerary.length ? `${liveItinerary.length} Days` : 'Edit itinerary'}</button></dd></div>}
        <div><dt>Total</dt><dd>{money(form.payment.totalAmount)}</dd></div>
        <div><dt>Received</dt><dd>{money(form.payment.received)}</dd></div>
        <div><dt>Balance</dt><dd className={balance > 0 ? 'cf-owing' : 'cf-clear'}>{balance > 0 ? money(balance) : (Number(form.payment.totalAmount) || 0) > 0 ? 'Fully paid' : '–'}</dd></div>
        <div><dt>Confirmed</dt><dd>{record.confirmedAt ? formatDate(record.confirmedAt) : '–'}{record.createdByName ? ` by ${record.createdByName}` : ''}</dd></div>
      </dl>

      {/* Live overview of the booking's sold items (reflects unsaved edits, with quick shortcuts to each editable tab) */}
      {record.quote && (liveHotels.length > 0 || livePricing?.grandTotal > 0 || liveInclusions.length > 0 || liveItinerary.length > 0) && (
        <section className="glass-panel cf-quote-snapshot">
          <div className="cf-quote-snapshot-head">
            <h3 className="edit-section-title">Quotation snapshot</h3>
            <span className="edit-hint" style={{ margin: 0 }}>Overview of stays, pricing, inclusions and itinerary — use the tabs below to edit anything directly.</span>
          </div>
          {livePricing?.grandTotal > 0 && (
            <dl className="cf-quote-pricing">
              {livePricing.totalCostPerPerson > 0 && <div><dt>Per person</dt><dd>{money(livePricing.totalCostPerPerson)}</dd></div>}
              <div><dt>Grand total</dt><dd>{money(livePricing.grandTotal)}</dd></div>
              {form.paxDetails && <div><dt>Pax</dt><dd>{form.paxDetails}</dd></div>}
            </dl>
          )}
          {liveHotels.length > 0 && (
            <div className="cf-quote-hotels">
              {liveHotels.map((stay, i) => (
                <div className="cf-quote-hotel" key={i}>
                  <div className="cf-quote-hotel-name">
                    {stay.hotelName || `Hotel ${i + 1}`}
                    {stay.starRating && <small> · {stay.starRating}</small>}
                    {stay.city && <small> · {stay.city}</small>}
                  </div>
                  <div className="cf-quote-hotel-meta">
                    {stay.nights && <span>🌙 {stay.nights}</span>}
                    {stay.roomCategory && <span>🛏 {stay.roomCategory}</span>}
                    {stay.mealPlan && <span>🍽 {stay.mealPlan}</span>}
                    {stay.checkInDate && <span>In: {formatDate(stay.checkInDate)}</span>}
                    {stay.checkOutDate && <span>Out: {formatDate(stay.checkOutDate)}</span>}
                    {addressLine(stay) && <span>📍 {addressLine(stay)}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {liveInclusions.length > 0 && (
            <div className="cf-quote-inclusions">
              <div className="cf-quote-inclusions-title">Inclusions</div>
              <ul className="cf-quote-inclusions-list">
                {liveInclusions.map((inc, i) => (
                  <li key={i} className="cf-quote-inclusion-item">
                    <span className="cf-quote-check">✓</span>
                    <span>{inc}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {liveItinerary.length > 0 && (
            <div className="cf-quote-inclusions" style={{ marginTop: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <div className="cf-quote-inclusions-title" style={{ margin: 0 }}>
                  Itinerary ({liveItinerary.length} Days)
                </div>
                {!cancelled && (
                  <button
                    type="button"
                    className="btn btn-outline btn-xs"
                    onClick={() => setActiveTab('itinerary')}
                    style={{ fontSize: '11px', padding: '2px 8px' }}
                  >
                    <Calendar size={12} style={{ marginRight: '4px' }} /> Edit itinerary
                  </button>
                )}
              </div>
              <ul className="cf-quote-inclusions-list" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '8px' }}>
                {liveItinerary.map((day, i) => (
                  <li key={i} className="cf-quote-inclusion-item" style={{ alignItems: 'flex-start' }}>
                    <span className="cf-quote-check" style={{ color: 'var(--primary, #0284c7)' }}>📅</span>
                    <span><strong>{day.dayNumber || `Day ${i + 1}`}:</strong> {day.title || 'Sightseeing & Tour'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <nav className="cf-tabs" aria-label="Confirmation sections">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={`cf-tab${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{tab.label}</span>
              {tabErrors.has(tab.id) && <span className="cf-tab-dot" title="Has errors" />}
            </button>
          );
        })}
      </nav>

      {activeTab === 'booking' && (
        <BookingEditor
          form={form}
          errors={errors}
          onChange={set}
          readOnly={readOnly}
          hotels={liveHotels}
          onEditHotels={!isLandService({ quotationType }) && !isVisa({ quotationType }) ? () => setActiveTab('hotels') : undefined}
        />
      )}

      {activeTab === 'hotels' && (
        <ConfirmationHotelsEditor
          form={form}
          quotationType={quotationType}
          errors={errors}
          onChange={set}
          canReadHotels={can('hotels', 'canRead')}
          readOnly={readOnly}
        />
      )}

      {activeTab === 'vehicles' && (
        <div className="glass-panel edit-section" style={{ pointerEvents: readOnly ? 'none' : 'auto', opacity: readOnly ? 0.75 : 1 }}>
          {errors['quote-landService'] && <p className="field-error" id="quote-landService" role="alert">{errors['quote-landService']}</p>}
          <VehiclesEditor quotation={virtualQuotation} onChange={setQuoteDetails} />
        </div>
      )}

      {(activeTab === 'visa' || activeTab === 'visaFees') && (
        <div className="glass-panel edit-section" style={{ pointerEvents: readOnly ? 'none' : 'auto', opacity: readOnly ? 0.75 : 1 }}>
          {errors['quote-visa'] && <p className="field-error" id="quote-visa" role="alert">{errors['quote-visa']}</p>}
          <VisaEditor quotation={virtualQuotation} section={activeTab === 'visa' ? 'details' : 'fees'} onChange={setQuoteDetails} />
        </div>
      )}

      {activeTab === 'itinerary' && (
        <div className="glass-panel edit-section">
          <ItineraryEditor
            itinerary={liveItinerary}
            endOfTourNote={qd.endOfTourNote ?? '***End of the Tour***'}
            quotationType={quotationType}
            canReadLibrary={can('itineraries', 'canRead')}
            onOpenLibrary={() => setItineraryPickerOpen(true)}
            onChangeItinerary={(itinerary) => setQuoteDetails({ itinerary })}
            onChangeEndOfTourNote={(endOfTourNote) => setQuoteDetails({ endOfTourNote })}
            readOnly={readOnly}
          />
        </div>
      )}

      {activeTab === 'flights' && (
        <div className="glass-panel edit-section">
          <FlightsEditor
            data={qd}
            canDownload={can('confirmations', 'canDownload')}
            onPrintVoucher={() => printFlightVoucher(quotationOf(record, form))}
            onChange={setQuoteDetails}
            readOnly={readOnly}
          />
        </div>
      )}

      {activeTab === 'pricing' && (
        <ConfirmationPricingEditor
          form={form}
          quotationType={quotationType}
          errors={errors}
          onChange={set}
          readOnly={readOnly}
        />
      )}

      <div className="edit-bar" role="region" aria-label="Save">
        <span className={`edit-bar-status${dirty ? ' is-dirty' : ''}`}>{dirty ? 'You have unsaved changes' : readOnly ? 'Read only' : 'All changes saved'}</span>
        <button type="button" className="btn btn-outline" onClick={goBack}>
          {dirty ? 'Cancel' : 'Back to the list'}
        </button>
        {!readOnly && (
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save changes'}
          </button>
        )}
      </div>

      <ConfirmationPreview confirmation={record} form={form} isOpen={previewing} onClose={() => setPreviewing(false)} />
      {sharing && (
        <ShareConfirmationDialog
          confirmation={record}
          isOpen
          onClose={() => setSharing(false)}
          canEdit={!readOnly && can('confirmations', 'canUpdate')}
          onContactSaved={(patch, updated) => updated && apply(updated)}
          senderName={user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : ''}
          senderNumber={user?.senderNumber || ''}
        />
      )}
      <ItineraryPicker
        isOpen={itineraryPickerOpen}
        onClose={() => setItineraryPickerOpen(false)}
        currentDayCount={liveItinerary.length}
        onInsert={handleInsertItinerary}
      />
      <CancelBookingDialog confirmation={record} isOpen={dialog === 'cancel'} onClose={() => setDialog(null)} onConfirm={cancelBooking} busy={cancelling} />
      <ConfirmDialog
        isOpen={dialog === 'leave'}
        onClose={() => setDialog(null)}
        onConfirm={() => navigate('/confirmations')}
        isDanger
        title="Leave without saving?"
        message="You have changes that are not saved. If you leave now they will be lost."
        confirmText="Leave without saving"
        cancelText="Keep editing"
      />
      <ConfirmDialog
        isOpen={dialog === 'reload'}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          setDialog(null);
          loadRecord();
        }}
        isDanger
        title="Load the latest version?"
        message="Someone else saved this booking while you were editing. Loading their version replaces what is on this page, including your unsaved changes."
        confirmText="Load the latest version"
        cancelText="Keep my version"
      />
    </div>
  );
};

export default ConfirmationEditorPage;
