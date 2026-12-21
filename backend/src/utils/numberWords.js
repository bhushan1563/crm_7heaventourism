// A rupee amount in words, Indian numbering (lakh/crore) - for the "Net Payable (in words)" line on a payslip.

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const belowThousand = (n) => {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${belowThousand(n % 100)}` : ''}`;
};

/** e.g. 125700 -> "One Lakh Twenty Five Thousand Seven Hundred Rupees Only". 0 or a non-finite amount -> "Zero Rupees Only". */
export const amountInWords = (amount) => {
  const n = Number(amount);
  const rupees = Math.round(Math.abs(Number.isFinite(n) ? n : 0));
  if (rupees === 0) return 'Zero Rupees Only';

  const crore = Math.floor(rupees / 1_00_00_000);
  const lakh = Math.floor((rupees % 1_00_00_000) / 1_00_000);
  const thousand = Math.floor((rupees % 1_00_000) / 1000);
  const rest = rupees % 1000;

  const parts = [
    crore && `${belowThousand(crore)} Crore`,
    lakh && `${belowThousand(lakh)} Lakh`,
    thousand && `${belowThousand(thousand)} Thousand`,
    rest && belowThousand(rest)
  ].filter(Boolean);

  return `${parts.join(' ')} Rupees Only`;
};

export default amountInWords;
