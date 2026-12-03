import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import QuotationDocumentView from './QuotationDocumentView';

afterEach(cleanup);

// The per-person price list (Package Price, Airfare, Other and the add-ons): what the page and the PDF print for each component.

const item = (over) => ({ id: 'air', name: 'Airfare', costPerPerson: 5000, note: 'Per person', isIncluded: true, type: 'per_person', ...over });
const quotation = (items, over = {}) => ({
  quotationNo: '7H-QT-2026-051', quotationType: 'Package', clientName: 'Parth Shah', destination: 'SOUTH INDIA', paxDetails: '6 Adults',
  itinerary: [{ dayNumber: 'Day 01', title: 'Arrive', description: 'Meet' }], packageDetails: { hotels: [], inclusions: ['Breakfast'] },
  pricing: { items, totalCostPerPerson: 5000, grandTotal: 30000, totalCostNote: 'Rs 5,000 Per person (Incl of GST)' },
  ...over
});
const show = (q) => render(<MemoryRouter><QuotationDocumentView quotation={q} /></MemoryRouter>).container;
const OPTION = { name: 'Option 1', hotels: [{ hotelName: 'Hotel Sunrise', city: 'Udaipur' }], pricePerPerson: 30000, totalPrice: 180000 };

const pricingPage = (container) => container.querySelector('[id$="-pricing"]');

describe('the price list of a quotation', () => {
  it('has a page of its own, the numbered section "Pricing", after the days', () => {
    const page = show(quotation([item()]));
    expect(pricingPage(page)).not.toBeNull();
    expect(pricingPage(page)).toHaveTextContent('Pricing Breakdown');
    const rows = [...page.querySelectorAll('.qd-band')].map((band) => [band.querySelector('.num').textContent, band.querySelector('h2').textContent]);
    expect(rows).toContainEqual(['II', 'Pricing']);
    expect(page.querySelector('[id$="-days"]').compareDocumentPosition(pricingPage(page)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no pricing page when no price was typed', () => {
    const page = show(quotation([], { pricing: { items: [], totalCostPerPerson: 0, grandTotal: 0, totalCostNote: '' } }));
    expect(pricingPage(page)).toBeNull();
  });

  it('prints an included Airfare with its price and note', () => {
    const page = show(quotation([item()]));
    expect(page).toHaveTextContent('Pricing Breakdown');
    expect(page).toHaveTextContent(/Airfare:\s*Rs 5,000 Per person/);
    expect(page).not.toHaveTextContent('optional, not in the total');
  });

  it('prints an Airfare marked "Excluded / Optional" as an optional extra instead of dropping it, and does not count it in the total', () => {
    const excluded = item({ isIncluded: false });
    const page = show(quotation([excluded], { pricing: { items: [excluded], totalCostPerPerson: 0, grandTotal: 0, totalCostNote: 'Rs 0 Per person' } }));
    expect(page).toHaveTextContent(/Airfare:\s*Rs 5,000 Per person \(optional, not in the total\)/);
    expect(page).not.toHaveTextContent('Total Package'); // the total stays what it was: nothing was added to it
  });

  it('leaves out an untouched line and an optional component that has no price', () => {
    const page = show(quotation([item({ id: 'pkg', name: '', costPerPerson: 0 }), item(), item({ id: 'add_1', name: 'Spa', costPerPerson: 0, isIncluded: false })]));
    expect(page).toHaveTextContent(/Airfare:\s*Rs 5,000/);
    expect(page).not.toHaveTextContent('Spa');
    expect(page.textContent).not.toMatch(/•\s*:\s*Rs 0/); // no line with no name and no price
  });

  it('prints Airfare and the add-ons under the hotel options, as Additional Components, and not the package price', () => {
    const page = show(quotation([item({ id: 'pkg', name: 'Package Price', costPerPerson: 25000 }), item(), item({ id: 'add_1', name: 'Gala dinner', costPerPerson: 1200, isIncluded: false })], { options: [OPTION] }));
    expect(page).toHaveTextContent('Hotel Sunrise');
    expect(page).toHaveTextContent('Additional Components');
    expect(page).toHaveTextContent(/Airfare:\s*Rs 5,000 Per person/);
    expect(page).toHaveTextContent(/Gala dinner:\s*Rs 1,200 Per person \(optional, not in the total\)/);
    expect(page).not.toHaveTextContent('Package Price');
    expect(page).not.toHaveTextContent('Pricing Breakdown'); // each option carries its own price
    expect(pricingPage(page)).toHaveTextContent('Additional Components'); // what is typed on top of the options still has its page
  });

  it('prints nothing extra under the options when only the package price is typed', () => {
    const page = show(quotation([item({ id: 'pkg', name: 'Package Price', costPerPerson: 25000 }), item({ costPerPerson: 0 })], { options: [OPTION] }));
    expect(page).not.toHaveTextContent('Additional Components');
    expect(pricingPage(page)).toBeNull(); // and no empty pricing page
  });

  it('prints none of it on a booking confirmation, which hides the prices unless the booking says to show them', () => {
    const confirmed = { ...quotation([item()]), confirmationInfo: { showPricing: false } };
    const page = show(confirmed);
    expect(page).not.toHaveTextContent('Airfare');
    expect(page).not.toHaveTextContent('Pricing Breakdown');
    expect(pricingPage(page)).toBeNull();
    cleanup();
    expect(show({ ...confirmed, options: [OPTION] })).not.toHaveTextContent('Additional Components');
  });

  it('prints Additional Pricing Details & Notes even when hotel options carry their own prices and there are no extra components', () => {
    const notes = '<ul><li>Nathula pass: Rs 5,500 per car</li><li>Toy Train: Rs 1,600 per person</li></ul>';
    const page = show(quotation([item({ id: 'pkg', name: 'Package Price', costPerPerson: 30100 }), item({ costPerPerson: 0 })], {
      options: [OPTION],
      pricing: { items: [], totalCostPerPerson: 30100, grandTotal: 120400, totalCostNote: 'From Rs 1,20,400', notes }
    }));
    expect(pricingPage(page)).not.toBeNull();
    expect(pricingPage(page)).toHaveTextContent('Additional Pricing Details & Notes');
    expect(pricingPage(page)).toHaveTextContent('Nathula pass: Rs 5,500 per car');
    expect(pricingPage(page)).toHaveTextContent('Toy Train: Rs 1,600 per person');
    expect(pricingPage(page)).not.toHaveTextContent('Additional Components');
    expect(pricingPage(page).querySelectorAll('li')).toHaveLength(2);
  });

  it('prints Additional Pricing Details & Notes alongside Additional Components when both exist under hotel options', () => {
    const page = show({
      ...quotation([item({ id: 'pkg', name: 'Package Price', costPerPerson: 25000 }), item()]),
      options: [OPTION],
      pricing: { items: [item({ id: 'pkg', name: 'Package Price', costPerPerson: 25000 }), item()], totalCostPerPerson: 30000, grandTotal: 180000, notes: '<p>50% advance required</p>' }
    });
    expect(pricingPage(page)).toHaveTextContent('Additional Components');
    expect(pricingPage(page)).toHaveTextContent('Airfare');
    expect(pricingPage(page)).toHaveTextContent('50% advance required');
  });
});
