import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ create: true }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'me' }, can: (m, a) => (a === 'canCreate' ? h.create : true), canEditRecord: () => true }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('../services/quotationService', () => ({ default: { getQuotations: vi.fn(), getStats: vi.fn(), deleteQuotation: vi.fn(), duplicateQuotation: vi.fn(), updateQuotation: vi.fn() } }));
vi.mock('../services/confirmationService', () => ({ default: { confirm: vi.fn() } }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../components/ExportButton', () => ({ default: () => null }));
vi.mock('../components/QuotationPreviewModal', () => ({ default: () => null }));
vi.mock('../components/QuotationDocumentView', () => ({ default: () => null }));
vi.mock('../components/confirmation/ConfirmBookingDialog', () => ({ default: () => null }));
vi.mock('../utils/quotationPdfGenerator', () => ({ generateQuotationPDF: vi.fn() }));

import quotationService from '../services/quotationService';
import QuotationListPage from './QuotationListPage';

const quote = (n, over = {}) => ({ _id: `q${n}`, quotationNo: `7H-QT-2026-00${n}`, quotationType: 'Package', status: 'Sent', clientName: 'Punit Vora', clientPhone: '98765 43210', paxDetails: '8 Adults', destination: 'Bhutan', duration: '6N', travelDate: '2027-03-21', pricing: { totalCostPerPerson: 20000, grandTotal: 40000 }, sales: 'Me', ops: 'Ops', createdAt: `2026-12-0${n}T10:00:00.000Z`, ...over });
const Where = () => <div data-testid="where">{useLocation().pathname + useLocation().search}</div>;
const show = () => render(<MemoryRouter initialEntries={['/quotations']}><Routes><Route path="/quotations" element={<QuotationListPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
const rowFor = (no) => screen.getByText(no).closest('tr');

beforeEach(() => {
  h.create = true;
  quotationService.getQuotations.mockReset();
  quotationService.getStats.mockReset().mockResolvedValue({ success: true, data: { total: 0, confirmed: 0, drafts: 0, pipeline: 0 } });
});
afterEach(cleanup);

describe('another quotation for the same client', () => {
  it('marks a client\'s quotations "Quote 1 of 3", "Quote 2 of 3"... and leaves a one-quotation client unmarked', async () => {
    quotationService.getQuotations.mockResolvedValue({ success: true, data: [quote(3), quote(2), quote(1), quote(4, { clientName: 'Helena', clientPhone: '' })] });
    show();
    await screen.findByText('7H-QT-2026-001');
    expect(within(rowFor('7H-QT-2026-001')).getByText('Quote 1 of 3')).toBeInTheDocument();
    expect(within(rowFor('7H-QT-2026-002')).getByText('Quote 2 of 3')).toBeInTheDocument();
    expect(within(rowFor('7H-QT-2026-003')).getByText('Quote 3 of 3')).toBeInTheDocument();
    expect(within(rowFor('7H-QT-2026-004')).queryByText(/Quote \d of/)).not.toBeInTheDocument();
  });

  it('"+ New quote" starts a new quotation based on that row\'s client', async () => {
    quotationService.getQuotations.mockResolvedValue({ success: true, data: [quote(1)] });
    show();
    await screen.findByText('7H-QT-2026-001');
    await userEvent.click(within(rowFor('7H-QT-2026-001')).getByRole('button', { name: /New quote/ }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/quotations/new?fromQuotation=q1');
  });

  it('is offered only to people who may create quotations', async () => {
    h.create = false;
    quotationService.getQuotations.mockResolvedValue({ success: true, data: [quote(1)] });
    show();
    await screen.findByText('7H-QT-2026-001');
    expect(screen.queryByRole('button', { name: /New quote/ })).not.toBeInTheDocument();
  });
});
