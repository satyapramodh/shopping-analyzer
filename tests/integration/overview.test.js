import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { BaseComponent } from '../../src/components/BaseComponent.js';

function basket() {
  return {
    transactionDate: '2025-04-02', total: 35,
    itemArray: [
      { itemNumber: 11, itemDepartmentNumber: 13, itemDescription01: '<Tea>', amount: 30, unit: 1 },
      { itemDescription01: '/11', amount: -5, unit: -1 },
      { itemNumber: 12, itemDepartmentNumber: 65, itemDescription01: 'Apples', amount: 10, unit: 4 }
    ]
  };
}

describe('Overview behavior', () => {
  let frame, win, overview, state;
  const find = selector => win.document.querySelector(selector);
  const text = selector => find(selector).textContent.trim();
  const chart = (id = 'sankeyChart') => win.Chart.getChart(id);
  const flows = () => chart().data.datasets[0].data;
  const rows = id => Array.from(find(`#${id} tbody`).rows, row =>
    Array.from(row.cells, cell => cell.textContent.trim()));

  beforeEach(async () => {
    frame = document.createElement('iframe');
    frame.width = 1200;
    frame.src = 'index.html';
    await new Promise(resolve => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    win = frame.contentWindow;
    win.Chart.defaults.animation = false;
    overview = win.costcoApp.components.get('overview');
    state = win.costcoApp.state;
  });

  afterEach(() => {
    window.collectFrameCoverage?.(win);
    frame.remove();
  });

  function chooseYear(value) {
    const select = find('#sankeyYearFilter');
    select.value = value;
    select.dispatchEvent(new win.Event('change'));
  }

  async function pointAtFlow(type, index = 0) {
    const canvas = find('#sankeyChart');
    const { left, top } = canvas.getBoundingClientRect();
    const { x, y } = chart().getDatasetMeta(0).data[index].getCenterPoint();
    canvas.dispatchEvent(new win.MouseEvent(type, { clientX: left + x, clientY: top + y }));
    await new Promise(resolve => win.requestAnimationFrame(resolve));
  }

  it('ranks retained units separately from discounted spend and charts monthly totals', () => {
    state.set('filteredData', [basket(), { transactionDate: '2025-04-15', total: -2 },
      { transactionDate: '2024-05-01', total: 7 }, {}]);
    expect(rows('topSpendersTable')).to.deep.equal([
      ['<Tea>', '$30.00', '-$5.00', '▼ $25.00'], ['Apples', '$10.00', '-', '$10.00']
    ]);
    expect(rows('mostFrequentTable')).to.deep.equal([['Apples', '4'], ['<Tea>', '1']]);
    expect(chart('monthlyChart').data.labels).to.deep.equal(['2024-05', '2025-04']);
    expect(chart('monthlyChart').data.datasets[0].data).to.deep.equal([7, 33]);
    expect(chart('monthlyChart').scales.y.ticks[0].label).to.equal('$0.00');
    expect(chart('deptPieChart').data.datasets[0].data).to.deep.equal([30, 10, -5]);
    expect(flows().map(flow => flow.flow)).to.deep.equal([30, 10]);
  });

  it('caps rewards per year and never awards negative rewards or fuel rewards', () => {
    overview.render([
      { transactionDate: '2023-01-01', total: 60000 },
      { transactionDate: '2024-01-01', total: -50 },
      { transactionDate: '2025-01-01', total: 110, subTotal: 100 },
      { transactionDate: '2025-01-02', total: 45, receiptType: 'Gas Station' }
    ]);
    expect(rows('rewardsTable')).to.deep.equal([
      ['2025', '$100.00', '$2.00'], ['2024', '-$50.00', '$0.00'], ['2023', '$60,000.00', '$1,000.00']
    ]);
  });

  it('drills into a flow, highlights its value, and navigates back without losing the year', async () => {
    const more = { transactionDate: '2025-05-01', itemArray: [
      { itemDepartmentNumber: 13, itemDescription01: 'Long grain brown rice in bulk', amount: 12 },
      { itemDepartmentNumber: 13, itemNumber: 23, amount: 4 },
      { itemDepartmentNumber: 13, amount: 2 },
      { itemDepartmentNumber: 13, itemDescription01: '<Tea>', amount: 10 },
      {}
    ] };
    overview.render([basket(), more, { transactionDate: '2024-01-01', itemArray: [{ amount: 90 }] }, {}]);
    expect(flows()[0].to).to.equal('Dept Other');
    chooseYear('2025');
    await pointAtFlow('mousemove');
    expect(chart().tooltip.body[0].lines).to.include('Total Spend → Grocery & Pantry: $58.00');
    await pointAtFlow('click');
    expect(text('#sankeyBreadcrumb')).to.include('Grocery & Pantry → Products');
    expect(flows().map(flow => flow.to)).to.deep.equal([
      '<Tea>', 'Long grain brown rice ...', 'Item #23', 'Item #Unknown'
    ]);
    await pointAtFlow('click');
    expect(flows()[0].flow).to.equal(40);
    find('#sankeyBreadcrumb strong').click();
    expect(flows()[0].from).to.equal('Grocery & Pantry');
    find('#sankeyBackLink').click();
    expect(flows()[0].flow).to.equal(58);
    expect(find('#sankeyYearFilter').value).to.equal('2025');
    await pointAtFlow('click');
    find('#sankeyResetBtn').click();
    expect(text('#sankeyBreadcrumb')).to.include('Total Spend → Departments');
    expect(flows()[0].flow).to.equal(58);
  });

  it('keeps the selected year through data refreshes and clears a refund-only year', () => {
    const refund = { transactionDate: '2024-01-01', total: -2, itemArray: [{ amount: -2 }] };
    overview.render([basket(), refund]);
    chooseYear('2025');
    overview.render([basket(), basket(), refund, { transactionDate: '2026-01-01', itemArray: [{ amount: 99 }] }]);
    const select = find('#sankeyYearFilter');
    expect(Array.from(select.options, option => option.value)).to.deep.equal(['all', '2026', '2025', '2024']);
    expect(select.value).to.equal('2025');
    expect(flows()[0].flow).to.equal(60);
    chooseYear('2024');
    expect(chart()).to.equal(undefined);
    chooseYear('all');
    expect(flows()[0].flow).to.equal(99);
  });

  it('recovers when global filters remove the drilled department, selected year or all spending', async () => {
    state.set('filteredData', [basket()]);
    chooseYear('2025');
    await pointAtFlow('click');
    expect(find('#sankeyBackLink')).not.to.equal(null);
    state.set('filteredData', [{ transactionDate: '2024-02-01', itemArray: [{ amount: 45 }] }]);
    expect(find('#sankeyYearFilter').value).to.equal('all');
    expect(find('#sankeyBackLink')).to.equal(null);
    expect(flows()[0].flow).to.equal(45);
    state.set('filteredData', [{ itemArray: [{ amount: -3 }] }]);
    expect(chart()).to.equal(undefined);
    state.set('filteredData', []);
    expect(chart('monthlyChart').data.labels).to.be.empty;
    expect(chart('deptPieChart').data.labels).to.be.empty;
    expect(rows('topSpendersTable')).to.be.empty;
  });

  it('ignores malformed updates and renders available cards and charts in a partial layout', async () => {
    overview.render([basket()]);
    overview.render(null);
    overview.render({});
    expect(flows()[0].flow).to.equal(30);
    overview.destroy();
    for (const id of ['sankeyYearFilter', 'sankeyResetBtn', 'sankeyBreadcrumb', 'sankeyChart',
      'topSpendersTable', 'mostFrequentTable', 'rewardsTable', 'ov-totalSpent']) find(`#${id}`).remove();
    await overview.init();
    state.set('processedStats', { itemCount: 3 });
    state.set('processedStats', null);
    overview.render([basket()]);
    expect(text('#ov-itemCount')).to.equal('3 Items');
    expect(chart('monthlyChart').data.datasets[0].data).to.deep.equal([35]);
  });

  it('stops reacting when destroyed and replays the latest data once reinitialized', async () => {
    overview.hide();
    expect(find('#overview').style.display).to.equal('none');
    overview.show();
    expect(find('#overview').classList.contains('active')).to.equal(true);
    state.set('filteredData', [basket()]);
    const current = chart();
    await overview.init();
    expect(chart()).to.equal(current);
    overview.destroy();
    state.set('filteredData', [basket(), basket()]);
    state.set('processedStats', { totalSpent: 70 });
    find('#sankeyResetBtn').click();
    expect(chart()).to.equal(undefined);
    expect(chart('monthlyChart')).to.equal(undefined);
    expect(text('#ov-totalSpent')).to.equal('$0.00');
    await overview.init();
    expect(flows()[0].flow).to.equal(60);
    expect(text('#ov-totalSpent')).to.equal('$70.00');
    overview.destroy();
    state.clear();
    await overview.init();
    expect(chart('monthlyChart')).to.equal(undefined);
    state.set('filteredData', [basket()]);
    expect(flows()[0].flow).to.equal(30);
  });

  it('rejects incomplete components and tabs lacking a container', async () => {
    expect(() => new BaseComponent()).to.throw('abstract');
    class Incomplete extends BaseComponent {}
    const tab = new Incomplete('Incomplete', 'absent');
    expect(() => tab.show()).to.throw('Container not found: absent');
    expect(() => tab.render([])).to.throw('Incomplete.render() must be implemented');
    const error = await tab.init().catch(reason => reason);
    expect(error.message).to.equal('Incomplete.init() must be implemented');
  });
});
