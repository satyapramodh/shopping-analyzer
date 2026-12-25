/**
 * Main Application Entry Point
 * Initializes services, manages tabs, and coordinates data flow
 * @module main
 */

import { logger } from './utils/logger.js';
import './refundAttribution.js';
import { annualRewards, isDiscountLine, safeNumber } from './utils/dataTransforms.js';
import { getStateManager } from './core/StateManager.js';
import { getChartService } from './services/ChartService.js';
import { mergeDeduped } from './core/receiptMerge.js';
import { createDefaultNormalizer } from './core/DataNormalizer.js';
import { OverviewComponent } from './components/Overview.js';

const log = logger.createChild('App');

function locationGroup(record) {
  return record.warehouseState || (record.isOnline ? 'Online' : 'Other');
}

function addCheckbox(container, value, text) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.value = value;
  input.checked = true;
  label.append(input, ` ${text}`);
  container.append(label);
}

/**
 * Main application class
 * Manages application lifecycle and tab navigation
 * 
 * @class CostcoDashboardApp
 */
class CostcoDashboardApp {
  constructor() {
    this.state = getStateManager();
    this.chartService = getChartService();
    this.normalizer = createDefaultNormalizer();
    
    this.components = new Map();
    this.activeTab = null; // Start with null so first tab switch works
    
    log.info('CostcoDashboardApp created');
  }

  /**
   * Initialize the application
   * @returns {Promise<void>}
   */
  async init() {
    log.info('Initializing Costco Dashboard Application');

    try {
      // Initialize state
      this.initializeState();

      // Setup event listeners
      this.setupEventListeners();

      // Initialize theme
      this.initializeTheme();

      // Register components (lazy loaded)
      this.registerComponents();

      // Initialize first tab (overview)
      await this.switchTab('overview');

      log.info('Application initialized successfully');
    } catch (error) {
      log.error('Failed to initialize application', { error });
      this.showError('Failed to initialize application. Please refresh the page.');
    }
  }

  /**
   * Initialize application state
   * @private
   */
  initializeState() {
    this.state.update({
      rawData: [],
      filteredData: [],
      processedStats: {},
      selectedYears: [],
      selectedLocations: [],
      theme: 'dark',
      isDataLoaded: false
    });

    log.debug('State initialized');
  }

