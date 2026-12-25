import { AnalyticsComponent } from './Analysis.js';
import { formatMoney } from '../utils/formatters.js';

const DAY = 86400000;
const periods = [
  { name: 'weekly', maxGap: 10, windowDays: 7 },
  { name: 'monthly', maxGap: 45, windowDays: 30 },
  { name: 'quarterly', maxGap: 120, windowDays: 90 },
  { name: 'yearly', maxGap: Infinity, windowDays: 365 }
];

function formatEstNext(daysUntil) {
  if (daysUntil <= 0) return 'Due now';
  if (daysUntil === 1) return 'Tomorrow';
  if (daysUntil <= 7) return `${daysUntil} days`;
  if (daysUntil <= 30) return `${Math.round(daysUntil / 7)} weeks`;
  return `${Math.round(daysUntil / 30)} months`;
}

export class ForecastComponent extends AnalyticsComponent {
  constructor() {
    super('Forecast', 'forecast');
  }

  renderAnalytics(repeats) {
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const groups = new Map(periods.map(period => [period, []]));

    for (const { name, purchases } of repeats) {
      // Same-day lines contribute to cost but don't create a purchase interval.
      const distinctDays = new Set(purchases.map(p => p.date.getTime())).size;
      if (distinctDays < 2) continue;
      const lastPurchase = purchases.at(-1).date;
      const avgDays = Math.round((lastPurchase - purchases[0].date) / DAY / (distinctDays - 1));
      const avgCost = purchases.reduce((sum, p) => sum + p.amount, 0) / purchases.length;
      const daysUntilNext = Math.max(0, avgDays - (today - lastPurchase) / DAY);
      const period = periods.find(p => avgDays <= p.maxGap);
      groups.get(period).push({ name, avgDays, avgCost, lastPurchase, daysUntilNext });
    }

    for (const [{ name, windowDays }, items] of groups) {
      const due = items.filter(item => item.daysUntilNext <= windowDays)
        .sort((a, b) => a.daysUntilNext - b.daysUntilNext);
      const total = due.reduce((sum, item) => sum + item.avgCost, 0);
      this.setText(`fc-${name}Count`, items.length);
      this.setText(`fc-${name}Total`, formatMoney(total));
      this.renderRows(`fc-${name}Table`, due.slice(0, 30).map(item => `
        <tr>
          <td>${this.escapeHtml(item.name)}</td>
          <td>~${item.avgDays}d</td>
          <td>${item.lastPurchase.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</td>
          <td class="${item.daysUntilNext <= 0 ? 'overdue' : ''}">${formatEstNext(item.daysUntilNext)}</td>
          <td class="money">${formatMoney(item.avgCost)}</td>
        </tr>
      `));
    }
  }

  setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }
}
