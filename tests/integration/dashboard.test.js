import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

function receipt(barcode, date, quantity) {
  return {
    transactionBarcode: barcode, transactionDate: date, warehouseName: 'North',
    total: 15 * quantity, itemArray: [
      { itemNumber: 111, itemDepartmentNumber: 13, itemDescription01: 'Tea', unit: quantity, amount: 20 * quantity },
      { itemDescription01: '/111', unit: -quantity, amount: -5 * quantity }
    ],
    tenderArray: [{ tenderDescription: 'VISA', amountTender: 15 * quantity }]
  };
}

const sale = receipt('A', '2025-12-30', 2);
const returned = receipt('B', '2026-01-05', -1);

describe('Dashboard', () => {
  let frame, doc;
  const find = selector => doc.querySelector(selector);
  const text = selector => find(selector).textContent.trim();

  it('counts a multi-purchase return as one visit at the actual time', async () => {
    await upload([
      receipt('P1', '2025-02-01', 1), receipt('P2', '2025-07-01', 1),
      { ...receipt('R1', '2026-01-04', -2), transactionDateTime: '2026-01-04T18:30:00' }
    ]);
    expect(text('#ov-visits')).to.equal('3');
    expect(text('#ov-refundCount')).to.equal('1 Returns');
    await frame.contentWindow.costcoApp.switchTab('analysis');
    const counts = id => frame.contentWindow.Chart.getChart(find(id)).data.datasets[0].data;
    expect(counts('#hourChart')[18]).to.equal(1);
    expect(counts('#dowChart')[0]).to.equal(1);
  });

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

  async function upload(...files) {
    const transfer = new DataTransfer();
    files.forEach((data, index) => transfer.items.add(new File(
      [typeof data === 'string' ? data : JSON.stringify(data)], `${index}.json`
    )));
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

  it('keeps the active tab visible when a requested tab is unknown', async () => {
    const app = frame.contentWindow.costcoApp;
    const alerts = [];
    frame.contentWindow.alert = message => alerts.push(message);
    await app.switchTab('payments');
    await app.switchTab('overview');
    find('[data-tab="overview"]').click();
    await app.switchTab('missing');
    expect(alerts).to.deep.equal(['Failed to load tab: missing']);
    expect(find('.tab-content.active').id).to.equal('overview');
    expect(app.getStats().loadedComponents).to.deep.equal(['overview', 'payments']);
  });

  it('distinguishes a cancelled picker, invalid uploads and successful partial imports', async () => {
    const app = frame.contentWindow.costcoApp;
    find('#jsonFile').dispatchEvent(new Event('change'));
    expect(text('#status')).to.include('Waiting');
    const alerts = [];
    frame.contentWindow.alert = message => alerts.push(message);
    await upload('{');
    expect(app.getStats().dataLoaded).to.equal(false);
    expect(text('#status')).to.include('Failed to parse: 0.json');
    await upload([]);
    expect(text('#status')).to.equal('No valid transactions found.');
    await upload('{', [sale, sale, sale]);
    expect(text('#status')).to.include('2 duplicates skipped');
    expect(text('#status')).to.include('Failed to parse: 0.json');
    expect(app.getStats().recordCount).to.equal(1);
  });

  it('reports initialization errors if browser settings are inaccessible', async () => {
    const win = frame.contentWindow;
    const alerts = [];
    win.alert = message => alerts.push(message);
    Object.defineProperty(win, 'localStorage', {
      get() { throw new DOMException('Storage denied', 'SecurityError'); }
    });
    await win.costcoApp.init();
    expect(alerts).to.deep.equal(['Failed to initialize application. Please refresh the page.']);
  });

  it('keeps the last valid import when an unreadable receipt cannot be processed', async () => {
    const win = frame.contentWindow;
    const alerts = [];
    win.alert = message => alerts.push(message);
    await upload([sale]);
    await upload([{ transactionDate: '2026-01-01', itemArray: [null] }]);
    expect(alerts).to.deep.equal(['Failed to process uploaded files.']);
    expect(text('#ov-totalSpent')).to.equal('$30.00');
    expect(win.costcoApp.getStats().recordCount).to.equal(1);
  });

  it('still reports errors and loads data in a compact view without optional controls', async () => {
    const win = frame.contentWindow;
    const alerts = [];
    win.alert = message => alerts.push(message);
    for (const id of ['yearFilter', 'locationFilter', 'themeToggle', 'loadingOverlay', 'status']) {
      find(`#${id}`).remove();
    }
    const app = win.costcoApp;
    await app.init();
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify([sale])], 'compact.json'));
    find('#jsonFile').files = transfer.files;
    const rendered = new Promise(resolve => {
      const observer = new MutationObserver(() => { observer.disconnect(); resolve(); });
      observer.observe(find('#ov-totalSpent'), { childList: true });
    });
    find('#jsonFile').dispatchEvent(new Event('change'));
    await rendered;
    expect(text('#ov-totalSpent')).to.equal('$30.00');
    await app.switchTab('unknown');
    expect(alerts).to.deep.equal(['Failed to load tab: unknown']);
  });

  it('uses the online purchase filter for an in-store return of an online item', async () => {
    await upload([
      { orderNumber: 'Online', orderedDate: '2025-12-01', orderTotal: 20,
        orderLineItems: [{ itemNumber: '111', itemDescription: 'Tea' }] },
      { ...returned, total: -20, itemArray: [returned.itemArray[0]] },
      { transactionDate: '2026-05-01', transactionType: 'Refund', total: 0 }
    ]);
    expect(text('#ov-onlineSpent')).to.equal('$0.00');
    expect(text('#ov-refundCount')).to.equal('2 Returns');
  });

  it('honors None, restores All and persists a theme across toggles', async () => {
    const online = { orderNumber: 'W', orderedDate: '2025-03-01', orderTotal: 12 };
    await upload([online, online, {
      transactionDate: '2026-01-10', warehouseState: 'WA', warehouseName: 'North & West',
      documentType: 'FuelReceipts', total: 10, itemArray: [{ fuelUnitQuantity: 2.5, amount: 10 }]
    }]);
    expect(text('#ov-onlineSpent')).to.equal('$12.00');
    expect(text('#ov-gasGallons')).to.equal('2.5 Gallons');
    for (const prefix of ['year', 'loc']) {
      find(`#${prefix}DeselectAll`).click();
      find('#applyFiltersBtn').click();
      expect(text('#ov-totalSpent')).to.equal('$0.00');
      find(`#${prefix}SelectAll`).click();
      find('#applyFiltersBtn').click();
      expect(text('#ov-totalSpent')).to.equal('$22.00');
    }
    const initial = doc.body.dataset.theme;
    find('#themeToggle').click();
    expect(doc.body.dataset.theme).not.to.equal(initial);
    find('#themeToggle').click();
    expect(doc.body.dataset.theme).to.equal(initial);
  });

  it('attributes a later return to the purchase filters while retaining its actual date', async () => {
    await upload([sale], [sale, returned]);
    expect(text('#status')).to.include('2 total, 1 duplicate skipped');
    expect(text('#ov-itemCount')).to.equal('1 Items');
    expect(text('#ov-totalSpent')).to.equal('$15.00');
    expect(text('#topSpendersTable tbody td:last-child')).to.include('$15.00');
    expect(text('#rewardsTable tbody tr:first-child td:last-child')).to.equal('$0.30');
    expect(text('#rewardsTable tbody tr:first-child td')).to.equal('2025');
    await frame.contentWindow.costcoApp.switchTab('refunds');
    expect(text('#returnsTable tbody td:nth-child(2)')).to.include('2026');
    expect(text('#returnsTable tbody td:nth-child(3)')).to.include('2025');
    expect(text('#returnsTable tbody td:nth-child(4)')).to.include('6');
    await upload([returned]);
    expect(text('#status')).to.include('Loaded 0 new transactions');
  });

  it('caps each membership year separately and does not earn rewards on fuel', async () => {
    await upload([
      { transactionDate: '2024-01-12', total: 80000 },
      { transactionDate: '2025-01-12', total: 25000 },
      { transactionDate: '2026-01-12', total: -50 },
      { transactionDate: '2026-01-13', total: 200, receiptType: 'Gas Station' }
    ]);
    expect(text('#ov-rewards')).to.equal('$1,500.00');
    expect(text('#rewardsTable tbody td:last-child')).to.equal('$0.00');
  });

  it('relinks an earlier import by purchase location without losing the return timestamp', async () => {
    const time = '2026-01-05T14:17:33';
    await upload([{ ...returned, warehouseName: 'South', transactionDateTime: time }]);
    expect(text('#ov-totalSpent')).to.equal('-$15.00');
    await upload([sale, { ...sale, transactionBarcode: 'C', transactionDate: '2026-02-20', warehouseName: 'South' }]);
    find('#locationFilter input[value$="South"]').click();
    find('#applyFiltersBtn').click();
    expect(text('#ov-totalSpent')).to.equal('$15.00');
    await frame.contentWindow.costcoApp.switchTab('refunds');
    expect(find('#returnsTable time').dateTime).to.equal(time);
  });
});
