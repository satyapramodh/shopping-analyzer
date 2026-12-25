import { describe, it, expect } from '../setup.js';

function dashboard(page, title, check, { standalone = false } = {}) {
    it(title, async function () {
        const frame = document.createElement('iframe');
        frame.width = 1100;
        frame.height = 700;
        // A single-file copy has no sibling scripts, just like an HTML file saved on its own.
        frame.src = standalone
            ? URL.createObjectURL(await (await fetch(`${page}.html`)).blob())
            : `${page}.html`;
        try {
            await new Promise(resolve => {
                frame.onload = resolve;
                document.body.append(frame);
            });
            const doc = frame.contentDocument;
            const find = selector => doc.querySelector(selector);
            const text = selector => find(selector).textContent.trim();
            const click = selector => find(selector).click();
            function change(selector, value, event = 'change') {
                const input = find(selector);
                input.value = value;
                input.dispatchEvent(new Event(event, { bubbles: true }));
            }
            async function upload(...files) {
                const transfer = new DataTransfer();
                files.forEach((data, index) => transfer.items.add(new File(
                    [typeof data === 'string' ? data : JSON.stringify(data)],
                    `receipts-${index}.json`, { type: 'application/json' }
                )));
                const input = find('#fileInput');
                input.files = transfer.files;
                const changed = new Event('change', { bubbles: true });
                if (!files.length) {
                    input.dispatchEvent(changed);
                    return;
                }
                const status = find('#status');
                const finished = new Promise(resolve => {
                    const observer = new MutationObserver(() => {
                        if (status.textContent === 'Processing...') return;
                        observer.disconnect();
                        resolve(status.textContent);
                    });
                    observer.observe(status, { childList: true });
                });
                input.dispatchEvent(changed);
                return finished;
            }
            function tab(id) {
                click(`button[data-tab="${id}"]`);
                expect(find('.tab-content.active').id).to.equal(id);
            }
            await check({ find, text, click, change, upload, tab });
        } finally {
            window.collectFrameCoverage?.(frame.contentWindow);
            if (standalone) URL.revokeObjectURL(frame.src);
            frame.remove();
        }
    });
}

function item(itemNumber, itemDescription01, amount, unit = 1, itemDepartmentNumber = '10') {
    return { itemNumber, itemDescription01, amount, unit, itemDepartmentNumber };
}

function receipt(transactionDate, total, itemArray, warehouseName = 'North') {
    return { transactionDate, total, subTotal: total, itemArray, warehouseName };
}

const purchases = [
    receipt('2025-03-15', 45, [
        item('11', 'Oats', 30, 2), item('12', 'Tea', 5), item('13', 'Rice', 8),
        item('14', 'Soup', 5), item('98', '/11', -3)
    ]),
    {
        ...receipt('2024-06-15', 47, [
            item('11', 'Oats', 20, 2), item('12', 'Tea', 8, 2),
            item('13', 'Rice', 12), item('14', 'Soup', 7)
        ], 'South'),
        transactionDateTime: '2024-06-15T12:00:00'
    },
    receipt('2025-03-18', -12, [item('11', 'Oats', -15, -1), item('98', '/11', 3, -1)])
];

const fuel = [
    receipt('2024-06-15', 30, [
        { itemNumber: '800599', amount: 30, fuelUnitQuantity: 10, itemUnitPriceAmount: 3 }
    ]),
    {
        ...receipt('2025-03-15', 20, [
            { itemNumber: '800877', amount: 20, fuelUnitQuantity: 5, itemUnitPriceAmount: 4 }
        ]),
        receiptType: 'Gas Station'
    }
];

const crossYear = [
    receipt('2024-12-20', 85, [item('123', 'Jacket', 100), item('91', '/123 TPD', -15)], 'South'),
    receipt('2025-01-03', -85, [item('123', 'Jacket', -100, -1), item('91', '/123 TPD', 15)], 'North'),
    receipt('2025-01-04', 20, [item('456', 'Gloves', 20)], 'North')
];

const rewardYears = [
    receipt('2023-12-12', 60000, []),
    receipt('2024-01-01', -100, []),
    receipt('2025-01-01', 200, []),
    receipt('2025-04-20', -50, [])
];

