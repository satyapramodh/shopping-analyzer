import { describe, it, expect } from '../setup.js';
import {
  sanitizeReceipt, sanitizeOnlineOrder, sanitizeWarehouse, sanitize, validatePIIRemoved
} from '../../src/utils/piiSanitizer.js';

describe('PII sanitizer', () => {
  it('rejects missing receipt and order data', () => {
    for (const clean of [sanitizeReceipt, sanitizeOnlineOrder]) {
      expect(() => clean(null)).to.throw(TypeError);
      expect(() => clean(undefined)).to.throw(TypeError);
    }
  });

  it('keeps purchase totals but removes identifying fields without modifying receipts', () => {
    const receipt = Object.freeze({
      total: 15, firstName: 'dummy', emailAddress: 'dummy', membershipNumber: 'dummy'
    });
    expect(sanitizeReceipt(receipt)).to.deep.equal({ total: 15 });
    expect(sanitizeReceipt([receipt, null, { total: 8, phoneNumber: 'dummy' }]))
      .to.deep.equal([{ total: 15 }, null, { total: 8 }]);
  });

  it('removes cardholder, recipient and shipping details from every address', () => {
    const order = {
      orderNumber: 1, lastName: 'dummy',
      orderPayment: { nameOnCard: 'dummy', totalCharged: 4 },
      shipToAddress: [{ line1: 'dummy', postalCode: 'dummy', city: 'A' },
        { giftToFirstName: 'dummy', city: 'B' }]
    };
    expect(sanitizeOnlineOrder(order)).to.deep.equal({
      orderNumber: 1, orderPayment: { totalCharged: 4 },
      shipToAddress: [{ city: 'A' }, { city: 'B' }]
    });
    expect(order.orderPayment.nameOnCard).to.equal('dummy');
    expect(order.shipToAddress[0].line1).to.equal('dummy');
  });

  it('accepts batches without payment and shipping details', () => {
    expect(sanitizeOnlineOrder([{ giftFromName: 'dummy' }, { orderNumber: 2 }]))
      .to.deep.equal([{}, { orderNumber: 2 }]);
  });

  it('removes warehouse contact numbers but preserves location information', () => {
    expect(sanitizeWarehouse({ id: 42, phone: 'dummy', fax: 'dummy', line1: 'dummy', city: 'A' }))
      .to.deep.equal({ id: 42, city: 'A' });
    expect(sanitizeWarehouse(null)).to.equal(null);
    expect(sanitizeWarehouse('unknown')).to.equal('unknown');
  });

  it('applies extra exclusions recursively without changing the default policy', () => {
    const data = { items: [{ payment: { nameOnCard: 'dummy', note: 'omit', total: 0 } }, null, 1] };
    expect(sanitize(data, ['note'])).to.deep.equal({ items: [{ payment: { total: 0 } }, null, 1] });
    expect(sanitize(data).items[0].payment).to.deep.equal({ note: 'omit', total: 0 });
    expect(sanitize(undefined)).to.be.undefined;
  });

  it('rejects sensitive keys even when empty and nested after clean entries', () => {
    const batch = [{ total: 10 }, { addresses: [{ postalCode: '' }] }];
    expect(validatePIIRemoved(batch)).to.be.false;
    expect(validatePIIRemoved(sanitize(batch))).to.be.true;
    expect(validatePIIRemoved([null, 0, 'ok', { items: [], note: null }])).to.be.true;
  });
});
