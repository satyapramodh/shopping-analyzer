const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createInstrumenter } = require('istanbul-lib-instrument');
const { createCoverageMap } = require('istanbul-lib-coverage');
const { createContext } = require('istanbul-lib-report');
const reports = require('istanbul-reports');

const files = new Map();
const coverage = createCoverageMap({});
const instrumenter = createInstrumenter({ esModules: true });
const read = name => fs.readFileSync(name, 'utf8');
const list = (dir, suffix) => fs.readdirSync(dir, { recursive: true })
  .filter(file => file.endsWith(suffix)).sort().map(file => `${dir}/${file.replaceAll('\\', '/')}`);

function instrument(name, code) {
  const result = instrumenter.instrumentSync(code, name);
  coverage.addFileCoverage(instrumenter.lastFileCoverage());
  return result;
}

// Seed unvisited scripts with zero counters, including the standalone dashboards.
for (const file of [...list('src', '.js'), ...fs.readdirSync('.').filter(f => /^download_.*\.js$/.test(f))]) {
  files.set(file, instrument(file, read(file)));
}
for (const file of ['dashboard_comprehensive.html', ...list('imported', '.html')]) {
  const html = read(file);
  const blocks = html.match(/<script\b(?![^>]*\bsrc=)[^>]*>/gi);
  if (blocks?.length !== 1 || blocks[0] !== '<script>') {
    throw new Error(`Expected one inline script block in ${file}. Update coverage instrumentation.`);
  }
  files.set(file, html.replace(/<script>([\s\S]*?)<\/script>/i, (_, js, offset) => {
    const padding = '\n'.repeat(html.slice(0, offset).split('\n').length - 1);
    return `<script>${instrument(file, padding + js).replace(/<\/script/gi, '<\\/script')}</script>`;
  }));
}
for (const file of ['index.html', 'test-runner.html', ...list('tests', '.js')]) {
  files.set(file, read(file));
}
const libraries = {
  'https://unpkg.com/mocha@10.2.0/mocha.js': 'mocha/mocha.js',
  'https://unpkg.com/mocha@10.2.0/mocha.css': 'mocha/mocha.css',
  'https://unpkg.com/chai@4.3.10/chai.js': 'chai/chai.js',
  'https://cdn.jsdelivr.net/npm/chart.js': 'chart.js/dist/chart.umd.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js': 'chart.js/dist/chart.umd.js',
  'https://cdn.jsdelivr.net/npm/chartjs-chart-sankey@0.12.0/dist/chartjs-chart-sankey.min.js':
    'chartjs-chart-sankey/dist/chartjs-chart-sankey.min.js'
};

async function run() {
  const grep = process.argv.indexOf('--grep');
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ||
    (process.platform === 'win32' ? 'msedge' : 'chromium') });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const origin = 'http://dashboard.test';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const library = libraries[url.href];
      if (library) return route.fulfill({ path: path.join('node_modules', library) });
      const name = url.pathname.slice(1);
      if (url.origin !== origin || !files.has(name)) return route.abort();
      return route.fulfill({ body: files.get(name), contentType:
        name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    page.on('console', msg => {
      if (msg.type() === 'error' && msg.text().startsWith('BDD failure:')) console.error(msg.text());
    });
    await page.addInitScript(options => {
      if (window !== window.top) return;
      Object.assign(window, options);
      window.frameCoverage = [];
      window.collectFrameCoverage = frame => {
        if (frame.__coverage__) window.frameCoverage.push(frame.__coverage__);
      };
    }, { testModules: list('tests', '.test.js').map(file => './' + file),
      testPattern: grep < 0 ? '' : process.argv[grep + 1] });
    await page.goto(origin + '/test-runner.html');
    await page.waitForFunction(() => window.testResult || window.testError, null, { timeout: 120000 });
    const { stats, error, counters } = await page.evaluate(() => ({
      stats: window.testResult, error: window.testError,
      counters: [window.__coverage__, ...window.frameCoverage].filter(Boolean)
    }));
    if (error) throw new Error(error);
    for (const data of counters) coverage.merge(data);
    const context = createContext({ dir: process.env.COVERAGE_DIR || 'coverage', coverageMap: coverage });
    for (const type of ['json', 'json-summary', 'html', 'text-summary']) reports.create(type).execute(context);
    console.log(`${stats.passes} passed, ${stats.failures} failed, ${stats.pending} pending`);
    for (const message of errors) console.error(message);
    if (!stats.tests || stats.failures || stats.pending || errors.length) process.exitCode = 1;
    if (process.argv.includes('--check')) {
      const summary = coverage.getCoverageSummary();
      for (const key of ['lines', 'statements', 'functions', 'branches']) {
        if (summary[key].covered !== summary[key].total) process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
