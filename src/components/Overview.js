/**
 * Overview Tab Component
 * Displays key metrics and spending trends
 * @module components/Overview
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney } from '../utils/formatters.js';
import { annualRewards, buildItemSummaries } from '../utils/dataTransforms.js';

const log = logger.createChild('OverviewComponent');

/**
 * Department name mappings from Costco categories
 * @constant {Object}
 */
const DEPARTMENT_NAMES = {
  '0': 'Returns & Coupons',
  '11': 'Snacks & Candy',
  '12': 'Specialty Snacks',
  '13': 'Grocery & Pantry',
  '14': 'Household Supplies',
  '16': 'Alcohol',
  '17': 'Dairy & Eggs',
  '18': 'Frozen Foods',
  '19': 'Deli & Specialty',
  '20': 'Personal Care',
  '21': 'Home Decor',
  '23': 'Hardware',
  '24': 'Electronics',
  '25': 'Automotive',
  '27': 'Floral & Garden',
  '31': "Women's Apparel",
  '32': 'Kitchenware',
  '33': 'Small Appliances',
  '34': 'Bedding & Home',
  '36': 'Books & Media',
  '38': 'Office Supplies',
  '39': "Men's Apparel",
  '53': 'Fuel',
  '62': 'Bakery',
  '65': 'Produce',
  '75': 'Gift Cards',
  '93': 'Pharmacy & Health',
  '95': 'Membership'
};

/**
 * Get department display name
 * @param {string} deptId - Department ID
 * @returns {string} Department name
 */
function getDeptName(deptId) {
  return DEPARTMENT_NAMES[deptId] || `Dept ${deptId}`;
}

/**
 * Overview dashboard tab component
 * Shows KPI cards, monthly trends, and department breakdown
 * 
 * @class OverviewComponent
 * @extends BaseComponent
 */
export class OverviewComponent extends BaseComponent {
  constructor() {
    super('Overview', 'overview');
    this.selectedDept = null;
    this.sankeyYear = 'all';
    this.currentData = [];
  }

  /**
   * Initialize the overview component
   * @returns {Promise<void>}
   */
  async init() {
    if (this.isInitialized) {
      return;
    }

    log.info('Initializing Overview component');

    // Setup Sankey chart controls
    this.setupSankeyControls();

    // Subscribe to filtered data changes
    this.subscribeToState('filteredData', (data) => {
      this.render(data);
    });

    // Subscribe to processed stats
    this.subscribeToState('processedStats', (stats) => {
      this.renderStats(stats);
    });

    this.isInitialized = true;
    log.info('Overview component initialized');
  }

  /**
   * Setup Sankey chart event listeners
   * @private
   */
  setupSankeyControls() {
    const controls = new AbortController();
    this.unsubscribers.push(() => controls.abort());
    const options = { signal: controls.signal };
    document.getElementById('sankeyYearFilter')?.addEventListener('change', (e) => {
      this.sankeyYear = e.target.value;
      this.resetSankey();
    }, options);
    document.getElementById('sankeyResetBtn')?.addEventListener('click', () => this.resetSankey(), options);
    document.getElementById('sankeyBreadcrumb')?.addEventListener('click', (e) => {
      if (e.target.id !== 'sankeyBackLink') return;
      e.preventDefault();
      this.resetSankey();
    }, options);
  }

  resetSankey() {
    this.selectedDept = null;
    this.renderSankeyChart();
  }

  destroy() {
    super.destroy();
    for (const id of ['sankeyChart', 'monthlyChart', 'deptPieChart']) {
      this.chartService.destroyChart(id);
    }
    this.currentData = [];
    this.selectedDept = null;
    this.sankeyYear = 'all';
  }

  /**
   * Render KPI cards with stats
   * @private
   * @param {Object} stats - Processed statistics
   */
  renderStats(stats) {
    if (!stats) return;

    // Update KPI cards
    this.updateElement('ov-totalSpent', formatMoney(stats.totalSpent || 0));
    this.updateElement('ov-itemCount', `${stats.itemCount || 0} Items`);
    this.updateElement('ov-visits', stats.visitCount || 0);
    this.updateElement('ov-avgVisit', `Avg ${formatMoney(stats.avgTransaction || 0)} / trip`);
    this.updateElement('ov-gasSpent', formatMoney(stats.gasSpent || 0));
    this.updateElement('ov-gasGallons', `${(stats.gasGallons || 0).toFixed(1)} Gallons`);
    this.updateElement('ov-rewards', formatMoney(stats.estimatedRewards || 0));
    this.updateElement('ov-refunds', formatMoney(stats.totalRefunded || 0));
    this.updateElement('ov-refundCount', `${stats.refundCount || 0} Returns`);
    this.updateElement('ov-onlineSpent', formatMoney(stats.onlineSpent || 0));
    this.updateElement('ov-onlineCount', `${stats.onlineOrderCount || 0} Orders`);

    log.debug('KPI cards updated', { totalSpent: stats.totalSpent });
  }

