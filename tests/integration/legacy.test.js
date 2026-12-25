import { describe, it, expect } from '../setup.js';

function dashboard(page, title, check) {
    it(title, async function () {
        const frame = document.createElement('iframe');
        frame.width = 1100;
        frame.height = 700;
        frame.src = `${page}.html`;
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
                const status = find('#status');
                const finished = new Promise(resolve => {
                    const observer = new MutationObserver(() => {
                        if (status.textContent === 'Processing...') return;
                        observer.disconnect();
                        resolve(status.textContent);
                    });
                    observer.observe(status, { childList: true });
                });
                input.dispatchEvent(new Event('change', { bubbles: true }));
                return finished;
            }
            function tab(id) {
                click(`button[onclick="switchTab('${id}')"]`);
                expect(find('.tab-content.active').id).to.equal(id);
            }
            await check({ find, text, click, change, upload, tab });
        } finally {
            window.collectFrameCoverage?.(frame.contentWindow);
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
        tab('gas');
        expect(text('#gas-avgPrice')).to.equal('$0.00');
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
        expect(text('#ref-totalReturned')).to.equal('$29.00');
        expect(text('#ref-totalAdjustments')).to.equal('$4.00');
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

    dashboard(page, 'forecasts distinct visits, merging matching names across item numbers', async ({ upload, text, tab }) => {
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
    });
});
