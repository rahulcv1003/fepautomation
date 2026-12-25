// Behaviour that existing users rely on: opening the panel never starts a fill,
// the launcher always lets go of the mouse, and saved fields keep their order.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { setup } = require('./builder-fixture.cjs');
const rule = (id, kind, value, fill, extra = {}) => ({ id, name: id, enabled: true, host: '*', path: '/SALES/create-proposal/*', value: fill, locator: { kind, value, type: 'text', count: 1, occurrence: 0, ...extra } });
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await Promise.all([
      (async () => { // Keyboard and typing
        const { page, log } = await setup(browser), popup = page.locator('#fep-popup');
        await page.locator('#fep-launcher').focus();
        await page.keyboard.press('Enter'); await popup.waitFor();
        await page.keyboard.press('Enter'); await popup.waitFor({ state: 'hidden' });
        await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Auto Fill Details', 'Tab moves from the launcher into the panel');
        await page.keyboard.press('Escape');
        await page.locator('[name=notes]').focus(); await page.locator('#fep-launcher').click(); await page.keyboard.type('a b');
        assert.equal(await page.locator('[name=notes]').inputValue(), 'a b', 'Opening the panel leaves the page field focused');
        assert.deepEqual((await log()).filter(entry => !entry.startsWith('notes')), []);
      })(),
      (async () => { // Launcher position, including after the extension was updated
        const { page, inject, errors } = await setup(browser), launcher = page.locator('#fep-launcher');
        const drag = async (x, y) => { const box = await launcher.boundingBox(); await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(x, y, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(250); return launcher.boundingBox(); };
        const moved = await drag(300, 300);
        await page.reload(); await inject();
        await page.waitForFunction(x => Math.abs(document.getElementById('fep-launcher').getBoundingClientRect().x - x) < 2, moved.x);
        await launcher.dblclick(); assert.equal(Math.round((await launcher.boundingBox()).x), Math.round(moved.x), 'Quick clicks do not move it');
        await launcher.click(); await page.getByRole('button', { name: 'Settings', exact: true }).click(); await page.getByRole('button', { name: 'Reset launcher position' }).click();
        assert.notEqual((await launcher.boundingBox()).x, moved.x); await page.keyboard.press('Escape');
        await page.evaluate(() => { chrome.storage.local.set = () => { throw new Error('Extension context invalidated.'); }; });
        const dropped = await drag(500, 400); await page.mouse.move(700, 200, { steps: 4 });
        assert.deepEqual(await launcher.boundingBox().then(box => [Math.round(box.x), Math.round(box.y)]), [Math.round(dropped.x), Math.round(dropped.y)], 'The launcher stays where it was dropped'); assert.deepEqual(errors, []);
      })(),
      (async () => { // Saved order, equal names, and radios with no name or group
        const body = '<label>Child<input name="child"></label><label>Parent<input name="parent"></label><div id="r"><label>Option<input type="radio" value="No"></label><label>Option<input type="radio" value="Yes"></label></div><div id="subsidyEnergyRequirements"></div><script>window.log=[];document.querySelector("[name=parent]").oninput=()=>{document.querySelector("[name=child]").value=""};document.getElementById("subsidyEnergyRequirements").append(document.getElementById("r"));</script>';
        const twin = { ...rule('second', 'name', 'child', 'kept'), name: 'Same' }, gone = { ...rule('first', 'name', 'absent', 'x'), name: 'Same' };
        const radio = { ...rule('radio', 'label', 'Option', 'true', { type: 'radio', count: 2 }) };
        const { page, toast } = await setup(browser, { body, stored: { 'fep-custom-fields-v1': [rule('parent', 'name', 'parent', 'P'), rule('child', 'name', 'child', 'C')] } });
        await page.evaluate(() => FepCustomTools.fillSaved({ silent: true }));
        assert.deepEqual(await page.evaluate(() => ['parent', 'child'].map(name => document.querySelector(`[name=${name}]`).value)), ['P', 'C']);
        await page.evaluate(items => { store['fep-custom-fields-v1'] = items; }, [gone, twin, radio]);
        await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Auto Fill Details', exact: true }).click(); await toast('Autofill finished');
        assert.equal(await page.locator('[name=child]').inputValue(), 'kept', 'A missing rule does not hide another with the same name');
        assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[type=radio]')].map(node => node.checked)), [true, false]);
      })(),
      (async () => { // Works without the builder file
        const { page, errors, toast } = await setup(browser, { files: ['custom-tools.js', 'payment-tools.js', 'request-defaults.js', 'request-tools.js', 'content.js'] });
        await page.locator('#fep-launcher').click(); assert.equal(await page.getByRole('button', { name: 'Customize this page' }).count(), 0);
        await page.getByRole('button', { name: 'Auto Fill Details', exact: true }).click(); await toast('Autofill finished');
        assert.equal(await page.locator('[name=tariff]').inputValue(), '7'); assert.deepEqual(errors, []);
      })()
    ]);
    console.log('PASS: panel keyboard safety, launcher drop/position/reset, saved-field order, same-name rules, ungrouped radios, and running without the builder.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
