import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const base = '검증원정대';
const added = '지원원정대';
const third = '세번째원정대';
const transfer = '이관검증원정대';
const allocationBase = '이동기준원정대';
const allocationDonor = '이동지원원정대';
const missing = '없는캐릭터';
const errorMessage = '캐릭터를 찾을 수 없습니다. 닉네임을 확인해 주세요.';
const prices = [0, 100, 300, 900, 2700, 8100, 24300, 72900, 218700, 656100, 1968300];

const gem = (type, level, quantity) => ({ type, level, quantity });
const character = (name, gems) => ({ name, itemLevel: '1,790.00', gems, unknown: 0, excluded: 0 });
const rosters = {
  [allocationBase]: [character(allocationBase, [gem('겁화', 10, 10), gem('겁화', 9, 1), gem('작열', 8, 1)])],
  [allocationDonor]: [character(allocationDonor, [gem('작열', 9, 1), gem('겁화', 8, 5)])],
  [base]: [character(base, [gem('겁화', 10, 10), gem('광휘', 9, 1)]), character('장착없음', [])],
  [added]: [character(added, [gem('작열', 9, 2)])],
  [third]: [character(third, [gem('광휘', 1, 2)])],
  [transfer]: [
    {
      ...character(transfer, [
        { ...gem('광휘', 7, 2), adjustment: 'bound8' },
        { ...gem('광휘', 8, 1), adjustment: 'restorable' },
        gem('멸화', 2, 3),
      ]),
      excluded: 1,
      unknown: 2,
    },
    character('동료캐릭터', [gem('겁화', 10, 2), gem('광휘', 9, 1)]),
  ],
};
const runtimeErrors = new WeakMap();

test.beforeEach(async ({ page }) => {
  const errors = [];
  runtimeErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/roster?*', async route => {
    const { searchParams } = new URL(route.request().url());
    const name = searchParams.get('name');
    if (name === missing) await route.fulfill({ status: 404, json: { error: errorMessage } });
    else {
      const characters = rosters[name];
      await route.fulfill({ json: { name, server: '루페온', rosterKnown: true, unavailable: [], characters } });
    }
  });
  await page.route('**/api/gem-prices', route => route.fulfill({ json: { prices, checkedAt: Date.UTC(2026, 11, 7, 3) } }));
  await page.route('**/api/visits?*', route => route.fulfill({ json: { today: 12, total: 345 } }));
  await page.goto('/');
  await expect(page.locator('#visitor-count')).toContainText('345');
});

test.afterEach(async ({ page }) => expect(runtimeErrors.get(page)).toEqual([]));

test('radiant quotes replace both legacy price filters and icons', async ({ page }) => {
  await page.route('**/api/gem-prices', route => route.fulfill({ json: {
    prices, kind: 'radiant', checkedAt: Date.now(),
  } }));
  await page.click('#market-link');
  await expect(page.locator('#market-kind')).toHaveText('광휘');
  await expect(page.locator('#market-types')).toBeHidden();
  await expect(page.locator('#market-rows img[src*="radiant-"]')).toHaveCount(5);
});

