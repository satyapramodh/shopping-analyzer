import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { TableService, getTableService } from '../../src/services/TableService.js';
import { DataValidationError } from '../../src/utils/errors.js';

describe('TableService', () => {
  const id = 'sample-sales';
  let host, service, url, state;
  const render = (values, options) => service.renderTable(host.id,
    values.map(value => ({ value })), [{ key: 'value' }], { tableId: id, ...options });
  const cells = () => Array.from(host.querySelectorAll('td'), td => td.textContent);
  const saveSort = sort => {
    const target = new URL(url);
    target.searchParams.set(`${id}_sort`, sort);
    history.replaceState(state, '', target);
  };

  beforeEach(() => {
    service = new TableService();
    host = document.createElement('div');
    host.id = 'table-test-host';
    document.body.append(host);
    url = location.href;
    state = history.state;
  });
  afterEach(() => {
    host.remove();
    history.replaceState(state, '', url);
  });

  it('renders headers, formatted text and missing values without interpreting HTML', () => {
    const table = service.renderTable(host.id, [{ name: '<b>Rice</b>', count: 2 }, { name: null }], [
      { key: 'name', label: 'Item', headerClassName: 'heading', className: 'product' },
      { key: 'count', formatter: count => count ? `${count} packs` : 'unknown' },
      { key: 'price' }
    ], { className: 'sales' });
    expect(table.className).to.equal('sales');
    expect(table.querySelector('th.heading').textContent).to.equal('Item');
    expect(table.querySelector('td.product').children).to.be.empty;
    expect(cells()).to.deep.equal(['<b>Rice</b>', '2 packs', '', '', 'unknown', '']);
    const empty = service.renderTable(host.id, [], [{ key: 'name' }, { key: 'price' }], { sortable: true });
    expect(cells()).to.deep.equal(['No data available']);
    expect(empty.querySelector('td').colSpan).to.equal(2);
    expect(empty.querySelector('th').hasAttribute('aria-sort')).to.be.false;
  });

  for (const [type, low, high] of [
    ['numbers', '2', '10'], ['prices', '$20', '$1,200'], ['percentages', '5%', '10%'],
    ['dates', '12/31/2024', '01/01/2025'], ['ISO dates', '2024-12-31', '2025-01-01'],
    ['names', 'Eggs', 'Milk']
  ]) {
    it(`sorts ${type} by displayed value with blanks last in ascending order`, () => {
      render(['', high, null, low, ' ']);
      service.sortTable(id, 0);
      expect(cells()).to.deep.equal([low, high, '', '', ' ']);
      service.sortTable(id, 0, 'desc');
      expect(cells()).to.deep.equal(['', '', ' ', high, low]);
    });
  }

  it('toggles sorting by mouse, Enter and Space and remembers the latest direction', () => {
    const table = render([10, 2], { sortable: true });
    const header = table.querySelector('th');
    expect(service.getSortState(id)).to.be.null;
    header.click();
    expect(cells()).to.deep.equal(['2', '10']);
    expect(header.getAttribute('aria-sort')).to.equal('ascending');
    for (const key of ['Enter', 'Tab']) {
      header.dispatchEvent(new KeyboardEvent('keydown', { key }));
      expect(cells()).to.deep.equal(['10', '2']);
    }
    expect(header.getAttribute('aria-sort')).to.equal('descending');
    header.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(service.getSortState(id)).to.deep.equal({ columnIndex: 0, direction: 'asc' });
    expect(new URL(location.href).searchParams.get(`${id}_sort`)).to.equal('0:asc');
    expect(service.getStats()).to.deep.equal({ sortableTablesCount: 1, tables: [id] });
  });

  it('keeps blanks at the end of ascending results and first for descending results', () => {
    render([10, null]);
    service.sortTable(id, 0);
    expect(cells()).to.deep.equal(['10', '']);
    render([null, 10]);
    service.sortTable(id, 0, 'desc');
    expect(cells()).to.deep.equal(['', '10']);
  });

  it('marks only the restored column as sorted when the URL overrides an initial sort', () => {
    saveSort('1:desc');
    const table = service.renderTable(host.id, [{ item: 'Eggs', total: 2 }, { item: 'Milk', total: 3 }],
      [{ key: 'item' }, { key: 'total' }], { tableId: id });
    service.makeTableSortable(id, { initialColumn: 0 });
    expect(cells()).to.deep.equal(['Milk', '3', 'Eggs', '2']);
    expect(Array.from(table.querySelectorAll('th'), th => th.getAttribute('aria-sort')))
      .to.deep.equal(['none', 'descending']);
  });

  it('uses initial sorting without reading or writing URL state when persistence is off', () => {
    for (const initialDirection of ['asc', 'desc']) {
      const header = render([10, 2]).querySelector('th');
      service.makeTableSortable(id, { persistState: false, initialColumn: 0, initialDirection });
      expect(header.getAttribute('aria-sort')).to.equal(initialDirection === 'asc' ? 'ascending' : 'descending');
      header.click();
      expect(cells()).to.deep.equal(initialDirection === 'asc' ? ['10', '2'] : ['2', '10']);
      expect(location.href).to.equal(url);
    }
  });

  it('restores valid URL sort choices, ignoring absent or invalid columns', () => {
    for (const sort of ['invalid', '-1:asc', '3:desc', '0:asc', '0:desc']) {
      saveSort(sort);
      const table = render([2, 10], { sortable: true });
      const expected = { '0:asc': 'ascending', '0:desc': 'descending' };
      expect(table.querySelector('th').getAttribute('aria-sort')).to.equal(expected[sort] || 'none');
      expect(cells()).to.deep.equal(sort === '0:desc' ? ['10', '2'] : ['2', '10']);
    }
  });

  it('still sorts when the browser refuses URL changes', () => {
    const header = render([10, 2], { sortable: true }).querySelector('th');
    const original = history.replaceState;
    try {
      history.replaceState = () => { throw new DOMException('History unavailable'); };
      header.click();
      expect(cells()).to.deep.equal(['2', '10']);
    } finally {
      history.replaceState = original;
    }
  });

  it('handles incomplete markup and skips empty bodies', () => {
    const table = render([1, 2, 3]);
    table.tBodies[0].rows[1].replaceChildren();
    service.sortTable(id, 0);
    expect(cells()).to.deep.equal(['1', '3']);
    table.tBodies[0].replaceChildren();
    service.sortTable(id, 1);
    expect(service.getSortState(id).columnIndex).to.equal(0);
    table.tBodies[0].remove();
    expect(() => service.sortTable(id, 0)).to.throw(DataValidationError);
    saveSort('0:asc');
    expect(() => service.makeTableSortable(id)).not.to.throw();
    table.tHead.remove();
    expect(() => service.makeTableSortable(id)).not.to.throw();
  });

  it('reports missing elements, invalid rows and missing columns', () => {
    expect(getTableService()).to.equal(getTableService()).and.not.equal(service);
    for (const action of [
      () => service.sortTable(id, 0), () => service.makeTableSortable(id),
      () => service.renderTable(id, [], []), () => service.renderTable(host.id, null, []),
      () => service.renderTable(host.id, [], null), () => service.renderTable(host.id, [], [])
    ]) expect(action).to.throw(DataValidationError);
  });
});
