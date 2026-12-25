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

  it('attributes a later return to the purchase filters while retaining its actual date', async () => {
    await upload([sale], [sale, returned]);
    expect(text('#status')).to.include('2 total, 1 duplicate skipped');
    expect(text('#ov-itemCount')).to.equal('1 Items');
    expect(text('#ov-totalSpent')).to.equal('$15.00');
    expect(text('#topSpendersTable tbody td:last-child')).to.include('$15.00');
    expect(text('#rewardsTable tbody tr:first-child td:last-child')).to.equal('$0.30');
    expect(text('#rewardsTable tbody tr:first-child td')).to.equal('2025');
    await frame.contentWindow.costcoApp.switchTab('refunds');
    expect(text('#returnsTable tbody td:nth-child(2)')).to.include('2026');
    expect(text('#returnsTable tbody td:nth-child(3)')).to.include('2025');
    expect(text('#returnsTable tbody td:nth-child(4)')).to.include('6');
    await upload([returned]);
    expect(text('#status')).to.include('Loaded 0 new transactions');
  });

  it('caps each membership year separately and does not earn rewards on fuel', async () => {
    await upload([
      { transactionDate: '2024-01-12', total: 80000 },
      { transactionDate: '2025-01-12', total: 25000 },
      { transactionDate: '2026-01-12', total: -50 },
      { transactionDate: '2026-01-13', total: 200, receiptType: 'Gas Station' }
    ]);
    expect(text('#ov-rewards')).to.equal('$1,500.00');
    expect(text('#rewardsTable tbody td:last-child')).to.equal('$0.00');
  });

  it('relinks an earlier import by purchase location without losing the return timestamp', async () => {
    const time = '2026-01-05T14:17:33';
    await upload([{ ...returned, warehouseName: 'South', transactionDateTime: time }]);
    expect(text('#ov-totalSpent')).to.equal('-$15.00');
    await upload([sale, { ...sale, transactionBarcode: 'C', transactionDate: '2026-02-20', warehouseName: 'South' }]);
    find('#locationFilter input[value$="South"]').click();
    find('#applyFiltersBtn').click();
    expect(text('#ov-totalSpent')).to.equal('$15.00');
    await frame.contentWindow.costcoApp.switchTab('refunds');
    expect(find('#returnsTable time').dateTime).to.equal(time);
  });
});
