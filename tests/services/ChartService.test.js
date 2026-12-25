import { describe, it, expect, before, after, beforeEach, afterEach } from '../setup.js';
import { ChartService, getChartService } from '../../src/services/ChartService.js';
import { ChartError } from '../../src/utils/errors.js';

describe('ChartService', () => {
  const id = 'sales-chart-test';
  const data = () => ({ labels: ['Jan'], datasets: [{ data: [12] }] });
  let canvas, service, script;

  before(async () => {
    if (window.Chart) return;
    script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load Chart.js'));
      document.head.append(script);
    });
  });
  after(() => {
    if (script) {
      script.remove();
      delete window.Chart;
    }
  });
  beforeEach(() => {
    canvas = document.createElement('canvas');
    canvas.id = id;
    document.body.append(canvas);
    service = new ChartService();
  });
  afterEach(() => {
    service.destroyAllCharts();
    window.Chart.getChart(canvas)?.destroy();
    canvas.remove();
  });

  it('creates and replaces real charts on the same canvas, releasing them on cleanup', () => {
    const chart = service.createChart(id, 'doughnut', data());
    expect(chart.canvas).to.equal(canvas);
    expect(chart.options.plugins.legend.display).to.be.true;
    const replacement = service.createChart(id, 'pie', data(), { animation: false });
    expect(chart.canvas).to.be.null;
    expect(service.getChart(id)).to.equal(replacement);
    expect(service.getStats()).to.deep.equal({ chartCount: 1, theme: 'dark', chartIds: [id] });
    service.destroyAllCharts();
    expect(service.hasChart(id)).to.be.false;
    expect(service.destroyChart(id)).to.be.false;
  });

  it('applies theme and nested overrides while preserving custom dataset colors', () => {
    const chart = service.createChart(id, 'bar', data(), {
      responsive: false, animation: false, plugins: { title: { display: true, text: ['Monthly'] } }
    });
    expect(chart.options.plugins.legend.display).to.be.false;
    const dark = chart.options.scales.x.ticks.color;
    expect(chart.data.datasets[0].backgroundColor).to.be.a('string');
    service.updateChartData(id, { labels: ['Feb'], datasets: [
      { data: [2], backgroundColor: 'red' }, { data: [4], borderColor: 'green' }
    ] });
    expect(chart.data.datasets[0].backgroundColor).to.equal('red');
    expect(chart.data.datasets[1].borderColor).to.equal('green');
    service.updateChartOptions(id, { plugins: { title: { text: 'Updated' } } });
    expect(chart.options.plugins.title.display).to.be.true;
    expect(chart.options.plugins.title.text).to.equal('Updated');
    service.setTheme('light');
    expect(chart.options.scales.x.ticks.color).not.to.equal(dark);
    expect(chart.options.plugins.title.text).to.equal('Updated');
  });

  it('rejects invalid requests and missing or incompatible canvases', () => {
    expect(getChartService()).to.equal(getChartService()).and.not.equal(service);
    for (const action of [
      () => service.createChart('', 'bar', data()), () => service.createChart(1, 'bar', data()),
      () => service.createChart(id, '', data()), () => service.createChart(id, 1, data()),
      () => service.createChart(id, 'bar', null), () => service.createChart(id, 'bar', {}),
      () => service.createChart('absent', 'bar', data()), () => service.setTheme('sepia'),
      () => service.updateChartData(id, data()), () => service.updateChartOptions(id, {})
    ]) expect(action).to.throw(ChartError);
    canvas.getContext('bitmaprenderer');
    expect(() => service.createChart(id, 'line', data())).to.throw(ChartError, /2D context/);
  });

  it('reports creation, update and cleanup failures with the original chart ID and cause', () => {
    const failure = new Error('Chart plugin failed');
    const fail = () => { throw failure; };
    const plugin = { id: 'brokenTestPlugin', beforeInit: fail };
    window.Chart.register(plugin);
    try {
      expect(() => service.createChart(id, 'line', data())).to.throw(ChartError)
        .with.property('cause', failure);
    } finally {
      window.Chart.unregister(plugin);
    }
    window.Chart.getChart(canvas)?.destroy();
    const chart = service.createChart(id, 'line', data(), { animation: false, showLegend: true });
    expect(chart.options.plugins.legend.display).to.be.true;
    const broken = { id: 'brokenUpdates', beforeUpdate: fail, beforeDestroy: fail };
    window.Chart.register(broken);
    try {
      expect(() => service.updateChartData(id, data())).to.throw(ChartError).with.property('chartId', id);
      expect(() => service.updateChartOptions(id, {})).to.throw(ChartError).with.property('cause', failure);
      expect(() => service.setTheme('light')).not.to.throw();
      expect(() => service.destroyChart(id)).to.throw(ChartError).with.property('cause', failure);
    } finally {
      window.Chart.unregister(broken);
    }
  });
});
