/**
 * Forecast Tab Component
 * Purchase frequency analysis and spending predictions
 * @module components/Forecast
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney, formatDate } from '../utils/formatters.js';

const log = logger.createChild('ForecastComponent');

// Frequency thresholds (in days)
const FREQ_WEEKLY = 10;     // ≤10 days
const FREQ_MONTHLY = 45;    // ≤45 days
const FREQ_QUARTERLY = 120; // ≤120 days
// Anything above is yearly/occasional

/**
 * Forecast component - predicts future purchases based on history
 * 
 * @class ForecastComponent
 * @extends BaseComponent
 */
export class ForecastComponent extends BaseComponent {
  constructor() {
    super('Forecast', 'forecast');
  }

  /**
   * Initialize the component
   * @returns {Promise<void>}
   */
  async init() {
    if (this.isInitialized) {
      return;
    }

    log.info('Initializing Forecast component');

    // Subscribe to filtered data changes
    this.subscribeToState('filteredData', (data) => {
      this.render(data);
    });

    this.isInitialized = true;
    log.info('Forecast component initialized');
  }

  /**
   * Render the component
   * @param {Array<Object>} data - Filtered transaction data
   */
  render(data) {
    if (!data || !Array.isArray(data)) {
      log.warn('Invalid data provided to render');
      return;
    }

    log.info('Rendering Forecast with ' + data.length + ' records');
    
    // Analyze purchase frequencies
    const itemStats = this.analyzePurchaseFrequency(data);
    
    // Categorize by frequency
    const { weekly, monthly, quarterly, yearly } = this.categorizeByFrequency(itemStats);
    
    // Update KPI cards
    this.updateKPIs(weekly, monthly, quarterly, yearly);
    
    // Render forecast tables
    this.renderForecastTable('fc-weeklyTable', 'fc-weeklyTotal', weekly, 7);
    this.renderForecastTable('fc-monthlyTable', 'fc-monthlyTotal', monthly, 30);
    this.renderForecastTable('fc-quarterlyTable', 'fc-quarterlyTotal', quarterly, 90);
    this.renderForecastTable('fc-yearlyTable', 'fc-yearlyTotal', yearly, 365);
  }

