/**
 * Integration tests for data flow
 * Tests end-to-end data processing through the application
 * @module tests/integration/data-flow
 */

import { describe, it, expect, beforeEach } from '../setup.js';
import { StateManager } from '../../src/core/StateManager.js';
import { CalculationService } from '../../src/services/CalculationService.js';
import { FilterService, YearFilter, LocationFilter } from '../../src/services/FilterService.js';
import { formatMoney, formatPercent } from '../../src/utils/formatters.js';

describe('Integration: Data Flow', () => {

  let stateManager;
  let calcService;
  let filterService;

  beforeEach(() => {
    stateManager = new StateManager();
    calcService = new CalculationService();
    filterService = new FilterService();
  });

  afterEach(() => {
    stateManager.clear();
  });

  describe('Data processing pipeline', () => {
    it('should filter, calculate, and format data', () => {
      // Sample data
      const transactions = [
        { date: '2024-01-15', location: '123', amount: 100 },
        { date: '2024-02-20', location: '456', amount: 200 },
        { date: '2024-03-10', location: '123', amount: 150 },
        { date: '2023-12-31', location: '123', amount: 50 }
      ];

      // Filter by year and location
      const pipeline = filterService.createPipeline();
      pipeline.addFilter(new YearFilter(2024));
      pipeline.addFilter(new LocationFilter('123'));

      const filtered = pipeline.apply(transactions);
      expect(filtered).to.have.lengthOf(2);

      // Calculate total
      const total = filtered.reduce((sum, t) => sum + t.amount, 0);
      expect(total).to.equal(250);

      // Calculate rewards
      const rewards = calcService.calculateRewards(total);
      expect(rewards).to.equal(5); // 2% of 250

      // Format for display
      const formattedTotal = formatMoney(total);
      const formattedRewards = formatMoney(rewards);

      expect(formattedTotal).to.equal('$250.00');
      expect(formattedRewards).to.equal('$5.00');
    });
  });

  describe('State management integration', () => {
    it('should manage data through state', (done) => {
      // Store raw data
      const rawData = [
        { id: 1, value: 100 },
        { id: 2, value: 200 }
      ];

      stateManager.set('rawData', rawData);

      // Subscribe to processed data
      stateManager.subscribe('processedData', (newValue) => {
        expect(newValue).to.be.an('array');
        expect(newValue).to.have.lengthOf(2);
        expect(newValue[0].formatted).to.equal('$100.00');
        done();
      });

      // Process data
      const processed = rawData.map(item => ({
        ...item,
        formatted: formatMoney(item.value)
      }));

      stateManager.set('processedData', processed);
    });

    it('should handle data updates reactively', () => {
      let updateCount = 0;

      stateManager.subscribe('total', () => {
        updateCount++;
      });

      // Initial value
      stateManager.set('total', 100);
      expect(updateCount).to.equal(1);

      // Update
      stateManager.update('total', (current) => current + 50);
      expect(updateCount).to.equal(2);
      expect(stateManager.get('total')).to.equal(150);
    });
  });

  describe('Calculation chain', () => {
    it('should chain calculations correctly', () => {
      const purchases = [
        { amount: 1000 },
        { amount: 2000 },
        { amount: 3000 }
      ];

      // Calculate totals
      const totalSpent = purchases.reduce((sum, p) => sum + p.amount, 0);
      expect(totalSpent).to.equal(6000);

      // Calculate rewards
      const rewards = calcService.calculateRewards(totalSpent);
      expect(rewards).to.equal(120); // 2% of 6000

      // Calculate average purchase
      const average = calcService.calculateAveragePurchase(totalSpent, purchases.length);
      expect(average).to.equal(2000);

      // Store in state
      stateManager.set('analytics', {
        totalSpent,
        rewards,
        average,
        rewardsPercent: formatPercent(rewards / totalSpent)
      });

      const analytics = stateManager.get('analytics');
      expect(analytics.rewardsPercent).to.equal('2%');
    });
  });

  describe('Error handling in pipeline', () => {
    it('should handle invalid data gracefully', () => {
      // Attempt calculation with invalid data
      expect(() => {
        calcService.calculateRewards(-100);
      }).to.throw();

      // Verify state remains consistent
      stateManager.set('total', 100);
      
      try {
        calcService.calculateRewards(-100);
      } catch (error) {
        // State should be unchanged
        expect(stateManager.get('total')).to.equal(100);
      }
    });

    it('should validate data before processing', () => {
      const invalidData = [
        { amount: 'invalid' },
        { amount: null },
        { amount: undefined }
      ];

      // Filter out invalid items
      const valid = invalidData.filter(item => 
        typeof item.amount === 'number' && !isNaN(item.amount)
      );

      expect(valid).to.have.lengthOf(0);
    });
  });

  describe('Real-world scenario: Purchase analysis', () => {
    it('should analyze purchases with refunds', () => {
      const purchases = [
        { date: '2024-01-15', amount: 100, type: 'purchase' },
        { date: '2024-02-01', amount: 200, type: 'purchase' },
        { date: '2024-02-15', amount: -50, type: 'refund' },
        { date: '2024-03-01', amount: 150, type: 'purchase' }
      ];

      // Separate purchases and refunds
      const purchaseTotal = purchases
        .filter(t => t.type === 'purchase')
        .reduce((sum, t) => sum + t.amount, 0);
      
      const refundTotal = Math.abs(purchases
        .filter(t => t.type === 'refund')
        .reduce((sum, t) => sum + t.amount, 0));

      expect(purchaseTotal).to.equal(450);
      expect(refundTotal).to.equal(50);

      // Calculate net and refund rate
      const netSpent = purchaseTotal - refundTotal;
      const refundRate = calcService.calculateRefundRate(purchaseTotal, refundTotal);

      expect(netSpent).to.equal(400);
      expect(refundRate).to.be.closeTo(11.11, 0.01);

      // Calculate rewards on net
      const rewards = calcService.calculateRewards(netSpent);
      expect(rewards).to.equal(8); // 2% of 400
    });
  });

});

