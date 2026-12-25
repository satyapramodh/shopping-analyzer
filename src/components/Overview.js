/**
 * Overview Tab Component
 * Displays key metrics and spending trends
 * @module components/Overview
 */

import { BaseComponent } from './BaseComponent.js';
import { logger } from '../utils/logger.js';
import { formatMoney } from '../utils/formatters.js';
import { getCalculationService } from '../services/CalculationService.js';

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
    this.calc = getCalculationService();
    
    // Sankey chart state
    this.sankeyDrillLevel = 0; // 0 = departments, 1 = products in dept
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
    const yearFilter = document.getElementById('sankeyYearFilter');
    const resetBtn = document.getElementById('sankeyResetBtn');
    
    if (yearFilter) {
      yearFilter.addEventListener('change', (e) => {
        this.sankeyYear = e.target.value;
        this.sankeyDrillLevel = 0;
        this.selectedDept = null;
        this.renderSankeyChart(this.currentData);
        this.updateSankeyBreadcrumb();
      });
    }
    
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this.sankeyDrillLevel = 0;
        this.selectedDept = null;
        this.renderSankeyChart(this.currentData);
        this.updateSankeyBreadcrumb();
      });
    }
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
    const itemStats = this.aggregateItems(data);

    // Update Sankey year filter options
    this.updateSankeyYearFilter(data);

    // Render charts
    this.renderMonthlyChart(data);
    this.renderDepartmentChart(data);
    this.renderSankeyChart(data);
    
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
    
    if (this.sankeyDrillLevel === 0) {
      breadcrumb.innerHTML = '<strong>View:</strong> Total Spend → Departments';
    } else if (this.sankeyDrillLevel === 1 && this.selectedDept) {
      const deptName = getDeptName(this.selectedDept);
      breadcrumb.innerHTML = `<strong>View:</strong> <a href="#" id="sankeyBackLink" style="color: var(--accent-color);">All Departments</a> → ${deptName} → Products`;
      
      // Add back link handler
      const backLink = document.getElementById('sankeyBackLink');
      if (backLink) {
        backLink.addEventListener('click', (e) => {
          e.preventDefault();
          this.sankeyDrillLevel = 0;
          this.selectedDept = null;
          this.renderSankeyChart(this.currentData);
          this.updateSankeyBreadcrumb();
        });
      }
    }
  }

  /**
   * Render Sankey flow chart showing spending distribution
   * @private
   * @param {Array<Object>} data - Transaction data
   */
  renderSankeyChart(data) {
    if (!data || data.length === 0) {
      log.debug('No data for Sankey chart');
      return;
    }

    // Filter by selected year if not 'all'
    let filteredData = data;
    if (this.sankeyYear !== 'all') {
      filteredData = data.filter(record => {
        return record.transactionDate && record.transactionDate.startsWith(this.sankeyYear);
      });
    }

    // Check if we're at department level or drilled into a specific department
    if (this.sankeyDrillLevel === 0) {
      this.renderSankeyDepartments(filteredData);
    } else if (this.sankeyDrillLevel === 1 && this.selectedDept) {
      this.renderSankeyProducts(filteredData, this.selectedDept);
    }
    
    this.updateSankeyBreadcrumb();
  }

  /**
   * Render Sankey chart showing Total → Departments flow
   * @private
   * @param {Array<Object>} data - Filtered transaction data
   */
  renderSankeyDepartments(data) {
    // Aggregate spending by department
    const deptSpend = new Map();
    let totalSpend = 0;

    data.forEach(record => {
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const amount = item.amount || 0;
          if (amount <= 0) return; // Skip refunds/discounts
          
          const dept = String(item.itemDepartmentNumber || 'Other');
          deptSpend.set(dept, (deptSpend.get(dept) || 0) + amount);
          totalSpend += amount;
        });
      }
    });

    if (totalSpend === 0) {
      log.debug('No positive spending for Sankey');
      return;
    }

    // Build Sankey data - flows from Total to each department
    const sankeyData = [];
    const sortedDepts = Array.from(deptSpend.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15); // Top 15 departments

    sortedDepts.forEach(([dept, amount]) => {
      const deptName = getDeptName(dept);
      sankeyData.push({
        from: 'Total Spend',
        to: deptName,
        flow: amount,
        deptId: dept
      });
    });

    // Create color mapping
    const colors = [
      '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6',
      '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
      '#06b6d4', '#a855f7', '#f43f5e', '#22c55e', '#eab308'
    ];

    const colorMap = { 'Total Spend': '#60a5fa' };
    sortedDepts.forEach(([dept], idx) => {
      const deptName = getDeptName(dept);
      colorMap[deptName] = colors[idx % colors.length];
    });

    // Create chart using Chart.js Sankey type
    this.chartService.destroyChart('sankeyChart');
    
    const canvas = document.getElementById('sankeyChart');
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    const isDark = document.body.getAttribute('data-theme') === 'dark';

    const chart = new Chart(ctx, {
      type: 'sankey',
      data: {
        datasets: [{
          label: 'Spending Flow',
          data: sankeyData,
          colorFrom: (c) => colorMap[c.dataset.data[c.dataIndex].from] || '#888',
          colorTo: (c) => colorMap[c.dataset.data[c.dataIndex].to] || '#888',
          colorMode: 'gradient',
          size: 'max'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const item = ctx.dataset.data[ctx.dataIndex];
                return `${item.from} → ${item.to}: ${formatMoney(item.flow)}`;
              }
            }
          }
        },
        onClick: (event, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            const item = sankeyData[idx];
            if (item && item.deptId) {
              this.selectedDept = item.deptId;
              this.sankeyDrillLevel = 1;
              this.renderSankeyChart(this.currentData);
            }
          }
        }
      }
    });

    // Register the chart
    this.chartService.charts.set('sankeyChart', chart);
    log.debug('Sankey department chart rendered', { deptCount: sortedDepts.length });
  }

  /**
   * Render Sankey chart showing Department → Products flow
   * @private
   * @param {Array<Object>} data - Filtered transaction data
   * @param {string} deptId - Department ID to drill into
   */
  renderSankeyProducts(data, deptId) {
    // Aggregate products within this department
    const productSpend = new Map();
    let deptTotal = 0;
    const deptName = getDeptName(deptId);

    data.forEach(record => {
      if (record.itemArray) {
        record.itemArray.forEach(item => {
          const itemDept = String(item.itemDepartmentNumber || 'Other');
          if (itemDept !== deptId) return;
          
          const amount = item.amount || 0;
          if (amount <= 0) return;
          
          const productName = item.itemDescription01 || `Item #${item.itemNumber || 'Unknown'}`;
          productSpend.set(productName, (productSpend.get(productName) || 0) + amount);
          deptTotal += amount;
        });
      }
    });

    if (deptTotal === 0) {
      log.debug('No products in selected department');
      return;
    }

    // Build Sankey data
    const sankeyData = [];
    const sortedProducts = Array.from(productSpend.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20); // Top 20 products

    sortedProducts.forEach(([product, amount]) => {
      sankeyData.push({
        from: deptName,
        to: product.length > 25 ? product.substring(0, 22) + '...' : product,
        flow: amount
      });
    });

    // Create color mapping
    const colors = [
      '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6',
      '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
      '#06b6d4', '#a855f7', '#f43f5e', '#22c55e', '#eab308',
      '#0ea5e9', '#d946ef', '#64748b', '#78716c', '#fb923c'
    ];

    const colorMap = {};
    colorMap[deptName] = '#60a5fa';
    sortedProducts.forEach(([product], idx) => {
      const displayName = product.length > 25 ? product.substring(0, 22) + '...' : product;
      colorMap[displayName] = colors[idx % colors.length];
    });

    // Create chart
    this.chartService.destroyChart('sankeyChart');
    
    const canvas = document.getElementById('sankeyChart');
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');

    const chart = new Chart(ctx, {
      type: 'sankey',
      data: {
        datasets: [{
          label: 'Product Breakdown',
          data: sankeyData,
          colorFrom: (c) => colorMap[c.dataset.data[c.dataIndex].from] || '#888',
          colorTo: (c) => colorMap[c.dataset.data[c.dataIndex].to] || '#888',
          colorMode: 'gradient',
          size: 'max'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const item = ctx.dataset.data[ctx.dataIndex];
                return `${item.from} → ${item.to}: ${formatMoney(item.flow)}`;
              }
            }
          }
        }
      }
    });

    // Register the chart
    this.chartService.charts.set('sankeyChart', chart);
    log.debug('Sankey product chart rendered', { productCount: sortedProducts.length, dept: deptName });
  }

  /**
   * Aggregate item-level statistics from transaction data
   * @private
   * @param {Array<Object>} data - Transaction data
   * @returns {Map<string, Object>} Map of itemId to item stats
   */
  aggregateItems(data) {
    const itemMap = new Map();

    data.forEach(record => {
      if (record.itemArray) {
        const txDiscounts = new Map();

        record.itemArray.forEach(item => {
          const description = item.itemDescription01 || '';
          if (!description.trim().startsWith('/')) {
            return;
          }
          const targetIdMatch = description.replace('/', '').trim().match(/(\d+)/);
          if (!targetIdMatch) {
            return;
          }
          const targetId = targetIdMatch[1];
          const discountAmount = Math.abs(item.amount || 0);
          txDiscounts.set(targetId, (txDiscounts.get(targetId) || 0) + discountAmount);
        });

        record.itemArray.forEach(item => {
          const description = item.itemDescription01 || '';
          if (description.trim().startsWith('/')) {
            return;
          }

          const id = String(item.itemNumber || item.itemId || 'unknown');
          const name = item.itemDescription01 || item.itemName || `Item #${id}`;
          const amount = item.amount || item.lineItemPrice || 0;
          const unit = item.unit || item.quantity || 1;

          if (!itemMap.has(id)) {
            itemMap.set(id, {
              id,
              name,
              totalSpent: 0,
              discountTotal: 0,
              netSpent: 0,
              count: 0
            });
          }

          const stats = itemMap.get(id);
          stats.totalSpent += amount;
          if (amount > 0) {
            stats.discountTotal += txDiscounts.get(id) || 0;
          }
          stats.netSpent = stats.totalSpent - stats.discountTotal;
          stats.count += unit;
        });
      }
    });

    return itemMap;
  }

  /**
   * Render top spenders table
   * @private
   * @param {Map<string, Object>} itemStats - Item statistics map
   */
  renderTopSpendersTable(itemStats) {
    const items = Array.from(itemStats.values())
      .filter(item => item.netSpent > 0)
      .sort((a, b) => b.netSpent - a.netSpent)
      .slice(0, 20);

    const tbody = document.querySelector('#topSpendersTable tbody');
    if (!tbody) return;

    tbody.innerHTML = items.map(item => {
      const hasDiscount = (item.discountTotal || 0) > 0;
      const finalCell = hasDiscount
        ? `<span style="color:var(--success-color);font-weight:600;">▼ ${formatMoney(item.netSpent)}</span>`
        : formatMoney(item.netSpent);
      return `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td class="money">${formatMoney(item.totalSpent)}</td>
        <td class="money" style="color: var(--success-color);">${hasDiscount ? '-' + formatMoney(item.discountTotal) : '-'}</td>
        <td class="money">${finalCell}</td>
      </tr>
    `;
    }).join('');
  }

  /**
   * Render most frequent table
   * @private
   * @param {Map<string, Object>} itemStats - Item statistics map
   */
  renderMostFrequentTable(itemStats) {
    const items = Array.from(itemStats.values())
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
    // Aggregate by year
    const yearlySpend = {};
    
    data.forEach(record => {
      if (!record.transactionDate) return;
      
      const year = record.transactionDate.substring(0, 4);
      const isGas = record.receiptType === 'Gas Station' || 
                    record.documentType === 'FuelReceipts';
      
      // Only non-gas subtotal is rewards-eligible
      if (!isGas) {
        const eligible = record.subTotal || record.total || 0;
        yearlySpend[year] = (yearlySpend[year] || 0) + eligible;
      }
    });

    const years = Object.keys(yearlySpend).sort().reverse();
    const tbody = document.querySelector('#rewardsTable tbody');
    if (!tbody) return;

    tbody.innerHTML = years.map(year => {
      const spend = yearlySpend[year];
      const reward = this.calc.calculateRewards(spend);
      return `
        <tr>
          <td>${year}</td>
          <td class="money">${formatMoney(spend)}</td>
          <td class="money pos">${formatMoney(reward)}</td>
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
