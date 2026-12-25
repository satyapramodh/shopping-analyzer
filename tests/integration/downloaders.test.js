import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

describe('Receipt downloaders', () => {
  let frame, requests, downloads, errors;

  beforeEach(() => {
    frame = document.createElement('iframe');
    frame.hidden = true;
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    requests = [];
    downloads = [];
    errors = [];
    Object.defineProperty(win, 'localStorage', { value: { getItem: () => null } });
    win.console.error = (...args) => errors.push(args);
    const blobs = new Map();
    win.URL.createObjectURL = blob => {
      const url = `blob:fixture-${blobs.size}`;
      blobs.set(url, blob);
      return url;
    };
    win.HTMLAnchorElement.prototype.click = function () {
      downloads.push({ name: this.download, blob: blobs.get(this.href) });
    };
  });

  afterEach(() => {
    window.collectFrameCoverage?.(frame.contentWindow);
    frame.remove();
  });

  async function run(scriptName, ...replies) {
    const win = frame.contentWindow;
    win.XMLHttpRequest = class {
      open(method) { this.method = method; }
      setRequestHeader() {}
      send(body) {
        requests.push({ method: this.method, ...JSON.parse(body) });
        if (!replies.length) throw new Error('Unexpected extra request');
        const { status = 200, data, networkError } = replies.shift();
        this.status = status;
        this.response = { data };
        if (networkError) this.onerror();
        else this.onload();
      }
    };
    // The console scripts run on import. Use the frame's module cache and await top-level work.
    win.scriptUrl = new URL(`../../${scriptName}.js`, import.meta.url).href;
    const script = win.document.createElement('script');
    script.textContent = 'window.finished = import(window.scriptUrl)';
    win.document.body.appendChild(script);
    await win.finished;
    return Promise.all(downloads.map(async ({ blob }) => JSON.parse(await blob.text())));
  }

  it('exports standard and gas receipts separately for the same date range', async () => {
    const standard = [{ transactionNumber: 'A', total: 4 }];
    const gas = [{ transactionNumber: 'B', total: 5 }];
    const files = await run('download_all_receipts',
      { data: { receipts: [{ ...standard[0], membershipNumber: 'demo' }] } },
      { data: { receiptsWithCounts: { receipts: [{ ...gas[0], membershipNumber: 'demo' }] } } });
    expect(files).to.deep.equal([standard, gas]);
    expect(downloads[0].name).to.match(/^costco-\d{4}-.+\.json$/);
    expect(downloads[1].name).to.match(/^costco-gas-.+\.json$/);
    expect(requests[0].query).to.match(/query receipts\b/);
    expect(requests[1].query).to.match(/query receiptsWithCounts\b/);
    expect(requests[0].variables).to.deep.equal(requests[1].variables);
    expect(requests[0].variables.endDate).to.match(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it('skips absent receipt groups without generating empty files', async () => {
    expect(await run('download_all_receipts', { data: {} }, { data: {} })).to.deep.equal([]);
    expect(errors).to.be.empty;
  });

  for (const [label, failure, reason] of [
    ['HTTP', { status: 503 }, '503'],
    ['network', { networkError: true }, 'Network Error']
  ]) {
    it(`reports a ${label} error without exporting a partial receipt pair`, async () => {
      await run('download_all_receipts', { data: { receipts: [{ total: 3 }] } }, failure);
      expect(downloads).to.be.empty;
      expect(errors).to.have.length(1);
      expect(errors[0][1]).to.include(reason);
    });

    for (const name of ['download_costco_receipts', 'download_costco_online_orders']) {
      it(`${name} rejects a ${label} listing failure without saving`, async () => {
        const result = await run(name, failure).catch(error => error);
        expect(result).to.equal(failure.status ?? reason);
        expect(downloads).to.be.empty;
      });
    }
  }

  it('strips membership numbers from gas receipts while retaining fuel data', async () => {
    const receipt = { total: 30, itemArray: [{ fuelUnitQuantity: 10 }] };
    const receipts = [{ ...receipt, membershipNumber: 'synthetic' }, { total: 12 }];
    const files = await run('download_costco_receipts', { data: { receiptsWithCounts: { receipts } } });
    expect(files).to.deep.equal([[receipt, { total: 12 }]]);
    expect(downloads[0].name).to.match(/^costco-gas-.+\.json$/);
    expect(requests[0].method).to.equal('POST');
    expect(requests[0].query).to.include('fuelUnitQuantity');
  });

  it('exports an empty order list if there are no pages', async () => {
    expect(await run('download_costco_online_orders', { data: { getOnlineOrders: [] } })).to.deep.equal([[]]);
    expect(requests).to.have.length(1);
  });

  it('paginates and removes personal fields from orders, payments and shipping addresses', async () => {
    const fields = {
      firstName: 'Sample', lastName: 'Person', line1: 'One', line2: 'Two', line3: 'Three',
      emailAddress: 'test@example.invalid', phoneNumber: 'demo', postalCode: 'demo'
    };
    const orderLineItems = [{ itemNumber: 'item-1', quantity: 2 }];
    const order = {
      ...fields, orderNumber: 'A', membershipNumber: 'demo',
      orderPayment: { nameOnCard: 'Sample', totalCharged: 6 },
      shipToAddress: [{ ...fields, giftToFirstName: 'A', giftToLastName: 'B', giftFromName: 'C', orderLineItems }]
    };
    const files = await run('download_costco_online_orders',
      { data: { getOnlineOrders: [{ totalNumberOfRecords: 2, bcOrders: [{ orderNumber: 'A' }] }] } },
      { data: { getOnlineOrders: [{ totalNumberOfRecords: 2, bcOrders: [{ orderNumber: 'B' }] }] } },
      { data: { getOrderDetails: [order] } },
      { data: { getOrderDetails: { orderNumber: 'B' } } });
    expect(requests.slice(0, 2).map(r => r.variables.pageNumber)).to.deep.equal([1, 2]);
    expect(requests.slice(2).map(r => r.variables.orderNumbers)).to.deep.equal([['A'], ['B']]);
    expect(files).to.deep.equal([[
      { orderNumber: 'A', orderPayment: { totalCharged: 6 }, shipToAddress: [{ orderLineItems }] },
      { orderNumber: 'B' }
    ]]);
    expect(downloads[0].name).to.match(/^costco-online-orders-.+\.json$/);
  });

  it('keeps later orders after missing details, HTTP failures and network errors', async function () {
    this.timeout(5000);
    const bcOrders = ['A', 'B', 'C', 'D'].map(orderNumber => ({ orderNumber }));
    const files = await run('download_costco_online_orders',
      { data: { getOnlineOrders: [{ totalNumberOfRecords: 4 }] } },
      { data: { getOnlineOrders: [{ totalNumberOfRecords: 4, bcOrders }] } },
      { data: { getOrderDetails: null } }, { status: 500 }, { networkError: true },
      { data: { getOrderDetails: { orderNumber: 'D' } } });
    expect(files).to.deep.equal([[{ orderNumber: 'D' }]]);
    expect(requests).to.have.length(6);
  });
});