  /**
   * Analyze purchase frequency for each item
   * @private
   * @param {Array<Object>} data - Transaction data
   * @returns {Map<string, Object>} Item stats
   */
  analyzePurchaseFrequency(data) {
    const itemStats = new Map();

    // Sort chronologically
    const sorted = [...data].sort((a, b) => 
      new Date(a.transactionDate) - new Date(b.transactionDate)
    );

    sorted.forEach(record => {
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const id = String(item.itemNumber || item.itemId || 'unknown');
          const name = item.itemDescription01 || item.itemName || `Item #${id}`;
          const amount = Math.abs(item.amount || item.lineItemPrice || 0);
          const date = new Date(record.transactionDate);

          // Skip zero/negative amounts
          if (amount <= 0) return;

          if (!itemStats.has(id)) {
            itemStats.set(id, {
              id,
              name,
              purchases: [],
              totalSpent: 0
            });
          }

          const stats = itemStats.get(id);
          stats.purchases.push({ date, amount });
          stats.totalSpent += amount;
        });
      }
    });

    // Calculate frequency for items with multiple purchases
    itemStats.forEach((stats, id) => {
      const purchases = stats.purchases;
      
      if (purchases.length < 2) {
        stats.avgDaysBetween = null;
        stats.avgCost = purchases.length > 0 ? purchases[0].amount : 0;
        stats.lastPurchase = purchases.length > 0 ? purchases[0].date : null;
        return;
      }

      // Sort and calculate gaps
      purchases.sort((a, b) => a.date - b.date);
      
      const gaps = [];
      for (let i = 1; i < purchases.length; i++) {
        const daysDiff = Math.round(
          (purchases[i].date - purchases[i-1].date) / (1000 * 60 * 60 * 24)
        );
        if (daysDiff > 0) gaps.push(daysDiff);
      }

      stats.avgDaysBetween = gaps.length > 0 
        ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
        : null;
      stats.avgCost = stats.totalSpent / purchases.length;
      stats.lastPurchase = purchases[purchases.length - 1].date;
      stats.purchaseCount = purchases.length;
    });

    return itemStats;
  }

  /**
   * Categorize items by purchase frequency
   * @private
   * @param {Map<string, Object>} itemStats - Item statistics
   * @returns {Object} Categorized items
   */
  categorizeByFrequency(itemStats) {
    const weekly = [];
    const monthly = [];
    const quarterly = [];
    const yearly = [];

    const now = new Date();

    itemStats.forEach(stats => {
      if (!stats.avgDaysBetween || stats.purchaseCount < 2) {
        // Skip items without enough history
        return;
      }

      // Calculate estimated next purchase date
      const daysSinceLast = Math.round(
        (now - stats.lastPurchase) / (1000 * 60 * 60 * 24)
      );
      const daysUntilNext = Math.max(0, stats.avgDaysBetween - daysSinceLast);
      stats.estimatedNext = new Date(now.getTime() + daysUntilNext * 24 * 60 * 60 * 1000);
      stats.daysUntilNext = daysUntilNext;

      // Categorize by frequency
      if (stats.avgDaysBetween <= FREQ_WEEKLY) {
        weekly.push(stats);
      } else if (stats.avgDaysBetween <= FREQ_MONTHLY) {
        monthly.push(stats);
      } else if (stats.avgDaysBetween <= FREQ_QUARTERLY) {
        quarterly.push(stats);
      } else {
        yearly.push(stats);
      }
    });

    // Sort each by days until next purchase
    [weekly, monthly, quarterly, yearly].forEach(arr => {
      arr.sort((a, b) => a.daysUntilNext - b.daysUntilNext);
    });

    return { weekly, monthly, quarterly, yearly };
  }

  /**
   * Update KPI cards
   * @private
   */
  updateKPIs(weekly, monthly, quarterly, yearly) {
    this.setText('fc-weeklyCount', weekly.length);
    this.setText('fc-monthlyCount', monthly.length);
    this.setText('fc-quarterlyCount', quarterly.length);
    this.setText('fc-yearlyCount', yearly.length);
  }

  /**
   * Helper to set text content safely
   * @private
   */
  setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  /**
   * Render a forecast table
   * @private
   * @param {string} tableId - Table element ID
   * @param {string} totalId - Total element ID
   * @param {Array<Object>} items - Items to display
   * @param {number} windowDays - Forecast window in days
   */
  renderForecastTable(tableId, totalId, items, windowDays) {
    const table = document.getElementById(tableId);
    const totalEl = document.getElementById(totalId);
    
    if (!table) return;
    
    const tbody = table.querySelector('tbody');
    if (!tbody) return;

    // Filter items due within window
    const dueItems = items.filter(item => item.daysUntilNext <= windowDays);
    
    // Calculate total forecast spend
    const totalForecast = dueItems.reduce((sum, item) => sum + item.avgCost, 0);
    
    if (totalEl) {
      totalEl.textContent = formatMoney(totalForecast);
    }

    tbody.innerHTML = dueItems.slice(0, 30).map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td>~${item.avgDaysBetween}d</td>
        <td>${this.formatDateShort(item.lastPurchase)}</td>
        <td class="${item.daysUntilNext <= 0 ? 'overdue' : ''}">${this.formatEstNext(item.daysUntilNext)}</td>
        <td class="money">${formatMoney(item.avgCost)}</td>
      </tr>
    `).join('');
  }

  /**
   * Format estimated next purchase
   * @private
   */
  formatEstNext(daysUntil) {
    if (daysUntil <= 0) return 'Due now';
    if (daysUntil === 1) return 'Tomorrow';
    if (daysUntil <= 7) return `${daysUntil} days`;
    if (daysUntil <= 30) return `${Math.round(daysUntil / 7)} weeks`;
    return `${Math.round(daysUntil / 30)} months`;
  }

  /**
   * Format date as short string
   * @private
   */
  formatDateShort(date) {
    if (!date) return '-';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  /**
   * Escape HTML to prevent XSS
   * @private
   */
  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}
