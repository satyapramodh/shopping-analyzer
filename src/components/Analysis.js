/**
 * Analysis Tab Component
 * Deep analysis and insights - day/hour patterns, warehouse stats, recurring items
 * @module components/Analysis
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney } from '../utils/formatters.js';
import { DAYS_OF_WEEK } from '../utils/constants.js';

const log = logger.createChild('AnalysisComponent');

/**
 * Analysis component - provides deep insights into shopping patterns
 * 
 * @class AnalysisComponent
 * @extends BaseComponent
 */
export class AnalysisComponent extends BaseComponent {
  constructor() {
    super('Analysis', 'analysis');
  }

  /**
   * Initialize the component
   * @returns {Promise<void>}
   */
  async init() {
    if (this.isInitialized) {
      return;
    }

    log.info('Initializing Analysis component');

    // Subscribe to filtered data changes
    this.subscribeToState('filteredData', (data) => {
      this.render(data);
    });

    this.isInitialized = true;
    log.info('Analysis component initialized');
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

    log.info('Rendering Analysis with ' + data.length + ' records');
    
    // Build aggregations
    const { dowCounts, hourCounts, warehouseStats, itemStats } = this.aggregateData(data);
    
    // Render charts
    this.renderDayOfWeekChart(dowCounts);
    this.renderHourChart(hourCounts);
    this.renderWarehouseChart(warehouseStats);
    
    // Render tables
    this.renderTaxTable(warehouseStats);
    this.renderRecurringTable(itemStats, data);
  }

  /**
   * Aggregate data for analysis
   * @private
   * @param {Array<Object>} data - Transaction data
   * @returns {Object} Aggregated statistics
   */
  aggregateData(data) {
    const dowCounts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    const hourCounts = {};
    const warehouseStats = {};
    const itemStats = new Map();

    data.forEach(record => {
      const date = new Date(record.transactionDate);
      
      if (!isNaN(date)) {
        // Day of week
        dowCounts[date.getDay()]++;
        
        // Hour (if time available)
        if (record.transactionDateTime) {
          const hour = new Date(record.transactionDateTime).getHours();
          hourCounts[hour] = (hourCounts[hour] || 0) + 1;
        }
      }

      // Warehouse stats
      const warehouse = record.warehouseName || record.location || 'Unknown';
      if (!warehouseStats[warehouse]) {
        warehouseStats[warehouse] = { spend: 0, tax: 0, visits: 0 };
      }
      warehouseStats[warehouse].spend += record.total || 0;
      warehouseStats[warehouse].tax += record.taxes || 0;
      warehouseStats[warehouse].visits++;

      // Item stats for recurring analysis
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const id = String(item.itemNumber || item.itemId || 'unknown');
          const name = item.itemDescription01 || item.itemName || `Item #${id}`;
          const unit = item.unit || item.quantity || 1;
          
          if (!itemStats.has(id)) {
            itemStats.set(id, {
              id,
              name,
              purchases: [],
              totalCount: 0
            });
          }
          
          const stats = itemStats.get(id);
          stats.totalCount += unit;
          stats.purchases.push({
            date,
            unit
          });
        });
      }
    });

    return { dowCounts, hourCounts, warehouseStats, itemStats };
  }

  /**
   * Render day of week chart
   * @private
   * @param {Object} dowCounts - Day of week counts
   */
  renderDayOfWeekChart(dowCounts) {
    const days = DAYS_OF_WEEK || ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const values = days.map((_, i) => dowCounts[i] || 0);

    this.chartService.createChart('dowChart', 'bar', {
      labels: days,
      datasets: [{
        label: 'Visits',
        data: values,
        backgroundColor: '#10b981'
      }]
    });
  }

  /**
   * Render hour chart
   * @private
   * @param {Object} hourCounts - Hour counts
   */
  renderHourChart(hourCounts) {
    const labels = Array.from({ length: 24 }, (_, i) => `${i}:00`);
    const values = labels.map((_, i) => hourCounts[i] || 0);

    this.chartService.createChart('hourChart', 'bar', {
      labels,
      datasets: [{
        label: 'Visits',
        data: values,
        backgroundColor: '#f59e0b'
      }]
    });
  }

  /**
   * Render warehouse spending chart
   * @private
   * @param {Object} warehouseStats - Warehouse statistics
   */
  renderWarehouseChart(warehouseStats) {
    const sorted = Object.entries(warehouseStats)
      .sort((a, b) => b[1].spend - a[1].spend)
      .slice(0, 10);

    this.chartService.createChart('warehouseChart', 'bar', {
      labels: sorted.map(([name]) => name),
      datasets: [{
        label: 'Total Spend',
        data: sorted.map(([, s]) => s.spend),
        backgroundColor: '#8b5cf6'
      }]
    }, {
      indexAxis: 'y',
      scales: {
        x: {
          ticks: {
            callback: (value) => formatMoney(value)
          }
        }
      }
    });
  }

  /**
   * Render tax analysis table
   * @private
   * @param {Object} warehouseStats - Warehouse statistics
   */
  renderTaxTable(warehouseStats) {
    const sorted = Object.entries(warehouseStats)
      .sort((a, b) => b[1].tax - a[1].tax);

    const tbody = document.querySelector('#taxTable tbody');
    if (!tbody) return;

    tbody.innerHTML = sorted.map(([name, s]) => {
      const rate = s.spend > 0 ? (s.tax / (s.spend - s.tax)) * 100 : 0;
      return `
        <tr>
          <td>${this.escapeHtml(name)}</td>
          <td class="money">${formatMoney(s.tax)}</td>
          <td class="money">${rate.toFixed(2)}%</td>
        </tr>
      `;
    }).join('');
  }

  /**
   * Render recurring items table
   * @private
   * @param {Map<string, Object>} itemStats - Item statistics
   * @param {Array<Object>} data - Original data for date context
   */
  renderRecurringTable(itemStats) {
    // Filter to items purchased more than once
    const recurring = Array.from(itemStats.values())
      .filter(item => item.purchases.length > 1)
      .map(item => {
        // Sort purchases by date
        const sorted = item.purchases.sort((a, b) => a.date - b.date);
        const first = sorted[0].date;
        const last = sorted[sorted.length - 1].date;
        const daysSpan = (last - first) / (1000 * 60 * 60 * 24);
        
        // Calculate average days between purchases
        let consumedUnits = 0;
        for (let i = 0; i < sorted.length - 1; i++) {
          consumedUnits += sorted[i].unit || 1;
        }
        const avgDays = consumedUnits > 0 ? daysSpan / consumedUnits : daysSpan;
        
        // Estimate next buy date
        const lastUnits = sorted[sorted.length - 1].unit || 1;
        const nextDate = new Date(last);
        nextDate.setDate(nextDate.getDate() + (avgDays * lastUnits));

        return {
          name: item.name,
          count: item.purchases.length,
          avgDays,
          lastDate: last,
          nextDate
        };
      })
      .sort((a, b) => a.avgDays - b.avgDays)
      .slice(0, 50);

    const tbody = document.querySelector('#recurringTable tbody');
    if (!tbody) return;

    const now = new Date();
    tbody.innerHTML = recurring.map(r => {
      const isOverdue = r.nextDate < now;
      return `
        <tr>
          <td>${this.escapeHtml(r.name)}</td>
          <td>${r.count}</td>
          <td class="money">${Math.round(r.avgDays)}</td>
          <td>${r.lastDate.toLocaleDateString()}</td>
          <td style="color: ${isOverdue ? 'var(--danger-color)' : 'inherit'}">${r.nextDate.toLocaleDateString()}</td>
        </tr>
      `;
    }).join('');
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
