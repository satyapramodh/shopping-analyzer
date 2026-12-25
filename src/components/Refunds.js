/**
 * Refunds Tab Component
 * Refunds and returns analysis
 * @module components/Refunds
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney, formatDate } from '../utils/formatters.js';
import { collectRefundInsights, safeNumber } from '../utils/dataTransforms.js';

const log = logger.createChild('RefundsComponent');

/**
 * Refunds component
 * 
 * @class RefundsComponent
 * @extends BaseComponent
 */
export class RefundsComponent extends BaseComponent {
  constructor() {
    super('Refunds', 'refunds');
    this.summary = null;
  }

  /**
   * Initialize the component
   * @returns {Promise<void>}
   */
  async init() {
    if (this.isInitialized) {
      return;
    }

    log.info('Initializing Refunds component');
    this.cacheDom();

    this.subscribeToState('filteredData', (data) => {
      this.render(data);
    });

    this.isInitialized = true;
    log.info('Refunds component initialized');
  }

  /**
   * Cache DOM references.
   * @private
   */
  cacheDom() {
    const container = this.getContainer();
    this.cards = {
      totalReturned: container.querySelector('#ref-totalReturned'),
      returnCount: container.querySelector('#ref-returnCount'),
      totalAdjustments: container.querySelector('#ref-totalAdjustments'),
      rate: container.querySelector('#ref-rate'),
      netSpend: container.querySelector('#ref-netSpend')
    };
    this.returnsBody = container.querySelector('#returnsTable tbody');
    this.adjustmentsBody = container.querySelector('#adjustmentsTable tbody');
  }

  /**
   * Render component with new data.
   * @param {Array<Object>} data - Filtered transactions.
   */
  render(data) {
    if (!Array.isArray(data) || data.length === 0) {
      this.renderEmptyState();
      return;
    }

    this.summary = collectRefundInsights(data);
    this.renderCards(data);
    this.renderTables();
    this.renderChart();
  }

  /**
   * Render placeholder when no data.
   * @private
   */
  renderEmptyState() {
    this.chartService.destroyChart('refundsDeptChart');
    if (this.returnsBody) {
      this.returnsBody.innerHTML = '<tr><td colspan="5">No returns</td></tr>';
    }
    if (this.adjustmentsBody) {
      this.adjustmentsBody.innerHTML = '<tr><td colspan="5">No adjustments</td></tr>';
    }
    if (this.cards.totalReturned) {
      this.cards.totalReturned.textContent = '$0.00';
      this.cards.returnCount.textContent = '0 Items';
      this.cards.totalAdjustments.textContent = '$0.00';
      this.cards.rate.textContent = '0.0%';
      this.cards.netSpend.textContent = '$0.00';
    }
  }

  /**
   * Update KPI cards.
   * @private
   */
  renderCards(data) {
    if (!this.cards.totalReturned) {
      return;
    }
    const { totalReturned, returnCount, totalAdjustments } = this.summary;
    // Signed receipt totals already include returns and adjustments on exchanges.
    const netSpend = data.reduce((sum, receipt) => sum + safeNumber(receipt.total), 0);
    const totalPurchases = netSpend + totalReturned + totalAdjustments;
    this.cards.totalReturned.textContent = formatMoney(totalReturned);
    this.cards.returnCount.textContent = `${returnCount} Items`;
    this.cards.totalAdjustments.textContent = formatMoney(totalAdjustments);
    const rate = totalPurchases > 0 ? (totalReturned / totalPurchases) * 100 : 0;
    this.cards.rate.textContent = `${rate.toFixed(2)}%`;
    this.cards.netSpend.textContent = formatMoney(netSpend);
  }

  /**
   * Render returns and adjustments tables.
   * @private
   */
  renderTables() {
    if (this.returnsBody) {
      const rows = this.summary.returns.map((entry) => `
        <tr>
          <td>${entry.name}</td>
          <td><time>${entry.returnDate ? formatDate(entry.returnDate.getTime()) : '-'}</time></td>
          <td>${entry.buyDate ? formatDate(entry.buyDate.getTime()) : '-'}</td>
          <td>${entry.daysKept ?? '-'}</td>
          <td class="money">${formatMoney(entry.amount)}</td>
        </tr>
      `).join('');
      this.returnsBody.innerHTML = rows || '<tr><td colspan="5">No returns</td></tr>';
      this.returnsBody.querySelectorAll('time').forEach((time, index) => {
        const timestamp = this.summary.returns[index].returnDateTime;
        if (timestamp) {
          time.dateTime = timestamp;
          time.title = timestamp;
        }
      });
    }
    if (this.adjustmentsBody) {
      const rows = this.summary.adjustments.map((entry) => `
        <tr>
          <td>${entry.name}</td>
          <td>${entry.returnDate ? formatDate(entry.returnDate) : '-'}</td>
          <td class="money">${formatMoney(entry.amount)}</td>
          <td class="money">-</td>
          <td>-</td>
        </tr>
      `).join('');
      this.adjustmentsBody.innerHTML = rows || '<tr><td colspan="5">No adjustments</td></tr>';
    }
  }

  /**
   * Render department chart.
   * @private
   */
  renderChart() {
    const labels = this.summary.byDepartment.map((dept) => dept.name);
    const values = this.summary.byDepartment.map((dept) => dept.amount);
    this.chartService.createChart('refundsDeptChart', 'bar', {
      labels,
      datasets: [{ label: 'Refunded Amount', data: values }]
    });
  }
}
