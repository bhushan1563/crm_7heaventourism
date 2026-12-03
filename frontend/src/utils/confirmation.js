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

const asArray = (v) => (Array.isArray(v) ? v : []);
const asObjectArray = (v) => asArray(v).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
const safeStr = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? String(v.text ?? v.name ?? v.label ?? '') : String(v));
const asStringArray = (v) => (typeof v === 'string' ? (v.trim() ? [v] : []) : asArray(v).filter((x) => x !== null && x !== undefined).map(safeStr));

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
export const hotelsOfQuote = (quote) => asObjectArray(quote?.packageDetails?.hotels);

/**
 * The details of each hotel as the form holds them: what was saved for it, and for a hotel with nothing saved yet what the hotel list
 * already said (its contact number and its usual check-in and check-out time), so there is little to type.
 */
export const hotelBookingsOf = (confirmation) => {
  const bookings = asArray(confirmation?.hotelBookings);
  return hotelsOfQuote(confirmation?.quote).map((stay, i) => {
    const saved = bookings[i] && typeof bookings[i] === 'object' ? bookings[i] : null;
    return saved
      ? { confirmationNo: safeStr(saved.confirmationNo), contactNumber: safeStr(saved.contactNumber), checkInTime: safeStr(saved.checkInTime), checkOutTime: safeStr(saved.checkOutTime) }
      : { confirmationNo: '', contactNumber: safeStr(stay?.contactNumber), checkInTime: safeStr(stay?.checkInTime), checkOutTime: safeStr(stay?.checkOutTime) };
  });
};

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
  const q = quote && typeof quote === 'object' ? quote : {};
  const pd = q.packageDetails && typeof q.packageDetails === 'object' ? q.packageDetails : {};
  const pr = q.pricing && typeof q.pricing === 'object' ? q.pricing : {};
  const ls = q.landService && typeof q.landService === 'object' ? q.landService : {};
  const v = q.visa && typeof q.visa === 'object' ? q.visa : {};
  return {
    itinerary: asObjectArray(q.itinerary).map((d) => ({
      dayNumber: safeStr(d.dayNumber),
      title: safeStr(d.title),
      description: safeStr(d.description),
      stay: safeStr(d.stay),
      meals: safeStr(d.meals),
      photos: asObjectArray(d.photos).map((p) => ({ ...p }))
    })),
    packageDetails: {
      hotels: asObjectArray(pd.hotels).map((h) => ({
        ...h,
        hotelName: safeStr(h.hotelName),
        city: safeStr(h.city),
        starRating: safeStr(h.starRating),
        roomCategory: safeStr(h.roomCategory),
        mealPlan: safeStr(h.mealPlan),
        nights: safeStr(h.nights),
        noOfRooms: safeStr(h.noOfRooms),
        address: safeStr(h.address),
        contactNumber: safeStr(h.contactNumber),
        contactPerson: safeStr(h.contactPerson),
        email: safeStr(h.email),
        notes: safeStr(h.notes),
        roomOptions: asStringArray(h.roomOptions),
        amenities: asStringArray(h.amenities),
        photos: asObjectArray(h.photos).map((p) => ({ ...p })),
        rates: asObjectArray(h.rates).map((r) => ({ ...r }))
      })),
      roomInfo: safeStr(pd.roomInfo),
      inclusions: asStringArray(pd.inclusions)
    },
    flightDetails: asObjectArray(q.flightDetails).map((f) => ({ ...f })),
    flightImages: asObjectArray(q.flightImages).map((p) => ({ ...p })),
    asPerFlightTicket: Boolean(q.asPerFlightTicket),
    flightTicketNote: safeStr(q.flightTicketNote),
    flightTicketUrl: safeStr(q.flightTicketUrl),
    priceTables: asObjectArray(q.priceTables).map((t) => ({
      ...t,
      name: safeStr(t.name),
      rows: asObjectArray(t.rows).map((r) => ({ ...r }))
    })),
    pricing: {
      packageCostPerPerson: pr.packageCostPerPerson ?? 0,
      packageCostNote: safeStr(pr.packageCostNote) || 'Per person',
      airfareCostPerPerson: pr.airfareCostPerPerson ?? 0,
      airfareCostNote: safeStr(pr.airfareCostNote) || 'Per person',
      otherCostPerPerson: pr.otherCostPerPerson ?? 0,
      otherCostNote: safeStr(pr.otherCostNote) || 'Per person',
      totalCostPerPerson: pr.totalCostPerPerson ?? 0,
      totalCostNote: safeStr(pr.totalCostNote),
      grandTotal: pr.grandTotal ?? 0,
      notes: safeStr(pr.notes),
      items: asObjectArray(pr.items).map((item) => ({ ...item }))
    },
    vehicles: asObjectArray(q.vehicles).map((veh) => ({ ...veh })),
    landService: {
      route: safeStr(ls.route),
      pickupPoint: safeStr(ls.pickupPoint),
      dropPoint: safeStr(ls.dropPoint),
      kmPolicy: safeStr(ls.kmPolicy),
      priceNote: safeStr(ls.priceNote)
    },
    vehicleInclusions: asStringArray(q.vehicleInclusions),
    visa: {
      country: safeStr(v.country),
      visaType: safeStr(v.visaType),
      entryType: safeStr(v.entryType),
      mode: safeStr(v.mode),
      validity: safeStr(v.validity),
      stay: safeStr(v.stay),
      processingTime: safeStr(v.processingTime),
      applicants: v.applicants ?? 1,
      priceNote: safeStr(v.priceNote)
    },
    visaFees: asObjectArray(q.visaFees).map((fee) => ({ ...fee })),
    visaDocuments: asStringArray(q.visaDocuments),
    visaInclusions: asStringArray(q.visaInclusions),
    endOfTourNote: q.endOfTourNote !== undefined && q.endOfTourNote !== null ? safeStr(q.endOfTourNote) : '***End of the Tour***',
    coverPhoto: q.coverPhoto && typeof q.coverPhoto === 'object' ? { ...q.coverPhoto } : null
  };
};

