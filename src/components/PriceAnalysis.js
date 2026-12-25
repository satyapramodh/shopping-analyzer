import { AnalyticsComponent } from './Analysis.js';
import { formatMoney } from '../utils/formatters.js';

export class PriceAnalysisComponent extends AnalyticsComponent {
  constructor() {
    super('PriceAnalysis', 'price-analysis');
  }

  renderAnalytics(repeats) {
    const increases = [];
    const decreases = [];
    const expensive = [];

    for (const { name, purchases } of repeats) {
      const prices = purchases.map(p => p.amount / p.unit);
      const firstPrice = prices[0];
      const lastPrice = prices.at(-1);
      const diff = lastPrice - firstPrice;
      const pctChange = Math.abs(diff / firstPrice) * 100;
      const change = { name, firstPrice, lastPrice, diff: Math.abs(diff), pctChange };
      if (diff > 0.01) increases.push(change);
      else if (diff < -0.01) decreases.push(change);

      expensive.push({
        name,
        maxPrice: Math.max(...prices),
        avgPrice: prices.reduce((a, b) => a + b) / prices.length,
        purchases: prices.length
      });
    }

    this.renderChanges('priceIncreaseTable', increases, '+', 'neg');
    this.renderChanges('priceDecreaseTable', decreases, '-', 'pos');
    expensive.sort((a, b) => b.maxPrice - a.maxPrice);
    this.renderRows('mostExpensiveTable', expensive.slice(0, 50).map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td class="money">${formatMoney(item.maxPrice)}</td>
        <td class="money">${formatMoney(item.avgPrice)}</td>
        <td>${item.purchases}</td>
      </tr>
    `));
  }

  renderChanges(id, items, sign, color) {
    items.sort((a, b) => b.pctChange - a.pctChange);
    this.renderRows(id, items.slice(0, 50).map(item => `
      <tr>
        <td>${this.escapeHtml(item.name)}</td>
        <td>${formatMoney(item.firstPrice)} → ${formatMoney(item.lastPrice)}</td>
        <td class="money ${color}">${sign}${formatMoney(item.diff)}</td>
        <td class="money ${color}">${sign}${item.pctChange.toFixed(1)}%</td>
      </tr>
    `));
  }
}
