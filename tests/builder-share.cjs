// Share tab: export and import, hostile or broken files, and damaged entries already in storage.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setup } = require('./builder-fixture.cjs');
const UAT = 'uat-fep.freyrenergy.com', PATH = '/SALES/create-proposal/*';
const at = (kind, value, type) => ({ kind, value, type, count: 1, occurrence: 0 });
const rule = (name, value, more = {}) => ({ id: `id-${name}`, name, host: UAT, path: PATH, enabled: true, value, locator: at('name', name, 'text'), ...more });
const flow = (name, more = {}) => ({ id: `id-${name}`, name, host: UAT, path: PATH, enabled: true, inPanel: true, button: null, steps: [{ type: 'click', label: 'Next', locator: at('text', 'Next', 'click') }], ...more });
const file = (content, name = 'setup.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)) });
const bundle = (rules = [], flows = []) => ({ format: 'fep-customizations', version: 1, rules, flows });
const bare = items => items.map(({ id, enabled, ...rest }) => rest);

function driver(t) {
  const { page } = t, drawer = page.locator('#fep-builder');
  return {
    drawer,
    status: text => drawer.getByRole('status').filter({ hasText: text }).waitFor(),
    async open(tab = 'Share') { await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Customize this page', exact: true }).click(); await drawer.getByRole('tab', { name: tab }).click(); },
    choose: content => drawer.getByLabel('Customization file').setInputFiles(file(content)),
    add: () => drawer.getByRole('button', { name: 'Add these, turned off' }),
    async autofill(result = 'Autofill finished') {
      await page.evaluate(() => { document.getElementById('fep-api-toast')?.remove(); log.length = 0; });
      await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Auto Fill Details', exact: true }).click(); await t.toast(result); return t.log();
    }
  };
}

async function roundTrip(browser) {
  const rules = [rule('load', '9'), rule('notes', '', { mode: 'skip' }), rule('roof', '', { mode: 'generate', generate: { kind: 'number', min: 5, max: 6 } }), rule('phase', '', { locator: at('data-testid', 'phase', 'dropdown'), mode: 'generate', generate: { kind: 'last' }, host: '*' }), rule('tariff', '3', { enabled: false })];
  const flows = [flow('Full', { button: { anchor: at('text', 'Create proposal', 'anchor'), position: 'before' }, steps: [
    { type: 'fill', label: 'load', locator: at('name', 'load', 'text'), value: '1' }, { type: 'fill', label: 'visit', locator: at('name', 'visit', 'date'), value: '', mode: 'generate', generate: { kind: 'date', days: -2, format: 'DD-MM-YYYY' } },
    { type: 'click', label: 'Next', locator: at('text', 'Next', 'click') }, { type: 'wait', seconds: 1.5 }, { type: 'wait', appear: 'Create' }, { type: 'builtin', run: 'details' }] }), flow('Second', { inPanel: false, enabled: false })];
  const source = await setup(browser, { stored: { 'fep-custom-fields-v1': rules, 'fep-flows-v1': flows } }), from = driver(source);
  await from.open();
  const [download] = await Promise.all([source.page.waitForEvent('download'), from.drawer.getByRole('button', { name: 'Download my setup' }).click()]);
  await from.status('Exported 5 saved fields and 2 flows'); assert.equal(download.suggestedFilename(), 'fep-customizations.json');
  const text = fs.readFileSync(await download.path(), 'utf8'), data = JSON.parse(text);
  assert.deepEqual([data.format, data.version], ['fep-customizations', 1]); assert(![...data.rules, ...data.flows].some(item => 'id' in item));

  const own = [rule('load', '42')], mine = [flow('Full')];
  const target = await setup(browser, { stored: { 'fep-custom-fields-v1': own, 'fep-flows-v1': mine } }), to = driver(target);
  await to.open(); await to.choose(text); await to.add().waitFor();
  assert.deepEqual([await target.rules(), await target.flows()], [own, mine], 'Choosing a file only previews it');
  assert.match(await to.drawer.locator('.note').innerText(), /5 saved fields and 2 flows[\s\S]*Click “Next”/);
  await to.add().click(); await to.status('Imported');
  const saved = await target.rules(), added = await target.flows();
  assert.deepEqual(saved[0], own[0], 'Nothing existing is replaced'); assert.deepEqual(added[0], mine[0]);
  assert([...saved.slice(1), ...added.slice(1)].every(item => item.enabled === false), 'Everything arrives turned off');
  assert.deepEqual(bare(saved.slice(1)), bare(rules), 'Every setting survives the round trip'); assert.deepEqual(bare(added.slice(1)), bare(flows));
  assert.equal(new Set([...saved, ...added].map(item => item.id)).size, 9, 'Imported items get their own ids');
  assert.equal(await target.page.locator('[data-fep-flow]').count(), 0, 'An imported flow adds no button until it is turned on');
  await to.drawer.getByRole('button', { name: 'Close', exact: true }).click(); await to.autofill();
  assert.equal(await target.page.locator('[name=load]').inputValue(), '42'); assert.equal(await target.page.locator('[name=roof]').inputValue(), '5000000');
  // An imported twin of an active field cannot be turned on beside it.
  await target.page.evaluate(() => FepBuilder.open('saved')); await target.page.locator('.row.saved').nth(1).getByRole('button', { name: 'Turn on', exact: true }).click();
  await target.page.getByRole('status').filter({ hasText: 'already on for this field' }).waitFor(); assert.equal((await target.rules())[1].enabled, false);
  assert.deepEqual([...source.errors, ...target.errors], []);
}

async function badFiles(browser) {
  const own = [rule('load', '42')], mine = [flow('Mine')];
  const t = await setup(browser, { stored: { 'fep-custom-fields-v1': own, 'fep-flows-v1': mine } }), ui = driver(t), { page } = t;
  await ui.open();
  const refused = async (content, message) => { await ui.choose(content); await ui.status(message); assert.equal(await ui.add().count(), 0); assert.deepEqual([await t.rules(), await t.flows()], [own, mine]); };
  await refused('{"format":', 'not a valid customization file');
  for (const content of ['null', '[]', '7', '{}', { ...bundle([rule('a', '1')]), version: 2 }, { ...bundle([rule('a', '1')]), format: 'other' }]) await refused(content, 'not a customization file from this extension');
  await refused(JSON.stringify(bundle([rule('a', '1')])).padEnd(500001), 'too large');
  await refused(bundle(Array.from({ length: 501 }, () => rule('a', '1'))), 'too many items'); await refused(bundle([], Array.from({ length: 101 }, () => flow('a'))), 'too many items');
  await refused({ ...bundle(), rules: { length: 1 }, flows: 'text' }, 'Nothing in this file');
  const locator = more => ({ locator: { ...at('name', 'load', 'text'), ...more } }), step = item => flow('Bad', { steps: [item] });
  const badRules = [null, 5, 'text', [], {}, rule('a', 5), rule('a', { x: 1 }), rule('a', 'x'.repeat(2001)), rule('', '1'), rule('x'.repeat(201), '1'), rule(['a'], '1'), rule('a', '1', { host: 'evil.com/path' }), rule('a', '1', { path: 'SALES' }), rule('a', '1', { path: '/a?b=1' }), rule('a', '1', { path: '/**' }), rule('a', '1', { path: '/*'.repeat(12) }),
    rule('a', '1', { mode: 'script' }), rule('a', '1', { mode: 'generate' }), rule('a', '1', { mode: 'generate', generate: { kind: 'constructor' } }), rule('a', '1', { mode: 'generate', generate: { kind: 'number', min: 9, max: 1 } }), rule('a', '1', locator({ type: 'password' })), rule('a', '1', locator({ kind: 'onclick' })), rule('a', '1', locator({ count: '1' })), rule('a', '1', locator({ occurrence: 1 })), rule('a', '1', locator({ value: '' })), rule('a', '1', { locator: null })];
  const badFlows = [null, 'text', flow('a', { steps: null }), flow('a', { steps: Array(51).fill({ type: 'wait', seconds: 1 }) }), flow(' '), flow('x'.repeat(61)), flow('a', { button: { anchor: at('onclick', 'x', 'anchor') } }), step(null), step({ type: 'script', code: 'pwned=1' }), step({ type: 'builtin', run: 'constructor' }), step({ type: 'wait', seconds: 0 }), step({ type: 'wait', seconds: 61 }), step({ type: 'click', label: 'x', locator: at('name', 'x', 'text') }), step({ type: 'fill', label: 'x', ...locator({}), mode: 'skip', value: '' })];
  await refused(bundle(badRules, badFlows), 'Nothing in this file');

  // The usable items of a mixed file are kept, reduced to known properties, and shown as plain text.
  const markup = '<img src=x onerror=window.pwned=1>';
  const text = JSON.stringify(bundle([{ ...rule(markup, markup), locator: { ...at('name', 'notes', 'text'), extra: 1 }, extra: { a: 1 }, id: 'id-load' }, ...badRules], [{ ...flow(markup, { button: { anchor: at('text', 'Create proposal', 'anchor'), position: 'sideways', extra: 1 }, extra: 1 }), id: 'id-Mine' }, ...badFlows]))
    .replace('{"format"', '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"format"').replace('"extra":{"a":1}', '"__proto__":{"polluted":1}').replace('"extra":1}', '"__proto__":{"polluted":1}}');
  await ui.choose(text); await ui.add().waitFor(); assert.match(await ui.drawer.locator('.note').innerText(), new RegExp(`${badRules.length + badFlows.length} items are damaged`));
  await ui.add().click(); await ui.status('Imported');
  const [first, added] = await t.rules(), [kept, imported] = await t.flows();
  assert.deepEqual([first, kept], [own[0], mine[0]]); assert.notEqual(added.id, 'id-load'); assert.notEqual(imported.id, 'id-Mine');
  assert.deepEqual(added, { id: added.id, name: markup, host: UAT, path: PATH, enabled: false, value: markup, locator: at('name', 'notes', 'text') });
  assert.deepEqual(Object.keys(imported).sort(), ['button', 'enabled', 'host', 'id', 'inPanel', 'name', 'path', 'steps']); assert.deepEqual(imported.button, { anchor: at('text', 'Create proposal', 'anchor'), position: 'after' });
  await ui.drawer.locator('.row.flow').nth(1).getByRole('button', { name: 'Turn on' }).click();
  const button = page.locator('[data-fep-flow] button'); await button.waitFor(); assert.equal(await button.textContent(), markup);
  await button.evaluate(node => node.click()); await t.toast('finished'); await ui.drawer.getByRole('tab', { name: 'Fields' }).click(); await ui.drawer.locator('.row').first().waitFor();
  await ui.drawer.getByRole('button', { name: 'Close', exact: true }).click(); await page.locator('#fep-launcher').click(); await page.locator('#fep-popup').getByRole('button', { name: markup, exact: true }).waitFor();
  await page.evaluate(() => FepBuilder.open('saved')); await page.locator('.row.saved').nth(1).waitFor();
  assert.deepEqual(await page.evaluate(() => [window.pwned, {}.polluted, document.querySelectorAll('img[src=x]').length, ...Array.from(document.querySelectorAll('[data-fep-tools]'), node => node.shadowRoot?.querySelectorAll('img').length || 0)].filter(Boolean)), [], 'Names are only ever shown as text');
  assert.deepEqual(t.errors, []);
}

async function damagedStorage(browser) {
  const good = rule('load', '9'), kept = flow('Good', { button: { anchor: at('text', 'Create proposal', 'anchor'), position: 'after' } });
  const t = await setup(browser, { stored: { 'fep-custom-fields-v1': [null, 5, 'text', [], {}, { ...rule('roof', '1'), locator: null }, { ...rule('roof', '1'), path: undefined }, good], 'fep-flows-v1': [null, 5, 'text', { id: 1 }, { id: 'a', name: 'Broken', steps: 'x' }, flow('Broken', { steps: [null] }), kept] } }), ui = driver(t), { page } = t;
  await ui.autofill(); assert.equal(await page.locator('[name=load]').inputValue(), '9'); assert.equal(await page.locator('[name=roof]').inputValue(), '5000000');
  await page.locator('[data-fep-flow="id-Good"] button').click(); await t.toast('Good finished');
  await ui.open('Flows'); await ui.drawer.locator('.row.flow').waitFor(); assert.equal(await ui.drawer.locator('.row.flow').count(), 1);
  await ui.drawer.getByRole('tab', { name: 'Fields' }).click(); await ui.drawer.getByText('Your value: 9').waitFor();
  const empty = await setup(browser, { stored: { 'fep-custom-fields-v1': 'text', 'fep-flows-v1': { a: 1 }, 'fep-customizations-paused-v1': 'no' } }), other = driver(empty);
  await other.autofill(); assert.equal(await empty.page.locator('[name=load]').inputValue(), '4');
  assert.deepEqual([...t.errors, ...empty.errors], []);
}

// Entries with the right outline but an unusable setting must not stop the run either.
async function damagedSettings(browser) {
  for (const more of [{ mode: 'generate' }, { mode: 'generate', generate: { kind: 'unknown' } }, { locator: { kind: 'name', value: 'load', type: 'text' } }]) {
    const t = await setup(browser, { stored: { 'fep-custom-fields-v1': [rule('load', '9', more)] } });
    await driver(t).autofill('Autofill');
    assert.match(await t.page.locator('#fep-api-toast').innerText(), /finished/, `Damaged entry blocks autofill: ${JSON.stringify(more)}`);
    assert.equal(await t.page.locator('[name=tariff]').inputValue(), '7');
  }
}

// Two radio options are the same field, so only one of them may be on.
async function radioTwins(browser) {
  const radio = option => rule(`Subsidy ${option}`, 'true', { locator: at('label', option, 'radio') });
  const t = await setup(browser, { stored: { 'fep-custom-fields-v1': [radio('Yes')] } }), ui = driver(t), { page } = t;
  await ui.open(); await ui.choose(bundle([radio('No')])); await ui.add().click(); await ui.status('Imported'); await ui.drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => FepBuilder.open('saved')); const card = page.locator('.row.saved').nth(1); await card.getByRole('button', { name: 'Turn on', exact: true }).click(); await page.waitForTimeout(400);
  assert.equal((await t.rules()).filter(item => item.enabled).length, 1, 'Turning on a second option of the same radio group must be refused, because autofill then stops with "Multiple saved rules match this field"');
}

// Saved cURL templates open from the builder, and never travel in an export.
async function requests(browser) {
  const t = await setup(browser), ui = driver(t), { page } = t;
  await ui.open('Requests');
  assert.deepEqual(await ui.drawer.locator('.row strong').allTextContents(), await page.evaluate(async () => (await FepRequestTools.templates()).map(item => item.title)));
  assert.equal(await ui.drawer.locator('.row').count(), 5); assert.equal(await ui.drawer.getByText('Your version').count(), 0);
  await ui.drawer.getByRole('button', { name: 'QC Form', exact: true }).click();
  await page.getByRole('heading', { name: 'QC Form', exact: true }).waitFor(); assert.equal(await ui.drawer.count(), 0);
  await page.getByRole('button', { name: 'Save for future runs', exact: true }).click(); await page.getByRole('status').filter({ hasText: 'Saved. Future runs' }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await ui.open('Requests'); await ui.drawer.getByText('Your version').waitFor(); assert.equal(await ui.drawer.getByText('Your version').count(), 1);
  await ui.drawer.getByRole('tab', { name: 'Share' }).click(); await ui.drawer.getByRole('button', { name: 'Download my setup' }).click(); await ui.status('nothing to export');
  assert.deepEqual(await page.evaluate(() => sent), [], 'Opening and saving a request sends nothing'); assert.deepEqual(t.errors, []);
}

(async () => {
  // Pages come from the fixture; host lookups are blocked so nothing can reach the real site.
  const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    const failures = [];
    await Promise.all([roundTrip, badFiles, damagedStorage, damagedSettings, radioTwins, requests].map(run => run(browser).catch(error => failures.push([run.name, error]))));
    for (const [name, error] of failures) console.error(`FAIL ${name}:`, error);
    if (failures.length) { process.exitCode = 1; return; }
    console.log('PASS: export and import round trip, imports arrive off and replace nothing, malformed and hostile files, plain-text names, and damaged stored entries.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
