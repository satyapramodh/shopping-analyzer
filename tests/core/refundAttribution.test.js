import { describe, it, expect } from '../setup.js';
import '../../src/refundAttribution.js';

function lot(transactionBarcode, transactionDate, warehouseName, amount = 15) {
  return { transactionBarcode, transactionDate, warehouseName, total: amount,
    itemArray: [{ itemNumber: 7, unit: 1, amount }] };
}

const a = lot('A', '2024-10-01', 'North');
const b = lot('B', '2025-10-01', 'West');
const refund = {
  transactionDate: '2026-01-01', transactionDateTime: '2026-01-01T10:45:00', warehouseName: 'East',
  total: -12, itemArray: [{ itemNumber: 7, amount: -15, unit: -1 }, { itemDescription01: '/7 TPD', amount: 3 }]
};

describe('Refund attribution', () => {
  it('uses the latest prior matching price unless a purchase reference takes precedence', () => {
    const later = lot('D', '2026-03-01', 'East');
    const otherPrice = lot('C', '2025-12-01', 'South', 10);
    const [linked] = window.attributeRefunds([refund, a, later, b, otherPrice]);
    expect(linked).to.include({ warehouseName: 'West', transactionDate: '2025-10-01', refundDate: '2026-01-01' });
    expect(linked.transactionDateTime).to.equal('2026-01-01T10:45:00');
    const explicit = { ...refund, originalTransactionBarcode: 'A' };
    expect(window.attributeRefunds([explicit, a, b])[0].warehouseName).to.equal('North');
    expect(refund.warehouseName).to.equal('East');
  });

  it('splits units across lots and leaves unmatched units on the return date without losing cents', () => {
    const bulk = { ...refund, total: -38.01, taxes: -2.01, subTotal: -36,
      tenderArray: [{ amountTender: -38.01 }],
      itemArray: [{ itemNumber: 7, amount: -45, unit: -3 }, { itemDescription01: '/7', amount: 9 }] };
    const parts = window.attributeRefunds([bulk, a, b]).slice(0, 3);
    expect(parts.map(p => p.warehouseName)).to.deep.equal(['West', 'North', 'East']);
    for (const part of parts) {
      expect(part).to.include({ total: -12.67, subTotal: -12, taxes: -0.67 });
      expect(part.itemArray.map(i => i.amount)).to.deep.equal([-15, 3]);
      expect(part.tenderArray[0].amountTender).to.equal(-12.67);
    }
  });

  it('does not consume the same purchased unit twice', () => {
    const next = { ...refund, transactionDate: '2026-02-01', transactionDateTime: '2026-02-01T12:00:00' };
    const [first, second] = window.attributeRefunds([refund, next, a]);
    expect(first.transactionDate).to.equal('2024-10-01');
    expect(second.transactionDate).to.equal('2026-02-01');
  });
});
