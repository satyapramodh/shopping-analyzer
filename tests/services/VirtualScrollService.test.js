import { describe, it, expect, beforeEach, afterEach } from '../setup.js';
import { VirtualScrollService, getVirtualScrollService } from '../../src/services/VirtualScrollService.js';
import { DataValidationError } from '../../src/utils/errors.js';

describe('VirtualScrollService', () => {
  let service, host, table;
  beforeEach(() => {
    service = new VirtualScrollService();
    host = document.createElement('div');
    host.innerHTML = '<table><thead><tr><th>Item</th></tr></thead><tbody></tbody></table>';
    table = host.querySelector('table');
    document.body.append(host);
  });
  afterEach(() => {
    service.destroyAll();
    host.remove();
  });

  it('replaces visible rows even when the replacement has the same length', () => {
    const id = service.initialize(table, [{ name: 'Milk' }]);
    expect(table.tHead.style.position).to.equal('sticky');
    service.updateData(id, [{ name: 'Rice' }]);
    expect(table.tBodies[0].textContent).to.equal('Rice');
    service.updateData(id, []);
    expect(table.tBodies[0].rows).to.have.length(0);
  });

  it('clears stale markup when initialized with no results', () => {
    table.tBodies[0].innerHTML = '<tr><td>Old result</td></tr>';
    service.initialize(table, []);
    expect(table.tBodies[0].rows).to.have.length(0);
  });

  it('renders the buffered viewport, moves to a requested row and restores the table on teardown', async () => {
    table.id = 'scrollable-purchases';
    const rows = Array.from({ length: 100 }, (_, i) => ({ name: `Item ${i}` }));
    const id = service.initialize('#scrollable-purchases', rows, {
      containerHeight: 100, rowHeight: 25, bufferRows: 1, enableStickyHeader: false,
      renderRow: (row, index) => `<td>${index}: ${row.name}</td>`
    });
    expect(table.querySelectorAll('td')).to.have.length(6);
    expect(table.tHead.style.position).to.equal('');
    const scroller = host.firstElementChild;
    const scrolled = new Promise(resolve => scroller.addEventListener('scroll', resolve, { once: true }));
    service.scrollToRow(id, 20, 'instant');
    await scrolled;
    expect(service.getState(id)).to.include({ startIndex: 19, endIndex: 25, visibleRows: 6 });
    const first = table.querySelector('td');
    expect(first.textContent).to.equal('19: Item 19');
    scroller.dispatchEvent(new Event('scroll'));
    expect(table.querySelector('td')).to.equal(first);
    service.scrollToRow(id, 0);
    service.destroy(id);
    expect(service.getState(id)).to.be.null;
    expect(host.firstElementChild).to.equal(table);
    service.destroy(id);
  });

  it('tolerates incomplete tables and detached wrappers during cleanup', () => {
    table.replaceChildren();
    const id = service.initialize(table, [{ item: 'Rice' }]);
    host.replaceChildren();
    service.destroyAll();
    expect(service.getState(id)).to.be.null;
  });

  it('rejects bad targets and data without affecting shared instances', () => {
    expect(getVirtualScrollService()).to.equal(getVirtualScrollService()).and.not.equal(service);
    expect(() => service.initialize('#no-such-table', [])).to.throw(DataValidationError);
    expect(() => service.initialize(table, null)).to.throw(DataValidationError);
    const id = service.initialize(table, []);
    expect(() => service.updateData(id, null)).to.throw(DataValidationError);
    expect(() => service.updateData('missing', [])).to.throw(DataValidationError);
    expect(() => service.scrollToRow('missing', 0)).to.throw(DataValidationError);
  });
});
