import { describe, it, expect, beforeEach, afterEach } from '../setup.js';

function receipt(barcode, date, quantity) {
  return {
    transactionBarcode: barcode, transactionDate: date, warehouseName: 'North',
    total: 15 * quantity, itemArray: [
      { itemNumber: 111, itemDepartmentNumber: 13, itemDescription01: 'Tea', unit: quantity, amount: 20 * quantity },
      { itemDescription01: '/111', unit: -quantity, amount: -5 * quantity }
    ],
    tenderArray: [{ tenderDescription: 'VISA', amountTender: 15 * quantity }]
  };
}

const sale = receipt('A', '2025-12-30', 2);
const returned = receipt('B', '2026-01-05', -1);

describe('Dashboard', () => {
  let frame, doc;
  const find = selector => doc.querySelector(selector);
  const text = selector => find(selector).textContent.trim();

  beforeEach(async () => {
    frame = document.createElement('iframe');
    frame.src = 'index.html';
    await new Promise(resolve => {
      frame.onload = resolve;
      document.body.append(frame);
    });
    doc = frame.contentDocument;
  });

  afterEach(() => {
    window.collectFrameCoverage?.(frame.contentWindow);
    frame.remove();
  });

  async function upload(...files) {
    const transfer = new DataTransfer();
    files.forEach((data, index) => transfer.items.add(new File(
      [typeof data === 'string' ? data : JSON.stringify(data)], `${index}.json`
    )));
    const input = find('#jsonFile');
    input.files = transfer.files;
    await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(find('#status'), { childList: true });
      input.dispatchEvent(new Event('change'));
    });
  }

  it('counts retained units, not coupon lines, and floors a refund year at zero rewards', async () => {
    await upload([sale], [sale, returned]);
    expect(text('#status')).to.include('2 total, 1 duplicate skipped');
    expect(text('#ov-itemCount')).to.equal('1 Items');
    expect(text('#ov-totalSpent')).to.equal('$15.00');
    expect(text('#topSpendersTable tbody td:last-child')).to.include('$15.00');
    expect(text('#rewardsTable tbody tr:first-child td:last-child')).to.equal('$0.00');
    await upload([returned]);
    expect(text('#status')).to.include('Loaded 0 new transactions');
  });
});