describe('Legacy annual rewards and return attribution', () => {
    for (const page of ['dashboard_comprehensive', 'imported/dashboard2_peryear', 'imported/dashboard2_enhanced']) {
        const comprehensive = page === 'dashboard_comprehensive';
        dashboard(page, `${page} caps and floors each year before adding rewards`, async ({ upload, text, find }) => {
            await upload(rewardYears);
            const rows = find(comprehensive ? '#rewardsTable tbody' : '#rewardsBody').rows;
            expect(Array.from(rows, row => row.cells[2].textContent)).to.deep.equal(['+$3.00', '+$0.00', '+$1,000.00']);
            expect(text(comprehensive ? '#ov-rewards' : '#totalRewards')).to.equal('$1,003.00');
        });

        if (page.endsWith('enhanced')) continue;
        dashboard(page, `${page} keeps actual dates and explains the missing helper in a single-file copy`,
            async ({ upload, find, text, tab }) => {
                await upload(crossYear);
                expect(find('#attributionNotice').checkVisibility()).to.equal(true);
                expect(text('#attributionNotice')).to.include('actual refund dates');
                expect(text(comprehensive ? '#ov-rewards' : '#totalRewards')).to.equal('$1.70');
                if (comprehensive) {
                    tab('refunds');
                    expect(text('#returnsTable tbody td:nth-child(4)')).to.equal('14 days');
                    await upload([crossYear[1]]);
                    expect(text('#returnsTable tbody td:nth-child(3)')).to.equal('-');
                }
            }, { standalone: true });
    }

    dashboard('imported/dashboard2_peryear', 'moves a January return to the original purchase year once', async ({ upload, text, change }) => {
        await upload(crossYear);
        expect(text('#totalRewards')).to.equal('$0.40');
        change('#yearSelect', '2024');
        expect(text('#totalSpent')).to.equal('$0.00');
        expect(text('#refundTotal')).to.equal('$85.00');
        change('#yearSelect', '2025');
        expect(text('#totalSpent')).to.equal('$20.00');
        expect(text('#refundTotal')).to.equal('$0.00');
        change('#yearSelect', 'all');
        expect(text('#totalSpent')).to.equal('$20.00');
    });

    dashboard('imported/dashboard2_peryear', 'clears old years and disables filtering on an empty replacement', async ({ upload, text, find }) => {
        await upload(crossYear);
        expect(find('#yearSelect').disabled).to.equal(false);
        await upload([]);
        expect(find('#yearSelect').disabled).to.equal(true);
        expect(text('#yearSelect')).to.equal('All years');
        expect(text('#dateRangeTitle')).to.equal('No receipts');
        expect(text('#receiptCount')).to.equal('0');
    });

    dashboard('dashboard_comprehensive', 'matches across files before filtering without changing return history', async ({ upload, text, click, tab, find }) => {
        await upload(crossYear.slice(1), [crossYear[0]]);
        expect(find('#attributionNotice').checkVisibility()).to.equal(false);
        expect(text('#ov-rewards')).to.equal('$0.40');
        click('#yearFilter input[value="2025"]');
        click('#locationFilter input[value="Other|North"]');
        click('#applyFiltersBtn');
        expect(text('#ov-totalSpent')).to.equal('$0.00');
        expect(text('#ov-refunds')).to.equal('$85.00');
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$85.00');
        expect(text('#returnsTable tbody td:nth-child(2)')).to.equal(new Date(2025, 0, 3).toLocaleDateString());
        expect(text('#returnsTable tbody td:nth-child(3)')).to.equal(new Date(2024, 11, 20).toLocaleDateString());
        expect(text('#returnsTable tbody td:nth-child(4)')).to.equal('14 days');
        tab('products');
        click('#productTable button');
        expect(text('#pd-refundTotal')).to.equal('$85.00');
        expect(text('#pd-netSpend')).to.equal('$0.00');
        tab('discounts');
        expect(text('#disc-topItem')).to.equal('Jacket');
        expect(text('#disc-totalSaved')).to.equal('$0.00');
    });

    dashboard('dashboard_comprehensive', 'floors each payment method reward independently by year', async ({ upload, text, tab }) => {
        const paid = (date, total, tenderDescription) => ({
            ...receipt(date, total, []), tenderArray: [{ tenderDescription, amountTender: total }]
        });
        await upload([
            paid('2024-05-30', 100, 'Costco Visa'), paid('2025-01-15', -200, 'Costco Visa'),
            paid('2024-05-31', -500, 'Debit'), paid('2025-01-15', 300, 'Debit')
        ]);
        tab('payments');
        expect(text('#pay-total')).to.equal('-$300.00');
        expect(text('#pay-citiRewards')).to.equal('$5.00');
        expect(text('#paymentsTable tbody tr:nth-child(2) td:nth-child(4)')).to.equal('$0.00');
    });

    dashboard('dashboard_comprehensive', 'splits a return by purchase location and leaves unmatched units at the return store', async ({ upload, text, click, tab }) => {
        const sale = [item('100', 'Shirt', 10), item('88', '/100 TPD', -2)];
        const refund = receipt('2025-06-11', -24.01, [
            item('100', 'Shirt', -30, -3), item('88', '/100 TPD', 6)
        ], 'East');
        refund.taxes = -0.01;
        refund.subTotal = -24;
        refund.tenderArray = [{ tenderDescription: 'Debit', amountTender: -24.01 }];
        await upload([
            receipt('2023-06-11', 8, sale, 'South'), receipt('2024-06-11', 8, sale, 'North'), refund
        ]);
        expect(text('#ov-totalSpent')).to.equal('-$8.01');
        expect(text('#ov-visits')).to.equal('3');
        expect(text('#ov-avgVisit')).to.equal('Avg -$2.67 / trip');
        expect(text('#ov-refundCount')).to.equal('1 Returns');
        expect(text('#ov-refunds')).to.equal('$24.01');
        tab('payments');
        expect(text('#pay-total')).to.equal('-$24.01');
        tab('overview');
        click('#locDeselectAll');
        click('#locationFilter input[value="Other|East"]');
        click('#applyFiltersBtn');
        expect(text('#ov-totalSpent')).to.equal('-$8.00');
        expect(text('#ov-visits')).to.equal('1');
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$8.00');
        expect(text('#returnsTable tbody td:nth-child(3)')).to.equal('-');
        tab('payments');
        expect(text('#pay-total')).to.equal('-$8.00');
    });

    const twoStoreReturn = [
        receipt('2024-01-15', 15, [item('13', 'Rice', 15)], 'North'),
        receipt('2024-02-12', 25, [item('14', 'Soup', 25)], 'South'),
        {
            ...receipt('2025-02-05', -40, [item('13', 'Rice', -15, -1), item('14', 'Soup', -25, -1)], 'West'),
            transactionDateTime: '2025-02-05T17:30:00'
        },
        receipt('2025-02-05', 12, [item('17', 'Tea', 12)], 'North')
    ];

    for (const page of ['dashboard_comprehensive', 'imported/dashboard2_peryear']) {
        dashboard(page, `${page} nets the signed parts of an exchange as one refund`, async ({ upload, text }) => {
            await upload([
                receipt('2024-10-01', 20, [item('1', 'Plate', 20)]),
                receipt('2025-03-07', -15, [item('1', 'Plate', -20, -1), item('2', 'Bowl', 5)], 'West')
            ]);
            const comprehensive = page === 'dashboard_comprehensive';
            expect(text(comprehensive ? '#ov-refunds' : '#refundTotal')).to.equal('$15.00');
            expect(text(comprehensive ? '#ov-visits' : '#receiptCount')).to.equal('2');
            expect(text(comprehensive ? '#ov-totalSpent' : '#totalSpent')).to.equal('$5.00');
        });
    }

    dashboard('imported/dashboard2_peryear', 'counts one return trip split between stores and keeps same-day purchases separate', async ({ upload, text, change }) => {
        await upload(twoStoreReturn);
        expect(text('#receiptCount')).to.equal('4');
        expect(text('#avgPerReceipt')).to.equal('$3.00');
        expect(text('#uniqueWarehouses')).to.equal('3');
        expect(text('#totalAllLocations')).to.equal('3');
        change('#yearSelect', '2024');
        expect(text('#receiptCount')).to.equal('3');
        expect(text('#refundCount')).to.equal('1');
        expect(text('#refundTotal')).to.equal('$40.00');
        expect(text('#uniqueWarehouses')).to.equal('3');
        change('#yearSelect', '2025');
        expect(text('#receiptCount')).to.equal('1');
        expect(text('#refundCount')).to.equal('0');
        expect(text('#uniqueWarehouses')).to.equal('1');
    });

    dashboard('dashboard_comprehensive', 'counts the actual return day, hour and warehouse once after attribution', async ({ upload, text, tab, find, click }) => {
        await upload(twoStoreReturn);
        expect(text('#ov-visits')).to.equal('4');
        expect(text('#ov-avgVisit')).to.equal('Avg $3.00 / trip');
        click('#yearFilter input[value="2025"]');
        click('#applyFiltersBtn');
        expect(text('#ov-visits')).to.equal('3');
        expect(text('#ov-refunds')).to.equal('$40.00');
        tab('analysis');
        expect(find('#dowChart').getAttribute('aria-label')).to.include('Wednesday: 1');
        expect(find('#hourChart').getAttribute('aria-label')).to.include('17:00: 1');
        const rows = [...find('#taxTable tbody').rows];
        expect(rows.map(row => [row.cells[0].textContent, row.cells[3].textContent]))
            .to.have.deep.members([['North', '1'], ['South', '1'], ['West', '1']]);
    });

    dashboard('imported/dashboard2_peryear', 'honors the original receipt reference over a newer purchase at the same price', async ({ upload, text, change }) => {
        const lamp = item('1', 'Lamp', 25);
        await upload([
            { ...receipt('2023-06-15', 25, [lamp]), transactionBarcode: 'early' },
            { ...receipt('2024-06-15', 25, [lamp]), transactionBarcode: 'late' },
            { ...receipt('2025-06-15', -25, [item('1', 'Lamp', -25, -1)]), originalTransactionBarcode: 'early' }
        ]);
        change('#yearSelect', '2023');
        expect(text('#totalSpent')).to.equal('$0.00');
        change('#yearSelect', '2024');
        expect(text('#totalSpent')).to.equal('$25.00');
        expect(text('#totalRewards')).to.equal('$0.50');
    });

    dashboard('dashboard_comprehensive', 'keeps a fully discounted return at zero when the receipt omits its subtotal', async ({ upload, text, tab }) => {
        await upload([
            receipt('2024-12-15', 0, [item('77', 'Sample', 5), item('89', '/77 TPD', -5)]),
            { transactionDate: '2025-01-15', warehouseName: 'South', total: 0, transactionType: 'Refund',
                itemArray: [item('77', 'Sample', -5, -1), item('89', '/77 TPD', 5)] }
        ]);
        expect(text('#ov-rewards')).to.equal('$0.00');
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$0.00');
        expect(text('#returnsTable tbody td:nth-child(4)')).to.equal('31 days');
        tab('discounts');
        expect(text('#disc-totalSaved')).to.equal('$0.00');
    });
});

