import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { Config, config, getConfig } from '../../src/core/Config.js';
import { ConfigurationError } from '../../src/utils/errors.js';

describe('Config', () => {
  let original;
  beforeEach(() => {
    original = config.getAll();
    config.reset();
  });
  afterEach(() => {
    for (const key of Object.keys(config.getAll())) config.delete(key);
    config.load(original);
  });

  it('shares settings across consumers and prevents competing instances', () => {
    expect(() => new Config()).to.throw(ConfigurationError);
    config.theme = 'light';
    config.debugMode = true;
    expect(getConfig().theme).to.equal('light');
    expect(Config.getInstance().debugMode).to.be.true;
    config.reset();
    expect(config.theme).to.equal('dark');
    expect(config.debugMode).to.be.false;
  });

  it('loads API, reward and delay overrides into their named settings', () => {
    const overrides = {
      apiEndpoint: 'https://example.invalid/', apiClientId: 'example',
      apiStartDate: '01/01/2024', apiPageSize: 5, apiFetchDelayMs: 20,
      rewardsRate: 0.01, searchDebounceMs: 11, filterDebounceMs: 12
    };
    config.load(overrides);
    for (const [name, value] of Object.entries(overrides)) expect(config[name]).to.equal(value);
  });

  it('detects missing required settings even after reading a fallback', () => {
    expect(config.validate()).to.be.true;
    expect(config.delete('apiEndpoint')).to.be.true;
    expect(config.delete('apiEndpoint')).to.be.false;
    expect(config.get('apiEndpoint', 'offline')).to.equal('offline');
    expect(config.apiEndpoint).to.be.undefined;
    expect(config.validate()).to.be.false;
  });

  it('rejects invalid keys and non-object settings', () => {
    for (const key of [' ', 1]) expect(() => config.set(key, true)).to.throw(ConfigurationError);
    for (const input of [null, 1]) expect(() => config.load(input)).to.throw(ConfigurationError);
  });
});
