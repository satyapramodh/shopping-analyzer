import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { CostcoAPIClient } from '../../src/services/CostcoAPIClient.js';
import { APIError, ConfigurationError, NetworkError } from '../../src/utils/errors.js';

describe('CostcoAPIClient', () => {
  const startDate = '01/01/2026';
  const endDate = '01/31/2026';
  let client, requests, replies, storage, originalStorage, originalXHR;

  beforeEach(() => {
    requests = [];
    replies = [];
    storage = new Map();
    originalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true, value: { getItem: key => storage.get(key) ?? null }
    });
    originalXHR = window.XMLHttpRequest;
    window.XMLHttpRequest = class {
      open(method, url) { this.method = method; this.url = url; }
      setRequestHeader() {}
      send(body) {
        requests.push({ method: this.method, url: this.url, ...JSON.parse(body) });
        if (!replies.length) throw new Error('Unexpected extra request');
        const { status = 200, response, event = 'load' } = replies.shift();
        this.status = status;
        this.response = response;
        this[`on${event}`]();
      }
    };
    client = new CostcoAPIClient({ apiEndpoint: '/fixture', clientId: 'demo', idToken: 'mock' });
  });

  afterEach(() => {
    window.XMLHttpRequest = originalXHR;
    Object.defineProperty(window, 'localStorage', originalStorage);
  });

  function respond(data) {
    replies.push({ response: { data } });
  }

  async function rejection(promise, type) {
    const error = await promise.catch(reason => reason);
    expect(error).to.be.instanceOf(type);
    return error;
  }

  it('rejects incomplete configuration before sending a request', async () => {
    const empty = new CostcoAPIClient();
    expect(() => empty.setCredentials(1, 'mock')).to.throw(ConfigurationError);
    expect(() => empty.setCredentials('demo', null)).to.throw(ConfigurationError);
    expect(() => empty.loadCredentialsFromStorage()).to.throw(ConfigurationError);
    storage.set('clientID', 'demo');
    expect(() => empty.loadCredentialsFromStorage()).to.throw(ConfigurationError);
    await rejection(empty.fetchReceipts(startDate, endDate), ConfigurationError);
    expect(requests).to.be.empty;
    expect(empty.getStats().authenticated).to.be.false;
  });

  it('initializes a shared client once from synthetic storage', async () => {
    storage.set('clientID', 'demo');
    storage.set('idToken', 'mock');
    // Keep this instance out of the application module cache.
    const { getAPIClient } = await import('../../src/services/CostcoAPIClient.js?singleton-test');
    const shared = getAPIClient();
    storage.clear();
    expect(getAPIClient()).to.equal(shared);
    expect(shared.getStats()).to.deep.equal({ authenticated: true, requestCount: 0 });
  });

  it('posts a date range and unwraps both populated and empty receipt lists', async () => {
    const receipts = [{ total: 12 }];
    respond({ receiptsWithCounts: { receipts } });
    respond({ receiptsWithCounts: { receipts: [] } });
    expect(await client.fetchReceipts(startDate, endDate)).to.deep.equal(receipts);
    expect(requests[0]).to.include({ method: 'POST', url: '/fixture' });
    expect(requests[0].query).to.match(/query receiptsWithCounts\b/);
    expect(requests[0].variables).to.deep.equal({ startDate, endDate });
    expect(await client.fetchReceipts(startDate, endDate)).to.deep.equal([]);
    expect(client.getStats()).to.deep.equal({ authenticated: true, requestCount: 2 });
  });

  it('distinguishes missing receipt and order detail data from successful empty arrays', async () => {
    respond({});
    respond(null);
    const receipts = await rejection(client.fetchReceipts(startDate, endDate), APIError);
    const details = await rejection(client.fetchOrderDetails('A'), APIError);
    expect(receipts.statusCode).to.equal(200);
    expect(receipts.response).to.deep.equal({ data: {} });
    expect(details.message).to.match(/order details/i);
    expect(details.response).to.deep.equal({ data: null });
  });

  it('passes order numbers as a flat list for both individual and batch requests', async () => {
    const details = [{ orderNumber: 'A' }, { orderNumber: 'B' }];
    respond({ getOrderDetails: [] });
    respond({ getOrderDetails: details });
    expect(await client.fetchOrderDetails('A')).to.deep.equal([]);
    expect(await client.fetchOrderDetails(['A', 'B'])).to.deep.equal(details);
    expect(requests[0].query).to.match(/query getOrderDetails\b/);
    expect(requests.map(r => r.variables)).to.deep.equal([
      { orderNumbers: ['A'] }, { orderNumbers: ['A', 'B'] }
    ]);
  });

  it('returns null for missing or empty pages and permits a warehouse override', async () => {
    respond(null);
    respond({ getOnlineOrders: [] });
    expect(await client.fetchOnlineOrders(startDate, endDate)).to.be.null;
    expect(await client.fetchOnlineOrders(startDate, endDate, 3, 10, '123')).to.be.null;
    expect(requests[0].query).to.match(/query getOnlineOrders\b/);
    expect(requests.map(r => r.variables)).to.deep.equal([
      { startDate, endDate, pageNumber: 1, pageSize: 50, warehouseNumber: '847' },
      { startDate, endDate, pageNumber: 3, pageSize: 10, warehouseNumber: '123' }
    ]);
  });

  it('concatenates pages until the reported record count is reached', async () => {
    const orders = [{ orderNumber: 'A' }, { orderNumber: 'B' }];
    for (const order of orders) {
      respond({ getOnlineOrders: [{ bcOrders: [order], totalNumberOfRecords: 2 }] });
    }
    expect(await client.fetchAllOnlineOrders(startDate, endDate, 1)).to.deep.equal(orders);
    expect(requests.map(r => [r.variables.pageNumber, r.variables.pageSize])).to.deep.equal([[1, 1], [2, 1]]);
  });

  it('rejects incomplete pagination instead of silently returning partial orders', async () => {
    const bcOrders = [{ orderNumber: 'A' }];
    respond({ getOnlineOrders: [{ bcOrders, totalNumberOfRecords: 3 }] });
    respond({ getOnlineOrders: [{ totalNumberOfRecords: 3 }] });
    await rejection(client.fetchAllOnlineOrders(startDate, endDate), APIError);
    expect(requests).to.have.length(2);
  });

  it('distinguishes zero results from a listing that stops before the reported total', async () => {
    respond({ getOnlineOrders: [] });
    expect(await client.fetchAllOnlineOrders(startDate, endDate)).to.deep.equal([]);
    respond({ getOnlineOrders: [{ totalNumberOfRecords: 0 }] });
    expect(await client.fetchAllOnlineOrders(startDate, endDate)).to.deep.equal([]);
    respond({ getOnlineOrders: [{ totalNumberOfRecords: 2, bcOrders: [{ orderNumber: 'A' }] }] });
    respond({ getOnlineOrders: [] });
    await rejection(client.fetchAllOnlineOrders(startDate, endDate), APIError);
  });

  it('does not treat a GraphQL error as an empty order history', async () => {
    replies.push({ response: { errors: [{ message: 'Unavailable' }] } });
    await rejection(client.fetchOnlineOrders(startDate, endDate), APIError);
  });

  it('retains the HTTP status and response body on a failed request', async () => {
    const response = { errors: [{ message: 'Unavailable' }] };
    replies.push({ status: 503, response });
    const error = await rejection(client.fetchReceipts(startDate, endDate), APIError);
    expect(error.statusCode).to.equal(503);
    expect(error.response).to.deep.equal(response);
  });

  for (const [event, message] of [['error', /network/i], ['timeout', /timeout/i]]) {
    it(`reports a transport ${event} as a NetworkError`, async () => {
      replies.push({ event });
      const error = await rejection(client.fetchOrderDetails('A'), NetworkError);
      expect(error.message).to.match(message);
    });
  }
});
