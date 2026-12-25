/**
 * Unit tests for FilterService
 * @module tests/services/FilterService
 */

import { describe, it, expect, beforeEach } from '../setup.js';
import { DataValidationError } from '../../src/utils/errors.js';
import { 
  FilterService, 
  YearFilter, 
  LocationFilter, 
  DateRangeFilter,
  FilterPipeline,
  FilterFactory,
  FilterStrategy,
  CustomFilter,
  TransactionTypeFilter,
  getFilterService
} from '../../src/services/FilterService.js';

describe('FilterService', () => {
  it('requires concrete strategies and rejects unimplemented tests', () => {
    class Incomplete extends FilterStrategy {}
    expect(() => new FilterStrategy()).to.throw(/abstract/);
    expect(() => new Incomplete('missing').apply({})).to.throw(/implemented/);
  });

  it('normalizes warehouse names or uses exact labels when no metadata is available', () => {
    const filter = new LocationFilter(['west', 'Warehouse 17']);
    expect(filter.getWarehouseMeta('west')).to.be.null;
    expect(filter.apply({ warehouseName: ' West ' })).to.be.true;
    expect(filter.apply({ warehouseName: 'Warehouse 17' })).to.be.true;
    expect(filter.apply({})).to.be.false;
  });

  it('builds optional filters and exposes active criteria for display', () => {
    const pipeline = FilterFactory.createYearLocationPipeline([2024], ['north'], name => name.slice(0, 5));
    pipeline.addFilter(new TransactionTypeFilter(['purchase']));
    expect(pipeline.getFiltersConfig()).to.deep.equal([
      { name: 'YearFilter', years: ['2024'] }, { name: 'LocationFilter', locations: ['north'] },
      { name: 'TransactionTypeFilter', types: ['purchase'] }
    ]);
    const purchase = { transactionDate: '2024-05-02', location: 'north side', transactionType: 'purchase' };
    expect(pipeline.apply([{}, purchase, { ...purchase, transactionType: 'return' }])).to.deep.equal([purchase]);
    expect(FilterFactory.createYearLocationPipeline([], []).test({})).to.be.true;
    expect(FilterFactory.createYearLocationPipeline().test({})).to.be.true;
  });

  it('keeps only dated transactions inside the configured range', () => {
    const pipeline = FilterFactory.createDateRangePipeline('2024-01-01', '2024-02-01');
    expect(pipeline.getFiltersConfig()).to.deep.equal([{
      name: 'DateRangeFilter', startDate: '2024-01-01T00:00:00.000Z', endDate: '2024-02-01T00:00:00.000Z'
    }]);
    expect(pipeline.test({})).to.be.false;
    expect(pipeline.test({ transactionDate: '2024-01-20' })).to.be.true;
  });

  it('omits negative totals and explicitly flagged refunds but keeps zero-dollar purchases', () => {
    const pipeline = FilterFactory.createNoRefundsPipeline();
    expect(pipeline.apply([{ total: -1 }, { total: 0 }, { total: 1, transactionType: 'Refund' }]))
      .to.deep.equal([{ total: 0 }]);
  });

  it('rejects empty selections, invalid dates and non-strategies', () => {
    for (const create of [
      () => new YearFilter([]), () => new LocationFilter([]), () => new TransactionTypeFilter([]),
      () => new TransactionTypeFilter('purchase'), () => new CustomFilter('bad', false),
      () => new DateRangeFilter('invalid', 0), () => new DateRangeFilter(0, 'invalid'),
      () => new DateRangeFilter(1, 0), () => new FilterPipeline([{}]), () => new FilterPipeline().apply(null)
    ]) expect(create).to.throw(DataValidationError);
  });


  describe('YearFilter', () => {
    it('should filter by year', () => {
      const filter = new YearFilter(2024);
      const data = [
        { date: '2024-01-15' },
        { date: '2023-12-31' },
        { date: '2024-06-30' }
      ];

      const result = data.filter(item => filter.apply(item));
      expect(result).to.have.lengthOf(2);
      expect(result[0].date).to.include('2024');
    });

    it('should handle Date objects', () => {
      const filter = new YearFilter(2024);
      const item = { date: new Date('2024-01-15') };
      expect(filter.apply(item)).to.be.true;
    });
  });

  describe('LocationFilter', () => {
    it('should filter by location', () => {
      const filter = new LocationFilter('123');
      const data = [
        { location: '123' },
        { location: '456' },
        { location: '123' }
      ];

      const result = data.filter(item => filter.apply(item));
      expect(result).to.have.lengthOf(2);
    });

    it('should normalize location formats', () => {
      const filter = new LocationFilter('123');
      expect(filter.apply({ location: 'Warehouse 123' })).to.be.true;
      expect(filter.apply({ location: '123' })).to.be.true;
      expect(filter.apply({ location: '456' })).to.be.false;
    });
  });

  describe('DateRangeFilter', () => {
    it('should filter by date range', () => {
      const filter = new DateRangeFilter('2024-01-01', '2024-12-31');
      const data = [
        { date: '2024-06-15' },
        { date: '2023-12-31' },
        { date: '2025-01-01' }
      ];

      const result = data.filter(item => filter.apply(item));
      expect(result).to.have.lengthOf(1);
      expect(result[0].date).to.equal('2024-06-15');
    });

    it('should handle Date objects', () => {
      const filter = new DateRangeFilter(
        new Date('2024-01-01'),
        new Date('2024-12-31')
      );
      
      expect(filter.apply({ date: new Date('2024-06-15') })).to.be.true;
      expect(filter.apply({ date: new Date('2025-01-01') })).to.be.false;
    });

    it('should handle inclusive boundaries', () => {
      const filter = new DateRangeFilter('2024-01-01', '2024-01-31');
      expect(filter.apply({ date: '2024-01-01' })).to.be.true;
      expect(filter.apply({ date: '2024-01-31' })).to.be.true;
    });
  });

  describe('FilterPipeline', () => {
    it('should combine multiple filters with AND logic', () => {
      const pipeline = new FilterPipeline();
      pipeline.addFilter(new YearFilter(2024));
      pipeline.addFilter(new LocationFilter('123'));

      const data = [
        { date: '2024-01-15', location: '123' }, // Match
        { date: '2024-01-15', location: '456' }, // No match
        { date: '2023-01-15', location: '123' }  // No match
      ];

      const result = pipeline.apply(data);
      expect(result).to.have.lengthOf(1);
      expect(result[0].location).to.equal('123');
    });

    it('should handle empty filter pipeline', () => {
      const pipeline = new FilterPipeline();
      const data = [{ value: 1 }, { value: 2 }];
      
      const result = pipeline.apply(data);
      expect(result).to.have.lengthOf(2); // All pass
    });

    it('should support filter removal', () => {
      const pipeline = new FilterPipeline();
      const filter = new YearFilter(2024);
      
      pipeline.addFilter(filter);
      expect(pipeline.test({})).to.be.false;
      expect(pipeline.removeFilter(filter)).to.be.true;
      expect(pipeline.removeFilter(filter)).to.be.false;
      expect(pipeline.test({})).to.be.true;
    });

    it('should support pipeline clearing', () => {
      const pipeline = new FilterPipeline();
      pipeline.addFilter(new YearFilter(2024));
      pipeline.addFilter(new LocationFilter('123'));
      
      pipeline.clear();
      expect(pipeline.getFiltersConfig()).to.be.empty;
    });
  });

  describe('FilterService integration', () => {
    let service;

    beforeEach(() => {
      service = new FilterService();
    });

    it('continues past predicate and listener failures and respects listener removal', () => {
      const events = [];
      const listener = rows => events.push(rows);
      const purchase = { name: 'Rice' };
      service.setRawData([{}, purchase]);
      service.addListener(() => { throw new Error('failed listener'); });
      service.addListener(listener);
      service.setPipeline(service.createPipeline([new CustomFilter('Rice', row => row.name.startsWith('Ri'))]));
      expect(service.applyFilters()).to.deep.equal([purchase]);
      expect(service.getStats()).to.deep.equal({
        rawDataCount: 2, filteredDataCount: 1, listenerCount: 2, filterCount: 1, filters: ['Rice']
      });
      service.removeListener(listener);
      service.getPipeline().clear();
      service.applyFilters();
      expect(service.getFilteredData()).to.deep.equal([{}, purchase]);
      expect(events).to.deep.equal([[purchase]]);
    });

    it('keeps independent services separate from the shared registry and rejects invalid registrations', () => {
      expect(getFilterService()).to.equal(getFilterService()).and.not.equal(service);
      for (const action of [
        () => service.registerFilter('', YearFilter), () => service.registerFilter(1, YearFilter),
        () => service.registerFilter('year', 2024), () => service.createFilter('unknown'),
        () => service.setPipeline([]), () => service.addListener(null)
      ]) expect(action).to.throw(DataValidationError);
    });

    it('should create filter pipeline', () => {
      const pipeline = service.createPipeline();
      expect(pipeline).to.be.instanceOf(FilterPipeline);
    });

    it('should register custom filters', () => {
      class CustomFilter {
        apply(item) {
          return item.custom === true;
        }
      }

      service.registerFilter('custom', CustomFilter);
      const filter = service.createFilter('custom');
      
      expect(filter).to.be.instanceOf(CustomFilter);
    });
  });

});
