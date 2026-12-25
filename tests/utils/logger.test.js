/**
 * Unit tests for logger utility
 * @module tests/utils/logger
 */

import { describe, it, expect } from '../setup.js';
import { createLogger, logger, Logger, LogLevel } from '../../src/utils/logger.js';

describe('Logger', () => {

  describe('LogLevel enum', () => {
    it('should have correct levels', () => {
      expect(LogLevel.DEBUG).to.equal(0);
      expect(LogLevel.INFO).to.equal(1);
      expect(LogLevel.WARN).to.equal(2);
      expect(LogLevel.ERROR).to.equal(3);
    });
  });

  describe('Basic logging', () => {
    it('records the original error type, stack and module namespace', () => {
      const error = new TypeError('Bad amount');
      const original = console.error;
      let entry, logged;
      try {
        console.error = (message, details) => { logged = details; };
        entry = createLogger('Totals').error('Processing failed', error);
      } finally {
        console.error = original;
      }
      expect(logged).to.include({ errorName: 'TypeError', errorMessage: 'Bad amount' });
      expect(entry).to.include({
        namespace: 'Totals', level: LogLevel.ERROR, errorName: 'TypeError',
        errorMessage: 'Bad amount', errorStack: error.stack
      });
    });

    it('falls back to console.log when the requested console method is unavailable', () => {
      const { debug, log } = console;
      const calls = [];
      try {
        console.debug = undefined;
        console.log = (...args) => calls.push(args);
        new Logger().debug('Started', { count: 2 });
      } finally {
        Object.assign(console, { debug, log });
      }
      expect(calls).to.have.length(1);
      expect(calls[0][0]).to.include('[DEBUG] [App] Started');
      expect(calls[0][1]).to.deep.equal({ count: 2 });
    });

    it('should have logging methods', () => {
      expect(logger.debug).to.be.a('function');
      expect(logger.info).to.be.a('function');
      expect(logger.warn).to.be.a('function');
      expect(logger.error).to.be.a('function');
    });

    it('should log without errors', () => {
      expect(() => logger.debug('Debug message')).to.not.throw();
      expect(() => logger.info('Info message')).to.not.throw();
      expect(() => logger.warn('Warning message')).to.not.throw();
      expect(() => logger.error('Error message')).to.not.throw();
    });

    it('should accept context objects', () => {
      expect(() => logger.info('Message', { key: 'value' })).to.not.throw();
    });
  });

  describe('Child loggers', () => {
    it('should create child logger', () => {
      const child = logger.createChild('TestModule');
      expect(child).to.have.property('debug');
      expect(child).to.have.property('info');
      expect(child).to.have.property('warn');
      expect(child).to.have.property('error');
    });

    it('should log with namespace prefix', () => {
      const child = logger.createChild('TestModule');
      expect(() => child.info('Child message')).to.not.throw();
    });

    it('should support nested namespaces', () => {
      const parent = logger.createChild('Parent');
      const child = parent.createChild('Child');
      expect(() => child.info('Nested message')).to.not.throw();
    });
  });

  describe('Enable/Disable', () => {
    it('should have enable and disable methods', () => {
      expect(logger.enable).to.be.a('function');
      expect(logger.disable).to.be.a('function');
      expect(logger.isEnabled).to.be.a('function');
    });

    it('should disable logging', () => {
      const local = createLogger('Muted');
      local.disable();
      expect(local.isEnabled()).to.be.false;
      expect(local.error('Ignored')).to.be.undefined;
    });

    it('should enable logging', () => {
      logger.enable();
      expect(logger.isEnabled()).to.be.true;
    });
  });

  describe('Log level filtering', () => {
    it('should have setLevel method', () => {
      expect(logger.setLevel).to.be.a('function');
    });

    it('should filter logs below threshold', () => {
      const local = createLogger('Filters');
      local.setLevel(LogLevel.WARN);
      expect(local.debug('Ignored')).to.be.undefined;
      expect(local.info('Ignored')).to.be.undefined;
      expect(local.warn('Shown')).to.include({ message: 'Shown', levelName: 'warn' });
    });

    it('rejects invalid thresholds without changing the current level', () => {
      const local = createLogger('Filters');
      for (const level of ['info', -1, 4]) {
        expect(() => local.setLevel(level)).to.throw(TypeError);
      }
      expect(local.getLevel()).to.equal(LogLevel.DEBUG);
    });

    it('should get current level', () => {
      const level = logger.getLevel();
      expect(level).to.be.a('number');
    });
  });

});
