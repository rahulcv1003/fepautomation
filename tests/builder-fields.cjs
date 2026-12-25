// Fields tab: every control type with every mode it offers, then a real Auto Fill Details run.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { setup, html } = require('./builder-fixture.cjs');
const item = (label, name) => `<div class="ant-form-item"><div class="ant-form-item-label"><label>${label}</label></div><input name="${name}"></div>`;
const EXTRA = ['mobile', 'email', 'pan', 'number', 'dmy', 'slash', 'iso', 'text'];
const body = html.replace('<div id="extra"', EXTRA.map(name => item(`Extra ${name}`, `x-${name}`)).join('') + '<div id="extra"');
const day = offset => { const date = new Date(); date.setDate(date.getDate() + offset); return { d: String(date.getDate()).padStart(2, '0'), m: String(date.getMonth() + 1).padStart(2, '0'), y: String(date.getFullYear()) }; };

function driver(t) {
  const { page } = t, drawer = page.locator('#fep-builder');
  const row = (label, nth = 0) => drawer.locator(`.row[data-name="${label.toLowerCase()}"]`).nth(nth);
  const api = {
    page, drawer, row,
    status: text => drawer.getByRole('status').filter({ hasText: text }).waitFor(),
    state: (label, nth) => row(label, nth).locator('small').textContent(),
    async open() { await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Customize this page', exact: true }).click(); await row('DISCOM').waitFor(); },
    close: () => drawer.getByRole('button', { name: 'Close', exact: true }).click(),
    async edit(label, mode, nth = 0) { await row(label, nth).locator('.row-head').click(); if (mode) await row(label, nth).getByRole('radio', { name: mode, exact: true }).check(); return row(label, nth); },
    async save(label, nth = 0) { await row(label, nth).getByRole('button', { name: 'Save', exact: true }).click(); await drawer.locator('.row.open').waitFor({ state: 'detached' }); await api.status(new RegExp(`“${label.replace(/[/]/g, '\\/')}”`)); },
    async set(label, mode, fill, nth = 0) { const box = await api.edit(label, mode, nth); if (fill) await fill(box); await api.save(label, nth); },
    async autofill(result = 'Autofill finished') {
      await page.evaluate(() => { document.getElementById('fep-api-toast')?.remove(); log.length = 0; });
      await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Auto Fill Details', exact: true }).click();
      await t.toast(result); return t.log();
    },
    value: name => page.locator(`[name="${name}"]`).inputValue(),
    chosen: id => page.locator(`[data-testid=${id}] .ant-select-selection-item`).textContent()
  };
  return api;
}
const value = text => box => box.getByLabel(/^(Value|Option text)$/).fill(text);
const generate = (kind, fields = {}) => async box => {
  await box.getByLabel('Generate', { exact: true }).last().selectOption(kind);
  for (const [label, content] of Object.entries(fields)) { const node = box.getByLabel(label); if (await node.evaluate(el => el.tagName) === 'SELECT') await node.selectOption(content); else await node.fill(content); }
};

async function myValues(browser) {
  const t = await setup(browser), ui = driver(t), { page } = t;
  await ui.open();
  const modes = async label => { const box = await ui.edit(label); const names = await box.locator('fieldset label').allTextContents(); await ui.row(label).locator('.row-head').click(); return names; };
  assert.deepEqual(await modes('Grid tariff'), ['Built-in behaviour', 'My value', 'Generate', 'Leave it alone']);
  assert.deepEqual(await modes('DISCOM'), ['Built-in behaviour', 'My value', 'Choose for me', 'Leave it alone']);
  assert.deepEqual(await modes('Terms accepted'), ['Built-in behaviour', 'My value', 'Leave it alone']);
  assert.deepEqual(await modes('Subsidy'), ['Built-in behaviour', 'My value', 'Leave it alone']);
  assert.equal(await ui.row('Pincode').count(), 1);
  assert.equal(await ui.drawer.locator('.row[data-name="pincode"]').count(), 2, 'Repeated labels each get a row');

  await ui.set('Current Contract Load', 'My value', value('9'));
  await ui.set('Notes', 'My value', async box => { assert.equal(await box.getByLabel('Value', { exact: true }).evaluate(el => el.tagName), 'TEXTAREA'); await value('Line one\nLine two')(box); });
  await ui.set('Visit date', 'My value', value('2027-02-03'));
  await ui.set('Terms accepted', 'My value', box => box.getByLabel('Set it to').selectOption('true'));
  await ui.set('Subsidy', 'My value', box => box.getByLabel('Option to select').selectOption({ label: 'No' }));
  assert.equal(await ui.state('Subsidy'), 'Your value: No');
  await ui.set('Current Grid/Home Phase', 'My value', async box => {
    await box.getByRole('button', { name: 'Show options' }).click();
    const list = box.getByLabel('Options on this page');
    await list.waitFor();
    assert.deepEqual(await list.locator('option').allTextContents(), ['Choose an option…', '1 Phase', '3 Phase']);
    assert.equal(await ui.chosen('phase'), '', 'Reading options must not choose one');
    await list.selectOption('3 Phase');
  });
  await ui.set('Pincode', 'My value', value('500019'), 0);
  await ui.set('Pincode', 'My value', value('600001'), 1);
  const stored = await t.rules();
  assert.equal(stored.length, 8);
  assert(stored.every(rule => rule.enabled && rule.host === 'uat-fep.freyrenergy.com' && rule.path === '/SALES/create-proposal/*' && rule.mode === undefined));
  assert.deepEqual(stored.filter(rule => rule.name === 'Pincode').map(rule => [rule.locator.count, rule.locator.occurrence, rule.value]), [[2, 0, '500019'], [2, 1, '600001']]);
  assert.deepEqual(await t.log(), [], 'Saving a choice must not change the page');

  await page.reload(); await t.inject(); await ui.open();
  assert.equal(await ui.state('Current Contract Load'), 'Your value: 9', 'Choices survive a reload');
  assert.equal(await ui.state('Current Grid/Home Phase'), 'Your value: 3 Phase');
  assert.equal(await ui.state('Pincode', 1), 'Your value: 600001');
  await ui.close();
  const log = await ui.autofill();
  assert.equal(await ui.value('load'), '9'); assert.equal(await ui.value('notes'), 'Line one\nLine two'); assert.equal(await ui.value('visit'), '2027-02-03');
  assert(await page.locator('[name=agree]').isChecked()); assert(await page.locator('[name=subsidy][value=No]').isChecked());
  assert.deepEqual(await page.locator('.pin').evaluateAll(nodes => nodes.map(node => node.value)), ['500019', '600001']);
  assert.equal(await ui.chosen('phase'), '3 Phase'); assert.equal(await ui.chosen('size'), 'Size for 3 Phase');
  assert.equal(await ui.value('roof'), '5000000', 'Fields without a choice keep the built-in value');
  assert.deepEqual(log.slice(0, 11), ['discom:Utility North', 'subsidy:No=true', 'load:9', 'phase:3 Phase', 'size:Size for 3 Phase', 'inverter:3', 'roof:5000000', 'flat', 'pin:500019', 'pin:600001', 'tariff:7'], 'Each choice is used at its own turn, and built-in defaults are never typed first');
  assert.deepEqual(log.slice(11).sort(), ['agree:on=true', 'notes:Line one\nLine two', 'visit:2027-02-03'], 'Fields after the last built-in step are filled once each');

  // Pause keeps everything but uses built-in values; resume brings choices back.
  await ui.open(); await ui.drawer.getByRole('button', { name: 'Pause customizations' }).click(); await ui.status('Paused'); await ui.close();
  await ui.autofill(); assert.equal(await ui.value('load'), '4'); assert.equal((await t.rules()).length, 8);
  await ui.open(); await ui.drawer.getByRole('button', { name: 'Resume customizations' }).click(); await ui.status('on again');
  // Built-in behaviour removes the choice; Undo restores it.
  await ui.set('Current Contract Load', 'Built-in behaviour');
  assert.equal((await t.rules()).some(rule => rule.name === 'Current Contract Load'), false);
  await ui.drawer.getByRole('button', { name: 'Undo' }).click(); await ui.status('Restored');
  assert.equal((await t.rules()).find(rule => rule.name === 'Current Contract Load').value, '9');
  await ui.set('Current Contract Load', 'My value', value('12')); await ui.drawer.getByRole('button', { name: 'Undo' }).click(); await ui.status('Restored');
  assert.equal((await t.rules()).find(rule => rule.name === 'Current Contract Load').value, '9', 'Undo of an edit returns the earlier value');
  await ui.set('Grid tariff', 'My value', value('8')); await ui.drawer.getByRole('button', { name: 'Undo' }).click(); await ui.status('Undone');
  assert.equal((await t.rules()).length, 8, 'Undo of a new choice removes it');
  await ui.set('Current Contract Load', 'Built-in behaviour'); await ui.set('Current Grid/Home Phase', 'Built-in behaviour'); await ui.set('Subsidy', 'Built-in behaviour'); await ui.close();
  await ui.autofill();
  assert.equal(await ui.value('load'), '4'); assert.equal(await ui.chosen('phase'), '1 Phase'); assert(await page.locator('[name=subsidy][value=Yes]').isChecked());
  assert.deepEqual(t.errors, []);
}

async function generated(browser) {
  const t = await setup(browser, { body, stored: { 'fep-master-user-name': 'Asha' } }), ui = driver(t), { page } = t;
  await ui.open();
  await ui.set('Notes', 'Generate', generate('name'));
  await ui.set('Extra mobile', 'Generate', generate('mobile'));
  await ui.set('Extra email', 'Generate', generate('email'));
  await ui.set('Extra pan', 'Generate', generate('pan'));
  const box = await ui.edit('Extra number', 'Generate');
  await generate('number', { From: '20', To: '5' })(box); await box.getByRole('button', { name: 'Save', exact: true }).click(); await ui.status('no larger than');
  await generate('number', { From: '', To: '5' })(box); await box.getByRole('button', { name: 'Save', exact: true }).click(); await ui.status('both ends');
  assert.equal((await t.rules()).length, 4, 'An invalid range is not saved');
  await generate('number', { From: '20', To: '25' })(box); await ui.save('Extra number');
  await ui.set('Extra dmy', 'Generate', generate('date', { 'Days from today (0 is today, -7 is a week ago)': '-7', 'Date format': 'DD-MM-YYYY' }));
  await ui.set('Extra slash', 'Generate', generate('date', { 'Days from today (0 is today, -7 is a week ago)': '0', 'Date format': 'DD/MM/YYYY' }));
  await ui.set('Extra iso', 'Generate', generate('date', { 'Days from today (0 is today, -7 is a week ago)': '40', 'Date format': 'YYYY-MM-DD' }));
  await ui.set('Extra text', 'Generate', generate('text', { Text: 'A {name} {random} {number} {today} {other}' }));
  await ui.set('Visit date', 'Generate', generate('date', { 'Days from today (0 is today, -7 is a week ago)': '3' }));
  await ui.set('DISCOM', 'Choose for me', row => row.getByLabel('Option to choose').selectOption('last'));
  await ui.set('Current Grid/Home Phase', 'Choose for me', row => row.getByLabel('Option to choose').selectOption('random'));
  await ui.set('Required Solar Inverter Phase', 'Choose for me', row => row.getByLabel('Option to choose').selectOption('first'));
  assert.equal(await ui.state('Extra number'), 'Generated: number 20–25');
  await ui.close();
  const seen = [];
  for (let run = 0; run < 2; run++) {
    await ui.autofill();
    assert.equal(await ui.value('notes'), 'Test Asha');
    assert.match(await ui.value('x-mobile'), /^[45]\d{9}$/); assert.match(await ui.value('x-email'), /^test\.[a-z\d]+@example\.com$/); assert.match(await ui.value('x-pan'), /^[A-Z]{3}P[A-Z]\d{4}[A-Z]$/);
    const number = Number(await ui.value('x-number')); assert(number >= 20 && number <= 25);
    const past = day(-7), now = day(0), later = day(40), visit = day(3);
    assert.equal(await ui.value('x-dmy'), `${past.d}-${past.m}-${past.y}`); assert.equal(await ui.value('x-slash'), `${now.d}/${now.m}/${now.y}`); assert.equal(await ui.value('x-iso'), `${later.y}-${later.m}-${later.d}`);
    assert.equal(await ui.value('visit'), `${visit.y}-${visit.m}-${visit.d}`);
    assert.match(await ui.value('x-text'), new RegExp(`^A Asha [A-Z]{5} \\d{4} ${now.d}-${now.m}-${now.y} \\{other\\}$`));
    assert.equal(await ui.chosen('discom'), 'Utility South'); assert(['1 Phase', '3 Phase'].includes(await ui.chosen('phase'))); assert.equal(await ui.chosen('inverter'), '1');
    assert.equal(await ui.chosen('size'), `Size for ${await ui.chosen('phase')}`);
    seen.push(await ui.value('x-email') + (await ui.value('x-mobile')));
  }
  assert.notEqual(seen[0], seen[1], 'Generated values are new on each run');
  assert.deepEqual(t.errors, []);
}

async function leftAlone(browser) {
  // The format of earlier versions, with no mode.
  const old = { id: 'old', name: 'Old tariff', host: '*', path: '/SALES/create-proposal/*', enabled: true, value: '11', locator: { kind: 'name', value: 'tariff', type: 'text', count: 1, occurrence: 0 } };
  const t = await setup(browser, { stored: { 'fep-custom-fields-v1': [old] } }), ui = driver(t), { page } = t;
  await ui.open();
  assert.equal(await ui.state('Grid tariff'), 'Your value: 11', 'Rules saved by earlier versions are shown');
  // Try it now fills the page and saves nothing.
  let box = await ui.edit('Current Contract Load', 'My value'); await value('77')(box);
  await box.getByRole('button', { name: 'Try it now' }).click(); await ui.status('not saved yet');
  assert.equal(await ui.value('load'), '77'); assert.deepEqual(await t.rules(), [old]);
  // Unsaved changes are only dropped after a clear answer.
  await box.getByLabel('Value', { exact: true }).press('Escape'); await ui.status('unsaved changes'); await ui.drawer.getByRole('button', { name: 'Keep editing' }).click();
  assert.equal(await box.getByLabel('Value', { exact: true }).inputValue(), '77');
  await ui.drawer.getByRole('tab', { name: 'Flows' }).click(); await ui.status('unsaved changes'); assert.equal(await box.getByLabel('Value', { exact: true }).inputValue(), '77');
  await ui.drawer.getByRole('button', { name: 'Discard changes' }).click(); await ui.drawer.getByRole('button', { name: 'New flow' }).waitFor();
  assert.deepEqual(await t.rules(), [old]);
  await ui.drawer.getByRole('tab', { name: 'Fields' }).click(); await ui.row('DISCOM').waitFor();
  // Search, then a refresh when the page shows a new field.
  await ui.drawer.getByLabel('Search fields').fill('PIN');
  assert.deepEqual(await ui.drawer.locator('.row[data-name]:visible').evaluateAll(nodes => nodes.map(node => node.dataset.name)), ['pincode', 'pincode']);
  await ui.drawer.getByLabel('Search fields').fill('');
  assert.equal(await ui.drawer.locator('.row[data-name="coupon"]').count(), 0);
  await page.locator('#tab-extra').click(); await ui.row('Coupon').waitFor();
  // Leave it alone, for every control type.
  for (const label of ['DISCOM', 'Subsidy', 'Current Contract Load', 'Current Grid/Home Phase', 'Available Roof Area', 'Visit date', 'Notes', 'Terms accepted']) await ui.set(label, 'Leave it alone');
  await ui.set('Pincode', 'Leave it alone', null, 1); await ui.set('Pincode', 'My value', value('500019'), 0);
  assert.equal(await ui.state('Notes'), 'Left alone');
  box = await ui.edit('Notes'); await box.getByRole('button', { name: 'Try it now' }).click(); await ui.status('nothing to fill'); await ui.row('Notes').locator('.row-head').click();
  await ui.close();
  await page.locator('[name=notes]').fill('Mine'); await page.locator('[name=load]').fill('55'); await page.locator('[name=load]').blur();
  const log = await ui.autofill();
  assert.deepEqual(log, ['size:Size for 1 Phase', 'inverter:3', 'flat', 'pin:500019', 'tariff:11'], 'Skipped fields receive no events at all');
  assert.equal(await ui.value('notes'), 'Mine'); assert.equal(await ui.value('load'), '55'); assert.equal(await ui.value('roof'), ''); assert.equal(await ui.chosen('discom'), '');
  assert.equal(await page.locator('[name=subsidy]:checked').count(), 0); assert.equal(await page.locator('.pin').nth(1).inputValue(), ''); assert.equal(await page.locator('[name=agree]').isChecked(), false);
  assert.match(await page.locator('#fep-api-toast').innerText(), /Left alone: .*Current Contract Load/);
  assert.deepEqual(t.errors, []);
}

// Saving a choice again on a page whose repeated labels changed must repair it.
async function changedMatches(browser) {
  const stale = { id: 'pin', name: 'Pincode', host: 'uat-fep.freyrenergy.com', path: '/SALES/create-proposal/*', enabled: true, value: '500001', locator: { kind: 'label', value: 'Pincode', type: 'text', count: 1, occurrence: 0 } };
  const t = await setup(browser, { stored: { 'fep-custom-fields-v1': [stale] } }), ui = driver(t);
  await ui.autofill('Autofill stopped');
  assert.match(await t.page.locator('#fep-api-toast').innerText(), /Pincode.*matches/s, 'A changed match count is reported, not guessed around');
  await ui.open(); await ui.set('Pincode', 'My value', value('500002'), 0); await ui.close();
  const rule = (await t.rules())[0];
  assert.deepEqual([rule.locator.count, rule.locator.occurrence], [2, 0], 'Saving the field again must store where it is now');
  await ui.autofill();
  assert.deepEqual(await t.page.locator('.pin').evaluateAll(nodes => nodes.map(node => node.value)), ['500002', '']);
}

// A field that only appears once the field above it is filled, saved in either order.
async function dependentTail(browser) {
  const rule = (name, value) => ({ id: name, name, host: '*', path: '/SALES/create-proposal/*', enabled: true, value, locator: { kind: 'name', value: name, type: 'text', count: 1, occurrence: 0 } });
  const late = html.replace('<p><button id="next">', `<div>${item('Parent', 'parent')}<div id="child" hidden>${item('Child', 'child')}</div></div><p><button id="next">`)
    .replace('window.log=[];', "window.log=[];document.querySelector('[name=parent]').addEventListener('input',()=>{document.getElementById('child').hidden=false});");
  const t = await setup(browser, { body: late, stored: { 'fep-custom-fields-v1': [rule('child', 'C'), rule('parent', 'P')] } }), ui = driver(t);
  await ui.autofill();
  assert.equal(await ui.value('parent'), 'P');
  assert.equal(await ui.value('child'), 'C', 'A field revealed by the one above it must be filled even when it was saved first');
}

// The keyboard stays inside the drawer after a button in it was used.
async function keyboard(browser) {
  const t = await setup(browser), ui = driver(t);
  await ui.open();
  const box = await ui.edit('Current Contract Load', 'My value'); await value('77')(box);
  await box.getByRole('button', { name: 'Try it now' }).click(); await ui.status('not saved yet');
  assert.equal(await t.page.evaluate(() => document.activeElement.id), 'fep-builder', 'Focus must stay in the drawer after Try it now, so Escape and Tab still work there');
  await t.page.keyboard.press('Escape'); await ui.status('unsaved changes');
}

(async () => {
  // Pages come from the fixture; host lookups are blocked so nothing can reach the real site.
  const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    const failures = [];
    await Promise.all([myValues, generated, leftAlone, changedMatches, dependentTail, keyboard].map(run => run(browser).catch(error => failures.push([run.name, error]))));
    for (const [name, error] of failures) console.error(`FAIL ${name}:`, error);
    if (failures.length) { process.exitCode = 1; return; }
    console.log('PASS: every field type and mode through Auto Fill Details, generators and formats, repeated labels, undo, try, pause, unsaved changes, search, refresh, reload, old rules, and skipped fields.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
