/** Stable identity for a normalized receipt or order, before refund attribution. */
export function dedupeKey(record) {
  if (record.transactionBarcode) return `bc:${record.transactionBarcode}`;
  if (record.orderNumber) return `on:${record.orderNumber}`;
  return ['comp', record.transactionDateTime || record.transactionDate,
    record.warehouseNumber ?? record.warehouseName, record.registerNumber,
    record.transactionNumber, record.total].join('|');
}

export function mergeDeduped(existing, incoming) {
  const seen = new Set(existing.map(dedupeKey));
  const merged = [...existing];
  for (const record of incoming) {
    const key = dedupeKey(record);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(record);
  }
  return merged;
}
