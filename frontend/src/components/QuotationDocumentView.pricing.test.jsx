import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import QuotationDocumentView from './QuotationDocumentView';

afterEach(cleanup);

const row = (label, over = {}) => ({ label, package: 30000, airfare: 0, visa: 0, tcs: 0, pax: 2, ...over });
const sheet = () => [
  { name: 'Option 1', rows: [row('Adult'), row('Extra bed', { pax: 1 }), row('CWB', { tcs: 0, pax: 1 }), row('CNB', { pax: 0, package: 0, airfare: 0, visa: 0, tcs: 0 })] },
  { name: 'Option 2', rows: [row('Adult', { package: 36000 }), row('Extra bed', { pax: 0 }), row('CWB', { pax: 0 }), row('CNB', { pax: 0 })] }
];
const hotelQuotation = (over = {}) => ({
  quotationNo: '7H-QT-2026-001', quotationType: 'Only Hotel', clientName: 'Aarav', destination: 'TAJ LAKE PALACE', paxDetails: '2 Adults',
  packageDetails: { hotels: [{ city: 'Udaipur', hotelName: 'Taj Lake Palace' }], inclusions: [] },
  pricing: { grandTotal: 5, totalCostPerPerson: 5, totalCostNote: 'OLD PRICE LINE', items: [{ name: 'Package', costPerPerson: 5, note: 'Per person' }] },
  priceTables: sheet(), ...over
});
const show = (q) => render(<MemoryRouter><QuotationDocumentView quotation={q} /></MemoryRouter>);
// The price tables of the document (the overview of the hotel stays is a table too, and is not one of them).
const priceTables = (container) => [...container.querySelectorAll('table.qd-ptable')];
const pricingHeading = () => screen.queryByRole('heading', { name: 'Pricing' });

