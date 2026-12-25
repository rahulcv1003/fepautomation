// Loads the unpacked extension in Chromium. FEP pages are simulated and host lookups are blocked.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { html, root } = require('./builder-fixture.cjs');
const manifest = require('../manifest.json');
const FORM = 'https://uat-fep.freyrenergy.com/SALES/create-proposal/123';
const PAYMENT = 'https://uat-fep.freyrenergy.com/confirm-po/123';
const paymentHtml = '<!doctype html><meta charset="utf-8"><span class="ant-tag">Project ID : 110000001</span><div id="paymentMethod"><div class="ant-card-body"><p>Advance amount: ₹ 25,000</p><button>Record Payment Collection</button></div></div>';

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fep-extension-'));
  // The full Chromium build is needed: the headless shell cannot load extensions.
  const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    const requests = [], errors = [];
    context.on('page', page => { page.setDefaultTimeout(10000); page.on('pageerror', error => errors.push(error.message)); });
    await context.route('**/*', route => { requests.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: route.request().url() === PAYMENT ? paymentHtml : html }); });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
    assert.match(worker.url(), /^chrome-extension:\/\/[a-p]{32}\/background\.js$/);
    // Payment requests are answered here; the worker never reaches the network.
    await worker.evaluate(() => { globalThis.calls = []; globalThis.fetch = async (url, options) => { calls.push({ url, method: options.method, body: options.body, redirect: options.redirect }); return new Response('{"success":true,"message":"Simulated payment"}', { status: 200 }); }; });
    await worker.evaluate(version => chrome.storage.local.set({ 'fep-master-last-seen-version': version, 'fep-crumble-promo-v1': { disabled: true } }), manifest.version);
    const stored = key => worker.evaluate(async name => (await chrome.storage.local.get(name))[name], key);

    const page = await context.newPage(); await page.goto(FORM);
    const launcher = page.locator('#fep-launcher'), drawer = page.locator('#fep-builder');
    await launcher.waitFor();
    // Runs an expression where the content scripts live.
    async function isolated(target, expression) {
      const session = await context.newCDPSession(target), worlds = [];
      session.on('Runtime.executionContextCreated', event => worlds.push(event.context));
      await session.send('Runtime.enable');
      const world = worlds.find(item => item.auxData?.type === 'isolated' && item.origin.startsWith('chrome-extension://'));
      assert(world, 'The extension has its own isolated world');
      const { result, exceptionDetails } = await session.send('Runtime.evaluate', { contextId: world.id, expression, awaitPromise: true, returnByValue: true });
      await session.detach(); assert(!exceptionDetails, exceptionDetails?.text); return result.value;
    }
    assert.equal(await isolated(page, 'typeof FepBuilder.open + typeof FepCustomTools.fillSaved'), 'functionfunction');
    assert.deepEqual(await page.evaluate(() => [typeof FepBuilder, typeof FepCustomTools, typeof globalThis.chrome?.storage]), ['undefined', 'undefined', 'undefined'], 'The page cannot reach the extension');
    assert.equal(await launcher.evaluate(node => getComputedStyle(node).position), 'fixed', 'The manifest stylesheet is applied');

    const open = async () => { await launcher.click(); await page.getByRole('button', { name: 'Customize this page', exact: true }).click(); await drawer.locator('.row').first().waitFor(); };
    await open();
    const row = drawer.locator('.row[data-name="current contract load"]');
    await row.locator('.row-head').click(); await row.getByLabel('My value').check(); await row.getByLabel('Value', { exact: true }).fill('9'); await row.getByRole('button', { name: 'Save', exact: true }).click();
    await drawer.getByText('Your value: 9').waitFor();
    const [rule] = await stored('fep-custom-fields-v1');
    assert.deepEqual([rule.value, rule.host, rule.path], ['9', 'uat-fep.freyrenergy.com', '/SALES/create-proposal/*'], 'Saved in chrome.storage');
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => key.includes('custom-fields'))), false);

    // A second tab is already open when the flow is saved, and picks up its button.
    const second = await context.newPage(); await second.goto(FORM); await second.locator('#fep-launcher').waitFor(); await page.bringToFront();
    await drawer.getByRole('tab', { name: 'Flows' }).click(); await drawer.getByRole('button', { name: 'New flow' }).click(); await drawer.getByLabel('Flow name').fill('Proposal');
    await drawer.getByRole('button', { name: '+ Built-in autofill' }).click(); await drawer.getByRole('button', { name: 'Keep step' }).click();
    await drawer.getByRole('button', { name: '+ Click something' }).click(); await page.locator('#next').click();
    await drawer.getByLabel('Add a button to the page').check(); await drawer.getByRole('button', { name: 'Choose the place' }).click(); await page.getByRole('heading', { name: 'Create proposal' }).click();
    await drawer.getByRole('button', { name: 'Save flow' }).click(); await drawer.getByText('Saved “Proposal”').waitFor();
    await second.locator('[data-fep-flow] button').waitFor(); await second.close();

    await page.reload(); await launcher.waitFor(); await open(); await drawer.getByText('Your value: 9').waitFor(); await drawer.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('[data-fep-flow] button').click(); await page.locator('#fep-api-toast').filter({ hasText: 'Proposal finished' }).waitFor({ timeout: 20000 });
    assert.deepEqual(await page.evaluate(() => log), ['discom:Utility North', 'subsidy:Yes=true', 'load:9', 'phase:1 Phase', 'size:Size for 1 Phase', 'inverter:3', 'roof:5000000', 'flat', 'tariff:7', 'next']);

    // The payment button goes through the background worker.
    await page.goto(PAYMENT); await page.getByRole('button', { name: 'Pay Advance Payment', exact: true }).click();
    await page.locator('#fep-api-toast').filter({ hasText: 'Simulated payment' }).waitFor();
    const calls = await worker.evaluate(() => calls);
    assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://uat-fep-api.freyrenergy.com:444/api/v1/zoho/proformainvoicedetailsfromzoho'); assert.equal(calls[0].method, 'POST'); assert.equal(calls[0].redirect, 'error');
    const payload = JSON.parse(calls[0].body); assert.equal(String(payload.proposal_id), '110000001'); assert.equal(payload.details.paid_amount, 25000);
    const send = message => isolated(page, `chrome.runtime.sendMessage(${JSON.stringify(message)})`);
    const good = { type: 'FEP_PAYMENT_REQUEST', environment: 'uat', endpoint: calls[0].url, body: calls[0].body };
    for (const [change, message] of [[{ endpoint: 'https://example.com/pay' }, /invalid environment or endpoint/], [{ environment: 'constructor' }, /invalid environment or endpoint/], [{ environment: 'production' }, /invalid environment or endpoint/], [{ body: '{}' }, /Invalid payment payload/], [{ headers: { Cookie: 'a=b' } }, /Unsupported payment request header/]]) assert.match((await send({ ...good, ...change })).error, message);
    assert.equal((await worker.evaluate(() => calls)).length, 1, 'Rejected requests are never sent');

    assert(requests.length >= 4 && requests.every(url => [FORM, PAYMENT].includes(url) || url.endsWith('/favicon.ico')), `Only simulated pages were requested: ${requests.join(', ')}`);
    assert.deepEqual(errors, []);
    console.log('PASS: real extension load, isolated scripts, chrome.storage, launcher, saved field and flow after reload, tab sync, and background payment handling with simulated and rejected requests.');
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
