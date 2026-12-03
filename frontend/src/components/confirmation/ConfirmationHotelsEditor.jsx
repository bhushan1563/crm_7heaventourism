import React, { useState } from 'react';
import { Building2, Hotel, Plus, Trash2 } from 'lucide-react';
import { HOTEL_STAR_RATINGS, MEAL_PLANS } from '../../config';
import { toInputDate } from '../../utils/dateHelper';
import { AMENITY_RULES } from '../../utils/hotel';
import { blankStay, stayFromHotel } from '../../utils/hotelStay';
import { blankHotelBooking } from '../../utils/confirmation';
import PhotoGallery from '../PhotoGallery';
import TagInput from '../itinerary/TagInput';
import HotelPicker from '../hotel/HotelPicker';
import FormattedLine from '../quotation/FormattedLine';
import RateTable from '../quotation/RateTable';

/**
 * Full editable Hotels, Room Allocation & Inclusions section for a confirmation.
 * Keeps `quoteDetails.packageDetails.hotels` and `hotelBookings` aligned by index whenever stays are added or removed.
 */
export const ConfirmationHotelsEditor = ({
  form,
  quotationType = 'Package',
  errors = {},
  onChange,
  canReadHotels = false,
  readOnly = false
}) => {
  const [pickerState, setPickerState] = useState(null); // null | { mode: 'new' } | { index: number }

  const qd = form.quoteDetails || {};
  const pd = qd.packageDetails || {};
  const hotels = Array.isArray(pd.hotels) ? pd.hotels : [];
  const inclusions = Array.isArray(pd.inclusions) ? pd.inclusions : [];
  const hotelBookings = form.hotelBookings || [];

  const updatePackageDetails = (patch) =>
    onChange({ quoteDetails: { ...qd, packageDetails: { ...pd, ...patch } } });

  const handleUpdateStay = (index, patch) => {
    const nextHotels = hotels.map((h, i) => (i === index ? { ...h, ...patch } : h));
    updatePackageDetails({ hotels: nextHotels });
  };

  const handleUpdateBooking = (index, patch) => {
    const nextBookings = hotels.map((_, i) => {
      const base = hotelBookings[i] || blankHotelBooking();
      return i === index ? { ...base, ...patch } : base;
    });
    onChange({ hotelBookings: nextBookings });
  };

  const handleAddStay = () => {
    onChange({
      quoteDetails: { ...qd, packageDetails: { ...pd, hotels: [...hotels, blankStay()] } },
      hotelBookings: [...hotelBookings, blankHotelBooking()]
    });
  };

  const handleRemoveStay = (index) => {
    onChange({
      quoteDetails: { ...qd, packageDetails: { ...pd, hotels: hotels.filter((_, i) => i !== index) } },
      hotelBookings: hotelBookings.filter((_, i) => i !== index)
    });
  };

  const handlePickHotel = (picked) => {
    const stayed = stayFromHotel(picked);
    const bookingSeed = {
      confirmationNo: '',
      contactNumber: stayed.contactNumber || '',
      checkInTime: stayed.checkInTime || '',
      checkOutTime: stayed.checkOutTime || ''
    };
    if (pickerState?.mode === 'new') {
      onChange({
        quoteDetails: { ...qd, packageDetails: { ...pd, hotels: [...hotels, stayed] } },
        hotelBookings: [...hotelBookings, bookingSeed]
      });
    } else if (typeof pickerState?.index === 'number') {
      const idx = pickerState.index;
      const existingStay = hotels[idx] || {};
      const existingBooking = hotelBookings[idx] || blankHotelBooking();
      const mergedStay = { ...stayed, nights: existingStay.nights || stayed.nights, checkInDate: existingStay.checkInDate || null, checkOutDate: existingStay.checkOutDate || null, noOfRooms: existingStay.noOfRooms || stayed.noOfRooms };
      const mergedBooking = {
        ...existingBooking,
        contactNumber: existingBooking.contactNumber || bookingSeed.contactNumber,
        checkInTime: existingBooking.checkInTime || bookingSeed.checkInTime,
        checkOutTime: existingBooking.checkOutTime || bookingSeed.checkOutTime
      };
      onChange({
        quoteDetails: { ...qd, packageDetails: { ...pd, hotels: hotels.map((h, i) => (i === idx ? mergedStay : h)) } },
        hotelBookings: hotels.map((_, i) => (i === idx ? mergedBooking : hotelBookings[i] || blankHotelBooking()))
      });
    }
    setPickerState(null);
  };

  const error = (key) => errors[key] && <p className="field-error" id={`error-${key}`} role="alert">{errors[key]}</p>;

  return (
    <div className="booking-editor animate-fade-in">
      <section className="glass-panel edit-section" aria-labelledby="ch-hotels">
        <div className="edit-section-head">
          <div>
            <h3 id="ch-hotels" className="edit-section-title">Hotels &amp; Stays <span className="edit-count">({hotels.length})</span></h3>
            <p className="edit-hint" style={{ margin: '2px 0 0' }}>
              Edit hotel name, dates, room category, meal plan, amenities, photos, and hotel confirmation details.
            </p>
          </div>
          {!readOnly && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {canReadHotels && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setPickerState({ mode: 'new' })}>
                  <Hotel size={14} /> <span>Choose from hotel list</span>
                </button>
              )}
              <button type="button" className="btn btn-outline-azure btn-sm" onClick={handleAddStay}>
                <Plus size={14} /> <span>Add Hotel Stay</span>
              </button>
            </div>
          )}
        </div>

        {hotels.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px 16px', borderRadius: '10px', border: '1px dashed var(--border-color)' }}>
            <Building2 size={28} style={{ color: 'var(--fg-0EA5E9)', opacity: 0.8 }} />
            <p className="edit-hint" style={{ marginTop: 8 }}>No hotel stays on this confirmation yet.</p>
          </div>
        ) : (
          <div className="be-rows">
            {hotels.map((h, idx) => {
              const b = hotelBookings[idx] || blankHotelBooking();
              return (
                <div className="be-hotel" key={idx} role="group" aria-label={`Hotel stay ${idx + 1}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="be-hotel-name">Stay #{idx + 1}{h.hotelName ? `: ${h.hotelName}` : ''}</span>
                    {!readOnly && (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {canReadHotels && (
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setPickerState({ index: idx })}>
                            <Hotel size={13} /> <span>{h.hotelId ? 'Change hotel' : 'Pick from list'}</span>
                          </button>
                        )}
                        <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => handleRemoveStay(idx)} title="Remove hotel stay" aria-label={`Remove hotel stay ${idx + 1}`}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="cf-stay-grid">
                    <div>
                      <label className="form-label">City / Destination</label>
                      <input type="text" className="form-input" disabled={readOnly} value={h.city || ''} placeholder="e.g. Udaipur" onChange={(e) => handleUpdateStay(idx, { city: e.target.value })} />
                    </div>
                    <div>
                      <label className="form-label">Hotel Name</label>
                      <input type="text" className="form-input" style={{ fontWeight: 700 }} disabled={readOnly} value={h.hotelName || ''} placeholder="e.g. Taj Lake Palace" onChange={(e) => handleUpdateStay(idx, { hotelName: e.target.value })} />
                    </div>
                    <div>
                      <label className="form-label">Star Rating</label>
                      <select className="form-select" disabled={readOnly} value={h.starRating || '4 star'} onChange={(e) => handleUpdateStay(idx, { starRating: e.target.value })}>
                        {HOTEL_STAR_RATINGS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="form-label">Nights</label>
                      <input type="text" className="form-input" disabled={readOnly} value={h.nights || ''} placeholder="e.g. 2 Nights" onChange={(e) => handleUpdateStay(idx, { nights: e.target.value })} />
                    </div>
                  </div>

                  <div className="cf-stay-grid-3">
                    <div>
                      <label className="form-label">Room Category</label>
                      <input type="text" className="form-input" disabled={readOnly} value={h.roomCategory || ''} placeholder="e.g. Deluxe Room" list={`cf-stay-rooms-${idx}`} onChange={(e) => handleUpdateStay(idx, { roomCategory: e.target.value })} />
                      <datalist id={`cf-stay-rooms-${idx}`}>
                        {(Array.isArray(h.roomOptions) ? h.roomOptions : []).map((room) => <option key={room} value={room} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="form-label">Meal Plan</label>
                      <select className="form-select" disabled={readOnly} value={h.mealPlan || 'CP (Breakfast Only)'} onChange={(e) => handleUpdateStay(idx, { mealPlan: e.target.value })}>
                        {MEAL_PLANS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="form-label">No. of Rooms</label>
                      <input type="text" className="form-input" disabled={readOnly} value={h.noOfRooms || ''} placeholder="e.g. 2 Rooms" onChange={(e) => handleUpdateStay(idx, { noOfRooms: e.target.value })} />
                    </div>
                  </div>

                  <div className="cf-stay-grid-3">
                    <div>
                      <label className="form-label">Check-in Date</label>
                      <input type="date" className="form-input" disabled={readOnly} value={toInputDate(h.checkInDate)} onChange={(e) => handleUpdateStay(idx, { checkInDate: e.target.value || null })} />
                    </div>
                    <div>
                      <label className="form-label">Check-out Date</label>
                      <input type="date" className="form-input" disabled={readOnly} value={toInputDate(h.checkOutDate)} onChange={(e) => handleUpdateStay(idx, { checkOutDate: e.target.value || null })} />
                    </div>
                    <div>
                      <label className="form-label">Hotel Address</label>
                      <input type="text" className="form-input" disabled={readOnly} value={h.address || ''} placeholder="Street, area" onChange={(e) => handleUpdateStay(idx, { address: e.target.value })} />
                    </div>
                  </div>

                  <div className="be-hotel-grid">
                    <div>
                      <label className="form-label">Hotel confirmation number</label>
                      <input type="text" className="form-input" disabled={readOnly} value={b.confirmationNo} placeholder="As given by the hotel" onChange={(e) => handleUpdateBooking(idx, { confirmationNo: e.target.value })} />
                      {error(`hotel-${idx}-no`)}
                    </div>
                    <div>
                      <label className="form-label">Hotel contact number</label>
                      <input type="text" className="form-input" disabled={readOnly} value={b.contactNumber} placeholder="e.g. +91 294 242 8800" onChange={(e) => handleUpdateBooking(idx, { contactNumber: e.target.value })} />
                      {error(`hotel-${idx}-phone`)}
                    </div>
                    <div>
                      <label className="form-label">Check-in time</label>
                      <input type="time" className="form-input" disabled={readOnly} value={b.checkInTime} onChange={(e) => handleUpdateBooking(idx, { checkInTime: e.target.value })} />
                      {error(`hotel-${idx}-in`)}
                    </div>
                    <div>
                      <label className="form-label">Check-out time</label>
                      <input type="time" className="form-input" disabled={readOnly} value={b.checkOutTime} onChange={(e) => handleUpdateBooking(idx, { checkOutTime: e.target.value })} />
                      {error(`hotel-${idx}-out`)}
                    </div>
                  </div>

                  {quotationType !== 'Only Hotel' && (h.rates || []).length > 0 && (
                    <RateTable stay={h} where={`hotel stay ${idx + 1}`} onChange={(rates) => handleUpdateStay(idx, { rates })} />
                  )}

                  <details className="stay-more">
                    <summary>Photos &amp; amenities ({h.photos?.length || 0} photos, {h.amenities?.length || 0} amenities)</summary>
                    <div className="stay-more-body">
                      <PhotoGallery
                        photos={h.photos || []}
                        onChange={(photos) => handleUpdateStay(idx, { photos })}
                        purpose="quotation"
                        max={6}
                        readOnly={readOnly}
                        label={`Photos of ${h.hotelName || `hotel stay ${idx + 1}`}`}
                        help="Shown with this hotel in the confirmation PDF."
                      />
                      <div>
                        <span className="form-label">Amenities</span>
                        <TagInput
                          tags={h.amenities || []}
                          onChange={(amenities) => handleUpdateStay(idx, { amenities })}
                          rules={AMENITY_RULES}
                          disabled={readOnly}
                          label={`Add an amenity to hotel stay ${idx + 1}`}
                          removeLabel="Remove amenity"
                          placeholder="e.g. Swimming pool, Free WiFi"
                        />
                      </div>
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
        )}

        <div className="form-group" style={{ marginTop: '14px' }}>
          <label className="form-label">General Room Allocation Info</label>
          <FormattedLine
            value={pd.roomInfo || ''}
            placeholder="e.g. 2 Double Rooms + 1 Extra Mattress"
            ariaLabel="General room allocation info"
            maxLength={300}
            disabled={readOnly}
            onChange={(roomInfo) => updatePackageDetails({ roomInfo })}
          />
        </div>
      </section>

      <section className="glass-panel edit-section" aria-labelledby="ch-inclusions">
        <div className="edit-section-head">
          <h3 id="ch-inclusions" className="edit-section-title">Inclusions <span className="edit-count">({inclusions.length})</span></h3>
          {!readOnly && (
            <button type="button" className="btn btn-outline-azure btn-sm" onClick={() => updatePackageDetails({ inclusions: [...inclusions, ''] })}>
              <Plus size={14} /> <span>Add Inclusion</span>
            </button>
          )}
        </div>
        {inclusions.length === 0 && <p className="edit-hint">No inclusions listed on this confirmation.</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {inclusions.map((inc, idx) => (
            <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span style={{ color: 'var(--fg-10B981)', fontWeight: 800 }}>✓</span>
              <FormattedLine
                value={inc}
                placeholder="Inclusion item..."
                ariaLabel={`Inclusion ${idx + 1}`}
                disabled={readOnly}
                onChange={(val) => updatePackageDetails({ inclusions: inclusions.map((x, k) => (k === idx ? val : x)) })}
              />
              {!readOnly && (
                <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => updatePackageDetails({ inclusions: inclusions.filter((_, k) => k !== idx) })} aria-label={`Remove inclusion ${idx + 1}`} title="Remove inclusion">
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <HotelPicker isOpen={Boolean(pickerState)} onClose={() => setPickerState(null)} onPick={handlePickHotel} />
    </div>
  );
};

export default ConfirmationHotelsEditor;