test('market tab compares matching minutes, sorts, filters and reuses the same snapshot', async ({ page }, info) => {
  const checkedAt = Date.UTC(2026, 11, 21, 6, 15);
  const hellfire = prices.slice();
  const blaze = prices.slice();
  hellfire[10] += 50000;
  blaze[9] += 1000;
  const previous = prices.slice();
  previous[10] -= 100000;
  previous[9] += 12000;
  let calls = 0;
  await page.route('**/api/gem-prices', route => {
    calls++;
    return route.fulfill({ json: { prices, hellfire, blaze, checkedAt,
      previousClose: { prices, hellfire, blaze },
      yesterday: { prices: previous, hellfire: previous, blaze: previous, checkedAt: checkedAt - 86400000 } } });
  });
  await page.click('#market-link');
  const rows = page.locator('#market-rows tr');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText('10레벨작열');
  await expect(rows.first()).toContainText('+100,000 G');
  await expect(rows.nth(1)).toContainText('−12,000 G');
  await expect(rows.nth(2)).toContainText('보합');
  await expect(page.locator('#market-history')).toContainText('15:15');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.UI_EVIDENCE_DIR) {
    await mkdir(process.env.UI_EVIDENCE_DIR, {recursive: true});
    await page.screenshot({path: join(process.env.UI_EVIDENCE_DIR, info.project.name + '-market.png'), fullPage: true});
  }
  await page.click('[data-kind="hellfire"]');
  await expect(rows.first()).toContainText('2,018,300 G');
  await expect(page.locator('#market-craft')).toContainText('50,000 G 절약');
  await expect(page.locator('.craft-table tbody tr')).toHaveCount(5);
  await expect(page.locator('.craft-table tbody tr').nth(1)).toContainText('9레벨 × 3개');
  await expect(page.locator('.craft-table tbody tr').nth(1)).toContainText('1,968,300 G');
  await expect(page.locator('.craft-table tbody tr').nth(1)).toContainText('−50,000 G');
  await expect(page.locator('.craft-best')).toContainText('9레벨 × 3개');
  await page.click('#market-sort');
  await expect(rows.first()).toContainText('6레벨');
  await page.click('[data-kind="blaze"]');
  await expect(rows.nth(3)).toContainText('657,100 G');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save-market')]);
  expect(file.suggestedFilename()).toBe('보석 시세_작열.png');
  await page.click('#compare-link');
  await expect(page.locator('#market-view')).toBeHidden();
  await page.click('#market-link');
  await expect(rows.nth(3)).toContainText('657,100 G');
  expect(calls).toBe(1);
});

test('market deep link handles errors and missing history without reporting a flat price', async ({ page }) => {
  const checkedAt = Date.UTC(2026, 11, 21, 6, 15);
  let failed = true;
  await page.route('**/api/gem-prices', route => failed ? route.fulfill({ status: 503 })
    : route.fulfill({ json: { prices, checkedAt, firstAt: checkedAt, stale: true } }));
  await page.goto('/#market');
  await expect(page.locator('#market-retry')).toBeVisible();
  failed = false;
  await page.click('#market-retry');
  await expect(page.locator('#market-history')).toContainText('15:15');
  await expect(page.locator('#market-status')).toContainText('마지막 저장');
  await expect(page.locator('#market-rows')).not.toContainText('보합');
  const previous = prices.map(price => price ? price * 2 : null);
  await page.route('**/api/gem-prices', route => route.fulfill({ json: {
    prices, checkedAt, previousClose: { prices: previous }, yesterday: null,
  } }));
  await page.reload();
  await expect(page.locator('#market-history')).toContainText('전일 마감가');
  await expect(page.locator('#market-rows tr').first()).toContainText('▼ 50.00%');
});

