/**
 * PriceAnalysis Tab Component
 * Price trends, inflation tracking, and value analysis
 * @module components/PriceAnalysis
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney } from '../utils/formatters.js';

const log = logger.createChild('PriceAnalysisComponent');

/**
 * PriceAnalysis component - tracks price changes over time
 * 
 * @class PriceAnalysisComponent
 * @extends BaseComponent
 */
export class PriceAnalysisComponent extends BaseComponent {
  constructor() {
    super('PriceAnalysis', 'price-analysis');
  }

  /**
   * Initialize the component
   * @returns {Promise<void>}
   */
  async init() {
    if (this.isInitialized) {
      return;
    }

    log.info('Initializing PriceAnalysis component');

    // Subscribe to filtered data changes
    this.subscribeToState('filteredData', (data) => {
      this.render(data);
    });

    this.isInitialized = true;
    log.info('PriceAnalysis component initialized');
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

    log.info('Rendering PriceAnalysis with ' + data.length + ' records');
    
    // Build item price history
    const itemPrices = this.buildPriceHistory(data);
    
    // Analyze price changes
    const { increases, decreases, expensive } = this.analyzePrices(itemPrices);
    
    // Render tables
    this.renderPriceIncreaseTable(increases);
    this.renderPriceDecreaseTable(decreases);
    this.renderMostExpensiveTable(expensive);
  }

  /**
   * Build price history for each item
   * @private
   * @param {Array<Object>} data - Transaction data
   * @returns {Map<string, Object>} Map of item ID to price history
   */
  buildPriceHistory(data) {
    const itemPrices = new Map();

    // Sort data chronologically for accurate first/last price
    const sorted = [...data].sort((a, b) => 
      new Date(a.transactionDate) - new Date(b.transactionDate)
    );

    sorted.forEach(record => {
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const id = String(item.itemNumber || item.itemId || 'unknown');
          const name = item.itemDescription01 || item.itemName || `Item #${id}`;
          const unit = item.unit || item.quantity || 1;
          const amount = item.amount || item.lineItemPrice || 0;
          
          // Skip negative amounts (refunds) and zero quantities
          if (amount <= 0 || unit <= 0) return;
          
          const unitPrice = amount / unit;
          const date = new Date(record.transactionDate);

          if (!itemPrices.has(id)) {
            itemPrices.set(id, {
              id,
              name,
              prices: [],
              purchases: 0
            });
          }

          const stats = itemPrices.get(id);
          stats.prices.push({ date, price: unitPrice, unit });
          stats.purchases++;
        });
      }
    });

    return itemPrices;
  }

  /**
   * Analyze price changes
   * @private
   * @param {Map<string, Object>} itemPrices - Item price history
   * @returns {Object} Analysis results
   */
  analyzePrices(itemPrices) {
    const increases = [];
    const decreases = [];
    const expensive = [];

    itemPrices.forEach(item => {
      if (item.prices.length < 2) return;

      // Sort prices by date
      const sorted = item.prices.sort((a, b) => a.date - b.date);
      const firstPrice = sorted[0].price;
      const lastPrice = sorted[sorted.length - 1].price;
      const diff = lastPrice - firstPrice;
      const pctChange = firstPrice > 0 ? (diff / firstPrice) * 100 : 0;

      // Calculate max and average price
      const allPrices = sorted.map(p => p.price);
      const maxPrice = Math.max(...allPrices);
      const avgPrice = allPrices.reduce((a, b) => a + b, 0) / allPrices.length;

      const priceData = {
        name: item.name,
        firstPrice,
        lastPrice,
        diff: Math.abs(diff),
        pctChange: Math.abs(pctChange),
        maxPrice,
        avgPrice,
        purchases: item.purchases
      };

      if (diff > 0.01) {
        increases.push(priceData);
      } else if (diff < -0.01) {
        decreases.push(priceData);
      }

      expensive.push(priceData);
    });

    // Sort by percentage change
    increases.sort((a, b) => b.pctChange - a.pctChange);
    decreases.sort((a, b) => b.pctChange - a.pctChange);
    expensive.sort((a, b) => b.maxPrice - a.maxPrice);

    return {
      increases: increases.slice(0, 50),
      decreases: decreases.slice(0, 50),
      expensive: expensive.slice(0, 50)
    };
  }

  /**
   * Render price increase table
   * @private
   * @param {Array<Object>} items - Items with price increases
   */
  renderPriceIncreaseTable(items) {
    const tbody = document.querySelector('#priceIncreaseTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td>${formatMoney(item.firstPrice)} → ${formatMoney(item.lastPrice)}</td>
        <td class="money neg">+${formatMoney(item.diff)}</td>
        <td class="money neg">+${item.pctChange.toFixed(1)}%</td>
      </tr>
    `).join('');
  }

  /**
   * Render price decrease table
   * @private
   * @param {Array<Object>} items - Items with price decreases
   */
  renderPriceDecreaseTable(items) {
    const tbody = document.querySelector('#priceDecreaseTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td>${formatMoney(item.firstPrice)} → ${formatMoney(item.lastPrice)}</td>
        <td class="money pos">-${formatMoney(item.diff)}</td>
        <td class="money pos">-${item.pctChange.toFixed(1)}%</td>
      </tr>
    `).join('');
  }

  /**
   * Render most expensive items table
   * @private
   * @param {Array<Object>} items - Items sorted by max price
   */
  renderMostExpensiveTable(items) {
    const tbody = document.querySelector('#mostExpensiveTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td class="money">${formatMoney(item.maxPrice)}</td>
        <td class="money">${formatMoney(item.avgPrice)}</td>
        <td>${item.purchases}</td>
      </tr>
    `).join('');
  }

  /**
   * Escape HTML to prevent XSS
   * @private
   * @param {string} str - String to escape
   * @returns {string} Escaped string
   */
  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}
