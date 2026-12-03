// Booking confirmations: the booking information added when a quotation is confirmed (travellers, payment, notes, additional
// details, plus editable trip, hotel, itinerary, flight, pricing and terms sections). Pure functions (no network, no React) so every
// rule can be tested. The server repeats these checks.
import { priceTablesPayload, priceTablesProblem } from './priceTables';
import { landServiceProblem, vehiclesPayload } from './landService';
import { feesPayload, visaIssue, visaPayload } from './visa';

export const CONFIRMATION_LIMITS = {
  travellers: 50,
  name: 100,
  destination: 150,
  duration: 80,
  paxDetails: 100,
  optionName: 100,
  passport: 30,
  note: 200,
  maxAge: 120,
  customFields: 30,
  label: 60,
  value: 500,
  paymentNote: 300,
  supplier: 100,
  contactNumbers: 5,
  notes: 5000,
  reason: 300,
  hotels: 50,
  hotelNo: 60,
  hotelPhone: 40,
  maxAmount: 1_000_000_000,
  listItem: 300,
  listItems: 50
};

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HOTEL_PHONE = /^[0-9+\-().\s]{5,40}$/;
const CLIENT_PHONE = /^\+?[0-9][0-9 ().-]{4,28}$/;
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;.]+(\.[^\s@,;.]+)+$/;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const rs = (n) => `Rs ${(Number(n) || 0).toLocaleString('en-IN')}`;

/** What is still to be paid: always calculated from the two amounts, never typed. */
export const balanceOf = (payment) => round2((Number(payment?.totalAmount) || 0) - (Number(payment?.received) || 0));
export const isFullyPaid = (payment) => (Number(payment?.totalAmount) || 0) > 0 && (Number(payment?.received) || 0) >= (Number(payment?.totalAmount) || 0);

export const blankTraveller = () => ({ name: '', age: '', passportNo: '', notes: '' });
export const blankDetail = () => ({ label: '', value: '' });
export const blankHotelBooking = () => ({ confirmationNo: '', contactNumber: '', checkInTime: '', checkOutTime: '' });

/** The people the guests can call during the trip: the key each is kept under, and how it is named on screen and on the page. */
export const CONTACT_ROLES = [['coordinator', 'Tour coordinator'], ['emergency', 'Emergency contact']];

/** One contact as the form holds it: a name and a list of numbers (always at least one box, so there is a place to type). */
const contactForm = (c) => ({ name: c?.name || '', numbers: Array.isArray(c?.numbers) && c.numbers.length ? c.numbers.map((n) => String(n ?? '')) : [''] });
const contactsForm = (contacts) => Object.fromEntries(CONTACT_ROLES.map(([key]) => [key, contactForm(contacts?.[key])]));
const contactNumbersOf = (c) => (Array.isArray(c?.numbers) ? c.numbers : []).map((n) => String(n ?? '').trim()).filter(Boolean);
const contactsPayload = (contacts) => Object.fromEntries(CONTACT_ROLES.map(([key]) => [key, { name: String(contacts?.[key]?.name ?? '').trim(), numbers: contactNumbersOf(contacts?.[key]) }]));

/** The hotels of the copy of the quotation a booking was made from (or unsaved edits in `form`). */
export const hotelsOfQuote = (quote) => (Array.isArray(quote?.packageDetails?.hotels) ? quote.packageDetails.hotels : []);

/**
 * The details of each hotel as the form holds them: what was saved for it, and for a hotel with nothing saved yet what the hotel list
 * already said (its contact number and its usual check-in and check-out time), so there is little to type.
 */
export const hotelBookingsOf = (confirmation) =>
  hotelsOfQuote(confirmation?.quote).map((stay, i) => {
    const saved = confirmation?.hotelBookings?.[i];
    return saved
      ? { confirmationNo: saved.confirmationNo || '', contactNumber: saved.contactNumber || '', checkInTime: saved.checkInTime || '', checkOutTime: saved.checkOutTime || '' }
      : { confirmationNo: '', contactNumber: stay?.contactNumber || '', checkInTime: stay?.checkInTime || '', checkOutTime: stay?.checkOutTime || '' };
  });