async function capture(page, info, name) {
  const board = page.locator('#slots');
  await expect(board.locator('.slot:visible')).toHaveCount(11);
  const rows = await board.evaluate(list => {
    const counts = new Map();
    for (const slot of list.children) counts.set(slot.offsetTop, (counts.get(slot.offsetTop) || 0) + 1);
    return [...counts.values()];
  });
  expect(rows).toEqual(page.viewportSize().width > 920 ? [11] : [6, 5]);
  const overflow = await page.evaluate(() => [
    document.documentElement,
    ...document.querySelectorAll('.slot, .impact-metrics td, .impact-gold > span, .purchase-preview, .purchase-option, .target-options li, .manual-row'),
  ].filter(element => element.clientWidth && element.scrollWidth - element.clientWidth > 1)
    .map(element => element.className || element.tagName));
  expect(overflow, `${name} horizontal overflow`).toEqual([]);
  const dir = process.env.UI_EVIDENCE_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${info.project.name}-${name}.png`), fullPage: true, animations: 'disabled' });
}

async function search(page, name = base) {
  await page.locator('#name').fill(name);
  await page.locator('#search button').click();
}

async function combine(page, name) {
  await page.locator('#combine-name').fill(name);
  await page.locator('#combine-form button').click();
}

test('download calculator and comparison PNGs with selected results', async ({ page }, info) => {
  async function save(tab, name) {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }),
      page.click(`#save-${tab}`),
    ]);
    expect(file.suggestedFilename()).toBe(name + '.png');
    const data = await readFile(await file.path());
    expect(data.toString('ascii', 1, 4)).toBe('PNG');
    expect(data.readUInt32BE(16)).toBeGreaterThanOrEqual(1040);
    expect(data.length).toBeGreaterThan(30000);
    if (process.env.UI_EVIDENCE_DIR) {
      await file.saveAs(join(process.env.UI_EVIDENCE_DIR, `${info.project.name}-${tab}-${data.readUInt32BE(20)}.png`));
    }
    return data.readUInt32BE(20);
  }
  await expect(page.locator('#save-calculator')).toBeHidden();
  await search(page, allocationBase);
  await expect(page.locator('#inventory-count')).toContainText('10.44');
  const compact = await save('calculator', '보석 계산기_' + allocationBase);
  await page.click('#peak-mode');
  await page.selectOption('#peak-count', '2');
  await page.click('#inventory summary');
  await page.click('#purchase-tools > summary');
  await page.click('#breakdown summary');
  expect(await save('calculator', '보석 계산기_' + allocationBase)).toBeGreaterThan(compact);
  await expect(page.locator('#peak-count')).toHaveValue('2');
  await page.click('#compare-link');
  await expect(page.locator('#save-compare')).toBeHidden();
  await page.fill('#compare-b', allocationDonor);
  await page.click('#compare-form button');
  await expect(page.locator('.ten-row')).toContainText('A +9.56개');
  await page.selectOption('#compare-mode', '작열');
  await save('compare', `원정대 비교_${allocationBase}_${allocationDonor}`);
  await expect(page.locator('#compare-mode')).toHaveValue('작열');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('inventory charts and independent A/B comparison by type and conversion', async ({ page }, info) => {
  await search(page, allocationBase);
  await expect(page.locator('#inventory-count')).toHaveText('10광휘 ×10.44');
  await page.locator('#inventory summary').click();
  await expect(page.locator('.ten-total')).toContainText('10.44개');
  await expect(page.locator('.donut')).toContainText('12개');
  await expect(page.locator('.chart-legend')).toContainText('겁화11개');
  await expect(page.locator('.inventory-value')).toContainText('20,557,800 G');
  await expect(page.locator('.inventory-value .mail-trust b')).toHaveText('−20,557,800');
  await capture(page, info, '12-inventory');
  await page.selectOption('#inventory-mode', '작열');
  await expect(page.locator('.ten-total')).toContainText('0.11개');
  await expect(page.locator('.donut')).toContainText('1개');
  await page.click('#compare-link');
  await expect(page.locator('#compare-a')).toHaveValue(allocationBase);
  await page.fill('#compare-b', allocationDonor);
  await page.click('#compare-form button');
  await expect(page.locator('#compare-charts')).toContainText('A +6개');
  await expect(page.locator('.ten-row')).toContainText('A +9.56개');
  await expect(page.locator('.ten-row .duel-cell').last()).toContainText('0.89개');
  await expect(page.locator('.gold-row')).toContainText('A +18,808,200 G');
  await expect(page.locator('.gold-row .mail-trust b')).toHaveText(['−20,557,800', '−1,749,600']);
  await expect(page.locator('.duel-row').filter({ hasText: '8레벨' })).toContainText('B +4개');
  await expect(page.locator('.duel-row').filter({ hasText: '작열' })).toContainText('동일');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.UI_EVIDENCE_DIR) {
    await page.screenshot({ path: join(process.env.UI_EVIDENCE_DIR, `${info.project.name}-13-comparison.png`), fullPage: true });
  }
  await page.selectOption('#compare-mode', '겁화');
  await expect(page.locator('.gold-row')).toContainText('20,339,100 G');
  await expect(page.locator('.gold-row .mail-trust b')).toHaveText(['−20,339,100', '−1,093,500']);
  await page.selectOption('#compare-mode', 'converted');
  await expect(page.locator('.ten-row')).toContainText('A +9.56개');
  await expect(page.locator('#compare-charts')).toContainText('광휘 10레벨');
  await page.click('#calculator-link');
  await expect(page.locator('#score-number')).toHaveText('1,090');
  await expect(page.locator('#combine-impact')).toBeHidden();
  await expect(page.locator('#inventory-mode')).toHaveValue('작열');
  await page.click('#compare-link');
  await page.fill('#compare-b', missing);
  await page.click('#compare-form button');
  await expect(page.locator('#compare-status')).toContainText(errorMessage);
  await expect(page.locator('#compare-result')).toBeHidden();
});

