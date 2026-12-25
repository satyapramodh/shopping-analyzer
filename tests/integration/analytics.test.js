import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

function receipt(transactionDate, ...itemArray) {
  return {
    transactionDate, warehouseName: 'North', itemArray,
    total: itemArray.reduce((sum, line) => sum + (line.amount ?? line.lineItemPrice ?? 0), 0)
  };
}

function item(itemDescription01, amount, unit = 1) {
  return { itemNumber: itemDescription01, itemDescription01, amount, unit };
}

function daysAgo(days) {
  const today = new Date();
  return new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - days))
    .toISOString().slice(0, 10);
}

describe('Analytics dashboard', () => {
  let frame, doc;
  const find = selector => doc.querySelector(selector);
  const rows = id => Array.from(find(`#${id} tbody`).rows, row =>
    Array.from(row.cells, cell => cell.textContent.trim()));

  beforeEach(async () => {
    frame = document.createElement('iframe');
    frame.src = 'index.html';
    await new Promise(resolve => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    doc = frame.contentDocument;
  });

  afterEach(() => {
    window.collectFrameCoverage?.(frame.contentWindow);
    frame.remove();
  });

  async function open(tab) {
    const panel = find(`#${tab}`);
    const shown = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (panel.style.display !== 'block') return;
        observer.disconnect();
        resolve();
      });
      observer.observe(panel, { attributes: true });
    });
    find(`[data-tab="${tab}"]`).click();
    await shown;
  }

  async function upload(...receipts) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(receipts)], 'receipts.json'));
    const input = find('#jsonFile');
    input.files = transfer.files;
    await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(find('#status'), { childList: true });
      input.dispatchEvent(new Event('change'));
    });
  }

  it('ranks unit price changes chronologically, excluding zero units and returns', async () => {
    await open('price-analysis');
    await upload(
      receipt('2025-02-01', item('Tea <A>', 12), item('Milk', 6), item('Coffee', 8),
        item('Rice', 3), item('Jam', 5), item('Bread', 1, 0), item('Juice', -2)),
      receipt('2025-01-01', item('Tea <A>', 12, 2), item('Milk', 4), item('Coffee', 10),
        item('Rice', 6), item('Jam', 5), item('Bread', 2), item('Juice', 4))
    );
    expect(rows('priceIncreaseTable')).to.deep.equal([
      ['Tea <A>', '$6.00 → $12.00', '+$6.00', '+100.0%'],
      ['Milk', '$4.00 → $6.00', '+$2.00', '+50.0%']
    ]);
    expect(rows('priceDecreaseTable')).to.deep.equal([
      ['Rice', '$6.00 → $3.00', '-$3.00', '-50.0%'],
      ['Coffee', '$10.00 → $8.00', '-$2.00', '-20.0%']
    ]);
    expect(rows('mostExpensiveTable')[0]).to.deep.equal(['Tea <A>', '$12.00', '$9.00', '2']);
    expect(rows('mostExpensiveTable')).to.have.length(5);
  });

  it('forecasts only repeat purchases due in each window, not refunds or same-day repeats', async () => {
    await upload(
      receipt(daysAgo(0), item('Tea <A>', 6), item('Soap', 3), item('Rice', 9), item('Oil', 10),
        item('Salt', 2), item('Salt', 2), item('Milk', -4), item('Bread', 0), item('Jam', 1)),
      receipt(daysAgo(1), item('Coffee', 12)),
      receipt(daysAgo(3), item('Tea <A>', 3), item('Milk', 4), item('Bread', 4), item('Eggs', 2), item('Coffee', 8)),
      receipt(daysAgo(4), item('Eggs', 2)),
      receipt(daysAgo(6), item('Tea <A>', 3)),
      receipt(daysAgo(9), item('Jam', 2)),
      receipt(daysAgo(21), item('Soap', 3)),
      receipt(daysAgo(60), item('Rice', 9)),
      receipt(daysAgo(180), item('Oil', 10))
    );
    await open('forecast');
    expect(find('#fc-weeklyCount').textContent).to.equal('4');
    expect(rows('fc-weeklyTable').map(([name, frequency, , due, cost]) =>
      [name, frequency, due, cost])).to.deep.equal([
      ['Eggs', '~1d', 'Due now', '$2.00'],
      ['Coffee', '~2d', 'Tomorrow', '$10.00'],
      ['Tea <A>', '~3d', '3 days', '$4.00']
    ]);
    expect(find('#fc-weeklyTotal').textContent).to.equal('$16.00');
    expect(rows('fc-monthlyTable')[0][3]).to.equal('3 weeks');
    expect(rows('fc-quarterlyTable')[0][3]).to.equal('2 months');
    expect(rows('fc-yearlyTable')[0][3]).to.equal('6 months');
  });

  it('counts actual visit times, computes effective tax, and predicts replenishment by units', async () => {
    await open('analysis');
    const tea = { itemId: 1, itemName: 'Tea <A>', quantity: 2, lineItemPrice: 10 };
    const oats = { itemNumber: 2, amount: 5 };
    await upload(
      { ...receipt('2025-01-12', tea, oats), total: 16.5, taxes: 1.5, transactionDateTime: '2025-01-12T09:30:00' },
      { ...receipt('2025-01-05', tea, oats), transactionDateTime: '2025-01-05T09:15:00' },
      { ...receipt('2025-01-13', { ...tea, lineItemPrice: -5 }), warehouseName: 'West' },
      { ...receipt('2025-01-14'), total: 1, taxes: 1, warehouseName: 'East' }
    );
    const values = id => frame.contentWindow.Chart.getChart(id).data.datasets[0].data;
    expect(values('dowChart')).to.deep.equal([2, 1, 1, 0, 0, 0, 0]);
    expect(values('hourChart')[9]).to.equal(2);
    expect(values('hourChart').reduce((sum, visits) => sum + visits)).to.equal(2);
    expect(values('warehouseChart')).to.deep.equal([31.5, 1, -5]);
    expect(rows('taxTable')).to.deep.equal([
      ['North', '$1.50', '5.00%'], ['East', '$1.00', '0.00%'], ['West', '$0.00', '0.00%']
    ]);
    expect(rows('recurringTable')).to.deep.equal([
      ['Tea <A>', '2', '4', new Date(2025, 0, 12).toLocaleDateString(), new Date(2025, 0, 19).toLocaleDateString()],
      ['Item #2', '2', '7', new Date(2025, 0, 12).toLocaleDateString(), new Date(2025, 0, 19).toLocaleDateString()]
    ]);
    find('#locationFilter input[value$="|North"]').click();
    find('#applyFiltersBtn').click();
    expect(rows('recurringTable')).to.be.empty;
  });

  it('keeps products without SKUs separate and ignores reversals across all tabs', async () => {
    const bag = [
      { itemDescription01: 'Almonds', amount: 4 }, { itemName: 'Peanuts', amount: 2 },
      { itemDescription01: '/123', amount: 1 }, { amount: 2 }
    ];
    await upload(receipt(daysAgo(0), ...bag), receipt(daysAgo(5), ...bag));
    await open('price-analysis');
    expect(rows('mostExpensiveTable').map(row => row[0])).to.deep.equal(['Almonds', 'Peanuts']);
    await open('forecast');
    expect(find('#fc-weeklyTotal').textContent).to.equal('$6.00');
    await open('analysis');
    expect(rows('recurringTable').map(row => row[0])).to.deep.equal(['Almonds', 'Peanuts']);
    expect(find('#recurringTable tbody td:last-child').style.color).to.equal('inherit');
  });

  it('retains warehouse totals for incomplete receipts without inventing visits or purchases', async () => {
    await open('analysis');
    const analysis = frame.contentWindow.costcoApp.components.get('analysis');
    analysis.render([
      { location: 'Outlet', transactionDate: 'invalid', total: 11, taxes: 1, itemArray: [item('Tea', 10)] },
      { transactionDate: '2025-01-01', total: 10, itemArray: [item('Tea', 10)] }
    ]);
    await analysis.init();
    analysis.render(null);
    expect(rows('taxTable')).to.deep.equal([
      ['Outlet', '$1.00', '10.00%'], ['Unknown', '$0.00', '0.00%']
    ]);
    expect(rows('recurringTable')).to.be.empty;
    expect(frame.contentWindow.Chart.getChart('dowChart').data.datasets[0].data)
      .to.deep.equal([0, 0, 0, 1, 0, 0, 0]);
  });

  it('updates remaining forecast cards when a period detail card is absent', async () => {
    find('#fc-weeklyTable').closest('.card').remove();
    await open('forecast');
    await upload(receipt(daysAgo(0), item('Soap', 4)), receipt(daysAgo(15), item('Soap', 6)));
    expect(find('#fc-monthlyTotal').textContent).to.equal('$5.00');
    expect(rows('fc-monthlyTable')[0][0]).to.equal('Soap');
  });
});
