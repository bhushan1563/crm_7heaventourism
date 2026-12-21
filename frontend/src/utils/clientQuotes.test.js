import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { clientKey, quoteSeries } from './clientQuotes';

const q = (over) => ({ _id: Math.random().toString(36).slice(2), quotationNo: 'Q', clientName: 'Punit Vora', createdAt: '2026-12-10T00:00:00Z', ...over });

describe('one client, several quotations', () => {
  it('recognises the same client by guest inquiry, then phone number, then name', () => {
    expect(clientKey(q({ guestId: 'g1' }))).toBe('guest:g1');
    expect(clientKey(q({ clientPhone: '+91 98765-43210' }))).toBe(clientKey(q({ clientPhone: '9876543210', clientName: 'Someone else' })));
    expect(clientKey(q({ clientName: '  Punit   VORA ' }))).toBe(clientKey(q({ clientName: 'punit vora' })));
    expect(clientKey({})).toBe('');
  });

  it('numbers a client\'s quotations by date and lists the others', () => {
    const a = q({ _id: 'a', quotationNo: '7H-1', createdAt: '2026-12-01T00:00:00Z' });
    const c = q({ _id: 'c', quotationNo: '7H-3', createdAt: '2026-12-03T00:00:00Z' });
    const b = q({ _id: 'b', quotationNo: '7H-2', createdAt: '2026-12-02T00:00:00Z' });
    const other = q({ _id: 'x', clientName: 'Helena' });
    const s = quoteSeries([c, a, other, b]);
    expect(s.get('a')).toMatchObject({ index: 1, total: 3 });
    expect(s.get('b')).toMatchObject({ index: 2, total: 3 });
    expect(s.get('c')).toMatchObject({ index: 3, total: 3 });
    expect(s.get('c').others.map((o) => o.quotationNo).sort()).toEqual(['7H-1', '7H-2']);
    expect(s.has('x')).toBe(false); // a client with one quotation gets no marker
  });

  it('property: every client with 2+ quotations gets exactly 1..n, each once', () => {
    fc.assert(fc.property(
      fc.array(fc.record({ name: fc.constantFrom('Asha', 'Raj', 'Vera', 'Dev'), day: fc.integer({ min: 1, max: 28 }) }), { maxLength: 25 }),
      (rows) => {
        const list = rows.map((r, i) => q({ _id: `id${i}`, clientName: r.name, createdAt: `2026-12-${String(r.day).padStart(2, '0')}T00:00:00Z` }));
        const s = quoteSeries(list);
        for (const name of ['Asha', 'Raj', 'Vera', 'Dev']) {
          const mine = list.filter((x) => x.clientName === name);
          if (mine.length < 2) { if (mine.some((x) => s.has(x._id))) return false; continue; }
          const idx = mine.map((x) => s.get(x._id).index).sort((a, b) => a - b);
          if (idx.join() !== mine.map((_, i) => i + 1).join()) return false;
        }
        return true;
      }
    ));
  });
});