test('comparison handles missing prices, partial rosters, legacy materials and bound gems', async ({ page }) => {
  await page.route('**/api/gem-prices', route => route.fulfill({ status: 503 }));
  await page.goto('/#compare');
  await page.fill('#compare-a', transfer);
  await page.fill('#compare-b', added);
  await page.click('#compare-form button');
  await expect(page.locator('.gold-row')).toContainText('시세 미확인');
  await expect(page.locator('.gold-row .mail-trust')).toHaveCount(0);
  await expect(page.locator('.ten-row')).toContainText('10광휘 환산');
  await expect(page.locator('.roster-caption').first()).toContainText('미확인 2개 제외');
  await expect(page.locator('#compare-charts')).toContainText('귀속 광휘 8레벨');
  await page.selectOption('#compare-mode', '광휘');
  await expect(page.locator('.duel-row').filter({hasText: '8레벨'})).toContainText('A +3개');
  await page.selectOption('#compare-mode', 'converted');
  await expect(page.locator('.duel-row').filter({hasText: '광휘 7레벨'})).toContainText('A +2개');
  await expect(page.locator('.duel-row').filter({hasText: '광휘 1레벨'})).toContainText('A +1개');
  await page.fill('#compare-b', transfer);
  await page.click('#compare-form button');
  await expect(page.locator('#compare-status')).toContainText('서로 다른 원정대');
});

