import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

function receipt(transactionBarcode, transactionDate, warehouseName, total, ...itemArray) {
  return { transactionBarcode, transactionDate, warehouseName, total, itemArray };
}

const tea = { itemNumber: 111, itemDescription01: 'Tea', itemDepartmentNumber: 13, departmentDescription: 'Pantry' };
const sale = receipt('A', '2025-12-10', 'North', 30,
  { ...tea, unit: 2, amount: 40 }, { itemDescription01: '/111', amount: -10 });
const returned = receipt('B', '2026-01-05', 'North', -15,
  { ...tea, unit: -1, amount: -20 }, { itemDescription01: '/111', amount: 5 });
const fruit = receipt('C', '2026-02-10', 'South', 12,
  { itemNumber: 222, itemDescription01: 'Apple', itemDepartmentNumber: 65, unit: 4, amount: 12 });

describe('Catalog dashboard', () => {
  let frame, doc;
  const find = selector => doc.querySelector(selector);
  const text = selector => find(selector).textContent.trim();
  const cells = selector => Array.from(doc.querySelectorAll(`${selector} tbody td`), td => td.textContent.trim());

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

  async function open(tab, ...receipts) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([JSON.stringify(receipts)], 'catalog.json'));
    find('#jsonFile').files = transfer.files;
    await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(find('#status'), { childList: true });
      find('#jsonFile').dispatchEvent(new Event('change'));
    });
    await frame.contentWindow.costcoApp.switchTab(tab);
  }

  it('divides net spend by retained units after a coupon is partially reversed', async () => {
    await open('products', sale, returned);
    find('#productTable tbody td').click();
    expect(text('#pd-total')).to.equal('$40.00');
    expect(text('#pd-discountTotal')).to.equal('$5.00');
    expect(text('#pd-refundTotal')).to.equal('$20.00');
    expect(text('#pd-netSpend')).to.equal('$15.00');
    expect(text('#pd-effectivePrice')).to.equal('$15.00');
    expect(cells('#pd-transactionsList').slice(-2)).to.deep.equal(['-$10.00', '▼ $15.00']);
  });

  it('opens numeric departments and shows retained spend by product and month', async () => {
    await open('categories', sale, returned, fruit);
    find('#categoryListTable tbody td').click();
    expect(text('#cat-title')).to.equal('Pantry');
    expect(text('#cat-total')).to.equal('$15.00');
    expect(text('#cat-refund')).to.equal('$15.00');
    expect(text('#cat-returnRate')).to.equal('50.0%');
    expect(text('#cat-returnCount')).to.equal('1');
    expect(cells('#cat-topProductsTable')).to.deep.equal(['Tea', '$15.00']);
    expect(cells('#cat-allProductsTable')).to.deep.equal(['Tea', '111', '$15.00', '1', '$15.00']);
    const chart = frame.contentWindow.Chart.getChart(find('#cat-monthlyChart'));
    expect(chart.data.datasets[0].data).to.deep.equal([30, -15]);
  });

  it('refreshes selected details and hides them when the department leaves the filter', async () => {
    await open('categories', sale, returned, fruit);
    find('#categoryListTable tbody td').click();
    find('#yearFilter input[value="2026"]').click();
    find('#applyFiltersBtn').click();
    expect(text('#cat-refund')).to.equal('$0.00');
    find('#yearSelectAll').click();
    find('#locationFilter input[value$="North"]').click();
    find('#applyFiltersBtn').click();
    expect(text('#categoryListTable tbody td')).to.equal('65');
    expect(find('#cat-content').checkVisibility()).to.be.false;
    expect(find('#cat-placeholder').checkVisibility()).to.be.true;
  });

  it('clears hidden product details and prevents search from restoring filtered-out purchases', async () => {
    await open('products', sale, returned, fruit);
    find('#productTable tbody td').click();
    find('#yearFilter input[value="2026"]').click();
    find('#applyFiltersBtn').click();
    expect(text('#pd-netSpend')).to.equal('$30.00');
    find('#locationFilter input[value$="North"]').click();
    find('#applyFiltersBtn').click();
    find('#productTable tbody td').click();
    find('#productSearch').value = 'tea';
    find('#productSearch').dispatchEvent(new Event('input'));
    expect(text('#productTable tbody')).not.to.include('Tea');
    find('#yearSelectAll').click();
    find('#applyFiltersBtn').click();
    expect(find('#productDetailPanel').checkVisibility()).to.be.false;
  });

  it('sorts by price, spend or volume and searches by name or ID', async () => {
    const web = receipt('D', '2026-02-12', 'Web', 25,
      { itemNumber: 333, itemDescription01: 'Basket', itemDepartmentNumber: 'Online', amount: 25, unit: 1 });
    await open('products', web, sale, fruit);
    const sort = value => {
      find('#productSort').value = value;
      find('#productSort').dispatchEvent(new Event('change'));
      return Array.from(doc.querySelectorAll('#productTable tbody tr'), row => row.cells[1].textContent);
    };
    expect(sort('priceAsc')).to.deep.equal(['Apple', 'Tea', 'Basket']);
    expect(sort('priceDesc')).to.deep.equal(['Basket', 'Tea', 'Apple']);
    expect(sort('count')).to.deep.equal(['Apple', 'Tea', 'Basket']);
    expect(sort('spend')).to.deep.equal(['Tea', 'Basket', 'Apple']);
    const search = query => {
      find('#productSearch').value = query;
      find('#productSearch').dispatchEvent(new Event('input'));
      return cells('#productTable');
    };
    expect(search(' tEA ')).to.deep.equal(['111', 'Tea', 'Grocery & Pantry', '$20.00', '$40.00', '2']);
    expect(search('33')).to.deep.equal(['333', 'Basket', 'Online', '$25.00', '$25.00', '1']);
    expect(search('pear')).to.be.empty;
  });

  it('orders visits by date, combines same-month volume and ranks warehouses by paid totals', async () => {
    await open('products',
      receipt('D', '2025-12-20', 'South', 22, { ...tea, unit: 1, amount: 22 }),
      receipt('E', '2025-12-15', 'North', 21, { ...tea, unit: 1, amount: 21 }), sale);
    find('#productTable tbody td').click();
    expect(text('#pd-frequency')).to.equal('Every ~5 days');
    expect(text('#pd-priceChange')).to.equal('+$2.00');
    expect(text('#pd-minPrice')).to.equal('$20.00');
    expect(text('#pd-maxPrice')).to.equal('$22.00');
    expect(cells('#pd-locationTable').slice(0, 4)).to.deep.equal(['North', '2', '$51.00', '$25.50']);
    const chart = id => frame.contentWindow.Chart.getChart(find(id)).data.datasets[0].data;
    expect(chart('#pd-volumeChart')).to.deep.equal([4]);
    expect(chart('#pd-yearSpendChart')).to.deep.equal([73]);
  });

  it('shows a refund without inventing a purchase or dividing by zero', async () => {
    await open('products', returned);
    find('#productTable tbody td').click();
    expect(text('#pd-netSpend')).to.equal('-$15.00');
    expect(text('#pd-effectivePrice')).to.equal('$0.00');
    expect(text('#pd-priceChange')).to.equal('-');
    expect(text('#pd-firstDate')).to.equal('-');
    expect(text('#pd-locationTable tbody')).to.equal('No location data');
    await frame.contentWindow.costcoApp.switchTab('categories');
    find('#categoryListTable tbody td').click();
    expect(text('#cat-returnRate')).to.equal('0.0%');
  });

  it('keeps undated purchases visible without inventing a monthly bucket', async () => {
    const app = frame.contentWindow.costcoApp;
    await app.switchTab('products');
    const products = app.components.get('products');
    await products.init();
    products.render([
      receipt('F', null, null, 6, { itemNumber: 444, itemDescription01: 'Plum', amount: 6, unit: 1 }),
      receipt('G', null, null, 4, { itemNumber: 444, itemDescription01: 'Plum', amount: 4, unit: 1 })
    ]);
    expect(cells('#productTable')[2]).to.equal('-');
    find('#productTable tbody td').click();
    expect(text('#pd-frequency')).to.equal('Multiple purchases');
    expect(cells('#pd-locationTable')).to.deep.equal(['Unknown', '2', '$10.00', '$5.00', '-']);
    expect(frame.contentWindow.Chart.getChart(find('#pd-volumeChart')).data.labels).to.be.empty;
  });

  it('distinguishes unknown department codes from unpaired coupons', async () => {
    await open('products', receipt('H', '2026-01-20', 'East', 4,
      { itemNumber: 555, itemDescription01: 'Bag', itemDepartmentNumber: 999, unit: 1, amount: 5 },
      { itemDescription01: '/777', amount: -1 }));
    expect(cells('#productTable')[2]).to.equal('Dept 999');
    expect(cells('#productTable')[8]).to.equal('Unknown');
  });

  it('ranks distinct product IDs even when names match and skips receipts without item lines', async () => {
    const app = frame.contentWindow.costcoApp;
    await app.switchTab('categories');
    app.components.get('categories').render([
      { transactionDate: '2025-11-10', total: 0 },
      receipt('I', '2025-12-10', 'East', 24,
        { ...tea, unit: 1, amount: 9 },
        { ...tea, itemNumber: 112, itemDepartmentNumber: '13', unit: 2, amount: 16 },
        { itemDescription01: '/777', amount: -1 })
    ]);
    find('#categoryListTable tbody td').click();
    expect(cells('#categoryListTable')).to.deep.equal(['13', 'Pantry', '$25.00']);
    expect(cells('#cat-allProductsTable')).to.deep.equal([
      'Tea', '112', '$16.00', '2', '$8.00', 'Tea', '111', '$9.00', '1', '$9.00'
    ]);
  });

  it('keeps empty category results unselected until filters match again', async () => {
    await open('categories', sale, fruit);
    await frame.contentWindow.costcoApp.components.get('categories').init();
    find('#categoryListTable tbody td').click();
    find('#yearFilter input[value="2026"]').click();
    find('#locationFilter input[value$="North"]').click();
    find('#applyFiltersBtn').click();
    find('#categoryListTable tbody td').click();
    expect(text('#categoryListTable tbody')).to.include('Upload receipts');
    expect(find('#cat-placeholder').checkVisibility()).to.be.true;
    find('#yearSelectAll').click();
    find('#applyFiltersBtn').click();
    expect(text('#categoryListTable tbody td')).to.equal('65');
    expect(find('#cat-placeholder').checkVisibility()).to.be.true;
  });
});