  /**
   * Render the overview tab
   * @param {Array<Object>} data - Filtered transaction data
   */
  render(data) {
    if (!data || !Array.isArray(data)) {
      log.warn('Invalid data provided to render');
      return;
    }

    log.info(`Rendering overview with ${data.length} records`);
    
    // Store current data for Sankey re-renders
    this.currentData = data;

    // Build item aggregations
    const itemStats = buildItemSummaries(data);

    // Update Sankey year filter options
    this.updateSankeyYearFilter(data);

    // Render charts
    this.renderMonthlyChart(data);
    this.renderDepartmentChart(data);
    this.renderSankeyChart();
    
    // Render tables
    this.renderTopSpendersTable(itemStats);
    this.renderMostFrequentTable(itemStats);
    this.renderRewardsTable(data);
  }

  /**
   * Update Sankey year filter dropdown options
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  updateSankeyYearFilter(data) {
    const years = new Set();
    data.forEach(record => {
      if (record.transactionDate) {
        years.add(record.transactionDate.substring(0, 4));
      }
    });
    
    if (!years.has(this.sankeyYear)) this.sankeyYear = 'all';
    const select = document.getElementById('sankeyYearFilter');
    if (!select) return;
    
    const currentValue = this.sankeyYear;
    select.innerHTML = '<option value="all">All Years</option>';
    
    Array.from(years).sort().reverse().forEach(year => {
      const option = document.createElement('option');
      option.value = year;
      option.textContent = year;
      if (year === currentValue) option.selected = true;
      select.appendChild(option);
    });
  }

  /**
   * Update Sankey breadcrumb navigation
   * @private
   */
  updateSankeyBreadcrumb() {
    const breadcrumb = document.getElementById('sankeyBreadcrumb');
    if (!breadcrumb) return;
    
    if (!this.selectedDept) {
      breadcrumb.innerHTML = '<strong>View:</strong> Total Spend → Departments';
    } else {
      const deptName = this.escapeHtml(getDeptName(this.selectedDept));
      breadcrumb.innerHTML = `<strong>View:</strong> <a href="#" id="sankeyBackLink" style="color: var(--accent-color);">All Departments</a> → ${deptName} → Products`;
    }
  }

  /**
   * Render Sankey flow chart showing spending distribution
   * @private
   */
  renderSankeyChart() {
    const selected = this.selectedDept;
    const spend = new Map();
    for (const record of this.currentData) {
      if (this.sankeyYear !== 'all' && !record.transactionDate?.startsWith(this.sankeyYear)) continue;
      for (const item of record.itemArray || []) {
        if (!(item.amount > 0)) continue;
        const dept = String(item.itemDepartmentNumber || 'Other');
        if (selected && dept !== selected) continue;
        const key = selected ? item.itemDescription01 || `Item #${item.itemNumber || 'Unknown'}` : dept;
        spend.set(key, (spend.get(key) || 0) + item.amount);
      }
    }

    // A global filter can remove the department currently being viewed.
    if (selected && !spend.size) return this.resetSankey();
    this.updateSankeyBreadcrumb();
    if (!spend.size || !document.getElementById('sankeyChart')) {
      this.chartService.destroyChart('sankeyChart');
      return;
    }

    const from = selected ? getDeptName(selected) : 'Total Spend';
    const flows = [...spend].sort((a, b) => b[1] - a[1])
      .slice(0, selected ? 20 : 15)
      .map(([key, flow]) => {
        if (!selected) return { from, to: getDeptName(key), flow, deptId: key };
        return { from, to: key.length > 25 ? key.substring(0, 22) + '...' : key, flow };
      });

    const colors = [
      '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6',
      '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
      '#06b6d4', '#a855f7', '#f43f5e', '#22c55e', '#eab308',
      '#0ea5e9', '#d946ef', '#64748b', '#78716c', '#fb923c'
    ];

    this.chartService.createChart('sankeyChart', 'sankey', {
      datasets: [{
        label: selected ? 'Product Breakdown' : 'Spending Flow',
        data: flows,
        colorFrom: '#60a5fa',
        colorTo: ctx => colors[ctx.dataIndex],
        colorMode: 'gradient',
        size: 'max'
      }]
    }, {
      scales: { x: { display: false }, y: { display: false } },
      plugins: {
        tooltip: {
          callbacks: {
            label: ({ raw }) => `${raw.from} → ${raw.to}: ${formatMoney(raw.flow)}`
          }
        }
      },
      onClick: (event, elements) => {
        const dept = flows[elements[0]?.index]?.deptId;
        if (!dept) return;
        this.selectedDept = dept;
        // Chart.js still dispatches the click to plugins after this callback.
        queueMicrotask(() => this.renderSankeyChart());
      }
    });
  }

