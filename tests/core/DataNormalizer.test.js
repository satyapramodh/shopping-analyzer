import { describe, it, expect } from '../setup.js';
import {
  DataNormalizer, CompositeNormalizer, OnlineOrderNormalizer,
  WarehouseReceiptNormalizer, createDefaultNormalizer
} from '../../src/core/DataNormalizer.js';
import { DataValidationError } from '../../src/utils/errors.js';

describe('DataNormalizer', () => {
  const transactionDate = '2026-02-03';
  const orderedDate = `${transactionDate}T18:05:00Z`;

  it('requires subclasses to implement recognition and extraction', () => {
    class Incomplete extends DataNormalizer {}
    class MissingExtractor extends DataNormalizer {
      canHandle() { return true; }
    }
    expect(() => new DataNormalizer()).to.throw(/abstract/);
    expect(() => new Incomplete().normalize({})).to.throw(/canHandle/);
    expect(() => new MissingExtractor().normalize({}))
      .to.throw(DataValidationError, /extractSpecificData/);
  });

  it('supplies defaults for a minimal custom transaction', () => {
    class Importer extends DataNormalizer {
      canHandle(record) { return !!record.date; }
      extractSpecificData(record) { return { transactionDate: record.date }; }
    }
    expect(new Importer('Importer').normalize({ date: transactionDate })).to.deep.equal({
      transactionDate, transactionDateTime: transactionDate, transactionType: 'Sales',
      warehouseName: 'Unknown', total: 0, subTotal: 0, taxes: 0, itemArray: [], tenderArray: []
    });
  });

  it('flattens deliveries in order with exact quantities, prices and combined taxes', () => {
    const result = new OnlineOrderNormalizer().normalize({
      orderNumber: 'A', orderPlacedDate: orderedDate, orderTotal: 19, merchandiseTotal: 16,
      uSTaxTotal1: 2, foreignTaxTotal1: 1,
      shipToAddress: [
        { orderLineItems: [{ itemNumber: '1', itemDescription: 'Tea', price: 5, quantity: 2 }] },
        {},
        { orderLineItems: [{ itemNumber: '2', itemDescription: 'Rice', price: 6, quantity: 1 }] }
      ]
    });
    expect(result).to.deep.equal({
      transactionDate, transactionDateTime: orderedDate, transactionType: 'Sales',
      orderNumber: 'A', warehouseName: 'Costco.com', isOnline: true,
      total: 19, subTotal: 16, taxes: 3, tenderArray: [],
      itemArray: [
        { itemNumber: '1', itemDescription01: 'Tea', amount: 10, unit: 2, unitPrice: 5,
          itemDepartmentNumber: 'Online', isOnline: true },
        { itemNumber: '2', itemDescription01: 'Rice', amount: 6, unit: 1, unitPrice: 6,
          itemDepartmentNumber: 'Online', isOnline: true }
      ]
    });
  });

  it('uses the alternate date and order total when detailed amounts are absent', () => {
    const online = new OnlineOrderNormalizer();
    const order = { orderedDate, shipToAddress: [] };
    expect(online.normalize({ ...order, orderTotal: 11 }))
      .to.include({ transactionDate, transactionDateTime: orderedDate, subTotal: 11, taxes: 0 });
    expect(online.normalize(order)).to.include({ total: 0, subTotal: 0 });
  });

  it('preserves zero subtotals on both warehouse receipts and detailed orders', () => {
    const results = createDefaultNormalizer().normalizeMany([
      { transactionDate, total: 5, subTotal: 0 },
      { orderedDate, shipToAddress: [], orderTotal: 7, merchandiseTotal: 0 }
    ]);
    expect(results.map(r => [r.total, r.subTotal])).to.deep.equal([[5, 0], [7, 0]]);
  });

  it('splits simple order totals evenly and tolerates missing lines', () => {
    const online = new OnlineOrderNormalizer();
    const result = online.normalize({
      orderedDate, orderTotal: 15,
      orderLineItems: [{ itemNumber: '3', itemDescription: 'Tea' }, { itemNumber: '4', itemDescription: 'Rice' }]
    });
    expect(result.itemArray).to.deep.equal([
      { itemNumber: '3', itemDescription01: 'Tea', amount: 7.5, unit: 1, itemDepartmentNumber: 'Online', isOnline: true },
      { itemNumber: '4', itemDescription01: 'Rice', amount: 7.5, unit: 1, itemDepartmentNumber: 'Online', isOnline: true }
    ]);
    const empty = online.normalize({ orderPlacedDate: orderedDate });
    expect(empty).to.include({ transactionDate, total: 0 });
    expect(empty.itemArray).to.deep.equal([]);
  });

  it('rejects cancelled and undated orders instead of manufacturing a sale', () => {
    const online = new OnlineOrderNormalizer();
    expect(() => online.normalize({ orderedDate, status: 'Cancelled' }))
      .to.throw(DataValidationError, /cancelled/);
    for (const order of [{ orderNumber: 'A' }, { orderNumber: 'B', shipToAddress: [] }]) {
      expect(() => online.normalize(order)).to.throw(DataValidationError, /validation/);
    }
  });

  it('preserves receipt fields and explicit transaction types, otherwise inferring refunds', () => {
    const warehouse = new WarehouseReceiptNormalizer();
    const receipt = {
      transactionDate, warehouseName: 'Test', transactionType: 'Adjustment', total: -6,
      itemArray: [{ amount: -6 }], tenderArray: [{ amountTender: -6 }]
    };
    expect(warehouse.normalize(receipt)).to.deep.equal({
      ...receipt, transactionDateTime: transactionDate, subTotal: -6, taxes: 0, isOnline: false
    });
    expect(warehouse.normalize({ transactionDate, total: -6 }).transactionType).to.equal('Refund');
    expect(warehouse.normalize({ transactionDate, total: 6 }).transactionType).to.equal('Sales');
    expect(() => warehouse.normalize({ transactionDate, total: '6' })).to.throw(DataValidationError);
  });

  it('uses the local date of a receipt timestamp unless an explicit date is supplied', () => {
    const transactionDateTime = `${transactionDate}T23:59:00-08:00`;
    const normalizer = createDefaultNormalizer();
    expect(normalizer.canHandle({ transactionDateTime })).to.be.true;
    expect(normalizer.normalize({ transactionDateTime })).to.include({
      transactionDate, transactionDateTime, isOnline: false
    });
    expect(normalizer.normalize({ transactionDateTime, transactionDate: '2026-02-04' }))
      .to.include({ transactionDate: '2026-02-04', transactionDateTime });
  });

  it('rejects non-array items and tenders but defaults missing collections in a batch', () => {
    const normalizer = createDefaultNormalizer();
    const invalid = [{ transactionDate, itemArray: {} }, { transactionDate, tenderArray: '' }];
    for (const receipt of invalid) {
      expect(() => normalizer.normalize(receipt)).to.throw(DataValidationError);
    }
    const results = normalizer.normalizeMany([...invalid, { transactionDate }]);
    expect(results).to.have.length(1);
    expect(results[0]).to.deep.include({ itemArray: [], tenderArray: [] });
  });

  it('keeps valid mixed records in input order and treats transaction dates as warehouse evidence', () => {
    const normalizer = createDefaultNormalizer();
    expect(() => normalizer.normalizeMany({})).to.throw(DataValidationError, /array/);
    const results = normalizer.normalizeMany([
      null, 'bad', {}, { orderedDate, orderTotal: 10 }, { orderedDate, status: 'Cancelled' },
      { transactionDate, orderNumber: 'B', total: -7 }, { transactionDate, total: 'bad' }
    ]);
    expect(results.map(r => [r.isOnline, r.total])).to.deep.equal([[true, 10], [false, -7]]);
    expect(new OnlineOrderNormalizer().canHandle({ orderedDate, transactionDateTime: orderedDate })).to.be.false;
  });

  it('uses the first matching normalizer in registration order', () => {
    class Preferred extends DataNormalizer {
      canHandle(record) { return !!record.transactionDate; }
      extractSpecificData(record) { return { ...record, warehouseName: 'Preferred' }; }
      validateNormalized(record) { return super.validateNormalized(record) && record.total >= 0; }
    }
    const chain = new CompositeNormalizer();
    expect(chain.normalize({ transactionDate })).to.be.null;
    expect(() => chain.addNormalizer({})).to.throw(DataValidationError);
    chain.addNormalizer(new Preferred('Preferred')).addNormalizer(new WarehouseReceiptNormalizer());
    expect(chain.getStats()).to.deep.equal({
      normalizerCount: 2, normalizers: ['Preferred', 'WarehouseReceiptNormalizer']
    });
    expect(chain.normalize({ transactionDate }).warehouseName).to.equal('Preferred');
    expect(() => chain.normalize({ transactionDate, total: -1 })).to.throw(DataValidationError);
  });
});
