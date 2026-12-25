/**
 * Unit tests for debounce utility
 * @module tests/utils/debounce
 */

import { describe, it, expect } from '../setup.js';
import { debounce, throttle } from '../../src/utils/debounce.js';

describe('Debounce', () => {

  it('should delay function execution', (done) => {
    let callCount = 0;
    const fn = () => { callCount++; };
    const debounced = debounce(fn, 50);

    debounced();
    expect(callCount).to.equal(0); // Not called immediately

    setTimeout(() => {
      expect(callCount).to.equal(1); // Called after delay
      done();
    }, 100);
  });

  it('should cancel previous calls on rapid invocation', (done) => {
    let callCount = 0;
    const fn = () => { callCount++; };
    const debounced = debounce(fn, 50);

    debounced();
    debounced();
    debounced();

    setTimeout(() => {
      expect(callCount).to.equal(1); // Only last call executed
      done();
    }, 100);
  });

  it('should pass arguments correctly', (done) => {
    let result = null;
    const fn = (a, b) => { result = a + b; };
    const debounced = debounce(fn, 50);

    debounced(5, 10);

    setTimeout(() => {
      expect(result).to.equal(15);
      done();
    }, 100);
  });

  it('should have cancel method', (done) => {
    let called = false;
    const fn = () => { called = true; };
    const debounced = debounce(fn, 50);

    debounced();
    debounced.cancel(); // Cancel pending call

    setTimeout(() => {
      expect(called).to.be.false; // Should not be called
      done();
    }, 100);
  });

  it('should have flush method', () => {
    let callCount = 0;
    const fn = () => { callCount++; };
    const debounced = debounce(fn, 50);

    debounced();
    debounced.flush(); // Execute immediately

    expect(callCount).to.equal(1); // Called synchronously
  });

  it('flushes the latest pending call once with its receiver and arguments', () => {
    const calls = [];
    const search = debounce(function (query) {
      calls.push([this, query]);
      return query;
    }, 50);
    const panel = { search };
    search('old');
    panel.search('new');
    expect(search.flush()).to.equal('new');
    search.flush();
    expect(calls).to.deep.equal([[panel, 'new']]);
  });

  it('can replace pending arguments but never replays cancelled work', () => {
    const calls = [];
    const search = debounce(query => calls.push(query), 50);
    search('old');
    search.flush('replacement');
    search('cancelled');
    search.cancel();
    search.flush();
    expect(calls).to.deep.equal(['replacement']);
  });

  it('should handle immediate option', () => {
    let callCount = 0;
    const fn = () => { callCount++; };
    const debounced = debounce(fn, 50, true); // Immediate execution

    debounced();
    expect(callCount).to.equal(1); // Called immediately

    debounced();
    expect(callCount).to.equal(1); // Subsequent calls debounced
  });

  describe('Throttle', () => {
    it('rejects non-functions and invalid delays', () => {
      expect(() => throttle(null, 20)).to.throw(TypeError);
      expect(() => throttle(() => {}, -1)).to.throw(TypeError);
      expect(() => throttle(() => {}, '20')).to.throw(TypeError);
    });

    it('runs immediately and coalesces a burst into one trailing call', async () => {
      const calls = [];
      const panel = {
        id: 'results',
        update: throttle(function (value) { calls.push([this.id, value]); }, 20)
      };
      panel.update(1);
      panel.update(2);
      panel.update(2);
      expect(calls).to.deep.equal([['results', 1]]);
      await new Promise(resolve => setTimeout(resolve, 40));
      expect(calls).to.deep.equal([['results', 1], ['results', 2]]);
    });

    it('discards a stale trailing call if a new window starts before the timer runs', async () => {
      const calls = [];
      const update = throttle(value => calls.push(value), 20);
      const now = Date.now;
      try {
        Date.now = () => 100;
        update('first');
        update('queued');
        Date.now = () => 120;
        update('new');
      } finally {
        Date.now = now;
      }
      await new Promise(resolve => setTimeout(resolve, 40));
      expect(calls).to.deep.equal(['first', 'new']);
    });
  });

  it('should preserve this context', (done) => {
    const obj = {
      value: 42,
      method: debounce(function() {
        expect(this.value).to.equal(42);
        done();
      }, 50)
    };

    obj.method();
  });

  it('should throw TypeError for invalid function', () => {
    expect(() => debounce(null, 100)).to.throw(TypeError);
    expect(() => debounce('not a function', 100)).to.throw(TypeError);
  });

  it('should throw TypeError for invalid delay', () => {
    const fn = () => {};
    expect(() => debounce(fn, -1)).to.throw(TypeError);
    expect(() => debounce(fn, 'invalid')).to.throw(TypeError);
  });

});
