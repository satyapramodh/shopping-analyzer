import { describe, it, expect } from '../setup.js';
import {
  annualRewards, buildCategorySummaries, buildItemSummaries, collectDiscountInsights,
  collectGasInsights, collectPaymentInsights, collectRefundInsights, extractDiscountTarget
} from '../../src/utils/dataTransforms.js';

const purchase = {
  transactionDate: '2025-12-31', total: 15,
  itemArray: [
    { itemNumber: '111', itemDescription01: 'Tea', unit: 1, amount: 20 },
    { itemDescription01: '/111', unit: -1, amount: -5 }
  ],
  tenderArray: [{ tenderDescription: 'VISA', amountTender: 15 }]
};
const refund = {
  transactionDate: '2026-01-01', total: -15,
  itemArray: [
    { itemNumber: '111', itemDescription01: 'Tea', unit: -1, amount: -20 },
    { itemDescription01: '/111', unit: 1, amount: 5 }
  ],
  tenderArray: [{ tenderDescription: 'VISA', amountTender: -15 }]
};

describe('Receipt accounting', () => {
  it('provides empty summaries before any transactions are loaded', () => {
    expect(buildItemSummaries()).to.deep.equal([]);
    expect(buildCategorySummaries()).to.deep.equal([]);
    expect(collectDiscountInsights()).to.deep.equal({ totalSaved: 0, discountCount: 0, topItems: [] });
    expect(collectRefundInsights()).to.include({ totalPurchases: 0, totalReturned: 0, returnCount: 0 });
    expect(collectGasInsights()).to.include({ visits: 0, totalGallons: 0, averagePrice: 0 });
    expect(collectPaymentInsights()).to.deep.equal({ total: 0, methods: [], rewards: 0 });
  });

  it('uses annual merchandise subtotals and floors rewards for net-negative years', () => {
    expect(annualRewards([
      { transactionDate: '2024-01-01', subTotal: 80, total: 90 },
      { transactionDate: '2024-02-01', total: 20 },
      { transactionDate: '2025-01-01', total: -10 },
      { transactionDate: '2025-02-01', receiptType: 'Gas Station', total: 100 },
      { transactionDate: '2025-03-01', documentType: 'FuelReceipts', total: 100 },
      { total: 20 }
    ])).to.deep.equal([
      { year: '2025', spend: -10, reward: 0 },
      { year: '2024', spend: 100, reward: 2 }
    ]);
  });

  it('fills in missing names and tracks purchase ranges despite unordered and missing dates', () => {
    const line = { itemId: '7', quantity: 0, lineItemPrice: 5 };
    const [item] = buildItemSummaries([
      { transactionDate: '2025-02-01', itemArray: [line] },
      { transactionDate: '2025-03-01', warehouseName: 'West',
        itemArray: [{ ...line, itemName: 'Tea', quantity: 2 }] },
      { transactionDate: '2025-01-01', itemArray: [line] },
      { itemArray: [line] }, {}
    ]);
    expect(item).to.include({ name: 'Tea', unitCount: 5, totalSpent: 20 });
    expect(item.firstPurchase).to.deep.equal(new Date('2025-01-01'));
    expect(item.lastPurchase).to.deep.equal(new Date('2025-03-01'));
    expect(item.purchaseEvents[0]).to.include({ price: 5, quantity: 1 });
    expect(item.purchaseEvents[2]).to.include({ price: 2.5, warehouse: 'West' });
    expect(item.purchaseEvents[3].date).to.equal(null);
  });

  it('updates unnamed departments and orders net product and monthly balances', () => {
    const line = { itemDepartmentNumber: 3, itemNumber: 10, amount: 8, unit: 1 };
    const categories = buildCategorySummaries([
      { transactionDate: 'bad', itemArray: [line] },
      { transactionDate: '2025-03-10', itemArray: [
        { ...line, unit: -1, amount: -8, departmentDescription: 'Grocery' },
        { ...line, itemNumber: 20, itemDescription01: 'Tea', amount: 12 },
        { itemDescription01: '/20', amount: -2 }
      ] },
      { itemArray: [{ amount: 2 }] }
    ]);
    expect(categories[0]).to.include({ name: 'Grocery', spend: 10, refundAmount: 8, returnCount: 1 });
    expect(categories[0].monthly).to.deep.equal([['2025-03', 2], ['unknown', 8]]);
    expect(categories[0].items).to.deep.equal([
      { id: '20', name: 'Tea', total: 10, count: 1 },
      { id: '10', name: 'Item 10', total: 0, count: 0 }
    ]);
    expect(categories[1]).to.include({ id: 'Other', spend: 2 });
  });

  it('retains unnumbered promotions in savings without assigning them to a product', () => {
    const records = [{}, { itemArray: [
      { itemDescription01: '/sale', itemNumber: 7, amount: -2 },
      { itemDescription01: '/promo', amount: -4 },
      { itemDescription01: '/empty', amount: 0 }
    ] }];
    expect(extractDiscountTarget(null)).to.equal(null);
    expect(buildItemSummaries(records)).to.deep.equal([]);
    expect(collectDiscountInsights(records)).to.deep.equal({
      totalSaved: 6, discountCount: 2, topItems: [
        { id: '/promo', name: 'promo', total: 4, count: 1 },
        { id: '7', name: 'sale', total: 2, count: 1 }
      ]
    });
  });

  it('sorts dated returns and adjustments before undated ones, using actual refund dates', () => {
    const lines = [
      { unit: -1, amount: -5, purchaseDate: '2025-01-01', itemDepartmentNumber: 1 },
      { unit: 1, amount: -2, itemDescription01: 'Tea' }
    ];
    const result = collectRefundInsights([
      { itemArray: lines },
      { transactionDate: '2025-01-01', refundDate: '2025-01-07', refundDateTime: '2025-01-07T12:00:00',
        itemArray: lines },
      { transactionDate: 'invalid', itemArray: lines }
    ]);
    expect(result).to.include({ totalReturned: 15, totalAdjustments: 6, returnCount: 3 });
    expect(result.returns[0]).to.include({
      id: 'Unknown', name: 'Item #Unknown', daysKept: 6, returnDateTime: '2025-01-07T12:00:00'
    });
    expect(result.byDepartment.map(row => row.amount)).to.deep.equal([15, 6]);
    for (const rows of [result.returns, result.adjustments]) {
      expect(rows.map(row => row.returnDate)).to.deep.equal([new Date('2025-01-07'), null, null]);
      expect(rows[1].daysKept).to.equal(null);
    }
  });

  it('weights fuel prices by gallons and separates grades from unknown fuel records', () => {
    const gas = collectGasInsights([
      { receiptType: 'Gas Station', total: 7 },
      { warehouseName: 'West', transactionDate: '2025-05-02', total: 8, itemArray: [
        { itemNumber: 800877, fuelUnitQuantity: 2, itemUnitPriceAmount: 4, amount: 8 }
      ] },
      { warehouseName: 'West', transactionDate: '2025-05-01', total: 18, itemArray: [
        { itemNumber: '800599', fuelUnitQuantity: 6, itemUnitPriceAmount: 3, amount: 18 },
        { itemNumber: 'other', amount: 0 }
      ] },
      { documentType: 'FuelReceipts', transactionDate: '2025-04-15', total: 0,
        itemArray: [{ itemNumber: 800599, fuelUnitQuantity: 0 }] },
      purchase, {}
    ]);
    expect(gas).to.include({ totalSpent: 33, totalGallons: 8, averagePrice: 3.25, visits: 4, locationCount: 2 });
    expect(gas.monthly).to.deep.equal({ labels: ['2025-04', '2025-05', 'unknown'], values: [0, 26, 7] });
    expect(gas.priceHistory).to.deep.equal([
      { month: '2025-04', premium: null, regular: null },
      { month: '2025-05', premium: 4, regular: 3 },
      { month: 'unknown', premium: null, regular: null }
    ]);
    expect(gas.gradeBreakdown[1]).to.deep.equal({ month: '2025-05', premiumSpend: 8, regularSpend: 18 });
  });

  it('splits Costco Visa fuel and merchandise rewards and retains unidentified tenders', () => {
    const card = { tenderDescription: 'Costco Visa', amountTender: 100 };
    const result = collectPaymentInsights([
      { transactionDate: '2025-01-01', receiptType: 'Gas Station', tenderArray: [card] },
      { transactionDate: '2025-01-02', tenderArray: [card] },
      { tenderArray: [{ amountTender: 50 }] }, {}
    ]);
    expect(result).to.include({ total: 250, rewards: 6.5 });
    expect(result.methods[0]).to.include({ gasSpend: 100, merchSpend: 100, rewards: 6 });
    expect(result.methods[1].name).to.equal('Unknown');
    expect(result.methods[1].yearly).to.deep.equal([['Unknown', 50]]);
  });

  it('applies an unmatched coupon once, including when it is the only line', () => {
    const coupon = { itemDescription01: '/999', amount: -3 };
    const items = buildItemSummaries([
      { itemArray: [purchase.itemArray[0], purchase.itemArray[0], purchase.itemArray[0], coupon] },
      { itemArray: [coupon] }
    ]);
    expect(items.find(item => item.id === '999')).to.include({ discountTotal: 6, discountCount: 2 });
  });
  it('nets signed payments without losing the individual year balances', () => {
    const result = collectPaymentInsights([refund, purchase]);
    // Unlinked returns cannot erase a different year's earned rewards.
    expect(result).to.include({ total: 0, rewards: 0.15 });
    expect(result.methods[0].yearly).to.deep.equal([['2025', 15], ['2026', -15]]);
    expect(collectPaymentInsights([refund])).to.include({ total: -15, rewards: 0 });
  });

  it('cancels savings when a discounted purchase is returned', () => {
    const receipts = [purchase, refund];
    const [tea] = buildItemSummaries(receipts);
    expect(tea).to.include({ netSpend: 0, discountTotal: 0 });
    expect(tea.purchaseEvents[0].discountedTotal).to.equal(15);
    expect(collectDiscountInsights(receipts).totalSaved).to.equal(0);
    expect(collectRefundInsights(receipts).totalReturned).to.equal(15);
    expect(buildItemSummaries([refund])[0].netSpend).to.equal(-15);
  });
});