/** The editable booking information of a confirmation, as the form holds it (text for every input). */
export const formFromConfirmation = (c) => {
  const pay = c?.payment && typeof c.payment === 'object' ? c.payment : {};
  const q = c?.quote && typeof c.quote === 'object' ? c.quote : {};
  return {
    clientName: safeStr(c?.clientName) || safeStr(q.clientName),
    clientEmail: safeStr(c?.clientEmail),
    clientPhone: safeStr(c?.clientPhone),
    destination: safeStr(c?.destination) || safeStr(q.destination),
    duration: safeStr(c?.duration) || safeStr(q.duration),
    paxDetails: safeStr(c?.paxDetails) || safeStr(q.paxDetails),
    optionName: safeStr(c?.optionName),
    travelDate: toDateInput(c?.travelDate),
    travellers: asObjectArray(c?.travellers).map((t) => ({ name: safeStr(t.name), age: t.age ?? '', passportNo: safeStr(t.passportNo), notes: safeStr(t.notes) })),
    payment: { totalAmount: pay.totalAmount ?? 0, received: pay.received ?? 0, balanceDueDate: toDateInput(pay.balanceDueDate), supplier: safeStr(pay.supplier), note: safeStr(pay.note) },
    contacts: contactsForm(c?.contacts),
    showPricing: Boolean(c?.showPricing), // off unless the booking says so: the voucher usually carries no prices
    hotelBookings: hotelBookingsOf(c),
    notes: safeStr(c?.notes),
    additionalServices: safeStr(c?.additionalServices),
    importantNotes: safeStr(c?.importantNotes),
    customFields: asObjectArray(c?.customFields).map((f) => ({ label: safeStr(f.label), value: safeStr(f.value) })),
    quoteNotes: {
      exclusions: asStringArray(q.exclusions),
      paymentPolicy: asStringArray(q.paymentPolicy),
      cancellationPolicy: asStringArray(q.cancellationPolicy),
      vehicleNotes: asStringArray(q.vehicleNotes),
      importantNotes: asStringArray(q.importantNotes)
    },
    quoteDetails: quoteDetailsFrom(q)
  };
};

