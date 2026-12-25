// Classic script so the standalone dashboards also work over file://.
window.attributeRefunds = function attributeRefunds(records) {
  const history = new Map();
  const attributed = new Map();
  const timestamp = r => Date.parse(r.transactionDateTime || r.transactionDate);
  const cents = dollars => Math.round(Number(dollars) * 100);
  const coupon = line => line.itemDescription01?.trim().startsWith('/');

  // Allocate by cumulative rounded amounts so the last part keeps every cent.
  function distribute(value, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    let used = 0;
    let previous = 0;
    return weights.map(weight => {
      used += weight;
      const next = Math.round(cents(value) * used / sum);
      const share = next - previous;
      previous = next;
      return share / 100;
    });
  }

  for (const record of [...records].sort((a, b) => timestamp(a) - timestamp(b))) {
    const lines = record.itemArray || [];
    const groups = new Map();
    const returned = new Map();
    function add(source, line) {
      if (!groups.has(source)) groups.set(source, []);
      groups.get(source).push(line);
    }
    for (const line of lines) {
      if (coupon(line)) continue;
      const sku = String(line.itemNumber);
      const count = Math.abs(line.unit);
      if (!line.itemNumber || !(line.amount < 0 && line.unit < 0)) {
        add(record, line);
        continue;
      }
      const reference = line.originalTransactionBarcode || record.originalTransactionBarcode;
      const lots = history.get(sku) || [];
      const parts = [];
      let left = count;
      for (let i = lots.length - 1; i >= 0 && left > 0; i--) {
        const lot = lots[i];
        if (!lot.left || (reference ? lot.record.transactionBarcode !== reference
          : cents(lot.price * count) !== cents(-line.amount))) continue;
        const units = Math.min(left, lot.left);
        parts.push({ source: lot.record, units });
        lot.left -= units;
        left -= units;
      }
      if (left) parts.push({ source: record, units: left });
      const amounts = distribute(line.amount, parts.map(p => p.units));
      parts.forEach(({ source, units }, i) => {
        add(source, { ...line, amount: amounts[i], unit: -units,
          purchaseDate: source === record ? null : source.transactionDate });
      });
      if (!returned.has(sku)) returned.set(sku, []);
      returned.get(sku).push(...parts);
    }
    for (const line of lines) {
      if (coupon(line)) {
        const parts = line.amount > 0 && returned.get(line.itemDescription01.match(/\d+/)?.[0]);
        if (!parts) add(record, line);
        else {
          const amounts = distribute(line.amount, parts.map(p => p.units));
          parts.forEach(({ source }, i) => add(source, { ...line, amount: amounts[i] }));
        }
      } else if (line.itemNumber && line.amount > 0 && (line.unit ?? 1) > 0) {
        const sku = String(line.itemNumber);
        if (!history.has(sku)) history.set(sku, []);
        const units = line.unit ?? 1;
        history.get(sku).push({ record, price: line.amount / units, left: units });
      }
    }
    if (!groups.size || (groups.size === 1 && groups.has(record))) continue;

    const entries = Array.from(groups);
    const subtotals = entries.map(([, items]) => items.reduce((sum, item) => sum + cents(item.amount), 0));
    // Exchange lines have opposite signs. Preserve them when apportioning
    // tax and tender, falling back to equal shares for a zero-net exchange.
    const base = subtotals.reduce((a, b) => a + b, 0) / 100;
    const weights = base ? subtotals : subtotals.map(Math.abs);
    if (!weights.some(Boolean)) weights.fill(1);
    const extras = distribute(record.total - base, weights);
    const adjustments = distribute((record.subTotal ?? base) - base, weights);
    const taxes = distribute(record.taxes || 0, weights);
    const tenders = (record.tenderArray || []).map(t => distribute(t.amountTender, weights));
    attributed.set(record, entries.map(([source, itemArray], i) => ({
      ...record, itemArray, originalReceipt: record,
      refundDate: record.transactionDate, refundDateTime: record.transactionDateTime,
      transactionDate: source.transactionDate, warehouseName: source.warehouseName,
      warehouseState: source.warehouseState, warehouseNumber: source.warehouseNumber,
      isOnline: source.isOnline,
      total: (subtotals[i] + cents(extras[i])) / 100,
      subTotal: (subtotals[i] + cents(adjustments[i])) / 100,
      taxes: taxes[i],
      tenderArray: (record.tenderArray || []).map((t, j) => ({ ...t, amountTender: tenders[j][i] }))
    })));
  }
  return records.flatMap(record => attributed.get(record) || record);
};
