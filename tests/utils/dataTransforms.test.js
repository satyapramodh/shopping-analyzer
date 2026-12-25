import { describe, it, expect } from '../setup.js';
import {
  buildItemSummaries, collectDiscountInsights, collectPaymentInsights, collectRefundInsights
} from '../../src/utils/dataTransforms.js';

const purchase = {
  transactionDate: '2025-12-31', total: 15,
  itemArray: [
    { itemNumber: '111', itemDescription01: 'Tea', unit: 1, amount: 20 },
    { itemDescription01: '/111', unit: -1, amount: -5 }
  ],
  tenderArray: [{ tenderDescription: 'VISA', amountTender: 15 }]
};
const refund = {
  transactionDate: '2026-01-01', total: -15,
  itemArray: [
    { itemNumber: '111', itemDescription01: 'Tea', unit: -1, amount: -20 },
    { itemDescription01: '/111', unit: 1, amount: 5 }
  ],
  tenderArray: [{ tenderDescription: 'VISA', amountTender: -15 }]
};

describe('Receipt accounting', () => {
  it('nets signed payments without losing the individual year balances', () => {
    const result = collectPaymentInsights([refund, purchase]);
    expect(result).to.include({ total: 0, rewards: 0 });
    expect(result.methods[0].yearly).to.deep.equal([['2025', 15], ['2026', -15]]);
    expect(collectPaymentInsights([refund])).to.include({ total: -15, rewards: 0 });
  });

  it('cancels savings when a discounted purchase is returned', () => {
    const receipts = [purchase, refund];
    const [tea] = buildItemSummaries(receipts);
    expect(tea).to.include({ netSpend: 0, discountTotal: 0 });
    expect(tea.purchaseEvents[0].discountedTotal).to.equal(15);
    expect(collectDiscountInsights(receipts).totalSaved).to.equal(0);
    expect(collectRefundInsights(receipts).totalReturned).to.equal(15);
    expect(buildItemSummaries([refund])[0].netSpend).to.equal(-15);
  });
});
