/**
 * Unit tests for StateManager
 * @module tests/core/StateManager
 */

import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { StateManager, getStateManager } from '../../src/core/StateManager.js';
import { DataValidationError } from '../../src/utils/errors.js';

describe('StateManager', () => {
  let stateManager;

  beforeEach(() => {
    stateManager = new StateManager();
  });

  afterEach(() => {
    stateManager.clear();
  });

  describe('get and set', () => {
    it('should store and retrieve values', () => {
      stateManager.set('testKey', 'testValue');
      expect(stateManager.get('testKey')).to.equal('testValue');
    });

    it('should return undefined for missing keys', () => {
      expect(stateManager.get('nonexistent')).to.be.undefined;
    });

    it('should return default value for missing keys', () => {
      expect(stateManager.get('nonexistent', 'default')).to.equal('default');
    });

    it('should store complex objects', () => {
      const obj = { nested: { value: 42 } };
      stateManager.set('complex', obj);
      expect(stateManager.get('complex')).to.deep.equal(obj);
    });
  });

  describe('update', () => {
    it('should merge objects', () => {
      stateManager.set('user', { name: 'John', age: 30 });
      stateManager.update('user', { age: 31 });
      
      const result = stateManager.get('user');
      expect(result.name).to.equal('John');
      expect(result.age).to.equal(31);
    });

    it('should create key if not exists', () => {
      stateManager.update('newKey', { value: 123 });
      expect(stateManager.get('newKey')).to.deep.equal({ value: 123 });
    });
  });

  describe('subscribe', () => {
    it('should notify subscribers on changes', (done) => {
      const key = 'testKey';
      
      stateManager.subscribe(key, (newValue, oldValue) => {
        expect(newValue).to.equal('newValue');
        expect(oldValue).to.be.undefined;
        done();
      });

      stateManager.set(key, 'newValue');
    });

    it('should support multiple subscribers', () => {
      let called1 = false;
      let called2 = false;

      stateManager.subscribe('key', () => { called1 = true; });
      stateManager.subscribe('key', () => { called2 = true; });

      stateManager.set('key', 'value');

      expect(called1).to.be.true;
      expect(called2).to.be.true;
    });

    it('should provide old and new values', (done) => {
      stateManager.set('key', 'oldValue');

      stateManager.subscribe('key', (newValue, oldValue) => {
        expect(oldValue).to.equal('oldValue');
        expect(newValue).to.equal('newValue');
        done();
      });

      stateManager.set('key', 'newValue');
    });
  });

  describe('unsubscribe', () => {
    it('stops notifications when the returned cleanup is called', () => {
      let called = false;
      
      const cleanup = stateManager.subscribe('key', () => {
        called = true;
      });

      cleanup();
      stateManager.set('key', 'value');

      expect(called).to.be.false;
    });

    it('removes only the original observer and reports missing subscriptions', () => {
      const values = [];
      const observer = value => values.push(value);
      stateManager.subscribe('key', observer);
      stateManager.subscribe('key', value => values.push(value * 2));
      expect(stateManager.unsubscribe('missing', observer)).to.be.false;
      expect(stateManager.unsubscribe('key', observer)).to.be.true;
      expect(stateManager.unsubscribe('key', observer)).to.be.false;
      stateManager.set('key', 2);
      expect(values).to.deep.equal([4]);
    });
  });

  describe('subscribeAll', () => {
    it('should notify on any state change', (done) => {
      stateManager.subscribeAll((key, newValue) => {
        expect(key).to.equal('anyKey');
        expect(newValue).to.equal('anyValue');
        done();
      });

      stateManager.set('anyKey', 'anyValue');
    });
  });

  describe('has', () => {
    it('should check key existence', () => {
      stateManager.set('exists', 'value');
      
      expect(stateManager.has('exists')).to.be.true;
      expect(stateManager.has('missing')).to.be.false;
    });
  });

  describe('delete', () => {
    it('should remove key', () => {
      stateManager.set('key', 'value');
      stateManager.delete('key');
      
      expect(stateManager.has('key')).to.be.false;
    });

    it('should notify subscribers on deletion', (done) => {
      stateManager.set('key', 'value');

      stateManager.subscribe('key', (newValue, oldValue) => {
        expect(newValue).to.be.undefined;
        expect(oldValue).to.equal('value');
        done();
      });

      stateManager.delete('key');
    });
  });

  describe('clear', () => {
    it('should remove all state', () => {
      stateManager.set('key1', 'value1');
      stateManager.set('key2', 'value2');
      
      stateManager.clear();
      
      expect(stateManager.has('key1')).to.be.false;
      expect(stateManager.has('key2')).to.be.false;
    });
  });

  describe('getHistory', () => {
    it('should track state changes', () => {
      stateManager.set('counter', 1);
      stateManager.set('counter', 2);
      stateManager.set('counter', 3);

      const history = stateManager.getHistory('counter');
      
      expect(history).to.have.lengthOf(3);
      expect(history[0].value).to.equal(1);
      expect(history[2].value).to.equal(3);
    });

    it('should limit history size', () => {
      for (let i = 0; i < 150; i++) {
        stateManager.set('key', i);
      }

      const history = stateManager.getHistory('key', 150);
      expect(history.length).to.be.at.most(100);
      expect(history.at(-1)).to.include({ oldValue: 148, value: 149 });
      stateManager.clearHistory();
      expect(stateManager.getHistory()).to.be.empty;
      expect(stateManager.get('key')).to.equal(149);
    });
  });

  it('shares the default manager but isolates snapshots and independent managers', () => {
    expect(getStateManager()).to.equal(getStateManager()).and.not.equal(stateManager);
    stateManager.set('count', 1).update('count', count => count + 1);
    const snapshot = stateManager.getAll();
    snapshot.count = 99;
    stateManager.set('rows', [1, 2]).update('rows', [3]);
    expect(stateManager.getAll()).to.deep.equal({ count: 2, rows: [3] });
  });

  it('rejects invalid keys, batch inputs and callbacks', () => {
    for (const key of ['', 1]) {
      expect(() => stateManager.set(key, 1)).to.throw(DataValidationError);
      expect(() => stateManager.get(key)).to.throw(DataValidationError);
      expect(() => stateManager.subscribe(key, () => {})).to.throw(DataValidationError);
    }
    for (const invalid of [null, 1, []]) {
      expect(() => stateManager.update(invalid)).to.throw(DataValidationError);
    }
    expect(() => stateManager.subscribe('x', null)).to.throw(DataValidationError);
    expect(() => stateManager.subscribeAll(null)).to.throw(DataValidationError);
  });

  it('isolates failing observers and emits one global event per change, batch or reset', () => {
    const events = [];
    const fail = () => { throw new Error('listener failed'); };
    stateManager.subscribe('x', fail);
    stateManager.subscribeAll(fail);
    const cleanup = stateManager.subscribeAll((...args) => events.push(args));
    stateManager.set('x', 1).set('x', 1).update({ x: 2, y: 3 });
    stateManager.reset();
    expect(events).to.deep.equal([['x', 1], [{ x: 2, y: 3 }, null, null], [{}, { x: 2, y: 3 }, null]]);
    expect(cleanup()).to.be.true;
    expect(cleanup()).to.be.false;
    stateManager.clearObservers();
    expect(stateManager.getStats()).to.include({ observedKeys: 0, globalObservers: 0 });
  });

  it('keeps batches, deletions and resets silent until resumed', () => {
    const events = [];
    stateManager.subscribe('x', value => events.push(value));
    stateManager.subscribeAll(key => events.push(key));
    stateManager.pause();
    stateManager.update({ x: 1 });
    expect(stateManager.delete('x')).to.be.true;
    expect(stateManager.delete('x')).to.be.false;
    stateManager.reset({ x: 2 });
    expect(stateManager.getStats()).to.include({ paused: true, totalKeyObservers: 1 });
    stateManager.resume();
    stateManager.set('x', 3);
    expect(events).to.deep.equal([3, 'x']);
  });
});
