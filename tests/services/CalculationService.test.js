/**
 * Unit tests for CalculationService
 * @module tests/services/CalculationService
 */

import { describe, it, expect, beforeEach } from '../setup.js';
import { CalculationService, getCalculationService } from '../../src/services/CalculationService.js';
import { MemoizedCalculationService, getMemoizedCalculationService, useMemoizedCalculations } from '../../src/services/MemoizedCalculationService.js';
import { DataValidationError } from '../../src/utils/errors.js';

describe('CalculationService', () => {
  let service;

  beforeEach(() => {
    service = new CalculationService();
  });

  it('shares default calculations separately from the optional cache', () => {
    expect(getCalculationService()).to.equal(getCalculationService());
    expect(useMemoizedCalculations()).to.equal(getMemoizedCalculationService()).and.not.equal(getCalculationService());
  });

  it('reuses repeated calculations and can clear every cache', () => {
    const cached = new MemoizedCalculationService();
    for (let i = 0; i < 2; i++) {
      expect(cached.calculateRewards(100)).to.equal(2);
      expect(cached.calculateRefundRate(100, 12)).to.equal(12);
      expect(cached.calculateAveragePurchase(100, 2)).to.equal(50);
      expect(cached.calculateGasMetrics([{ totalPrice: 12, gallons: 4 }]).avgPricePerGallon).to.equal(3);
      expect(cached.calculateDiscountEffectiveness(100, 80).saved).to.equal(20);
      expect(cached.calculateStandardDeviation([1, 3]).stdDev).to.equal(1);
      expect(cached.calculatePercentile(2, [1, 3])).to.equal(50);
    }
    expect(Object.values(cached.getCacheStats())).to.deep.equal([1, 1, 1, 1, 1, 1, 1]);
    cached.clearCaches();
    expect(Object.values(cached.getCacheStats())).to.deep.equal([0, 0, 0, 0, 0, 0, 0]);
  });

  it('distinguishes averaging over items from averaging over months including refunds', () => {
    expect(service.calculateAverageItemPrice(30, 4)).to.equal(7.5);
    expect(service.calculateAverageItemPrice(30, 0)).to.equal(0);
    expect(service.calculateMonthlyAverage({ Jan: 30, Feb: -10 })).to.equal(10);
    expect(service.calculateMonthlyAverage({})).to.equal(0);
  });

  it('nets category refunds and groups uncategorized spend', () => {
    expect(service.aggregateByCategory([
      { category: 'Home', amount: 30 }, { category: 'Home', amount: -40 }, { amount: 5 }, {}
    ])).to.deep.equal({ Home: -10, Other: 5 });
  });

  it('reports declines and distinguishes a first year of spending from absent data', () => {
    const growth = years => service.calculateYearOverYearGrowth(years, 2025, 2024);
    expect(growth({ 2024: 40, 2025: 30 })).to.deep.equal({
      growth: -10, growthPercent: -25, current: 30, previous: 40
    });
    expect(growth({ 2025: 30 })).to.include({ growth: 30, growthPercent: 100 });
    expect(growth({})).to.include({ growth: 0, growthPercent: 0 });
  });

  it('rounds elapsed days and distinguishes missing dates from same-day returns', () => {
    const start = new Date('2025-01-01T00:00Z');
    expect(service.calculateDaysKept(start, start)).to.equal(0);
    expect(service.calculateDaysKept(start, new Date('2025-01-02T15:00Z'))).to.equal(2);
    for (const invalid of [null, new Date(NaN)]) {
      expect(service.calculateDaysKept(invalid, start)).to.be.null;
      expect(service.calculateDaysKept(start, invalid)).to.be.null;
    }
  });

  it('accepts amount and unit aliases but does not match a different item or price', () => {
    expect(service.classifyRefundType({})).to.be.null;
    const history = [{ productName: 'Milk', unitPrice: 5 }, { productName: 'Rice', unitPrice: 7 }];
    expect(service.classifyRefundType({ productName: 'Rice', amount: -5, unit: -1, unitPrice: 5 }, history))
      .to.deep.equal({ type: 'FULL_RETURN', amount: 5, matchedPurchase: false });
  });

  it('weights gas prices by gallons for both transaction and total inputs', () => {
    const totals = { totalSpent: 40, totalGallons: 10 };
    expect(service.calculateGasMetrics([{ totalPrice: 30, gallons: 8 }, { totalPrice: 10, gallons: 2 }, {}]))
      .to.include({ ...totals, avgPricePerGallon: 4 });
    expect(service.calculateGasMetrics(totals)).to.deep.equal({ ...totals, avgPricePerGallon: 4 });
    expect(service.calculateGasMetrics({ totalSpent: 40, totalGallons: 0 }).avgPricePerGallon).to.equal(0);
  });

  for (const [method, invalidInputs] of Object.entries({
    calculateAverageItemPrice: [[-1, 1], [1, -1]],
    calculateGasMetrics: [[null], ['bad'], [{ totalSpent: -1 }], [{ totalSpent: 1, totalGallons: -1 }]],
    calculateMonthlyAverage: [[null], [1]],
    classifyRefundType: [[null], [1], [{}, {}]],
    aggregateByCategory: [[{}]],
    calculateYearOverYearGrowth: [[null], [1]],
    calculateDiscountEffectiveness: [[-1, 0], [1, -1]],
    calculatePercentile: [['bad', [1]], [1, null]]
  })) {
    it(`${method} rejects invalid inputs`, () => {
      for (const args of invalidInputs) expect(() => service[method](...args)).to.throw(DataValidationError);
    });
  }

  describe('calculateRewards', () => {
    it('should calculate rewards at 2% rate', () => {
      expect(service.calculateRewards(10000)).to.equal(200);
      expect(service.calculateRewards(25000)).to.equal(500);
    });

    it('should cap rewards at $1000', () => {
      expect(service.calculateRewards(50000)).to.equal(1000);
      expect(service.calculateRewards(100000)).to.equal(1000);
    });

    it('should handle zero and small amounts', () => {
      expect(service.calculateRewards(0)).to.equal(0);
      expect(service.calculateRewards(100)).to.equal(2);
    });

    it('should throw DataValidationError for invalid input', () => {
      expect(() => service.calculateRewards(-100)).to.throw();
      expect(() => service.calculateRewards('invalid')).to.throw();
    });

    it('should support custom rewards rate', () => {
      expect(service.calculateRewards(10000, 0.03)).to.equal(300);
    });

    it('should support custom max reward', () => {
      expect(service.calculateRewards(100000, 0.02, 500)).to.equal(500);
    });
  });

  describe('calculateRefundRate', () => {
    it('should calculate refund percentage', () => {
      expect(service.calculateRefundRate(10000, 500)).to.equal(5);
      expect(service.calculateRefundRate(5000, 1000)).to.equal(20);
    });

    it('should handle zero refunds', () => {
      expect(service.calculateRefundRate(10000, 0)).to.equal(0);
    });

    it('should handle zero spent', () => {
      expect(service.calculateRefundRate(0, 0)).to.equal(0);
    });

    it('should throw error for negative values', () => {
      expect(() => service.calculateRefundRate(-1000, 500)).to.throw();
      expect(() => service.calculateRefundRate(1000, -500)).to.throw();
    });
  });

  describe('calculateAveragePurchase', () => {
    it('should calculate average correctly', () => {
      expect(service.calculateAveragePurchase(10000, 50)).to.equal(200);
      expect(service.calculateAveragePurchase(5000, 25)).to.equal(200);
    });

    it('should handle single transaction', () => {
      expect(service.calculateAveragePurchase(150, 1)).to.equal(150);
    });

    it('should return 0 for zero transactions', () => {
      expect(service.calculateAveragePurchase(1000, 0)).to.equal(0);
    });

    it('should throw error for negative values', () => {
      expect(() => service.calculateAveragePurchase(-1000, 10)).to.throw();
      expect(() => service.calculateAveragePurchase(1000, -10)).to.throw();
    });
  });

  describe('classifyRefundType', () => {
    it('should classify full returns (negative quantity)', () => {
      const result = service.classifyRefundType({
        unitPrice: 50,
        totalPrice: -50,
        quantity: -1
      }, []);
      
      expect(result.type).to.equal('FULL_RETURN');
      expect(result.amount).to.equal(50);
    });

    it('should classify price adjustments (positive quantity)', () => {
      const result = service.classifyRefundType({
        unitPrice: 50,
        totalPrice: -10,
        quantity: 1
      }, []);
      
      expect(result.type).to.equal('PRICE_ADJUSTMENT');
      expect(result.amount).to.equal(10);
    });

    it('should match with purchase history', () => {
      const refund = {
        productName: 'Widget',
        unitPrice: 50,
        totalPrice: -50,
        quantity: -1
      };

      const history = [{
        productName: 'Widget',
        unitPrice: 50,
        quantity: 1
      }];

      const result = service.classifyRefundType(refund, history);
      expect(result.matchedPurchase).to.be.true;
    });
  });

  describe('calculateGasMetrics', () => {
    it('should calculate gas statistics', () => {
      const transactions = [
        { totalPrice: 50, date: '2024-01-01' },
        { totalPrice: 60, date: '2024-01-15' },
        { totalPrice: 55, date: '2024-01-30' }
      ];

      const result = service.calculateGasMetrics(transactions);
      
      expect(result.totalSpent).to.equal(165);
      expect(result.averageFillUp).to.equal(55);
      expect(result.transactionCount).to.equal(3);
    });

    it('should handle empty transactions', () => {
      const result = service.calculateGasMetrics([]);
      
      expect(result.totalSpent).to.equal(0);
      expect(result.averageFillUp).to.equal(0);
      expect(result.transactionCount).to.equal(0);
    });
  });

  describe('calculateDiscountEffectiveness', () => {
    it('should calculate discount savings', () => {
      const result = service.calculateDiscountEffectiveness(100, 75);
      
      expect(result.saved).to.equal(25);
      expect(result.percentOff).to.equal(25);
    });

    it('should handle no discount', () => {
      const result = service.calculateDiscountEffectiveness(50, 50);
      
      expect(result.saved).to.equal(0);
      expect(result.percentOff).to.equal(0);
    });

    it('should handle zero regular price', () => {
      const result = service.calculateDiscountEffectiveness(0, 0);
      
      expect(result.saved).to.equal(0);
      expect(result.percentOff).to.equal(0);
    });
  });

  describe('calculateStandardDeviation', () => {
    it('should calculate statistics correctly', () => {
      const values = [10, 20, 30, 40, 50];
      const result = service.calculateStandardDeviation(values);
      
      expect(result.mean).to.equal(30);
      expect(result.variance).to.equal(200);
      expect(result.stdDev).to.be.closeTo(14.14, 0.01);
    });

    it('should handle single value', () => {
      const result = service.calculateStandardDeviation([42]);
      
      expect(result.mean).to.equal(42);
      expect(result.variance).to.equal(0);
      expect(result.stdDev).to.equal(0);
    });

    it('should throw error for empty array', () => {
      expect(() => service.calculateStandardDeviation([])).to.throw();
    });
  });

  describe('calculatePercentile', () => {
    it('should calculate percentile correctly', () => {
      const dataset = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
      
      expect(service.calculatePercentile(50, dataset)).to.be.closeTo(40, 5);
      expect(service.calculatePercentile(100, dataset)).to.be.closeTo(90, 5);
      expect(service.calculatePercentile(10, dataset)).to.be.closeTo(0, 5);
    });

    it('should handle value below all data', () => {
      const dataset = [10, 20, 30];
      expect(service.calculatePercentile(5, dataset)).to.equal(0);
    });

    it('should handle value above all data', () => {
      const dataset = [10, 20, 30];
      expect(service.calculatePercentile(40, dataset)).to.equal(100);
    });

    it('should throw error for empty dataset', () => {
      expect(() => service.calculatePercentile(50, [])).to.throw();
    });
  });

});