test('initial screen and example loadout', async ({ page }, info) => {
  await expect(page.locator('h1')).toHaveText('내 원정대 보석으로 어디까지 채울까?');
  const koreanFontLoaded = await page.evaluate(async () => {
    const faces = await document.fonts.load('700 30px "Noto Sans KR UI"', '원정대 보석');
    return faces.some(face => face.status === 'loaded');
  });
  expect(koreanFontLoaded).toBe(true);
  await expect(page.locator('#coverage')).toHaveText('0 / 11');
  await expect(page.locator('#slots .empty')).toHaveCount(11);
  await expect(page.locator('#slots')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#primary-score')).toBeHidden();
  await capture(page, info, '01-home');
  await page.locator('#demo').click();
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
  await expect(page.locator('#combine')).toBeHidden();
  await capture(page, info, '02-example');
});

test('shared board uses official gem icons, blocks sibling merges and supports manual stars', async ({ page }, info) => {
  const name = '공용대표';
  let queries = 0;
  await page.route('**/api/roster?*', route => {
    queries++;
    return route.fulfill({ json: { name, shared: true, members: [name, '공용부캐'], server: '루페온',
      rosterKnown: true, unavailable: [], characters: [character(name, [gem('성휘', 11, 6), gem('성휘', 12, 1), gem('광휘', 10, 4)])] } });
  });
  await search(page, name);
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
  await expect(page.locator('#score-number')).toHaveText('1,175');
  await expect(page.locator('#inventory-count')).toHaveText('10광휘 ×28');
  await expect(page.locator('#slots img[src$="star-12.png"]')).toHaveCount(1);
  await expect(page.locator('#slots img[src$="star-11.png"]')).toHaveCount(6);
  await expect(page.locator('#slots img[src$="radiant-10.png"]')).toHaveCount(4);
  await expect(page.locator('#summary')).toContainText('공용 슬롯');
  await page.click('#combine > summary');
  await combine(page, '공용부캐');
  await expect(page.locator('#combine-status')).toContainText('한 번만');
  expect(queries).toBe(1);
  await page.click('#inventory > summary');
  await page.selectOption('#inventory-mode', '성휘');
  await expect(page.locator('#inventory-charts')).toContainText('성휘 12레벨');
  await page.click('#manual-link');
  const row = page.locator('.manual-row').first();
  await row.locator('select').first().selectOption('성휘');
  await expect(row.locator('select').last().locator('option')).toHaveText(['11레벨', '12레벨']);
  await row.locator('select').last().selectOption('12');
  await expect(row.locator('img')).toHaveAttribute('src', /star-12.png/);
  await expect.poll(() => page.locator('#slots img, .manual-row img, #rules img').evaluateAll(images =>
    images.every(img => img.complete && img.naturalWidth === 64))).toBe(true);
  await capture(page, info, 'shared-board');
});

test('roster, source gems, recent search, peak minimum, purchase targets', async ({ page }, info) => {
  await search(page);
  await expect(page.locator('#score-number')).toHaveText('1,090');
  await expect(page.locator('#gold-total')).toHaveText('20,339,100 G');
  await expect(page.locator('#gold-trust b')).toHaveText('−20,339,100');
  await expect(page.locator('#plan > div')).toHaveText(['광휘 10레벨×10', '광휘 9레벨×1']);
  await expect(page.locator('#slots')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#slots .slot-rank:visible')).toHaveCount(11);
  await page.locator('.valuation summary').click();
  await expect(page.locator('#gold-breakdown')).toBeVisible();
  await expect(page.locator('#score-scope')).toContainText('균등 배분');
  await page.locator('.valuation summary').click();
  await expect(page.locator('#recent-list button')).toHaveText(base);
  await page.locator('#breakdown > summary').click();
  await expect(page.locator('#roster-list')).toContainText('아이템 Lv. 1,790.00');
  await expect(page.locator('#roster-list')).not.toContainText('장착없음');
  await capture(page, info, '03-result');

  await page.getByText('추천 구매와 목표 보석 계산', { exact: true }).click();
  await expect(page.locator('#purchase-upgrade .purchase-rank strong')).toHaveText(['광휘 9레벨', '광휘 10레벨']);
  await expect(page.locator('#purchase-options li').first().locator('.purchase-icons img')).toHaveAttribute('src', /radiant-/);
  await page.locator('#target-rank').selectOption('11');
  await expect(page.locator('#target-visual')).toContainText('성휘 11레벨');
  await expect(page.locator('#target-ready')).toHaveText('0/11슬롯');
  await expect(page.locator('#target-after-slots .added')).toHaveCount(11);
  await page.locator('#target-rank').selectOption('9');
  await expect(page.locator('#target-after-label')).toHaveText('이미 목표 달성');
  await expect(page.locator('#target-after-slots .added')).toHaveCount(0);
  await expect(page.locator('#target-options li')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('#target-rank').selectOption('10');
  await expect(page.locator('#target-visual')).toContainText('광휘 10레벨');
  await expect(page.locator('#target-ready')).toHaveText('10/11슬롯');
  await expect(page.locator('#target-current-slots .ready')).toHaveCount(10);
  await expect(page.locator('#target-after-count')).toHaveText('11/11슬롯');
  const arrivingSlot = page.locator('#target-after-slots .added');
  await expect(arrivingSlot).toHaveCount(1);
  await expect(arrivingSlot).toHaveCSS('animation-name', 'target-slot-appear');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(arrivingSlot).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#target-options')).toContainText('최소 구매 수량');
  await expect(page.locator('#target-options .mail-trust b').first()).toHaveText('−1,968,300');
  await expect(page.locator('#purchase-options')).toContainText('+10점');
  await page.locator('#target-more > summary').click();
  await expect(page.locator('#target-extra li').first()).toBeVisible();
  const purchaseImages = page.locator('#purchase-tools .purchase-icons img');
  await expect.poll(() => purchaseImages.evaluateAll(images => images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
  await capture(page, info, '04-purchase');

  await page.locator('#peak-mode').check();
  await page.locator('#peak-minimum').selectOption('10');
  await expect(page.locator('#coverage')).toHaveText('10 / 11');
  await expect(page.locator('#slots .empty')).toHaveCount(1);
  await expect(page.locator('#score-number')).toHaveText('1,000');
  await page.locator('#peak-mode').uncheck();
  await page.evaluate(name => {
    const names = Array.from({ length: 19 }, (_, index) => `이전캐릭터${index + 1}`);
    localStorage.setItem('loa-gem-roster:recent-searches', JSON.stringify([...names, name]));
  }, base);
  await page.reload();
  await expect(page.locator('#recent-list button')).toHaveCount(20);
  await page.locator('#recent-list button').last().click();
  await expect(page.locator('#score-number')).toHaveText('1,090');
});

test('conversion table keeps characters in view during touch and mouse scrolling', async ({ page }, info) => {
  await expect(page.locator('#rules a')).toHaveAttribute('href', 'https://lostark.game.onstove.com/News/Notice/Views/13623');
  await search(page, transfer);
  await expect(page.locator('#summary')).toContainText('귀속 광휘 8레벨 → 거래 가능 광휘 7레벨');
  await expect(page.locator('#summary')).toContainText('불명 2개 제외');
  await page.locator('#breakdown > summary').click();
  const table = page.locator('#roster-list');
  await expect(table.locator('thead th')).toHaveText(['캐릭터', '이관 전', '계산 반영', '수량']);
  await expect(table.locator('tbody')).toHaveCount(2);
  await expect(table).toContainText('거래 불가 제외 1개 · 확인 불가 2개');
  const bound = table.locator('tbody tr').filter({ hasText: '귀속 광휘 8레벨' });
  await expect(bound).toContainText('거래 가능 광휘 7레벨');
  await expect(bound.locator('.roster-gem img').first()).toHaveAttribute('src', /radiant-8\.png$/);
  await expect(bound.locator('.roster-gem img').last()).toHaveAttribute('src', /radiant-7\.png$/);
  await expect(bound.locator('.roster-quantity')).toHaveText('2개');
  await expect(table).toContainText('복원 후 거래 가능 광휘 8레벨');
  await expect(table).toContainText('이관 전 합성 재료');
  await expect(table).toContainText('그대로 반영');
  await capture(page, info, '09-transfer-table');

  if (info.project.name === 'desktop') await page.setViewportSize({ width: 520, height: 900 });
  const scroll = page.locator('#roster-scroll');
  await expect(scroll).toHaveAttribute('data-scrollable', '');
  await scroll.scrollIntoViewIfNeeded();
  const box = await scroll.boundingBox();
  const pinned = table.locator('tbody .roster-character').first();
  const pinnedX = (await pinned.boundingBox()).x;
  const x = Math.round(box.x + box.width - 24);
  const y = Math.round(box.y + 40);
  if (info.project.name === 'desktop') {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 140, y, { steps: 8 });
    await page.mouse.up();
  } else {
    const touch = await page.context().newCDPSession(page);
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const distance of [24, 56, 96, 140]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await touch.detach();
    }
  }
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  expect((await pinned.boundingBox()).x).toBeCloseTo(pinnedX, 0);
  await capture(page, info, '10-transfer-scrolled');
});

test('combined stock, source transfer, duplicate rejection and removal', async ({ page }, info) => {
  await search(page);
  await expect(page.locator('#score-number')).toHaveText('1,090');
  await page.locator('#combine > summary').click();
  await combine(page, added);
  await expect(page.locator('#impact-score td').last()).toHaveText('+10점');
  await expect(page.locator('#impact-gold [data-value]').last()).toHaveText('+1,312,200');
  await expect(page.locator('#transfer-total')).toHaveText('총 2개');
  await expect(page.locator('#impact-roster-list')).toContainText('작열 9레벨 ×2');
  await expect(page.locator('#slots .contributed')).toHaveCount(1);
  await combine(page, added);
  await expect(page.locator('#combine-status')).toContainText('한 번만 집계');
  await combine(page, third);
  await expect(page.locator('#impact-roster-list')).toContainText('11슬롯 재현에 필요한 보석 없음');
  await expect(page.locator('#impact-roster-list .transfer-keep').last()).toContainText('광휘 1레벨 ×2');
  await expect(page.locator('.transfer-move .mail-trust b')).toHaveText(['−1,312,200', '0']);
  await expect(page.locator('#leftover-count')).toHaveText('0개');
  await page.locator('#combine-impact details > summary').click();
  await page.locator('#combine-link').click();
  await expect(page.locator('#impact-title')).toBeFocused();
  await capture(page, info, '05-comparison');
  await page.locator('#combined-rosters .remove-roster').first().click();
  await expect(page.locator('#score-number')).toHaveText('1,090');
  await page.locator('#combined-rosters .remove-roster').first().click();
  await expect(page.locator('#combine-impact')).toBeHidden();
});

test('exact transfer and untouched remainder with persistent favorite lookups', async ({ page }, info) => {
  await search(page, allocationBase);
  await page.locator('#favorite-current').click();
  await expect(page.locator('#favorite-current')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#combine > summary').click();
  await combine(page, allocationDonor);
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
  await expect(page.locator('#score-number')).toHaveText('1,100');
  await expect(page.locator('#transfer-total')).toHaveText('총 3개');
  await expect(page.locator('#transfer-cost .mail-trust b')).toHaveText('−1,093,500');
  await expect(page.locator('.transfer-move')).toContainText('작열 9레벨 ×1');
  await expect(page.locator('.transfer-move')).toContainText('겁화 8레벨 ×2');
  await expect(page.locator('.transfer-keep')).toContainText('겁화 8레벨 ×3');
  await expect(page.locator('#leftover-count')).toHaveText('0개');
  await page.locator('#combined-rosters .favorite-button').click();
  await expect(page.locator('#favorite-list .favorite-chip')).toHaveCount(2);
  await capture(page, info, '11-transfer-remainder');
  await page.reload();
  await expect(page.locator('#favorite-list .favorite-chip')).toHaveCount(2);
  await page.locator('#favorite-list').getByRole('button', { name: allocationBase, exact: true }).click();
  await expect(page.locator('#favorite-current')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#combine > summary').click();
  await page.locator('#combine-favorite').selectOption(allocationDonor);
  await expect(page.locator('#combine-name')).toHaveValue(allocationDonor);
  await page.locator('#combine-form button').click();
  await expect(page.locator('.transfer-keep')).toContainText('겁화 8레벨 ×3');
  await page.locator('#favorite-list').getByRole('button', { name: `${allocationDonor} 즐겨찾기 삭제` }).click();
  await expect(page.locator('#combined-rosters .favorite-button')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#favorite-current').click();
  await expect(page.locator('#favorites')).toBeHidden();
  await page.reload();
  await expect(page.locator('#favorites')).toBeHidden();
});

test('limit priority to two gems and balance nine without losing slots', async ({ page }, info) => {
  await page.locator('#manual-link').click();
  await page.locator('#rows input').first().fill('27');
  await page.locator('#manual-form button[type="submit"]').click();
  const count = page.locator('#peak-count');
  await expect(count).toBeHidden();
  await page.locator('#peak-mode').check();
  await expect(count).toHaveValue('11');
  await expect(page.locator('#slots .high')).toHaveCount(3);
  await count.selectOption('2');
  await expect(page.locator('#peak-hint')).toContainText('나머지 9개');
  await expect(page.locator('#slots')).toBeVisible();
  await expect(page.locator('#slots .priority .slot-name')).toHaveText(['성휘 12레벨', '성휘 12레벨']);
  await expect(page.locator('#slots .high:not(.priority)')).toHaveCount(3);
  await expect(page.locator('#score-number')).toHaveText('1,160');
  await expect(page.locator('#purchase-options')).toContainText('1,170점');
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
  await capture(page, info, '10-peak-count');
  await page.locator('#peak-minimum').selectOption('11');
  await expect(page.locator('#coverage')).toHaveText('9 / 11');
  await expect(page.locator('#peak-hint')).toContainText('나머지 7개');
  await page.locator('#peak-mode').uncheck();
  await expect(count).toBeHidden();
  await expect(page.locator('#slots .priority')).toHaveCount(0);
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
  await expect(page.locator('#score-number')).toHaveText('1,180');
});

test('fixed rank preserves higher gems, fills exactly the selected rank and updates purchase and transfer plans', async ({ page }, info) => {
  await search(page, allocationBase);
  await expect(page.locator('#scope')).toContainText(allocationBase);
  await page.locator('#fixed-rank').selectOption('8');
  await expect(page.locator('#result-title')).toHaveText('광휘 8레벨 고정');
  await expect(page.locator('#coverage')).toHaveText('1 / 11');
  await expect(page.locator('#leftover-list')).toContainText('광휘 10레벨 ×10');
  await expect(page.locator('#score-number')).toHaveText('80');
  await expect(page.locator('#target-rank')).toHaveValue('8');
  await expect(page.locator('#target-ready')).toHaveText('1/11슬롯');
  await page.locator('#combine > summary').click();
  await combine(page, allocationDonor);
  await expect(page.locator('#coverage')).toHaveText('6 / 11');
  await expect(page.locator('.transfer-move')).toContainText('겁화 8레벨 ×5');
  await expect(page.locator('.transfer-keep')).toContainText('작열 9레벨 ×1');
  await expect(page.locator('#target-ready')).toHaveText('6/11슬롯');
  await capture(page, info, 'fixed-rank');
  await page.locator('#peak-mode').check();
  await expect(page.locator('#fixed-rank')).toHaveValue('');
  await expect(page.locator('#coverage')).toHaveText('11 / 11');
});

test('invalid lookup, manual rows, calculation and reset', async ({ page }, info) => {
  await search(page, missing);
  await expect(page.locator('#message')).toHaveText(errorMessage);
  await capture(page, info, '06-error');
  await page.locator('#manual-link').click();
  await expect(page.locator('#rows input').first()).toBeFocused();
  await page.locator('#rows input').first().fill('11');
  await page.locator('#add').click();
  await page.locator('#rows input').last().fill('3');
  await page.getByRole('button', { name: '이 보석 줄 삭제' }).last().click();
  const levelFits = await page.getByLabel('보석 레벨').evaluate(select => {
    const naturalSize = select.cloneNode(true);
    naturalSize.style.cssText = 'position:absolute;width:max-content;visibility:hidden';
    select.after(naturalSize);
    const fits = naturalSize.offsetWidth <= select.offsetWidth;
    naturalSize.remove();
    return fits;
  });
  expect(levelFits).toBe(true);
  await page.locator('#manual-form button[type="submit"]').click();
  await expect(page.locator('#score-number')).toHaveText('1,100');
  await expect(page.locator('#manual-status')).toContainText('11개 적용');
  await expect(page.locator('#message')).toBeHidden();
  await capture(page, info, '07-manual');
  await page.locator('#reset').click();
  await expect(page.locator('#coverage')).toHaveText('0 / 11');
  await expect(page.locator('#slots .empty:visible')).toHaveCount(11);
});

test('keyboard result focus and price failure preserve a usable loadout', async ({ page }, info) => {
  await page.route('**/api/gem-prices', route => route.fulfill({ status: 503 }));
  await page.locator('#name').fill(base);
  await page.locator('#name').press('Enter');
  await expect(page.locator('#result-title')).toBeFocused();
  await expect(page.locator('#gold-total')).toHaveText('시세 확인 불가');
  await expect(page.locator('#gold-trust')).toBeEmpty();
  await expect(page.locator('#score-number')).toHaveText('1,090');
  await page.keyboard.press('Tab');
  await expect(page.locator('#peak-mode')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#peak-minimum')).toBeVisible();
  await capture(page, info, '08-no-prices');
});