  /**
   * Setup global event listeners
   * @private
   */
  setupEventListeners() {
    document.getElementById('jsonFile')?.addEventListener('change', e => this.handleFileUpload(e));
    document.getElementById('applyFiltersBtn')?.addEventListener('click', () => this.applyFilters());
    document.getElementById('themeToggle')?.addEventListener('click', () => this.toggleTheme());
    document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });

    // Filter select/deselect all buttons
    this.setupFilterButtons();

    log.debug('Event listeners setup complete');
  }

  /**
   * Setup filter select/deselect all buttons
   * @private
   */
  setupFilterButtons() {
    // Year filters
    document.getElementById('yearSelectAll')?.addEventListener('click', () => {
      document.querySelectorAll('#yearFilter input[type="checkbox"]').forEach(cb => cb.checked = true);
    });
    document.getElementById('yearDeselectAll')?.addEventListener('click', () => {
      document.querySelectorAll('#yearFilter input[type="checkbox"]').forEach(cb => cb.checked = false);
    });

    // Location filters
    document.getElementById('locSelectAll')?.addEventListener('click', () => {
      document.querySelectorAll('#locationFilter input[type="checkbox"]').forEach(cb => cb.checked = true);
    });
    document.getElementById('locDeselectAll')?.addEventListener('click', () => {
      document.querySelectorAll('#locationFilter input[type="checkbox"]').forEach(cb => cb.checked = false);
    });
  }

  /**
   * Register available components (for lazy loading)
   * @private
   */
  registerComponents() {
    // Component registry with lazy load functions
    this.componentRegistry = {
      'overview': () => Promise.resolve(new OverviewComponent()),
      'products': () => import('./components/ProductSearch.js').then(m => new m.ProductSearchComponent()),
      'categories': () => import('./components/Categories.js').then(m => new m.CategoriesComponent()),
      'discounts': () => import('./components/Discounts.js').then(m => new m.DiscountsComponent()),
      'refunds': () => import('./components/Refunds.js').then(m => new m.RefundsComponent()),
      'gas': () => import('./components/Gas.js').then(m => new m.GasComponent()),
      'payments': () => import('./components/Payments.js').then(m => new m.PaymentsComponent()),
      'price-analysis': () => import('./components/PriceAnalysis.js').then(m => new m.PriceAnalysisComponent()),
      'analysis': () => import('./components/Analysis.js').then(m => new m.AnalysisComponent()),
      'forecast': () => import('./components/Forecast.js').then(m => new m.ForecastComponent())
    };

    log.debug('Component registry initialized', { 
      components: Object.keys(this.componentRegistry) 
    });
  }

  /**
   * Switch to a different tab
   * Implements lazy loading for components
   * @param {string} tabName - Tab name to switch to
   * @returns {Promise<void>}
   */
  async switchTab(tabName) {
    if (this.activeTab === tabName) {
      return; // Already on this tab and loaded
    }

    log.info(`Switching to tab: ${tabName}`);

    try {
      // Load component if not already loaded (lazy loading)
      if (!this.components.has(tabName)) {
        await this.loadComponent(tabName);
      }

      this.components.get(this.activeTab)?.hide();
      this.updateTabButtons(tabName);
      this.components.get(tabName).show();
      this.activeTab = tabName;
      log.info(`Tab switched successfully: ${tabName}`);

    } catch (error) {
      log.error(`Failed to switch tab: ${tabName}`, { error });
      this.showError(`Failed to load tab: ${tabName}`);
    }
  }

  /**
   * Load and initialize a component
   * @private
   * @param {string} tabName - Tab name
   * @returns {Promise<void>}
   */
  async loadComponent(tabName) {
    const loader = this.componentRegistry[tabName];
    if (!loader) {
      throw new Error(`Unknown tab: ${tabName}`);
    }

    log.debug(`Loading component: ${tabName}`);
    
    // Show loading indicator
    this.showLoading(true);

    try {
      const component = await loader();
      await component.init();
      this.components.set(tabName, component);
      log.info(`Component loaded: ${tabName}`);
    } finally {
      this.showLoading(false);
    }
  }

  /**
   * Update tab button active states
   * @private
   * @param {string} activeTab - Active tab name
   */
  updateTabButtons(activeTab) {
    document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
  }

  /**
   * Handle file upload — supports multi-file selection.
   * All selected files are parsed, normalized, deduplicated against
   * already-loaded data, and merged into state.  Re-uploading the same
   * file is safe: duplicate records (matched by transactionBarcode,
   * orderNumber, or a composite fallback key) are silently skipped.
   * Files that fail to parse surface a per-file error; valid files still
   * contribute their records.
   * @private
   * @param {Event} event - File input change event
   * @returns {Promise<void>}
   */
  async handleFileUpload(event) {
    const files = Array.from(event.target.files);
    if (!files.length) return;

    log.info(`Processing ${files.length} file(s)`);
    this.showLoading(true);

    const incoming = [];
    const failedFiles = [];

    for (const file of files) {
      try {
        const text = await file.text();
        const rawData = JSON.parse(text);
        const normalized = this.normalizer.normalizeMany(rawData);
        log.info(`Parsed ${normalized.length} records from ${file.name}`);
        incoming.push(...normalized);
      } catch (error) {
        log.error(`Failed to parse ${file.name}`, { error });
        failedFiles.push(file.name);
      }
    }

    try {
      if (!incoming.length) {
        this.showError(failedFiles.length ? `Failed to parse: ${failedFiles.join(', ')}` : 'No valid transactions found.');
        return;
      }
      const existing = this.state.get('rawData');
      const merged = mergeDeduped(existing, incoming);
      const addedCount = merged.length - existing.length;
      const skippedCount = incoming.length - addedCount;

      log.info(`Merged: ${merged.length} total (${addedCount} new, ${skippedCount} duplicates skipped)`);

      const attributed = window.attributeRefunds(merged);
      this.state.set('rawData', merged);
      this.state.set('attributedData', attributed);
      this.state.set('filteredData', attributed);
      this.state.set('isDataLoaded', true);

      this.processData(attributed);
      this.buildFilterUI(attributed);

      const baseMsg = `Loaded ${addedCount} new transaction${addedCount !== 1 ? 's' : ''} (${merged.length} total${skippedCount > 0 ? `, ${skippedCount} duplicate${skippedCount !== 1 ? 's' : ''} skipped` : ''})`;
      const msg = failedFiles.length
        ? `${baseMsg}. Failed to parse: ${failedFiles.join(', ')}`
        : baseMsg;
      this.showSuccess(msg);

    } catch (error) {
      log.error('Failed to update state after upload', { error });
      this.showError('Failed to process uploaded files.');
    } finally {
      this.showLoading(false);
    }
  }

  /**
   * Process data and calculate statistics
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  processData(data) {
    log.info(`Processing ${data.length} records`);

    const stats = {
      totalSpent: 0,
      gasSpent: 0,
      gasGallons: 0,
      itemCount: 0,
      visitCount: 0,
      totalRefunded: 0,
      refundCount: 0,
      onlineSpent: 0,
      onlineOrderCount: 0
    };

    const visits = new Set();
    const refunds = new Set();
    data.forEach(record => {
      const visit = record.originalReceipt || record;
      visits.add(visit);
      stats.totalSpent += record.total;

      const isGas = record.receiptType === 'Gas Station' || 
                    record.documentType === 'FuelReceipts';

      if (isGas) {
        stats.gasSpent += record.total;
      }

      if (record.isOnline) {
        stats.onlineSpent += record.total;
        if (!record.originalReceipt) stats.onlineOrderCount++;
      }

      if (record.total < 0 || (record.transactionType === 'Refund' && !record.originalReceipt)) {
        stats.totalRefunded += Math.abs(record.total);
        refunds.add(visit);
      }

      record.itemArray.forEach(item => {
        if (isGas) stats.gasGallons += safeNumber(item.fuelUnitQuantity);
        if (!isDiscountLine(item.itemDescription01)) {
          stats.itemCount += safeNumber(item.unit ?? item.quantity, 1);
        }
      });
    });

    // Calculate derived metrics
    stats.visitCount = visits.size;
    stats.refundCount = refunds.size;
    stats.avgTransaction = stats.visitCount > 0 ? stats.totalSpent / stats.visitCount : 0;
    stats.estimatedRewards = annualRewards(data).reduce((sum, row) => sum + row.reward, 0);

    this.state.set('processedStats', stats);
    log.debug('Data processing complete', stats);
  }

  /**
   * Build filter UI from data
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  buildFilterUI(data) {
    // Extract unique years
    const years = new Set();
    const locations = new Map(); // state -> Set of locations

    data.forEach(record => {
      years.add(record.transactionDate.slice(0, 4));
      
      // Extract location info
      const state = locationGroup(record);
      
      if (!locations.has(state)) {
        locations.set(state, new Set());
      }
      locations.get(state).add(record.warehouseName);
    });

    // Render year checkboxes
    const yearContainer = document.getElementById('yearFilter');
    if (yearContainer) {
      yearContainer.innerHTML = '';
      Array.from(years).sort().reverse().forEach(year => {
        addCheckbox(yearContainer, year, year);
      });
    }

    // Render location checkboxes (grouped by state)
    const locContainer = document.getElementById('locationFilter');
    if (locContainer) {
      locContainer.innerHTML = '';
      
      const sortedStates = Array.from(locations.keys()).sort();
      sortedStates.forEach(state => {
        const locs = Array.from(locations.get(state)).sort();
        
        // State header
        const stateDiv = document.createElement('div');
        stateDiv.style.marginBottom = '5px';
        
        const header = document.createElement('div');
        header.style.fontWeight = 'bold';
        header.style.fontSize = '0.85rem';
        header.style.padding = '2px 5px';
        header.style.background = 'rgba(128,128,128,0.1)';
        header.textContent = `${state} (${locs.length})`;
        stateDiv.appendChild(header);

        // Location checkboxes
        const content = document.createElement('div');
        content.style.paddingLeft = '10px';
        
        locs.forEach(loc => {
          addCheckbox(content, `${state}|${loc}`, loc);
        });
        
        stateDiv.appendChild(content);
        locContainer.appendChild(stateDiv);
      });
    }

    this.state.set('availableYears', Array.from(years).sort());
    this.state.set('availableLocations', locations);
    
    log.debug('Filter UI built', { yearCount: years.size, stateCount: locations.size });
  }

  /**
   * Apply filters and update display
   * @private
   */
  applyFilters() {
    log.info('Applying filters');

    const rawData = this.state.get('attributedData', []);
    
    // Get selected years
    const selectedYears = new Set(
      Array.from(document.querySelectorAll('#yearFilter input:checked'))
        .map(cb => cb.value)
    );
    
    // Get selected locations
    const selectedLocs = new Set(
      Array.from(document.querySelectorAll('#locationFilter input:checked'))
        .map(cb => cb.value)
    );

    // Filter data
    const filtered = rawData.filter(record => {
      // Year filter
      const year = record.transactionDate.slice(0, 4);
      const locKey = `${locationGroup(record)}|${record.warehouseName}`;
      return selectedYears.has(year) && selectedLocs.has(locKey);
    });

    this.state.set('filteredData', filtered);
    this.processData(filtered);

    log.info(`Filters applied: ${filtered.length} records`);
  }

  /**
   * Initialize theme
   * @private
   */
  initializeTheme() {
    const savedTheme = localStorage.getItem('theme') || 'dark';
    this.setTheme(savedTheme);
  }

  /**
   * Toggle theme between dark and light
   * @private
   */
  toggleTheme() {
    const currentTheme = this.state.get('theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    this.setTheme(newTheme);
  }

  /**
   * Set application theme
   * @private
   * @param {string} theme - Theme name ('dark' or 'light')
   */
  setTheme(theme) {
    document.body.setAttribute('data-theme', theme);
    this.chartService.setTheme(theme);
    this.state.set('theme', theme);
    localStorage.setItem('theme', theme);

    const themeToggle = document.getElementById('themeToggle');
    if (themeToggle) {
      themeToggle.textContent = theme === 'dark' ? '☀ Light Mode' : '🌙 Dark Mode';
    }

    log.debug(`Theme set to: ${theme}`);
  }

  /**
   * Show loading indicator
   * @private
   * @param {boolean} show - Whether to show or hide
   */
  showLoading(show) {
    const overlay = document.getElementById('loadingOverlay');
    const indicator = document.getElementById('loadingIndicator');
    
    if (overlay && indicator) {
      if (show) {
        overlay.classList.add('active');
        indicator.classList.add('active');
      } else {
        overlay.classList.remove('active');
        indicator.classList.remove('active');
      }
    }
    
    log.debug(`Loading: ${show}`);
  }

  /**
   * Show success message
   * @private
   * @param {string} message - Success message
   */
  showSuccess(message) {
    log.info(message);
    const status = document.getElementById('status');
    if (status) {
      status.textContent = message;
      status.style.color = 'var(--success-color)';
    }
  }

  /**
   * Show error message
   * @private
   * @param {string} message - Error message
   */
  showError(message) {
    log.error(message);
    const status = document.getElementById('status');
    if (status) {
      status.textContent = message;
      status.style.color = 'var(--danger-color)';
    }
    // Also show alert for critical errors
    alert(message);
  }

  /**
   * Get application statistics
   * @returns {Object} Application stats
   */
  getStats() {
    return {
      loadedComponents: Array.from(this.components.keys()),
      activeTab: this.activeTab,
      dataLoaded: this.state.get('isDataLoaded'),
      recordCount: this.state.get('rawData', []).length
    };
  }
}

// Module scripts run after the document has been parsed.
const app = new CostcoDashboardApp();
await app.init();
window.costcoApp = app;

export { CostcoDashboardApp };