for (const page of ['dashboard1', 'dashboard1_yearlybottom', 'dashboard2_enhanced', 'dashboard2_peryear']) {
    describe(`Legacy ${page}`, () => {
        const path = `imported/${page}`;
        dashboard(path, 'rejects non-arrays then recovers on a valid upload', async ({ upload, text }) => {
            expect(await upload({ receipts: [] })).to.match(/Error.*array of receipts/);
            expect(await upload(purchases)).to.include('Loaded 3 receipts');
            expect(text('#totalSpent')).to.equal('$80.00');
            expect(text('#totalPurchases')).to.equal('11');
            expect(text('#uniqueItems')).to.equal('4');
            expect(text('#mostTotalSpentBody tr strong')).to.equal('Oats');
            expect(text('#mostPurchasedBody tr')).to.include('$12.50');
            expect(text('#priceIncreaseBody tr')).to.include('+$5.00');
            await upload();
            expect(text('#totalSpent')).to.equal('$80.00');
        });

        dashboard(path, 'keeps receipt totals with incomplete or missing merchandise lines', async ({ upload, text }) => {
            const incomplete = [
                { transactionDate: '2025-10-12', total: 5, itemArray: [
                    { itemNumber: '33', amount: 5, unit: 1 }, { itemNumber: '34' }
                ] },
                { transactionDate: '2025-10-13', total: -2, transactionType: 'Refund',
                    itemArray: [item('34', 'Credit', -3, -1), item('99', '/34 TPD', 1)] },
                { transactionDate: '2025-10-14', total: 0 }
            ];
            expect(await upload(incomplete)).to.include('Loaded 3 receipts');
            expect(text('#totalSpent')).to.equal('$3.00');
            expect(text('#totalPurchases')).to.equal('1');
            expect(text('#mostPurchasedBody')).to.include('$5.00');
            expect(text('#mostPurchasedBody')).not.to.include('undefined');
        });

        if (page.startsWith('dashboard1')) {
            dashboard(path, 'compares unit prices and resets totals on replacement', async ({ upload, text, find }) => {
                expect(await upload([...purchases, {}, receipt('2026-04-10', 12, [
                    {}, item('15', 'Salt', 2), item('15', 'Salt', 4),
                    item('16', 'Pepper', 1), item('17', 'Mint', 1), item('155', 'Fee', 4)
                ]), receipt('2026-05-10', 10, [item('17', 'Mint', 1), item('155', 'Fee', 9)])]))
                    .to.include('Loaded 6 receipts');
                expect(text('#avgPerReceipt')).to.equal('$17.00');
                expect(text('#mostExpensiveBody tr')).to.include('$15.00');
                expect(text('#mostPurchasedBody tr')).to.include('+50.0%');
                expect(text('#priceIncreaseBody')).not.to.include('Salt');
                expect(text('#priceIncreaseBody')).not.to.include('Fee');
                expect(await upload([])).to.include('Loaded 0 receipts');
                expect(text('#avgItemPrice')).to.equal('$0.00');
                expect(text('#avgPerReceipt')).to.equal('$0.00');
                expect(find('#mostPurchasedBody').rows).to.have.length(0);
            });
        } else {
            dashboard(path, 'separates fuel from net merchandise and rewards', async ({ upload, text, change }) => {
                expect(await upload([...purchases, ...fuel])).to.include('Loaded 5 receipts');
                expect(text('#dateRangeTitle')).to.equal('2024 - 2025');
                expect(text('#totalSpent')).to.equal('$80.00');
                expect(text('#refundTotal')).to.equal('$12.00');
                expect(text('#totalRewards')).to.equal('$1.60');
                expect(text('#priceDecreaseBody tr')).to.include('Rice');
                expect(text('#gasTotalSpent')).to.equal('$50.00');
                expect(text('#gasAvgPrice')).to.equal('$3.33');
                if (page === 'dashboard2_peryear') {
                    change('#yearSelect', '2025');
                    expect(text('#dateRangeTitle')).to.equal('2025');
                    expect(text('#totalSpent')).to.equal('$33.00');
                    expect(text('#gasAvgPrice')).to.equal('$4.00');
                    change('#yearSelect', 'all');
                    expect(text('#totalSpent')).to.equal('$80.00');
                }

                expect(await upload([
                    { transactionDate: '2024-06-10', documentType: 'FuelReceipts' },
                    { transactionDate: '2024-06-12', receiptType: 'Gas Station', itemArray: [{}] }
                ])).to.include('Loaded 2 receipts');
                expect(text('#gasVisits')).to.equal('2');
                expect(text('#avgPerReceipt')).to.equal('$0.00');
                expect(text('#gasAvgPrice')).to.equal('$0.00');
            });
        }
    });
}

