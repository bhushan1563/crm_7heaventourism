// One client often asks for several quotations (another destination, another budget). These helpers recognise the quotations
// that belong to the same client, so the list can mark them "Quote 2 of 3" and offer "+ New quote" for that client.

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The identity of the client behind a quotation: the linked guest inquiry when there is one, otherwise the phone number,
 * otherwise the name. Empty when the quotation has none of them (it is then never grouped). */
export const clientKey = (q) => {
  if (q?.guestId) return `guest:${q.guestId}`;
  const phone = digits(q?.clientPhone);
  if (phone.length >= 7) return `tel:${phone.slice(-10)}`;
  const name = norm(q?.clientName);
  return name ? `name:${name}` : '';
};

/** quotation _id -> { index, total, others: [{ _id, quotationNo }] } for every client with more than one quotation, numbered by
 * the date each was made (the first is Quote 1). */
export const quoteSeries = (quotations) => {
  const groups = new Map();
  for (const q of quotations || []) {
    const key = clientKey(q);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(q);
  }
  const result = new Map();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const ordered = [...list].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    ordered.forEach((q, i) => result.set(String(q._id), {
      index: i + 1,
      total: ordered.length,
      others: ordered.filter((o) => o !== q).map((o) => ({ _id: o._id, quotationNo: o.quotationNo }))
    }));
  }
  return result;
};