  /**
   * Render top spenders table
   * @private
   * @param {Object[]} itemStats - Item summaries
   */
  renderTopSpendersTable(itemStats) {
    const items = itemStats
      .filter(item => item.netSpend > 0)
      .sort((a, b) => b.netSpend - a.netSpend)
      .slice(0, 20);

    const tbody = document.querySelector('#topSpendersTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => {
      const hasDiscount = (item.discountTotal || 0) > 0;
      const finalCell = hasDiscount
        ? `<span style="color:var(--success-color);font-weight:600;">▼ ${formatMoney(item.netSpend)}</span>`
        : formatMoney(item.netSpend);
      return `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td class="money">${formatMoney(item.totalSpent - item.totalRefunded)}</td>
        <td class="money" style="color: var(--success-color);">${hasDiscount ? '-' + formatMoney(item.discountTotal) : '-'}</td>
        <td class="money">${finalCell}</td>
      </tr>
    `;
    }).join('');
  }

  /**
   * Render most frequent table
   * @private
   * @param {Object[]} itemStats - Item summaries
   */
  renderMostFrequentTable(itemStats) {
    const items = itemStats.map(item => ({ name: item.name, count: item.unitCount - item.refundCount }))
      .filter(item => item.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);

    const tbody = document.querySelector('#mostFrequentTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td class="money">${item.count}</td>
      </tr>
    `).join('');
  }

  /**
   * Render yearly rewards table
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  renderRewardsTable(data) {
    const tbody = document.querySelector('#rewardsTable tbody');
    if (!tbody) return;

    tbody.innerHTML = annualRewards(data).map(({ year, spend, reward }) => `
        <tr>
          <td>${this.escapeHtml(year)}</td>
          <td class="money">${formatMoney(spend)}</td>
          <td class="money pos">${formatMoney(reward)}</td>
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

  /**
   * Render monthly spending trend chart
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  renderMonthlyChart(data) {
    // Aggregate by month
    const monthlySpend = {};
    data.forEach(record => {
      if (record.transactionDate) {
        const monthKey = record.transactionDate.substring(0, 7); // YYYY-MM
        monthlySpend[monthKey] = (monthlySpend[monthKey] || 0) + (record.total || 0);
      }
    });

    // Sort months
    const sortedMonths = Object.keys(monthlySpend).sort();
    const values = sortedMonths.map(month => monthlySpend[month]);

    // Create chart
    this.chartService.createChart('monthlyChart', 'line', {
      labels: sortedMonths,
      datasets: [{
        label: 'Monthly Spend',
        data: values,
        borderColor: '#3b82f6',
        backgroundColor: 'rgba(59, 130, 246, 0.1)',
        tension: 0.3,
        fill: true
      }]
    }, {
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (value) => formatMoney(value)
          }
        }
      }
    });
  }

  /**
   * Render department spending chart
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  renderDepartmentChart(data) {
    // Aggregate by department
    const deptSpend = {};
    data.forEach(record => {
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const dept = item.itemDepartmentNumber || 'Other';
          deptSpend[dept] = (deptSpend[dept] || 0) + (item.amount || 0);
        });
      }
    });

    // Get top 10 departments
    const sorted = Object.entries(deptSpend)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    const labels = sorted.map(([dept]) => dept);
    const values = sorted.map(([, amount]) => amount);

    // Create chart
    this.chartService.createChart('deptPieChart', 'doughnut', {
      labels,
      datasets: [{
        data: values
      }]
    }, {
      plugins: {
        legend: {
          position: 'right'
        }
      }
    });
  }

  /**
   * Update element text content
   * @private
   * @param {string} elementId - Element ID
   * @param {string|number} value - Value to set
   */
  updateElement(elementId, value) {
    const element = document.getElementById(elementId);
    if (element) {
      element.textContent = value;
    }
  }
}
