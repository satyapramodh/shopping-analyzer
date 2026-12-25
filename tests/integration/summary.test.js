import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

const sale = {
  transactionDate: '2025-12-15', total: 30,
  itemArray: [
    { itemNumber: 111, itemDescription01: 'Tea', unit: 2, amount: 40 },
    { itemDescription01: '/111', amount: -10 }
  ],
  tenderArray: [{ tenderDescription: 'COSTCO VISA', amountTender: 30 }]
};
const refund = {
  transactionDate: '2026-01-15T12:00:00', total: -15,
  itemArray: [
    { itemNumber: 111, itemDescription01: 'Tea', itemDepartmentNumber: 13, unit: -1, amount: -20 },
    { itemDescription01: '/111', amount: 5 }
  ],
  tenderArray: [{ tenderDescription: 'COSTCO VISA', amountTender: -15 }]
};

describe('Summary dashboard', () => {
  let frame, app, doc;
  const text = selector => doc.querySelector(selector).textContent.trim();
  const row = selector => Array.from(doc.querySelector(`${selector} tbody tr`).cells, cell => cell.textContent.trim());
  const chart = id => frame.contentWindow.Chart.getChart(id);

  beforeEach(async () => {
    frame = document.createElement('iframe');
    frame.src = 'index.html';
    await new Promise(resolve => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    doc = frame.contentDocument;
    app = frame.contentWindow.costcoApp;
  });

  afterEach(() => {
    window.collectFrameCoverage?.(frame.contentWindow);
    frame.remove();
  });

  async function open(tab) {
    await app.switchTab(tab);
    const component = app.components.get(tab);
    await component.init();
    return component;
  }

  it('shows only retained savings after a partial return and clears the chart on an empty filter', async () => {
    const discounts = await open('discounts');
    discounts.render([sale, refund]);
    expect(text('#disc-totalSaved')).to.equal('$5.00');
    expect(text('#disc-count')).to.equal('1');
    expect(text('#disc-avg')).to.equal('$5.00');
    expect(text('#disc-topItemAmt')).to.equal('$5.00 saved');
    expect(row('#topDiscountsTable')).to.deep.equal(['111', '$5.00', '1', '$5.00']);
    expect(chart('discountChart').data.datasets[0].data).to.deep.equal([5]);

    discounts.render([]);
    expect(text('#disc-totalSaved')).to.equal('$0.00');
    expect(text('#topDiscountsTable tbody')).to.equal('No discounts detected.');
    expect(chart('discountChart')).to.be.undefined;
  });

  it('separates net returns from adjustments and clears the department chart when filtered out', async () => {
    const refunds = await open('refunds');
    const adjustment = {
      transactionDate: '2026-01-16T12:00:00', total: -3,
      itemArray: [{ itemDescription01: 'Price match', unit: 1, amount: -3, itemDepartmentNumber: 13 }]
    };
    refunds.render([sale, refund, adjustment]);
    expect(text('#ref-totalReturned')).to.equal('$15.00');
    expect(text('#ref-totalAdjustments')).to.equal('$3.00');
    expect(text('#ref-rate')).to.equal('50.00%');
    expect(text('#ref-netSpend')).to.equal('$12.00');
    expect(row('#returnsTable')).to.deep.equal(['Tea', '01/15/2026', '-', '-', '$15.00']);
    expect(row('#adjustmentsTable')).to.deep.equal(['Price match', '01/16/2026', '$3.00', '-', '-']);
    expect(chart('refundsDeptChart').data.labels).to.deep.equal(['Dept 13']);
    expect(chart('refundsDeptChart').data.datasets[0].data).to.deep.equal([18]);

    refunds.render([]);
    expect(text('#ref-netSpend')).to.equal('$0.00');
    expect(text('#returnsTable tbody')).to.equal('No returns');
    expect(text('#adjustmentsTable tbody')).to.equal('No adjustments');
    expect(chart('refundsDeptChart')).to.be.undefined;
  });

  it('uses the signed receipt total for exchanges instead of subtracting returns twice', async () => {
    const refunds = await open('refunds');
    refunds.render([{
      ...refund, total: 10,
      itemArray: [...refund.itemArray, { itemDescription01: 'Coffee', unit: 1, amount: 25 }]
    }]);
    expect(text('#ref-totalReturned')).to.equal('$15.00');
    expect(text('#ref-netSpend')).to.equal('$10.00');
    expect(text('#ref-rate')).to.equal('60.00%');
  });

  it('keeps signed tender history, floors refund rewards and clears payment cards without tenders', async () => {
    const payments = await open('payments');
    const cash = { transactionDate: '2025-06-13', tenderArray: [{ tenderDescription: 'Cash', amountTender: 5 }] };
    payments.render([sale, refund, cash]);
    expect(text('#pay-total')).to.equal('$20.00');
    expect(text('#pay-methodCount')).to.equal('2');
    expect(text('#pay-topMethod')).to.equal('COSTCO VISA');
    expect(text('#pay-citiRewards')).to.equal('$0.35');
    expect(row('#paymentsTable')).to.deep.equal(['COSTCO VISA', 'All Time', '$15.00', '$0.30', '75.0%']);
    expect(chart('payMethodChart').data.datasets[0].data).to.deep.equal([15, 5]);
    const history = chart('payHistoryChart').data;
    expect(history.labels).to.deep.equal(['2025', '2026']);
    expect(history.datasets.map(series => series.data)).to.deep.equal([[30, -15], [5, 0]]);

    payments.render([refund]);
    expect(text('#pay-total')).to.equal('-$15.00');
    expect(text('#pay-citiRewards')).to.equal('$0.00');
    payments.render([sale, refund, refund]);
    expect(row('#paymentsTable').at(-1)).to.equal('0.0%');

    payments.render([{ total: 10 }]);
    expect(text('#paymentsTable tbody')).to.equal('No payment data');
    expect(chart('payMethodChart')).to.be.undefined;
    expect(chart('payHistoryChart')).to.be.undefined;
    expect(text('#pay-total')).to.equal('$0.00');
  });

  it('weights fuel prices by gallons, splits grades by month and clears all fuel charts', async () => {
    const gas = await open('gas');
    gas.render([sale, {
      transactionDate: '2026-02-15', warehouseName: 'North', total: 30,
      itemArray: [{ itemNumber: 800599, fuelUnitQuantity: 10, itemUnitPriceAmount: 3, amount: 30 }]
    }, {
      transactionDate: '2026-01-12', warehouseName: 'South', total: 20,
      itemArray: [{ itemNumber: 800877, fuelUnitQuantity: 5, itemUnitPriceAmount: 4, amount: 20 }]
    }]);
    expect(text('#gas-totalSpent')).to.equal('$50.00');
    expect(text('#gas-totalGallons')).to.equal('15.0');
    expect(text('#gas-avgPrice')).to.equal('$3.33');
    expect(text('#gas-visits')).to.equal('2');
    expect(text('#gas-locations')).to.equal('2 Locations');
    const prices = chart('gasPriceHistoryChart').data;
    expect(prices.labels).to.deep.equal(['2026-01', '2026-02']);
    expect(prices.datasets.map(series => series.data)).to.deep.equal([[4, null], [null, 3]]);
    expect(chart('gasSpendBreakdownChart').data.datasets.map(series => series.data)).to.deep.equal([[20, 0], [0, 30]]);
    expect(chart('gasMonthlyChart').data.datasets[0].data).to.deep.equal([20, 30]);

    gas.render([]);
    expect(text('#gas-visits')).to.equal('0');
    expect(text('#gas-totalSpent')).to.equal('$0.00');
    for (const id of ['gasPriceHistoryChart', 'gasSpendBreakdownChart', 'gasMonthlyChart']) {
      expect(chart(id)).to.be.undefined;
    }
  });

  it('distinguishes reversed coupons from undiscounted purchases', async () => {
    const discounts = await open('discounts');
    discounts.render([refund]);
    expect(text('#disc-totalSaved')).to.equal('-$5.00');
    expect(text('#disc-count')).to.equal('0');
    expect(text('#disc-avg')).to.equal('$0.00');
    discounts.render([{ total: 10 }]);
    expect(text('#disc-topItem')).to.equal('-');
    expect(text('#topDiscountsTable tbody')).to.equal('No discount data');
  });

  it('shows undated returns and adjustments even when no purchase is in range', async () => {
    const refunds = await open('refunds');
    refunds.render([sale]);
    expect(text('#returnsTable tbody')).to.equal('No returns');
    expect(text('#adjustmentsTable tbody')).to.equal('No adjustments');
    refunds.render([{ total: -17, itemArray: [...refund.itemArray, { itemDescription01: 'Credit', amount: -2 }] }]);
    expect(row('#returnsTable')[1]).to.equal('-');
    expect(row('#adjustmentsTable')[1]).to.equal('-');
    expect(text('#ref-rate')).to.equal('0.00%');
    expect(text('#ref-netSpend')).to.equal('-$17.00');
  });

  it('supports chart-only layouts without summary cards or tables', async () => {
    doc.querySelectorAll('#disc-totalSaved, #ref-totalReturned, #gas-totalSpent, #pay-total, ' +
      '#topDiscountsTable, #returnsTable, #adjustmentsTable, #paymentsTable').forEach(node => node.remove());
    for (const [tab, id] of [
      ['discounts', 'discountChart'], ['refunds', 'refundsDeptChart'],
      ['payments', 'payMethodChart'], ['gas', 'gasMonthlyChart']
    ]) {
      const component = await open(tab);
      component.render([sale, refund]);
      expect(chart(id), tab).to.exist;
      component.render([]);
      expect(chart(id), tab).to.be.undefined;
    }
  });
});