const serializeQuoteDetails = (qd, quotationType) => {
  if (!qd) return undefined;
  const cleanLines = (list) => asArray(list).map((x) => safeStr(x).trim()).filter(Boolean);
  const out = {
    itinerary: asObjectArray(qd.itinerary).map((d, idx) => ({
      dayNumber: d.dayNumber || `Day ${String(idx + 1).padStart(2, '0')}`,
      title: safeStr(d.title).trim(),
      description: d.description || '',
      stay: safeStr(d.stay).trim(),
      meals: safeStr(d.meals).trim(),
      photos: asObjectArray(d.photos).map((p) => ({ token: p.token, caption: p.caption || '' }))
    })),
    packageDetails: {
      hotels: asObjectArray(qd.packageDetails?.hotels).map((h) => ({
        ...h,
        photos: asObjectArray(h.photos).map((p) => ({ token: p.token, caption: p.caption || '' }))
      })),
      roomInfo: qd.packageDetails?.roomInfo || '',
      inclusions: cleanLines(qd.packageDetails?.inclusions)
    },
    flightDetails: asObjectArray(qd.flightDetails).map((f) => ({
      ...f,
      depDate: toDateInput(f.depDate || f.departureDate) || '',
      departureDate: toDateInput(f.departureDate || f.depDate) || '',
      arrDate: toDateInput(f.arrDate) || ''
    })),
    flightImages: asObjectArray(qd.flightImages).map((p) => ({ token: p.token, caption: p.caption || '' })),
    asPerFlightTicket: Boolean(qd.asPerFlightTicket),
    flightTicketNote: qd.flightTicketNote || '',
    flightTicketUrl: safeStr(qd.flightTicketUrl).trim(),
    priceTables: priceTablesPayload(asObjectArray(qd.priceTables)),
    pricing: {
      packageCostPerPerson: Number(qd.pricing?.packageCostPerPerson) || 0,
      packageCostNote: safeStr(qd.pricing?.packageCostNote),
      airfareCostPerPerson: Number(qd.pricing?.airfareCostPerPerson) || 0,
      airfareCostNote: safeStr(qd.pricing?.airfareCostNote),
      otherCostPerPerson: Number(qd.pricing?.otherCostPerPerson) || 0,
      otherCostNote: safeStr(qd.pricing?.otherCostNote),
      totalCostPerPerson: Number(qd.pricing?.totalCostPerPerson) || 0,
      totalCostNote: safeStr(qd.pricing?.totalCostNote),
      grandTotal: Number(qd.pricing?.grandTotal) || 0,
      notes: qd.pricing?.notes || '',
      items: asObjectArray(qd.pricing?.items).map((item) => ({
        id: safeStr(item.id),
        name: safeStr(item.name).trim(),
        costPerPerson: Number(item.costPerPerson) || 0,
        totalCost: Number(item.totalCost) || 0,
        note: safeStr(item.note),
        isIncluded: item.isIncluded !== false,
        type: item.type === 'fixed' ? 'fixed' : 'per_person'
      }))
    },
    endOfTourNote: qd.endOfTourNote ?? '***End of the Tour***',
    coverPhoto: qd.coverPhoto?.token ? { token: qd.coverPhoto.token, caption: qd.coverPhoto.caption || '' } : null
  };
  const vehicles = asObjectArray(qd.vehicles);
  if (quotationType === 'Land Service' || vehicles.length > 0) {
    const ls = qd.landService && typeof qd.landService === 'object' ? qd.landService : {};
    out.vehicles = vehiclesPayload(vehicles);
    out.landService = {
      route: safeStr(ls.route).trim(),
      pickupPoint: safeStr(ls.pickupPoint).trim(),
      dropPoint: safeStr(ls.dropPoint).trim(),
      kmPolicy: safeStr(ls.kmPolicy).trim(),
      priceNote: safeStr(ls.priceNote)
    };
    out.vehicleInclusions = cleanLines(qd.vehicleInclusions);
  }
  const visaFees = asObjectArray(qd.visaFees);
  if (quotationType === 'Visa' || visaFees.length > 0 || asArray(qd.visaDocuments).length > 0) {
    out.visa = visaPayload(qd.visa || {});
    out.visaFees = feesPayload(visaFees);
    out.visaDocuments = cleanLines(qd.visaDocuments);
    out.visaInclusions = cleanLines(qd.visaInclusions);
  }
  return out;
};

