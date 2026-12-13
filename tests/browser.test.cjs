// Kiểm tra giao diện bằng Playwright (tùy chọn, cần cài Playwright + trình duyệt).
// Khởi động server trước: python serve.py --no-open ; rồi: node tests/browser.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const out = path.resolve(__dirname, '../test-results');
  fs.mkdirSync(out, { recursive: true });
  const channel = process.env.DASHBOARD_BROWSER_CHANNEL;
  const browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(process.env.DASHBOARD_TEST_URL || 'http://127.0.0.1:8763', { waitUntil: 'networkidle' });

  // Mặc định: 81 hãng, Emirates, ngưỡng 10, sáu thẻ KPI
  assert.equal(await page.locator('#airlineSelect option').count(), 81);
  assert.equal(await page.inputValue('#airlineSelect'), 'Emirates');
  assert.equal(await page.locator('#minimumValue').innerText(), '10');
  assert.equal(await page.locator('.metric').count(), 6);
  assert.match(await page.locator('#dataLabel').innerText(), /61\.183 review/);
  assert.equal(await page.locator('#groupCount').innerText(), '81');

  // Tooltip và chọn hãng bằng cách nhấn chấm
  await page.locator('g.mark[aria-label^="Singapore Airlines, Ghế ngồi"]').hover();
  await page.locator('#tooltip').waitFor({ state: 'visible' });
  assert.match(await page.locator('#tooltip').innerText(), /Singapore Airlines/);
  await page.locator('g.mark[aria-label^="Singapore Airlines, Ghế ngồi"]').click();
  assert.equal(await page.inputValue('#airlineSelect'), 'Singapore Airlines');

  // Ba kiểu biểu đồ
  await page.locator('#viewMode').selectOption('unit');
  assert.match(await page.locator('#chartDescription').innerText(), /khoảng rộng 0,1/);
  await page.locator('#viewMode').selectOption('box');
  assert.match(await page.locator('#chartDescription').innerText(), /Hộp/);

  // Nhóm so sánh: First Class, ngưỡng cao làm hãng chọn bị loại ở vài tiêu chí
  await page.locator('#cabinSelect').selectOption({ label: 'First Class' });
  await page.locator('#minimum').fill('8');
  await page.locator('#minimum').dispatchEvent('input');
  assert.equal(await page.locator('#minimumValue').innerText(), '50');
  assert.ok(Number(await page.locator('#groupCount').innerText()) < 81);

  // Ngưỡng tối đa: không còn hãng nào
  await page.locator('#minimum').fill('18');
  await page.locator('#minimum').dispatchEvent('input');
  assert.ok(await page.locator('#emptyChart').isVisible());

  // Đặt lại, bảng, tìm kiếm, sắp xếp, xuất CSV
  await page.locator('#reset').click();
  assert.equal(await page.inputValue('#airlineSelect'), 'Emirates');
  await page.locator('#tableSearch').fill('qatar');
  assert.equal(await page.locator('#rankingBody tr').count(), 1);
  await page.locator('#tableSearch').fill('');
  await page.locator('th[data-sort="entertainment"]').click();
  assert.match(await page.locator('#rankingBody tr').first().innerText(), /^1\s/);
  const dl = page.waitForEvent('download');
  await page.locator('#exportButton').click();
  assert.equal((await dl).suggestedFilename(), 'airline-peer-summary.csv');

  await page.locator('#helpButton').click();
  assert.ok(await page.locator('#helpDialog').isVisible());
  await page.keyboard.press('Escape');
  await page.screenshot({ path: path.join(out, 'desktop.png'), fullPage: true });

  // Mở trực tiếp tệp HTML, không cần server
  const offline = await browser.newPage();
  offline.on('pageerror', (e) => errors.push(e.message));
  await offline.goto('file:///' + path.resolve(__dirname, '../dist/index.html').replace(/\\/g, '/'));
  assert.equal(await offline.locator('.metric').count(), 6);

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('Browser checks passed. Screenshot:', out);
})().catch((e) => { console.error(e); process.exit(1); });