// ---------------------------------------------------------------------------
// Deduplication helpers (extracted from CostcoDashboardApp for unit testing)
// ---------------------------------------------------------------------------

function dedupeKey(record) {
  if (record.transactionBarcode) return `bc:${record.transactionBarcode}`;
  if (record.orderNumber) return `on:${record.orderNumber}`;
  return [
    'comp',
    record.transactionDateTime || record.transactionDate || '',
    record.warehouseNumber ?? '',
    record.registerNumber ?? '',
    record.transactionNumber ?? '',
    record.total ?? ''
  ].join('|');
}

function mergeDeduped(existing, incoming) {
  const seen = new Set(existing.map(r => dedupeKey(r)));
  const toAdd = incoming.filter(r => {
    const key = dedupeKey(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...existing, ...toAdd];
}

// ---------------------------------------------------------------------------

describe('Multi-file upload: deduplication', () => {

  const warehouseRecord = (barcode, total = 50) => ({
    transactionBarcode: barcode,
    transactionDate: '2025-11-20',
    transactionDateTime: '2025-11-20T20:41:00',
    warehouseNumber: 1190,
    registerNumber: 9,
    transactionNumber: 322,
    total
  });

  const onlineRecord = (orderNumber, total = 75) => ({
    orderNumber,
    transactionDate: '2025-09-23',
    total
  });

  const fallbackRecord = (date, warehouse, register, txn, total) => ({
    transactionDate: date,
    transactionDateTime: `${date}T10:00:00`,
    warehouseNumber: warehouse,
    registerNumber: register,
    transactionNumber: txn,
    total
  });

  describe('dedupeKey()', () => {
    it('uses transactionBarcode for warehouse records', () => {
      const key = dedupeKey(warehouseRecord('ABC123'));
      expect(key).to.equal('bc:ABC123');
    });

    it('uses orderNumber for online orders', () => {
      const key = dedupeKey(onlineRecord('ORD-999'));
      expect(key).to.equal('on:ORD-999');
    });

    it('uses composite fallback when both identifiers are absent', () => {
      const rec = fallbackRecord('2025-11-20', 1190, 9, 322, 103.66);
      const key = dedupeKey(rec);
      expect(key).to.include('comp');
      expect(key).to.include('2025-11-20');
      expect(key).to.include('1190');
    });

    it('two records with same barcode produce identical keys', () => {
      expect(dedupeKey(warehouseRecord('SAME'))).to.equal(dedupeKey(warehouseRecord('SAME', 99)));
    });

    it('two records with different barcodes produce distinct keys', () => {
      expect(dedupeKey(warehouseRecord('AAA'))).to.not.equal(dedupeKey(warehouseRecord('BBB')));
    });
  });

  describe('mergeDeduped()', () => {
    it('appends new records to an empty existing array', () => {
      const result = mergeDeduped([], [warehouseRecord('BC1'), warehouseRecord('BC2')]);
      expect(result).to.have.lengthOf(2);
    });

    it('appends new records to existing records', () => {
      const existing = [warehouseRecord('BC1')];
      const incoming = [warehouseRecord('BC2'), warehouseRecord('BC3')];
      const result = mergeDeduped(existing, incoming);
      expect(result).to.have.lengthOf(3);
    });

    it('skips incoming records whose barcode already exists in state', () => {
      const existing = [warehouseRecord('DUP')];
      const incoming = [warehouseRecord('DUP'), warehouseRecord('NEW')];
      const result = mergeDeduped(existing, incoming);
      expect(result).to.have.lengthOf(2); // DUP kept once, NEW added
      expect(result.filter(r => r.transactionBarcode === 'DUP')).to.have.lengthOf(1);
    });

    it('re-uploading the same file leaves state unchanged', () => {
      const records = [warehouseRecord('BC1'), warehouseRecord('BC2')];
      const first = mergeDeduped([], records);
      const second = mergeDeduped(first, records); // upload same records again
      expect(second).to.have.lengthOf(2);
    });

    it('skips duplicates within a single incoming batch (multi-select overlap)', () => {
      // Both "files" contain the same record
      const fileA = [warehouseRecord('SHARED'), warehouseRecord('ONLY-A')];
      const fileB = [warehouseRecord('SHARED'), warehouseRecord('ONLY-B')];
      const result = mergeDeduped([], [...fileA, ...fileB]);
      expect(result).to.have.lengthOf(3); // SHARED once, ONLY-A, ONLY-B
    });

    it('deduplicates online orders by orderNumber', () => {
      const existing = [onlineRecord('ORD-1')];
      const incoming = [onlineRecord('ORD-1'), onlineRecord('ORD-2')];
      const result = mergeDeduped(existing, incoming);
      expect(result).to.have.lengthOf(2);
      expect(result.filter(r => r.orderNumber === 'ORD-1')).to.have.lengthOf(1);
    });

    it('handles mixed warehouse and online records correctly', () => {
      const existing = [warehouseRecord('BC1'), onlineRecord('ORD-1')];
      const incoming = [
        warehouseRecord('BC1'),  // dup
        onlineRecord('ORD-1'),   // dup
        warehouseRecord('BC2'),  // new
        onlineRecord('ORD-2')    // new
      ];
      const result = mergeDeduped(existing, incoming);
      expect(result).to.have.lengthOf(4);
    });

    it('deduplicates fallback-keyed records when primary IDs are absent', () => {
      const rec = fallbackRecord('2025-01-01', 100, 5, 42, 99.99);
      const duplicate = fallbackRecord('2025-01-01', 100, 5, 42, 99.99);
      const result = mergeDeduped([rec], [duplicate]);
      expect(result).to.have.lengthOf(1);
    });

    it('preserves original record order (existing first, new appended)', () => {
      const existing = [warehouseRecord('FIRST')];
      const incoming = [warehouseRecord('SECOND')];
      const result = mergeDeduped(existing, incoming);
      expect(result[0].transactionBarcode).to.equal('FIRST');
      expect(result[1].transactionBarcode).to.equal('SECOND');
    });

    it('cumulative stats reflect only unique record totals', () => {
      const existing = [warehouseRecord('BC1', 100)];
      const incoming = [warehouseRecord('BC1', 100), warehouseRecord('BC2', 200)];
      const merged = mergeDeduped(existing, incoming);
      const total = merged.reduce((sum, r) => sum + r.total, 0);
      expect(total).to.equal(300); // 100 + 200, not 100 + 100 + 200
    });
  });

});