/** The form as the server wants it. */
export const bookingPayload = (form, quotationType) => {
  const pay = form?.payment && typeof form.payment === 'object' ? form.payment : {};
  const payload = {
    ...(form.clientName !== undefined ? { clientName: safeStr(form.clientName).trim() } : {}),
    ...(form.clientEmail !== undefined ? { clientEmail: safeStr(form.clientEmail).trim() } : {}),
    ...(form.clientPhone !== undefined ? { clientPhone: safeStr(form.clientPhone).trim() } : {}),
    ...(form.destination !== undefined ? { destination: safeStr(form.destination).trim() } : {}),
    ...(form.duration !== undefined ? { duration: safeStr(form.duration).trim() } : {}),
    ...(form.paxDetails !== undefined ? { paxDetails: safeStr(form.paxDetails).trim() } : {}),
    ...(form.optionName !== undefined ? { optionName: safeStr(form.optionName).trim() } : {}),
    travelDate: form.travelDate || '',
    travellers: asObjectArray(form.travellers).map((t) => ({ name: safeStr(t.name).trim(), age: t.age === '' || t.age === null ? null : Number(t.age), passportNo: safeStr(t.passportNo).trim(), notes: safeStr(t.notes).trim() })),
    payment: { totalAmount: Number(pay.totalAmount) || 0, received: Number(pay.received) || 0, balanceDueDate: pay.balanceDueDate || '', supplier: safeStr(pay.supplier).trim(), note: safeStr(pay.note).trim() },
    contacts: contactsPayload(form.contacts),
    showPricing: Boolean(form.showPricing),
    hotelBookings: asObjectArray(form.hotelBookings).map((h) => ({ confirmationNo: safeStr(h.confirmationNo).trim(), contactNumber: safeStr(h.contactNumber).trim(), checkInTime: h.checkInTime || '', checkOutTime: h.checkOutTime || '' })),
    notes: form.notes || '',
    additionalServices: form.additionalServices || '',
    importantNotes: form.importantNotes || '',
    customFields: asObjectArray(form.customFields).map((f) => ({ label: safeStr(f.label).trim(), value: safeStr(f.value).trim() })),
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

  const travellers = asObjectArray(form?.travellers);
  if (travellers.length > L.travellers) add('travellers', `A booking can list at most ${L.travellers} travellers.`);
  travellers.forEach((t, i) => {
    const n = i + 1;
    const name = safeStr(t.name).trim();
    const passportNo = safeStr(t.passportNo).trim();
    if (!name) add(`traveller-${i}-name`, `Please enter the name of traveller ${n}, or remove that line.`);
    else if (name.length > L.name) add(`traveller-${i}-name`, `The name of traveller ${n} is too long (the limit is ${L.name} characters).`);
    if (t.age !== '' && t.age !== null && t.age !== undefined) {
      const age = Number(t.age);
      if (!Number.isInteger(age) || age < 0 || age > L.maxAge) add(`traveller-${i}-age`, `The age of traveller ${n} must be a whole number from 0 to ${L.maxAge}.`);
    }
    if (passportNo.length > L.passport) add(`traveller-${i}-passport`, `The passport number of traveller ${n} is too long (the limit is ${L.passport} characters).`);
  });

  const pay = form?.payment && typeof form.payment === 'object' ? form.payment : {};
  const total = Number(pay.totalAmount);
  const received = Number(pay.received);
  if (!Number.isFinite(total) || total < 0 || total > L.maxAmount) add('payment-total', `The total amount must be an amount from 0 to ${rs(L.maxAmount)}.`);
  if (!Number.isFinite(received) || received < 0 || received > L.maxAmount) add('payment-received', `The amount received must be an amount from 0 to ${rs(L.maxAmount)}.`);
  if (!errors['payment-total'] && !errors['payment-received'] && round2(received) > round2(total)) {
    add('payment-received', `The amount received (${rs(received)}) cannot be more than the total amount (${rs(total)}).`);
  }
  if (pay.balanceDueDate && !isRealDate(pay.balanceDueDate)) add('payment-date', 'Please enter the balance due date as a real date.');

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

  asObjectArray(form.hotelBookings).forEach((h, i) => {
    const n = i + 1;
    const confirmationNo = safeStr(h.confirmationNo).trim();
    const contactNumber = safeStr(h.contactNumber).trim();
    if (confirmationNo.length > L.hotelNo) add(`hotel-${i}-no`, `The confirmation number of hotel ${n} is too long (the limit is ${L.hotelNo} characters).`);
    if (contactNumber && !HOTEL_PHONE.test(contactNumber)) add(`hotel-${i}-phone`, `The contact number of hotel ${n} can only have digits, spaces and + - ( ) . characters (5 to ${L.hotelPhone} of them).`);
    if (h.checkInTime && !TIME.test(h.checkInTime)) add(`hotel-${i}-in`, `The check-in time of hotel ${n} must be a time like 14:00.`);
    if (h.checkOutTime && !TIME.test(h.checkOutTime)) add(`hotel-${i}-out`, `The check-out time of hotel ${n} must be a time like 11:00.`);
  });

  const seen = new Map();
  asObjectArray(form.customFields).forEach((f, i) => {
    const label = safeStr(f.label).trim();
    const value = safeStr(f.value).trim();
    if (!label) return add(`detail-${i}-label`, `Please enter a label for additional detail ${i + 1}, or remove that line.`);
    if (label.length > L.label) add(`detail-${i}-label`, `The label of additional detail ${i + 1} is too long (the limit is ${L.label} characters).`);
    if (value.length > L.value) add(`detail-${i}-value`, `The value of additional detail ${i + 1} is too long (the limit is ${L.value} characters).`);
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
  const order = ['clientName', 'clientPhone', 'clientEmail', 'destination', 'travelDate', ...asObjectArray(form?.travellers).flatMap((_, i) => [`traveller-${i}-name`, `traveller-${i}-age`, `traveller-${i}-passport`]), ...asObjectArray(form?.hotelBookings).flatMap((_, i) => [`hotel-${i}-no`, `hotel-${i}-phone`, `hotel-${i}-in`, `hotel-${i}-out`]), ...CONTACT_ROLES.flatMap(([key]) => [`contact-${key}-name`, ...asArray(form?.contacts?.[key]?.numbers).map((_, i) => `contact-${key}-number-${i}`), `contact-${key}-numbers`]), 'payment-total', 'payment-received', 'payment-date', ...asObjectArray(form?.customFields).flatMap((_, i) => [`detail-${i}-label`, `detail-${i}-value`]), 'quote-priceTables', 'quote-landService', 'quote-visa'];
  return order.find((key) => errors[key]) || Object.keys(errors)[0] || null;
};

/**
 * The quotation as a confirmation prints it: the copy, numbered with the confirmation number, overlaid with any unsaved edits from
 * `form` (trip info, hotels & booking numbers, inclusions, itinerary, flights, pricing, terms) so Preview, PDF and Word always match.
 */
export const quotationOf = (confirmation, form) => {
  const baseQuote = confirmation?.quote && typeof confirmation.quote === 'object' ? confirmation.quote : {};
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
  const bookings = asArray(form?.hotelBookings || hotelBookingsOf(confirmation));
  const hotels = asObjectArray(baseHotels).map((stay, i) => {
    const b = bookings[i] && typeof bookings[i] === 'object' ? bookings[i] : null;
    return b ? { ...stay, bookingNo: b.confirmationNo, contactNumber: b.contactNumber, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime } : stay;
  });
  // The travel date is the booking's own (it is edited on the confirmation page), not the one the quotation had when it was sold.
  const travelDate = form ? form.travelDate || '' : confirmation?.travelDate ?? quote.travelDate;
  const basePd = baseQuote.packageDetails && typeof baseQuote.packageDetails === 'object' ? baseQuote.packageDetails : {};
  return {
    ...quote,
    itinerary: asObjectArray(quote.itinerary),
    flightDetails: asObjectArray(quote.flightDetails),
    flightImages: asObjectArray(quote.flightImages),
    priceTables: asObjectArray(quote.priceTables).map((t) => ({ ...t, rows: asObjectArray(t.rows) })),
    exclusions: asStringArray(quote.exclusions),
    paymentPolicy: asStringArray(quote.paymentPolicy),
    cancellationPolicy: asStringArray(quote.cancellationPolicy),
    vehicleNotes: asStringArray(quote.vehicleNotes),
    importantNotes: asStringArray(quote.importantNotes),
    ...(quote.duration ? { duration: durationText(quote.duration) } : {}),
    travelDate,
    quotationNo: confirmation?.confirmationNo || quote.quotationNo || '',
    packageDetails: {
      ...basePd,
      ...(qd?.packageDetails ? { roomInfo: qd.packageDetails.roomInfo, inclusions: qd.packageDetails.inclusions } : { inclusions: asStringArray(basePd.inclusions) }),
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
  const pay = f?.payment && typeof f.payment === 'object' ? f.payment : {};
  const payment = { totalAmount: Number(pay.totalAmount) || 0, received: Number(pay.received) || 0, balanceDueDate: pay.balanceDueDate || '', note: safeStr(pay.note) };
  return {
    clientName: f.clientName ?? confirmation?.clientName ?? '',
    destination: f.destination ?? confirmation?.destination ?? '',
    duration: f.duration ?? confirmation?.duration ?? '',
    paxDetails: f.paxDetails ?? confirmation?.paxDetails ?? '',
    optionName: f.optionName ?? confirmation?.optionName ?? '',
    travelDate: f.travelDate || '',
    travellers: asObjectArray(f.travellers).filter((t) => safeStr(t.name).trim()).map((t) => ({ name: safeStr(t.name).trim(), age: t.age === '' || t.age === null ? null : Number(t.age), passportNo: safeStr(t.passportNo).trim(), notes: safeStr(t.notes).trim() })),
    payment: { ...payment, balance: balanceOf(payment) },
    showPricing: Boolean(f.showPricing),
    additionalServices: safeStr(f.additionalServices),
    importantNotes: safeStr(f.importantNotes),
    contacts: CONTACT_ROLES.map(([key, label]) => ({ key, label, name: safeStr(f.contacts?.[key]?.name).trim(), numbers: contactNumbersOf(f.contacts?.[key]) })).filter((c) => c.name || c.numbers.length),
    notes: safeStr(f.notes),
    customFields: asObjectArray(f.customFields).filter((d) => safeStr(d.label).trim()).map((d) => ({ label: safeStr(d.label).trim(), value: safeStr(d.value).trim() }))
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
