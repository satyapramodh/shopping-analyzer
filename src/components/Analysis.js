/**
 * Analysis Tab Component
 * Deep analysis and insights - day/hour patterns, warehouse stats, recurring items
 * @module components/Analysis
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney } from '../utils/formatters.js';
import { DAYS_OF_WEEK } from '../utils/constants.js';
import { isDiscountLine, parseDate, safeNumber } from '../utils/dataTransforms.js';

const log = logger.createChild('AnalysisComponent');

// Use UTC midnight as a calendar day so weekdays and intervals survive timezone and DST changes.
function receiptDay(record) {
  return parseDate(String(record.transactionDate).slice(0, 10));
}

/** Shared lifecycle and chronological purchase history for the three analytics views. */
export class AnalyticsComponent extends BaseComponent {
  async init() {
    if (this.isInitialized) return;
    this.subscribeToState('filteredData', data => this.render(data));
    this.isInitialized = true;
  }

  render(data) {
    if (!Array.isArray(data)) {
      log.warn(`Invalid data provided to ${this.name}`);
      return;
    }

    const items = new Map();
    for (const record of data) {
      const date = receiptDay(record);
      if (!date || !Array.isArray(record.itemArray)) continue;
      for (const item of record.itemArray) {
        const amount = safeNumber(item.amount ?? item.lineItemPrice);
        const unit = safeNumber(item.unit ?? item.quantity ?? 1);
        const name = item.itemDescription01 || item.itemName;
        const id = item.itemNumber || item.itemId;
        if (amount <= 0 || unit <= 0 || isDiscountLine(name) || (!id && !name)) continue;
        const key = id ? String(id) : `name:${name}`;
        if (!items.has(key)) items.set(key, { name: name || `Item #${id}`, purchases: [] });
        items.get(key).purchases.push({ date, amount, unit });
      }
    }
    const repeats = Array.from(items.values()).filter(item => item.purchases.length > 1);
    for (const item of repeats) item.purchases.sort((a, b) => a.date - b.date);
    this.renderAnalytics(repeats, data);
  }

  renderRows(id, rows) {
    const tbody = document.querySelector(`#${id} tbody`);
    if (tbody) tbody.innerHTML = rows.join('');
  }

  escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}

export class AnalysisComponent extends AnalyticsComponent {
  constructor() {
    super('Analysis', 'analysis');
  }

  renderAnalytics(repeats, data) {
    const { dowCounts, hourCounts, warehouseStats } = this.aggregateData(data);
    
    // Render charts
    this.renderDayOfWeekChart(dowCounts);
    this.renderHourChart(hourCounts);
    this.renderWarehouseChart(warehouseStats);
    
    // Render tables
    this.renderTaxTable(warehouseStats);
    this.renderRecurringTable(repeats);
  }

  /**
   * Aggregate data for analysis
   * @private
   * @param {Array<Object>} data - Transaction data
   * @returns {Object} Aggregated statistics
   */
  aggregateData(data) {
    const dowCounts = Array(7).fill(0);
    const hourCounts = Array(24).fill(0);
    const warehouseStats = Object.create(null);

    const visits = new Set();
    data.forEach(record => {
      const visit = record.originalReceipt || record;
      if (!visits.has(visit)) {
        visits.add(visit);
        const date = receiptDay(visit);
        if (date) dowCounts[date.getUTCDay()]++;
        const time = /[T ]([01]\d|2[0-3]):/.exec(visit.transactionDateTime);
        if (time) hourCounts[Number(time[1])]++;
      }

      // Warehouse stats
      const warehouse = record.warehouseName || record.location || 'Unknown';
      if (!warehouseStats[warehouse]) {
        warehouseStats[warehouse] = { spend: 0, tax: 0 };
      }
      warehouseStats[warehouse].spend += safeNumber(record.total);
      warehouseStats[warehouse].tax += safeNumber(record.taxes);
    });

    return { dowCounts, hourCounts, warehouseStats };
  }

  /**
   * Render day of week chart
   * @private
   * @param {Object} dowCounts - Day of week counts
   */
  renderDayOfWeekChart(dowCounts) {
    this.chartService.createChart('dowChart', 'bar', {
      labels: DAYS_OF_WEEK,
      datasets: [{
        label: 'Visits',
        data: dowCounts,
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

    this.chartService.createChart('hourChart', 'bar', {
      labels,
      datasets: [{
        label: 'Visits',
        data: hourCounts,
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

    this.renderRows('taxTable', sorted.map(([name, s]) => {
      const subtotal = s.spend - s.tax;
      const rate = subtotal > 0 ? (s.tax / subtotal) * 100 : 0;
      return `
        <tr>
          <td>${this.escapeHtml(name)}</td>
          <td class="money">${formatMoney(s.tax)}</td>
          <td class="money">${rate.toFixed(2)}%</td>
        </tr>
      `;
    }));
  }

  /**
   * Render recurring items table
   * @private
   * @param {Array<Object>} repeats - Items with multiple purchases
   */
  renderRecurringTable(repeats) {
    const recurring = repeats
      .map(item => {
        const sorted = item.purchases;
        const first = sorted[0].date;
        const last = sorted[sorted.length - 1].date;
        const daysSpan = (last - first) / (1000 * 60 * 60 * 24);
        
        // Calculate average days between purchases
        let consumedUnits = 0;
        for (let i = 0; i < sorted.length - 1; i++) {
          consumedUnits += sorted[i].unit;
        }
        const avgDays = daysSpan / consumedUnits;
        
        // Estimate next buy date
        const lastUnits = sorted[sorted.length - 1].unit;
        const nextDate = new Date(last);
        nextDate.setUTCDate(nextDate.getUTCDate() + Math.round(avgDays * lastUnits));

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

    const now = new Date();
    this.renderRows('recurringTable', recurring.map(r => {
      const isOverdue = r.nextDate < now;
      return `
        <tr>
          <td>${this.escapeHtml(r.name)}</td>
          <td>${r.count}</td>
          <td class="money">${Math.round(r.avgDays)}</td>
          <td>${r.lastDate.toLocaleDateString(undefined, { timeZone: 'UTC' })}</td>
          <td style="color: ${isOverdue ? 'var(--danger-color)' : 'inherit'}">${r.nextDate.toLocaleDateString(undefined, { timeZone: 'UTC' })}</td>
        </tr>
      `;
    }));
  }
}
