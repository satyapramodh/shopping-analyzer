import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { DebouncedHandlers, getDebouncedHandlers } from '../../src/services/DebouncedHandlers.js';

describe('DebouncedHandlers', () => {
  let handlers;
  beforeEach(() => { handlers = new DebouncedHandlers(); });
  afterEach(() => handlers.clear());

  it('flushes the latest search and filter values without waiting for the timer', () => {
    const events = [];
    const record = value => events.push(value);
    const search = handlers.createSearchHandler(record);
    search('m');
    search('milk');
    handlers.createFilterHandler(record)('west');
    handlers.createHeavyCalcHandler(record)(20);
    handlers.createCustomHandler('sort', record, 100)('asc');
    expect(events).to.be.empty;
    handlers.flushAll();
    expect(events).to.deep.equal(['milk', 'west', 20, 'asc']);
  });

  it('cancels pending work on replacement, removal and clear', async () => {
    const events = [];
    const record = value => events.push(value);
    handlers.createSearchHandler(record, 0)('stale');
    handlers.createSearchHandler(record, 0)('removed');
    handlers.removeHandler('search');
    handlers.removeHandler('missing');
    handlers.createCustomHandler('sort', record, 0)('cancelled');
    handlers.clear();
    expect(handlers.getHandler('sort')).to.be.undefined;
    await new Promise(resolve => handlers.createFilterHandler(resolve, 0)());
    expect(events).to.be.empty;
  });

  it('rejects non-callable handlers and keeps the shared registry separate', () => {
    expect(getDebouncedHandlers()).to.equal(getDebouncedHandlers()).and.not.equal(handlers);
    expect(() => handlers.createSearchHandler(null)).to.throw(TypeError);
    expect(() => handlers.createFilterHandler(false)).to.throw(TypeError);
    expect(() => handlers.createHeavyCalcHandler(1)).to.throw(TypeError);
    expect(() => handlers.createCustomHandler('x', {})).to.throw(TypeError);
  });
});