/** A duration as people read it: a bare number ("7") is the nights, like the pricing tables take it; text such as "4 Nights / 5 Days" is kept. */
export const durationText = (duration) => {
  const text = String(duration ?? '').trim();
  if (!/^\d+$/.test(text)) return text;
  const n = Number(text);
  return `${n} ${n === 1 ? 'Night' : 'Nights'}`;
};

const nightsOf = (duration) => {
  const text = String(duration ?? '').trim();
  const nights = text.match(/(\d+)\s*nights?\b/i);
  if (nights) return Number(nights[1]);
  if (/^\d+$/.test(text)) return Number(text); // a bare number is the nights, as durationText reads it
  const days = text.match(/(\d+)\s*days?\b/i);
  return days ? Number(days[1]) - 1 : 0;
};

/** The day the trip ends: the travel date plus the nights of the duration ("7 Nights / 8 Days", "7", "8 Days"), as yyyy-mm-dd; '' when either is not known. */
export const returnDate = (travelDate, duration) => {
  const start = String(travelDate ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const nights = nightsOf(duration);
  if (!start || nights < 1 || nights > 365) return '';
  const end = new Date(Date.UTC(Number(start[1]), Number(start[2]) - 1, Number(start[3]) + nights));
  return Number.isNaN(end.getTime()) ? '' : end.toISOString().slice(0, 10);
};

/** A stored date as the value of a date input (yyyy-mm-dd), or ''. */
export const toDateInput = (value) => (value ? String(value).slice(0, 10) : '');

const quoteDetailsFrom = (quote) => {
  const q = quote || {};
  const pd = q.packageDetails || {};
  const pr = q.pricing || {};
  const ls = q.landService || {};
  const v = q.visa || {};
  return {
    itinerary: (Array.isArray(q.itinerary) ? q.itinerary : []).map((d) => ({
      dayNumber: d?.dayNumber || '',
      title: d?.title || '',
      description: d?.description || '',
      stay: d?.stay || '',
      meals: d?.meals || '',
      photos: Array.isArray(d?.photos) ? d.photos.map((p) => ({ ...p })) : []
    })),
    packageDetails: {
      hotels: (Array.isArray(pd.hotels) ? pd.hotels : []).map((h) => ({ ...h })),
      roomInfo: pd.roomInfo || '',
      inclusions: (Array.isArray(pd.inclusions) ? pd.inclusions : []).map(String)
    },
    flightDetails: (Array.isArray(q.flightDetails) ? q.flightDetails : []).map((f) => ({ ...f })),
    flightImages: (Array.isArray(q.flightImages) ? q.flightImages : []).map((p) => ({ ...p })),
    asPerFlightTicket: Boolean(q.asPerFlightTicket),
    flightTicketNote: q.flightTicketNote || '',
    flightTicketUrl: q.flightTicketUrl || '',
    priceTables: (Array.isArray(q.priceTables) ? q.priceTables : []).map((t) => ({ ...t, rows: (t.rows || []).map((r) => ({ ...r })) })),
    pricing: {
      packageCostPerPerson: pr.packageCostPerPerson ?? 0,
      packageCostNote: pr.packageCostNote || 'Per person',
      airfareCostPerPerson: pr.airfareCostPerPerson ?? 0,
      airfareCostNote: pr.airfareCostNote || 'Per person',
      otherCostPerPerson: pr.otherCostPerPerson ?? 0,
      otherCostNote: pr.otherCostNote || 'Per person',
      totalCostPerPerson: pr.totalCostPerPerson ?? 0,
      totalCostNote: pr.totalCostNote || '',
      grandTotal: pr.grandTotal ?? 0,
      notes: pr.notes || '',
      items: (Array.isArray(pr.items) ? pr.items : []).map((item) => ({ ...item }))
    },
    vehicles: (Array.isArray(q.vehicles) ? q.vehicles : []).map((veh) => ({ ...veh })),
    landService: {
      route: ls.route || '',
      pickupPoint: ls.pickupPoint || '',
      dropPoint: ls.dropPoint || '',
      kmPolicy: ls.kmPolicy || '',
      priceNote: ls.priceNote || ''
    },
    vehicleInclusions: (Array.isArray(q.vehicleInclusions) ? q.vehicleInclusions : []).map(String),
    visa: {
      country: v.country || '',
      visaType: v.visaType || '',
      entryType: v.entryType || '',
      mode: v.mode || '',
      validity: v.validity || '',
      stay: v.stay || '',
      processingTime: v.processingTime || '',
      applicants: v.applicants ?? 1,
      priceNote: v.priceNote || ''
    },
    visaFees: (Array.isArray(q.visaFees) ? q.visaFees : []).map((fee) => ({ ...fee })),
    visaDocuments: (Array.isArray(q.visaDocuments) ? q.visaDocuments : []).map(String),
    visaInclusions: (Array.isArray(q.visaInclusions) ? q.visaInclusions : []).map(String),
    endOfTourNote: q.endOfTourNote ?? '***End of the Tour***',
    coverPhoto: q.coverPhoto ? { ...q.coverPhoto } : null
  };
};

/** The editable booking information of a confirmation, as the form holds it (text for every input). */
export const formFromConfirmation = (c) => ({
  clientName: c?.clientName || c?.quote?.clientName || '',
  clientEmail: c?.clientEmail || '',
  clientPhone: c?.clientPhone || '',
  destination: c?.destination || c?.quote?.destination || '',
  duration: c?.duration || c?.quote?.duration || '',
  paxDetails: c?.paxDetails || c?.quote?.paxDetails || '',
  optionName: c?.optionName || '',
  travelDate: toDateInput(c?.travelDate),
  travellers: (c?.travellers || []).map((t) => ({ name: t.name || '', age: t.age ?? '', passportNo: t.passportNo || '', notes: t.notes || '' })),
  payment: { totalAmount: c?.payment?.totalAmount ?? 0, received: c?.payment?.received ?? 0, balanceDueDate: toDateInput(c?.payment?.balanceDueDate), supplier: c?.payment?.supplier || '', note: c?.payment?.note || '' },
  contacts: contactsForm(c?.contacts),
  showPricing: Boolean(c?.showPricing), // off unless the booking says so: the voucher usually carries no prices
  hotelBookings: hotelBookingsOf(c),
  notes: c?.notes || '',
  additionalServices: c?.additionalServices || '',
  importantNotes: c?.importantNotes || '',
  customFields: (c?.customFields || []).map((f) => ({ label: f.label || '', value: f.value || '' })),
  quoteNotes: {
    exclusions: (c?.quote?.exclusions || []).map(String),
    paymentPolicy: (c?.quote?.paymentPolicy || []).map(String),
    cancellationPolicy: (c?.quote?.cancellationPolicy || []).map(String),
    vehicleNotes: (c?.quote?.vehicleNotes || []).map(String),
    importantNotes: (c?.quote?.importantNotes || []).map(String)
  },
  quoteDetails: quoteDetailsFrom(c?.quote)
});

const serializeQuoteDetails = (qd, quotationType) => {
  if (!qd) return undefined;
  const out = {
    itinerary: (qd.itinerary || []).map((d, idx) => ({
      dayNumber: d.dayNumber || `Day ${String(idx + 1).padStart(2, '0')}`,
      title: String(d.title || '').trim(),
      description: d.description || '',
      stay: String(d.stay || '').trim(),
      meals: String(d.meals || '').trim(),
      photos: (d.photos || []).map((p) => ({ token: p.token, caption: p.caption || '' }))
    })),
    packageDetails: {
      hotels: (qd.packageDetails?.hotels || []).map((h) => ({
        ...h,
        photos: (h.photos || []).map((p) => ({ token: p.token, caption: p.caption || '' }))
      })),
      roomInfo: qd.packageDetails?.roomInfo || '',
      inclusions: (qd.packageDetails?.inclusions || []).map((x) => String(x || '').trim()).filter(Boolean)
    },
    flightDetails: (qd.flightDetails || []).map((f) => ({
      ...f,
      depDate: toDateInput(f.depDate || f.departureDate) || '',
      departureDate: toDateInput(f.departureDate || f.depDate) || '',
      arrDate: toDateInput(f.arrDate) || ''
    })),
    flightImages: (qd.flightImages || []).map((p) => ({ token: p.token, caption: p.caption || '' })),
    asPerFlightTicket: Boolean(qd.asPerFlightTicket),
    flightTicketNote: qd.flightTicketNote || '',
    flightTicketUrl: String(qd.flightTicketUrl || '').trim(),
    priceTables: priceTablesPayload(qd.priceTables || []),
    pricing: {
      packageCostPerPerson: Number(qd.pricing?.packageCostPerPerson) || 0,
      packageCostNote: String(qd.pricing?.packageCostNote || ''),
      airfareCostPerPerson: Number(qd.pricing?.airfareCostPerPerson) || 0,
      airfareCostNote: String(qd.pricing?.airfareCostNote || ''),
      otherCostPerPerson: Number(qd.pricing?.otherCostPerPerson) || 0,
      otherCostNote: String(qd.pricing?.otherCostNote || ''),
      totalCostPerPerson: Number(qd.pricing?.totalCostPerPerson) || 0,
      totalCostNote: String(qd.pricing?.totalCostNote || ''),
      grandTotal: Number(qd.pricing?.grandTotal) || 0,
      notes: qd.pricing?.notes || '',
      items: (qd.pricing?.items || []).map((item) => ({
        id: String(item.id || ''),
        name: String(item.name || '').trim(),
        costPerPerson: Number(item.costPerPerson) || 0,
        totalCost: Number(item.totalCost) || 0,
        note: String(item.note || ''),
        isIncluded: item.isIncluded !== false,
        type: item.type === 'fixed' ? 'fixed' : 'per_person'
      }))
    },
    endOfTourNote: qd.endOfTourNote ?? '***End of the Tour***',
    coverPhoto: qd.coverPhoto?.token ? { token: qd.coverPhoto.token, caption: qd.coverPhoto.caption || '' } : null
  };
  if (quotationType === 'Land Service' || (qd.vehicles || []).length > 0) {
    Object.assign(out, vehiclesPayload({ vehicles: qd.vehicles, landService: qd.landService, vehicleInclusions: qd.vehicleInclusions }));
  }
  if (quotationType === 'Visa' || (qd.visaFees || []).length > 0 || (qd.visaDocuments || []).length > 0) {
    Object.assign(out, visaPayload({ visa: qd.visa, visaDocuments: qd.visaDocuments }), feesPayload({ visaFees: qd.visaFees, visaInclusions: qd.visaInclusions }));
  }
  return out;
};

/** The form as the server wants it. */
export const bookingPayload = (form, quotationType) => {
  const payload = {
    ...(form.clientName !== undefined ? { clientName: String(form.clientName || '').trim() } : {}),
    ...(form.clientEmail !== undefined ? { clientEmail: String(form.clientEmail || '').trim() } : {}),
    ...(form.clientPhone !== undefined ? { clientPhone: String(form.clientPhone || '').trim() } : {}),
    ...(form.destination !== undefined ? { destination: String(form.destination || '').trim() } : {}),
    ...(form.duration !== undefined ? { duration: String(form.duration || '').trim() } : {}),
    ...(form.paxDetails !== undefined ? { paxDetails: String(form.paxDetails || '').trim() } : {}),
    ...(form.optionName !== undefined ? { optionName: String(form.optionName || '').trim() } : {}),
    travelDate: form.travelDate || '',
    travellers: form.travellers.map((t) => ({ name: t.name.trim(), age: t.age === '' || t.age === null ? null : Number(t.age), passportNo: t.passportNo.trim(), notes: t.notes.trim() })),
    payment: { totalAmount: Number(form.payment.totalAmount) || 0, received: Number(form.payment.received) || 0, balanceDueDate: form.payment.balanceDueDate || '', supplier: (form.payment.supplier || '').trim(), note: form.payment.note.trim() },
    contacts: contactsPayload(form.contacts),
    showPricing: Boolean(form.showPricing),
    hotelBookings: (form.hotelBookings || []).map((h) => ({ confirmationNo: h.confirmationNo.trim(), contactNumber: h.contactNumber.trim(), checkInTime: h.checkInTime, checkOutTime: h.checkOutTime })),
    notes: form.notes,
    additionalServices: form.additionalServices || '',
    importantNotes: form.importantNotes || '',
    customFields: form.customFields.map((f) => ({ label: f.label.trim(), value: f.value.trim() })),
    quoteNotes: form.quoteNotes || {}
  };
  if (form.quoteDetails !== undefined) {
    payload.quoteDetails = serializeQuoteDetails(form.quoteDetails, quotationType);
  }
  return payload;
};

const isRealDate = (text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100;
};

/**
 * What stops the booking details from being saved, in plain words: an object keyed by the id of the field to fix (the first
 * message per field). Empty when everything is fine.
 */
export const bookingErrors = (form, quotationType) => {
  const L = CONFIRMATION_LIMITS;
  const errors = {};
  const add = (key, message) => {
    if (!errors[key]) errors[key] = message;
  };

  if (form.clientName !== undefined) {
    const name = String(form.clientName || '').trim();
    if (!name) add('clientName', 'Please enter the client name.');
    else if (name.length > L.name) add('clientName', `The client name is too long (the limit is ${L.name} characters).`);
  }
  if (form.clientPhone) {
    const phone = String(form.clientPhone).trim();
    if (phone && !CLIENT_PHONE.test(phone)) add('clientPhone', 'The client\'s phone number can only have digits, spaces, "+" and "-".');
  }
  if (form.clientEmail) {
    const email = String(form.clientEmail).trim();
    if (email && !EMAIL_RE.test(email)) add('clientEmail', 'The client\'s e-mail address does not look right. It should be like name@example.com.');
  }
  if (form.destination && String(form.destination).trim().length > L.destination) {
    add('destination', `The destination is too long (the limit is ${L.destination} characters).`);
  }

  if (form.travelDate && !isRealDate(form.travelDate)) add('travelDate', 'Please enter the travel date as a real date.');

  if (form.travellers.length > L.travellers) add('travellers', `A booking can list at most ${L.travellers} travellers.`);
  form.travellers.forEach((t, i) => {
    const n = i + 1;
    if (!t.name.trim()) add(`traveller-${i}-name`, `Please enter the name of traveller ${n}, or remove that line.`);
    else if (t.name.trim().length > L.name) add(`traveller-${i}-name`, `The name of traveller ${n} is too long (the limit is ${L.name} characters).`);
    if (t.age !== '' && t.age !== null) {
      const age = Number(t.age);
      if (!Number.isInteger(age) || age < 0 || age > L.maxAge) add(`traveller-${i}-age`, `The age of traveller ${n} must be a whole number from 0 to ${L.maxAge}.`);
    }
    if (t.passportNo.trim().length > L.passport) add(`traveller-${i}-passport`, `The passport number of traveller ${n} is too long (the limit is ${L.passport} characters).`);
  });

  const total = Number(form.payment.totalAmount);
  const received = Number(form.payment.received);
  if (!Number.isFinite(total) || total < 0 || total > L.maxAmount) add('payment-total', `The total amount must be an amount from 0 to ${rs(L.maxAmount)}.`);
  if (!Number.isFinite(received) || received < 0 || received > L.maxAmount) add('payment-received', `The amount received must be an amount from 0 to ${rs(L.maxAmount)}.`);
  if (!errors['payment-total'] && !errors['payment-received'] && round2(received) > round2(total)) {
    add('payment-received', `The amount received (${rs(received)}) cannot be more than the total amount (${rs(total)}).`);
  }
  if (form.payment.balanceDueDate && !isRealDate(form.payment.balanceDueDate)) add('payment-date', 'Please enter the balance due date as a real date.');

  for (const [key, label] of CONTACT_ROLES) {
    const person = form.contacts?.[key];
    if (!person) continue;
    const name = String(person.name ?? '').trim();
    if (name.length > L.name) add(`contact-${key}-name`, `The name of the ${label.toLowerCase()} is too long (the limit is ${L.name} characters).`);
    const numbers = contactNumbersOf(person);
    if (numbers.length > L.contactNumbers) add(`contact-${key}-numbers`, `The ${label.toLowerCase()} can have at most ${L.contactNumbers} numbers.`);
    (person.numbers || []).forEach((raw, i) => {
      const number = String(raw ?? '').trim();
      if (number && !HOTEL_PHONE.test(number)) add(`contact-${key}-number-${i}`, `Number ${i + 1} of the ${label.toLowerCase()} can only have digits, spaces and + - ( ) . characters (5 to ${L.hotelPhone} of them).`);
    });
  }

  (form.hotelBookings || []).forEach((h, i) => {
    const n = i + 1;
    if (h.confirmationNo.trim().length > L.hotelNo) add(`hotel-${i}-no`, `The confirmation number of hotel ${n} is too long (the limit is ${L.hotelNo} characters).`);
    if (h.contactNumber.trim() && !HOTEL_PHONE.test(h.contactNumber.trim())) add(`hotel-${i}-phone`, `The contact number of hotel ${n} can only have digits, spaces and + - ( ) . characters (5 to ${L.hotelPhone} of them).`);
    if (h.checkInTime && !TIME.test(h.checkInTime)) add(`hotel-${i}-in`, `The check-in time of hotel ${n} must be a time like 14:00.`);
    if (h.checkOutTime && !TIME.test(h.checkOutTime)) add(`hotel-${i}-out`, `The check-out time of hotel ${n} must be a time like 11:00.`);
  });

  const seen = new Map();
  form.customFields.forEach((f, i) => {
    const label = f.label.trim();
    if (!label) return add(`detail-${i}-label`, `Please enter a label for additional detail ${i + 1}, or remove that line.`);
    if (label.length > L.label) add(`detail-${i}-label`, `The label of additional detail ${i + 1} is too long (the limit is ${L.label} characters).`);
    if (f.value.trim().length > L.value) add(`detail-${i}-value`, `The value of additional detail ${i + 1} is too long (the limit is ${L.value} characters).`);
    const key = label.toLowerCase();
    if (seen.has(key)) add(`detail-${i}-label`, `The label "${label}" is already used by additional detail ${seen.get(key) + 1}. Please use each label once.`);
    else seen.set(key, i);
  });

  const qd = form.quoteDetails;
  if (qd && quotationType) {
    if ((qd.priceTables || []).length) {
      const ptMsg = priceTablesProblem({ quotationType, priceTables: qd.priceTables });
      if (ptMsg) add('quote-priceTables', ptMsg);
    }
    if (quotationType === 'Land Service') {
      const lsMsg = landServiceProblem({ quotationType, vehicles: qd.vehicles, landService: qd.landService });
      if (lsMsg) add('quote-landService', lsMsg);
    }
    if (quotationType === 'Visa') {
      const vMsg = visaIssue({ quotationType, visa: qd.visa, visaFees: qd.visaFees });
      if (vMsg) add('quote-visa', vMsg);
    }
  }

  return errors;
};

/** The first field with an error, in the order the page shows them (for moving focus there). */
export const firstErrorKey = (errors, form) => {
  const order = ['clientName', 'clientPhone', 'clientEmail', 'destination', 'travelDate', ...form.travellers.flatMap((_, i) => [`traveller-${i}-name`, `traveller-${i}-age`, `traveller-${i}-passport`]), ...(form.hotelBookings || []).flatMap((_, i) => [`hotel-${i}-no`, `hotel-${i}-phone`, `hotel-${i}-in`, `hotel-${i}-out`]), ...CONTACT_ROLES.flatMap(([key]) => [`contact-${key}-name`, ...(form.contacts?.[key]?.numbers || []).map((_, i) => `contact-${key}-number-${i}`), `contact-${key}-numbers`]), 'payment-total', 'payment-received', 'payment-date', ...form.customFields.flatMap((_, i) => [`detail-${i}-label`, `detail-${i}-value`]), 'quote-priceTables', 'quote-landService', 'quote-visa'];
  return order.find((key) => errors[key]) || Object.keys(errors)[0] || null;
};

/**
 * The quotation as a confirmation prints it: the copy, numbered with the confirmation number, overlaid with any unsaved edits from
 * `form` (trip info, hotels & booking numbers, inclusions, itinerary, flights, pricing, terms) so Preview, PDF and Word always match.
 */
export const quotationOf = (confirmation, form) => {
  const baseQuote = confirmation?.quote || {};
  const qd = form?.quoteDetails;
  const qn = form?.quoteNotes;
  const quote = {
    ...baseQuote,
    ...(form?.clientName !== undefined ? { clientName: form.clientName } : {}),
    ...(form?.destination !== undefined ? { destination: form.destination } : {}),
    ...(form?.duration !== undefined ? { duration: form.duration } : {}),
    ...(form?.paxDetails !== undefined ? { paxDetails: form.paxDetails } : {}),
    ...(qd ? {
      itinerary: qd.itinerary ?? baseQuote.itinerary,
      flightDetails: qd.flightDetails ?? baseQuote.flightDetails,
      flightImages: qd.flightImages ?? baseQuote.flightImages,
      asPerFlightTicket: qd.asPerFlightTicket ?? baseQuote.asPerFlightTicket,
      flightTicketNote: qd.flightTicketNote ?? baseQuote.flightTicketNote,
      flightTicketUrl: qd.flightTicketUrl ?? baseQuote.flightTicketUrl,
      priceTables: qd.priceTables ?? baseQuote.priceTables,
      pricing: qd.pricing ? { ...(baseQuote.pricing || {}), ...qd.pricing } : baseQuote.pricing,
      vehicles: qd.vehicles ?? baseQuote.vehicles,
      landService: qd.landService ?? baseQuote.landService,
      vehicleInclusions: qd.vehicleInclusions ?? baseQuote.vehicleInclusions,
      visa: qd.visa ?? baseQuote.visa,
      visaFees: qd.visaFees ?? baseQuote.visaFees,
      visaDocuments: qd.visaDocuments ?? baseQuote.visaDocuments,
      visaInclusions: qd.visaInclusions ?? baseQuote.visaInclusions,
      endOfTourNote: qd.endOfTourNote ?? baseQuote.endOfTourNote,
      coverPhoto: qd.coverPhoto !== undefined ? qd.coverPhoto : baseQuote.coverPhoto
    } : {}),
    ...(qn ? {
      exclusions: qn.exclusions ?? baseQuote.exclusions,
      paymentPolicy: qn.paymentPolicy ?? baseQuote.paymentPolicy,
      cancellationPolicy: qn.cancellationPolicy ?? baseQuote.cancellationPolicy,
      vehicleNotes: qn.vehicleNotes ?? baseQuote.vehicleNotes,
      importantNotes: qn.importantNotes ?? baseQuote.importantNotes
    } : {})
  };

  const baseHotels = qd?.packageDetails?.hotels ?? hotelsOfQuote(baseQuote);
  const bookings = form?.hotelBookings || hotelBookingsOf(confirmation);
  const hotels = (Array.isArray(baseHotels) ? baseHotels : []).map((stay, i) => {
    const b = bookings[i];
    return b ? { ...stay, bookingNo: b.confirmationNo, contactNumber: b.contactNumber, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime } : stay;
  });
  // The travel date is the booking's own (it is edited on the confirmation page), not the one the quotation had when it was sold.
  const travelDate = form ? form.travelDate || '' : confirmation?.travelDate ?? quote.travelDate;
  return {
    ...quote,
    ...(quote.duration ? { duration: durationText(quote.duration) } : {}),
    travelDate,
    quotationNo: confirmation?.confirmationNo || quote.quotationNo || '',
    packageDetails: {
      ...(baseQuote.packageDetails || {}),
      ...(qd?.packageDetails ? { roomInfo: qd.packageDetails.roomInfo, inclusions: qd.packageDetails.inclusions } : {}),
      hotels
    },
    confirmationInfo: {
      no: confirmation?.confirmationNo || '',
      confirmedAt: confirmation?.confirmedAt || '',
      status: confirmation?.status || 'Confirmed',
      showPricing: form ? Boolean(form.showPricing) : Boolean(confirmation?.showPricing),
      ...(form?.optionName !== undefined ? { optionName: form.optionName } : {}),
      // what the booking adds under "General Policy" on the last page
      additionalServices: (form ? form.additionalServices : confirmation?.additionalServices) || '',
      importantNotes: (form ? form.importantNotes : confirmation?.importantNotes) || ''
    }
  };
};

/** What the printed booking page shows: the saved confirmation with any unsaved edits on top, empty lines left out. */
export const bookingView = (confirmation, form) => {
  const f = form || formFromConfirmation(confirmation);
  const payment = { totalAmount: Number(f.payment.totalAmount) || 0, received: Number(f.payment.received) || 0, balanceDueDate: f.payment.balanceDueDate || '', note: f.payment.note || '' };
  return {
    clientName: f.clientName ?? confirmation?.clientName ?? '',
    destination: f.destination ?? confirmation?.destination ?? '',
    duration: f.duration ?? confirmation?.duration ?? '',
    paxDetails: f.paxDetails ?? confirmation?.paxDetails ?? '',
    optionName: f.optionName ?? confirmation?.optionName ?? '',
    travelDate: f.travelDate || '',
    travellers: f.travellers.filter((t) => t.name.trim()).map((t) => ({ name: t.name.trim(), age: t.age === '' || t.age === null ? null : Number(t.age), passportNo: t.passportNo.trim(), notes: t.notes.trim() })),
    payment: { ...payment, balance: balanceOf(payment) },
    showPricing: Boolean(f.showPricing),
    additionalServices: f.additionalServices || '',
    importantNotes: f.importantNotes || '',
    contacts: CONTACT_ROLES.map(([key, label]) => ({ key, label, name: String(f.contacts?.[key]?.name ?? '').trim(), numbers: contactNumbersOf(f.contacts?.[key]) })).filter((c) => c.name || c.numbers.length),
    notes: f.notes || '',
    customFields: f.customFields.filter((d) => d.label.trim()).map((d) => ({ label: d.label.trim(), value: d.value.trim() }))
  };
};

/** Why a quotation cannot be confirmed right now, in plain words, or null. */
export const confirmBlockedReason = (quotation) => {
  if (!quotation) return 'This quotation could not be found.';
  if (quotation.confirmationId) return `Already confirmed as ${quotation.confirmationNo || 'a booking'}.`;
  if (quotation.status === 'Cancelled' || quotation.status === 'Expired') return `This quotation is ${quotation.status.toLowerCase()}. Change its status before confirming it.`;
  return null;
};

/** True when confirming needs a choice: the quotation offers several hotel options. */
export const needsOptionChoice = (quotation) => (quotation?.options?.length || 0) > 0;