describe('the PRICING of a hotel quotation, as on the company sheet', () => {
  it('prints a Pricing section, then each option with the sheet\'s columns, its rows and its Grand Total', () => {
    const { container } = show(hotelQuotation());
    expect(pricingHeading()).toBeInTheDocument();
    const tables = priceTables(container);
    expect(tables).toHaveLength(2);
    const first = tables[0];
    expect(within(first).getByText('Option 1')).toBeInTheDocument();
    // Only Hotel: Airfare, Visa and TCS are not part of a hotel quotation, so only Package is shown.
    expect(within(first).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Option 1', 'Sr No', 'Package', 'Total', 'PAX', 'Final Price']);
    const adult = within(first).getByText('Adult').closest('tr');
    expect(within(adult).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Adult', '30,000', '30,000', '2', '60,000']);
    const grand = within(first).getByText('Grand Total').closest('tr');
    expect(grand).toHaveTextContent('Rs 1,20,000'); // (30,000×2 + 30,000×1 + 30,000×1) → pax 2+1+1 = rows; actually rowFinal = 30000 × pax: adult 60000, extrabed 30000, cwb 30000 = 120000
    expect(screen.getByText('Rs 72,000')).toBeInTheDocument(); // option 2: 36,000 × 2 = 72,000
  });

  it('uses PAX and Final Price, not the sheet\'s "No of Person" and second "Total"', () => {
    show(hotelQuotation());
    expect(screen.getAllByText('PAX').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Final Price').length).toBeGreaterThan(0);
    expect(screen.queryByText('No of Person')).toBeNull();
  });

  it('leaves cells empty where nothing was entered, like the sheet', () => {
    show(hotelQuotation());
    const cnb = screen.getAllByText('CNB')[0].closest('tr');
    // Only Hotel: columns are Sr No, Package, Total, PAX, Final Price — 5 cells (label + 4)
    expect(within(cnb).getAllByRole('cell').map((c) => c.textContent)).toEqual(['CNB', '', '', '', '']);
  });

  it('does not print an option that has nothing entered, and replaces the old price list', () => {
    const { container } = show(hotelQuotation({ priceTables: [sheet()[0], { name: 'Option 2', rows: [row('Adult', { package: 0, airfare: 0, visa: 0, tcs: 0, pax: 0 })] }] }));
    expect(priceTables(container)).toHaveLength(1);
    expect(container).not.toHaveTextContent('Option 2');
    expect(container).not.toHaveTextContent('OLD PRICE LINE');
    expect(container).not.toHaveTextContent('Pricing Breakdown');
  });

  it('a hotel quotation without tables prints its old price list as before', () => {
    const { container } = show(hotelQuotation({ priceTables: [] }));
    expect(priceTables(container)).toHaveLength(0);
    expect(container).toHaveTextContent('OLD PRICE LINE');
  });

  it('other kinds of quotation never print pricing tables', () => {
    const { container } = show(hotelQuotation({ quotationType: 'Visa' }));
    expect(pricingHeading()).toBeNull();
    expect(priceTables(container)).toHaveLength(0);
  });

  it('works from what was typed in the form (text), so the preview matches the screen', () => {
    show(hotelQuotation({ priceTables: [{ name: 'Typed', rows: [{ label: 'Adult', package: '1000', airfare: '500', visa: '200', tcs: '100', pax: '3' }] }] }));
    const adult = screen.getByText('Adult').closest('tr');
    // Only Hotel: when Airfare, Visa, and TCS are entered, they are shown and included in Total and Final Price
    expect(within(adult).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Adult', '1,000', '500', '200', '100', '1,800', '3', '5,400']);
  });

  it('shows hostile text in a name as plain text', () => {
    const { container } = show(hotelQuotation({ priceTables: [{ name: '<img src=x onerror=alert(1)>', rows: [row('<b>Adult</b>')] }] }));
    expect(container).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img[onerror]')).toBeNull();
    expect(container.querySelector('table.qd-ptable b')).toBeNull();
  });

  it('shows Airfare column and adds it to Total when airfare is entered on a hotel quotation', () => {
    const airfareSheet = [
      { name: 'Option 1', rows: [{ label: 'Adult', package: 160000, airfare: 37500, visa: 0, tcs: 3200, pax: 2 }] },
      { name: 'Option 2', rows: [{ label: 'Adult', package: 150000, airfare: 37500, visa: 0, tcs: 3000, pax: 2 }] }
    ];
    const { container } = show(hotelQuotation({ priceTables: airfareSheet }));
    const tables = priceTables(container);
    expect(tables).toHaveLength(2);
    // Table headers should include Airfare and TCS, but not Visa (0)
    expect(within(tables[0]).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Option 1', 'Sr No', 'Package', 'Airfare', 'TCS', 'Total', 'PAX', 'Final Price']);
    const opt2Adult = within(tables[1]).getByText('Adult').closest('tr');
    // Adult: 150000 + 37500 + 3000 = Total 1,90,500; Final Price 3,81,000 for 2 Pax
    expect(within(opt2Adult).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Adult', '1,50,000', '37,500', '3,000', '1,90,500', '2', '3,81,000']);
  });

  it('prints Additional Pricing Details & Notes below pricing tables and on StayPage when combined with options', () => {
    const { container } = show(hotelQuotation({ pricing: { notes: '<ul><li>Permit fee extra</li></ul>' } }));
    const page = container.querySelector('[id$="-pricing"]');
    expect(page).toHaveTextContent('Additional Pricing Details & Notes');
    expect(page).toHaveTextContent('Permit fee extra');
    cleanup();
    const withOptions = show(hotelQuotation({
      options: [{ name: 'Option 1', hotels: [{ hotelName: 'Taj Lake Palace', city: 'Udaipur' }] }],
      pricing: { notes: '<ul><li>Permit fee extra</li></ul>' }
    }));
    expect(withOptions.container.querySelector('[id$="-stay"]')).toHaveTextContent('Permit fee extra');
  });
});