describe('Legacy comprehensive dashboard', () => {
    const page = 'dashboard_comprehensive';

    dashboard(page, 'nets reversed discounts without changing the original purchase match', async ({ upload, text, tab, click }) => {
        expect(await upload(purchases)).to.equal('Loaded 3 transactions.');
        expect(text('#ov-totalSpent')).to.equal('$80.00');
        expect(text('#ov-refunds')).to.equal('$12.00');
        tab('discounts');
        expect(text('#disc-totalSaved')).to.equal('$0.00');
        expect(text('#disc-topItem')).to.equal('Oats');
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$12.00');
        expect(text('#returnsTable tbody tr')).to.include('3 days');
        expect(text('#ref-netSpend')).to.equal('$80.00');
        tab('products');
        click('#productTable tbody button');
        expect(text('#pd-name')).to.equal('Oats');
        expect(text('#pd-refundTotal')).to.equal('$12.00');
        expect(text('#pd-netSpend')).to.equal('$35.00');
        expect(text('#pd-effectivePrice')).to.equal('$11.67');
        tab('categories');
        click('#categoryListTable tbody td');
        expect(text('#cat-refund')).to.equal('$12.00');
        tab('overview');
        tab('categories');
        expect(text('#cat-title')).to.equal('Category Name');
        click('#categoryListTable tbody td');
        expect(text('#cat-total')).to.equal('$80.00');
    });

    dashboard(page, 'recognizes refund-only imports even without a matching purchase', async ({ upload, text, click, tab, change }) => {
        await upload([receipt('2025-05-15', -12, [
            { itemNumber: '10', unit: -1, amount: -12 },
            item('99', '/10', 3), { itemNumber: '11', amount: -2 }, { itemNumber: '11', amount: -1 }
        ])]);
        await upload();
        expect(text('#ov-refunds')).to.equal('$12.00');
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$9.00');
        expect(text('#ref-totalAdjustments')).to.equal('$3.00');
        expect(text('#returnsTable tbody td:nth-child(3)')).to.equal('-');
        expect(text('#returnsTable tbody td:nth-child(4)')).to.equal('-');
        tab('products');
        change('#productSearch', '10', 'input');
        click('#productTable button');
        expect(text('#pd-refundTotal')).to.equal('$9.00');
        expect(text('#pd-netSpend')).to.equal('-$9.00');
        expect(text('#pd-refundCount')).to.equal('1 Returned');
        change('#productSearch', '11', 'input');
        click('#productTable button');
        expect(text('#pd-refundTotal')).to.equal('$3.00');
        tab('categories');
        click('#categoryListTable tbody td');
        expect(text('#cat-returnRate')).to.equal('0.0%');
        expect(text('#cat-refund')).to.equal('$9.00');
    });

    dashboard(page, 'clears previous price history when viewing a credit without purchases', async ({ upload, text, click, tab, change }) => {
        await upload([
            receipt('2025-02-10', 20, [item('1', 'Plate', 10, 2, 25), item('2', 'Bowl', 10, 2, 25)]),
            receipt('2025-02-12', -18, [
                item('1', 'Plate', -5, -1, 25), item('3', 'Cup', -8, -1, 25), item('2', 'Bowl', -5, -1, 25)
            ])
        ]);
        tab('categories');
        change('#categoryListTable input', 'Kitchen');
        click('#categoryListTable tbody td');
        expect(text('#cat-title')).to.equal('Kitchen');
        expect(text('#cat-returnCount')).to.equal('3');
        tab('products');
        change('#productSort', 'priceDesc');
        click('#productTable button');
        expect(text('#pd-minPrice')).to.equal('$5.00');
        change('#productSort', 'priceAsc');
        click('#productTable button');
        expect(text('#pd-name')).to.equal('Cup');
        expect(text('#pd-minPrice')).to.equal('-');
        expect(text('#pd-frequency')).to.equal('-');
        expect(text('#pd-firstDate')).to.equal('-');
    });

    dashboard(page, 'keeps fuel visits with incomplete pump readings out of average prices', async ({ upload, text, tab }) => {
        const pump = { transactionDate: '2025-05-15', warehouseNumber: 99,
            warehouseName: 'Lake', documentType: 'FuelReceipts' };
        await upload([
            pump, { ...pump, transactionDate: '2025-05-99' }, { ...pump, transactionDateTime: 'bad timestamp',
                itemArray: [{ itemNumber: '33' }], tenderArray: [{}] },
            { ...pump, total: 10, itemArray: [
                { itemNumber: '800599', amount: 10, fuelUnitQuantity: 4, itemUnitPriceAmount: 2.5 }
            ] }
        ]);
        tab('gas');
        expect(text('#gas-visits')).to.equal('4');
        expect(text('#gas-totalSpent')).to.equal('$10.00');
        expect(text('#gas-avgPrice')).to.equal('$2.50');
        tab('payments');
        expect(text('#pay-topMethod')).to.equal('Unknown');
        expect(text('#paymentsTable tbody')).to.include('0.0%');
    });

    dashboard(page, 'supports sparse online records and skips undated orders in filters', async ({ upload, text, tab, click }) => {
        await upload({ metadata: true }, { warehouses: [
            { name: [{ value: 'LAKE' }], address: { territory: 'OR', city: 'Test' } }
        ] }, [
            { orderNumber: 'a', orderedDate: '2025-06-10', orderTotal: 30, shipToAddress: [] },
            { orderNumber: 'b', orderedDate: '2025-06-11', shipToAddress: [] },
            { orderNumber: 'c', orderPlacedDate: '2025-06-12' },
            { orderHeaderId: 'd', orderTotal: 100 }, { orderHeaderId: 'e', shipToAddress: [] },
            { transactionDate: '2025-07-10', warehouseName: 'Lake',
                itemArray: [item('99', '/777', -5)], total: -5 }
        ]);
        expect(text('#ov-onlineCount')).to.equal('3 Orders');
        expect(text('#locationFilter')).to.include('OR (1)');
        expect(text('#ov-onlineSpent')).to.equal('$30.00');
        expect(text('#ov-rewards')).to.equal('$0.60');
        tab('discounts');
        expect(text('#disc-topItem')).to.equal('Item #777');
        expect(text('#disc-totalSaved')).to.equal('$5.00');
        tab('categories');
        click('#categoryListTable tbody td');
        expect(text('#cat-total')).to.equal('$30.00');
        expect(text('#cat-returnRate')).to.equal('0.0%');
    });

    dashboard(page, 'combines online formats and warehouse metadata, then filters by year and location', async ({ upload, click, text, find }) => {
        const sites = { warehouses: [
            { warehouseId: 4, address: { territory: 'WA', city: 'Test' }, name: [{ value: 'NORTH' }] },
            { name: [], address: {} }, {}
        ] };
        const orders = [
            { orderNumber: 1, orderedDate: '2024-05-10', orderTotal: 12,
                orderLineItems: [{ itemNumber: '44', itemDescription: 'Cup' }] },
            { orderHeaderId: 2, orderPlacedDate: '2025-02-14', orderTotal: 22, merchandiseTotal: 20,
                uSTaxTotal1: 2, shipToAddress: [{}, { orderLineItems: [
                    { itemNumber: '45', itemDescription: 'Mug', price: 10, quantity: 2 }
                ] }] },
            { orderNumber: 3, status: 'Cancelled', orderTotal: 150 }, {}
        ];
        expect(await upload(sites, orders, [
            { ...purchases[0], warehouseNumber: 4 }, { ...purchases[1], warehouseState: 'OR' }, purchases[2]
        ])).to.equal('Loaded 5 transactions.');
        expect(text('#ov-totalSpent')).to.equal('$114.00');
        expect(text('#ov-onlineSpent')).to.equal('$34.00');
        expect(text('#locationFilter')).to.include('WA (1)');
        const group = find('#locationFilter .state-content');
        group.previousElementSibling.click();
        expect(group.checkVisibility()).to.equal(false);
        group.previousElementSibling.click();
        expect(group.checkVisibility()).to.equal(true);
        click('#yearDeselectAll');
        click('#yearFilter input[value="2025"]');
        click('#locDeselectAll');
        click('#locationFilter input[value="Online|Costco.Com"]');
        click('#applyFiltersBtn');
        expect(text('#ov-totalSpent')).to.equal('$22.00');
        expect(text('#ov-rewards')).to.equal('$0.40');
        click('#yearSelectAll');
        click('#locSelectAll');
        click('#applyFiltersBtn');
        expect(text('#ov-visits')).to.equal('5');
        click('#themeToggle');
        expect(find('body').dataset.theme).to.equal('light');
        click('#themeToggle');
        expect(find('body').dataset.theme).to.equal('dark');
    });

    dashboard(page, 'searches by ID and name, compares prices and expands annual history', async ({ upload, text, click, find, change, tab }) => {
        await upload([...purchases, receipt('2025-04-15', 18, [item('11', 'Oats', 16), item('15', 'Milk', 2)])]);
        tab('products');
        const firstName = '#productTable tbody td:nth-child(2)';
        for (const [mode, name] of [['count', 'Oats'], ['priceAsc', 'Milk'], ['priceDesc', 'Oats']]) {
            change('#productSort', mode);
            expect(text(firstName)).to.equal(name);
        }
        for (const column of [2, 3]) {
            const header = `#productTable th:nth-child(${column})`;
            click(header);
            const first = text(firstName);
            click(header);
            expect(text(firstName)).not.to.equal(first);
        }
        change('#productSearch', '13', 'input');
        click('#productTable button');
        expect(text('#pd-priceChange')).to.equal('-$4.00');
        change('#productSearch', 'milk', 'input');
        click('#productTable button');
        expect(text('#pd-frequency')).to.equal('One-time purchase');
        change('#productSearch', 'OAT', 'input');
        click('#productTable button');
        expect(text('#pd-priceChange')).to.equal('+$6.00');
        expect(text('#pd-transactionsList summary')).to.include('$46.00');
        const older = find('#pd-transactionsList details:last-child');
        for (const marker of ['▼', '▶']) {
            const toggled = new Promise(resolve => older.addEventListener('toggle', resolve, { once: true }));
            older.querySelector('summary').click();
            await toggled;
            expect(older.querySelector('span').textContent).to.equal(marker);
        }
        tab('price-analysis');
        expect(text('#priceIncreaseTable tbody tr')).to.include('+60.0%');
        expect(text('#priceDecreaseTable tbody tr')).to.include('Rice');
        tab('categories');
        click('#categoryListTable tbody td');
        click('#categoryListTable input');
        change('#categoryListTable input', 'Pantry');
        expect(text('#cat-title')).to.equal('Pantry');
        expect(text('#cat-topProductsTable tbody tr')).to.include('Oats');
    });

    dashboard(page, 'splits card rewards by fuel and merchandise and handles an empty selection', async ({ upload, tab, text, click }) => {
        const visa = amountTender => ({ tenderDescription: 'Costco Visa', amountTender });
        await upload([
            { ...fuel[0], tenderArray: [visa(30)] }, { ...fuel[1], tenderArray: [visa(20)] },
            { ...purchases[0], tenderArray: [visa(40), { tenderDescription: 'Debit', amountTender: 5 }] }
        ]);
        tab('gas');
        expect(text('#gas-totalGallons')).to.equal('15.0');
        expect(text('#gas-avgPrice')).to.equal('$3.33');
        tab('payments');
        expect(text('#pay-total')).to.equal('$95.00');
        expect(text('#pay-topMethod')).to.equal('Costco Visa');
        expect(text('#pay-citiRewards')).to.equal('$2.85');
        expect(text('#paymentsTable tbody tr')).to.include('$2.80');
        tab('overview');
        click('#locDeselectAll');
        click('#applyFiltersBtn');
        expect(text('#ov-visits')).to.equal('0');
        expect(text('#ov-avgVisit')).to.equal('Avg $0.00 / trip');
        tab('payments');
        expect(text('#pay-topMethod')).to.equal('-');
        expect(text('#pay-topMethodAmt')).to.equal('$0.00');
        tab('gas');
        expect(text('#gas-avgPrice')).to.equal('$0.00');
    });

    dashboard(page, 'keeps category actions attached to the correct department after sorting', async ({ upload, tab, click, text, change }) => {
        await upload([receipt('2025-07-11', 30, [item('11', 'Oats', 10, 1, 15), item('22', 'Cup', 20, 1, 30)])]);
        tab('categories');
        click('#categoryListTable th');
        click('#categoryListTable th');
        expect(text('#categoryListTable tbody td')).to.equal('15');
        click('#categoryListTable tbody input');
        change('#categoryListTable tbody input', 'Pantry');
        expect(text('#cat-title')).to.equal('Category Name');
        click('#categoryListTable tbody td');
        expect(text('#cat-title')).to.equal('Pantry');
        expect(text('#cat-total')).to.equal('$10.00');
        expect(text('#cat-topProductsTable tbody')).to.include('Oats');
        click('#categoryListTable tbody tr:last-child td:last-child');
        expect(text('#cat-total')).to.equal('$20.00');
        expect(text('#cat-topProductsTable tbody')).to.include('Cup');
    });

    dashboard(page, 'separates adjustments from returns and counts each reversed coupon only once', async ({ upload, text, tab, click }) => {
        await upload([
            ...purchases, receipt('2025-04-01', 2, [item('22', 'Cup', 2, 1, 20)]),
            receipt('2025-04-02', -21, [
                item('99', '/13', 2), item('13', 'Rice', -8, -1), item('13', 'Rice', -9, -1),
                item('22', 'Cup', -2, -1, 20),
                item('12', 'Tea', -1), item('21', 'Other', -3, -1, '20')
            ])
        ]);
        tab('refunds');
        expect(text('#ref-totalReturned')).to.equal('$32.00');
        expect(text('#ref-totalAdjustments')).to.equal('$1.00');
        expect(text('#adjustmentsTable tbody')).to.include('20% back');
        tab('products');
        click('#productTable tbody tr:last-child button');
        expect(text('#pd-refundTotal')).to.equal('$3.00');
        expect(text('#pd-effectivePrice')).to.equal('$0.00');
    });

    dashboard(page, 'keeps valid files and shows savings beyond the top ten discounts', async ({ upload, text, tab, find }) => {
        const coupons = Array.from({ length: 11 }, (_, i) => item(`D${i}`, `/${100 + i}`, -1));
        const sale = receipt('2025-06-18', 11, [{}, ...coupons, item('100', 'Bread', 22)]);
        expect(await upload('{', [sale, { transactionDateTime: '2024-04-10T12:00:00' }]))
            .to.equal('Loaded 2 transactions.');
        expect(text('#ov-visits')).to.equal('1');
        tab('discounts');
        expect(text('#disc-totalSaved')).to.equal('$11.00');
        expect(text('#disc-avg')).to.equal('$1.00');
        expect(find('#topDiscountsTable tbody').rows).to.have.length(11);
    });

    dashboard(page, 'forecasts distinct visits, merging matching names across item numbers', async ({ upload, text, tab, click, find }) => {
        const bread = item('12345678901', 'Bread', 4);
        const jam = item('21', 'Jam', 3);
        const oil = item('22', 'Oil', 9);
        await upload([
            ...purchases, receipt('2025-05-10', 20, [bread, bread, jam, oil]),
            receipt('2025-05-17', 4, [item('12345678902', 'BREAD', 4)]),
            receipt('2025-06-10', 3, [jam]), receipt('2025-08-10', 9, [oil])
        ]);
        tab('analysis');
        expect(text('#recurringTable tbody')).to.include('31.0 days/unit');
        tab('forecast');
        expect(text('#fc-weeklyTable tbody')).to.include('~7 days');
        expect(text('#fc-weeklyTotal')).to.equal('$6.00');
        expect(text('#fc-monthlyTable tbody')).to.include('Jam');
        expect(text('#fc-quarterlyTable tbody')).to.include('Oil');
        expect(text('#fc-yearlyCount')).to.equal('4');
        click('#fc-weeklyTable tbody td div');
        expect(find('.tab-content.active').id).to.equal('products');
        expect(text('#pd-name')).to.equal('Bread');
        expect(text('#pd-id')).to.equal('#12345678901');
        expect(find('#productDetailPanel').checkVisibility()).to.equal(true);
        click('#yearDeselectAll');
        click('#applyFiltersBtn');
        expect(find('#productDetailPanel').checkVisibility()).to.equal(false);
    });

    dashboard(page, 'distinguishes imminent purchases from later forecasts', async ({ upload, find, text, tab }) => {
        const daysAgo = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
        const eggs = item('1', 'Eggs', 4);
        const soap = item('2', 'Soap', 10);
        await upload([
            receipt(daysAgo(11), 4, [eggs]), receipt(daysAgo(4), 4, [eggs]),
            receipt(daysAgo(35), 10, [soap]), receipt(daysAgo(5), 10, [soap])
        ]);
        tab('forecast');
        expect(text('#fc-weeklyTable tbody')).to.include('Eggs');
        expect(find('#fc-weeklyTable tbody td:nth-child(4)').style.fontWeight).to.equal('bold');
        expect(text('#fc-monthlyTable tbody')).to.include('Soap');
        expect(find('#fc-monthlyTable tbody td:nth-child(4)').style.fontWeight).to.equal('');
    });
});
