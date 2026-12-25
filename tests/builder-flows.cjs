// Flows tab: building, running, stopping, and the safeguards around clicks and live data.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { setup, html } = require('./builder-fixture.cjs');
const UAT = 'uat-fep.freyrenergy.com', PATH = '/SALES/create-proposal/*';
const at = (kind, value, type = 'click') => ({ kind, value, type, count: 1, occurrence: 0 });
const click = (label, locator = at('text', label)) => ({ type: 'click', label, locator });
const fill = (name, value) => ({ type: 'fill', label: name, locator: at('name', name, 'text'), value });
const flow = (name, steps, more = {}) => ({ id: name, name, host: UAT, path: PATH, enabled: true, inPanel: true, button: null, steps, ...more });
const beside = (text, position = 'after') => ({ anchor: at('text', text, 'anchor'), position });
const seeded = (browser, flows, options = {}) => setup(browser, { ...options, stored: { 'fep-flows-v1': flows, ...options.stored } });

function driver(t) {
  const { page } = t, drawer = page.locator('#fep-builder');
  const card = name => drawer.locator('.row.flow').filter({ has: page.getByText(name, { exact: true }) });
  return {
    drawer, card,
    status: text => drawer.getByRole('status').filter({ hasText: text }).waitFor(),
    press: (name, scope = drawer) => scope.getByRole('button', { name, exact: true }).click(),
    step: index => drawer.locator('li.step').nth(index),
    steps: () => drawer.locator('li.step .step-head > span').evaluateAll(nodes => nodes.map(node => node.firstChild.textContent)),
    async open() { await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Customize this page', exact: true }).click(); await drawer.getByRole('tab', { name: 'Flows' }).click(); await drawer.getByRole('button', { name: 'New flow' }).waitFor(); },
    async panel(name) { await page.locator('#fep-launcher').click(); await page.locator('#fep-popup').getByRole('button', { name, exact: true }).click(); },
    pageButton: id => page.locator(`[data-fep-flow="${id}"] button`),
    clear: () => page.evaluate(() => { document.getElementById('fep-api-toast')?.remove(); log.length = 0; }),
    toast: () => page.locator('#fep-api-toast').innerText()
  };
}

async function building(browser) {
  const t = await setup(browser), ui = driver(t), { page } = t;
  await ui.open(); await ui.press('New flow');
  await ui.press('Save flow'); await ui.status('Give the flow a name');
  await ui.drawer.getByLabel('Flow name').fill('Everything');
  await ui.press('Save flow'); await ui.status('at least one step');
  // Add one step of each type. Picking must not press the page's own button.
  await ui.press('+ Click something'); await page.locator('#next').click(); await ui.step(0).waitFor();
  assert.deepEqual(await t.log(), [], 'Picking a button does not press it');
  await ui.press('+ Wait'); await ui.drawer.getByLabel('Seconds').fill('0.1'); await ui.press('Keep step'); await ui.status('0.5 to 60');
  await ui.drawer.getByLabel('Seconds').fill('0.5');
  await ui.press('Save flow'); await ui.status('Keep or cancel the step'); await ui.press('Keep step');
  await ui.press('+ Fill a field'); await page.locator('[name=notes]').click(); await ui.drawer.getByLabel('Value', { exact: true }).fill('From a flow'); await ui.press('Keep step');
  await ui.press('+ Built-in autofill'); await ui.drawer.getByLabel('Which one').selectOption('details'); await ui.press('Keep step');
  await ui.press('+ Wait'); await ui.drawer.getByLabel('Wait for').selectOption('appear'); await ui.drawer.getByLabel('Text to wait for (up to 30 seconds)').fill('Create PROPOSAL'); await ui.press('Keep step');
  await ui.press('+ Click something'); await page.locator('#save').click(); await ui.status('may save or submit data');
  assert.equal(await ui.step(5).locator('.bad').textContent(), 'May save or submit data.');
  await ui.press('+ Click something'); await page.keyboard.press('Escape'); await ui.step(5).waitFor();
  assert.deepEqual(await ui.steps(), ['Click “Next”', 'Wait 0.5 seconds', 'Fill “Notes” · From a flow', 'Run built-in autofill: Auto Fill Details / Finance', 'Wait until “Create PROPOSAL” appears', 'Click “Save”']);
  // Reorder, change, test, remove.
  await ui.drawer.getByRole('button', { name: 'Move down, step 1' }).click(); await ui.drawer.getByRole('button', { name: 'Move up, step 3' }).click();
  assert.deepEqual((await ui.steps()).slice(0, 3), ['Wait 0.5 seconds', 'Fill “Notes” · From a flow', 'Click “Next”']);
  assert(await ui.drawer.getByRole('button', { name: 'Move up, step 1' }).isDisabled()); assert(await ui.drawer.getByRole('button', { name: 'Move down, step 6' }).isDisabled());
  await ui.press('Change', ui.step(1)); await ui.drawer.getByLabel('Value', { exact: true }).fill('Changed'); await ui.press('Keep step');
  await ui.press('Test', ui.step(1)); await ui.status('Step 2 worked');
  assert.equal(await page.locator('[name=notes]').inputValue(), 'Changed'); assert.deepEqual(await t.log(), ['notes:Changed'], 'Test runs only its own step');
  assert.deepEqual(await t.flows(), [], 'Nothing is stored before Save flow');
  await ui.press('Remove', ui.step(5));
  const inPanel = ui.drawer.getByLabel('Show in the FEP tools panel'), onPage = ui.drawer.getByLabel('Add a button to the page');
  await inPanel.uncheck(); await ui.press('Save flow'); await ui.status('at least one place');
  await onPage.check(); await ui.press('Save flow'); await ui.status('Choose where the page button should go');
  await ui.press('Choose the place'); await page.getByRole('heading', { name: 'Create proposal' }).click(); await ui.drawer.getByLabel('Position').selectOption('before');
  await inPanel.check(); await ui.press('Save flow'); await ui.status('Saved “Everything”');
  const [saved] = await t.flows();
  assert.deepEqual(saved.steps.map(step => step.type), ['wait', 'fill', 'click', 'builtin', 'wait']);
  assert.deepEqual([saved.host, saved.path, saved.enabled, saved.inPanel, saved.button], [UAT, PATH, true, true, beside('Create proposal', 'before')]);
  assert.equal(await page.locator('h1').evaluate(node => node.previousElementSibling.dataset.fepFlow), saved.id);
  await ui.press('Close');
  // Run from the page button, then from the panel.
  const wanted = ['notes:Changed', 'next', 'discom:Utility North', 'subsidy:Yes=true', 'load:4', 'phase:1 Phase', 'size:Size for 1 Phase', 'inverter:3', 'roof:5000000', 'flat', 'tariff:7'];
  await ui.clear(); await ui.pageButton(saved.id).click(); assert(await ui.pageButton(saved.id).isDisabled()); await t.toast('Everything finished'); assert.deepEqual(await t.log(), wanted);
  await page.locator('[name=subsidy]').first().evaluate(node => { node.checked = false; });
  await ui.clear(); await ui.panel('Everything'); await t.toast('Everything finished'); assert.deepEqual(await t.log(), wanted);
  // Edit, copy, turn off, delete, undo.
  await ui.open(); await ui.press('Edit', ui.card('Everything')); await ui.drawer.getByLabel('Flow name').fill('Renamed'); await ui.press('Back to flows'); await ui.status('unsaved changes'); await ui.press('Keep editing');
  await ui.press('Save flow'); await ui.status('Saved “Renamed”');
  assert.equal(await ui.pageButton(saved.id).textContent(), 'Renamed'); assert.equal((await t.flows())[0].id, saved.id);
  await ui.press('Copy', ui.card('Renamed')); await ui.status('Copied');
  const [first, copy] = await t.flows();
  assert.deepEqual([copy.name, copy.enabled, copy.steps], ['Renamed copy', false, first.steps]); assert.notEqual(copy.id, first.id);
  assert.equal(await page.locator('[data-fep-flow]').count(), 1, 'A copy that is off adds no button');
  await ui.press('Turn off', ui.card('Renamed')); await page.locator('[data-fep-flow]').waitFor({ state: 'detached' });
  await page.locator('#fep-launcher').evaluate(node => node.click()); assert.equal(await page.locator('#fep-popup').getByRole('button', { name: 'Renamed' }).count(), 0); await page.locator('#fep-launcher').evaluate(node => node.click());
  await ui.press('Turn on', ui.card('Renamed')); await ui.pageButton(saved.id).waitFor();
  await ui.press('Delete', ui.card('Renamed')); await ui.status('Deleted'); assert.deepEqual((await t.flows()).map(item => item.name), ['Renamed copy']);
  await ui.press('Undo'); await ui.status('Restored'); assert.deepEqual((await t.flows()).map(item => item.name).sort(), ['Renamed', 'Renamed copy']);
  assert.deepEqual(t.errors, []);
}

async function placement(browser) {
  const t = await seeded(browser, [flow('here', [click('Next')], { button: beside('Next') })]), ui = driver(t), { page } = t;
  const button = page.locator('[data-fep-flow="here"]');
  await button.waitFor(); assert.equal(await button.evaluate(node => node.previousElementSibling.id), 'next');
  await button.evaluate(node => node.remove()); await button.waitFor(); assert.equal(await button.count(), 1, 'Put back once after the page removes it');
  // The site rebuilds the whole row.
  await page.evaluate(() => { const row = document.getElementById('next').parentElement, next = row.cloneNode(true); next.querySelector('[data-fep-flow]')?.remove(); row.replaceWith(next); document.getElementById('next').onclick = () => log.push('next again'); });
  await button.waitFor(); await ui.pageButton('here').click(); await t.toast('here finished'); assert.deepEqual(await t.log(), ['next again']);
  await page.evaluate(() => { history.pushState({}, '', '/SALES/other'); document.querySelector('h1').textContent = 'Other page'; });
  await button.waitFor({ state: 'detached' });
  await page.evaluate(() => { history.pushState({}, '', '/SALES/create-proposal/9'); document.querySelector('h1').textContent = 'Create proposal'; });
  await button.waitFor(); assert.equal(await button.count(), 1);
  // Changing page in the middle of a run stops it.
  await page.evaluate(() => { const next = document.getElementById('next'); next.onclick = () => { log.push('leaving'); history.pushState({}, '', '/SALES/other'); }; });
  await t.page.evaluate(() => { log.length = 0; });
  const result = await page.evaluate(steps => FepBuilder.run({ id: 'x', name: 'Leaves', host: '*', path: '/SALES/create-proposal/*', enabled: true, steps }), [click('Next'), fill('load', '1')]);
  assert.equal(result.step, 1); assert.match(result.error, /page changed/); assert.deepEqual(await t.log(), ['leaving']);
  assert.deepEqual(t.errors, []);
}

async function stopping(browser) {
  const missing = fill('gone', '1');
  const t = await seeded(browser, [
    flow('Fails', [click('Next'), missing, click('Save')]), flow('Long', [click('Next'), { type: 'wait', seconds: 20 }, click('Save')], { button: beside('Next') }),
    flow('Built in', [{ type: 'builtin', run: 'details' }, click('Save')]), flow('Unavailable', [{ type: 'builtin', run: 'lead' }, click('Save')]), flow('Other', [click('Save')])
  ]), ui = driver(t), { page } = t, stop = page.getByRole('button', { name: 'Stop', exact: true });
  await ui.panel('Fails'); await t.toast('Fails stopped at step 2'); assert.match(await ui.toast(), /Fill “gone”/); assert.deepEqual(await t.log(), ['next'], 'Later steps do not run after a failure');
  await ui.clear(); await ui.panel('Unavailable'); await t.toast('stopped at step 1'); assert.match(await ui.toast(), /not available on this page/); assert.deepEqual(await t.log(), []);
  // One run at a time, whatever starts the second one.
  await ui.clear(); await ui.pageButton('Long').click(); await page.getByText('Long · step 2 of 3').waitFor(); assert(await ui.pageButton('Long').isDisabled());
  await ui.panel('Other'); await t.toast('Could not start'); assert.match(await ui.toast(), /already running/);
  await page.locator('#fep-launcher').click(); await page.getByRole('button', { name: 'Auto Fill Details', exact: true }).click(); await t.toast('Autofill stopped');
  assert.deepEqual(await t.log(), ['next']); assert.equal(await page.getByText('Long · step 2 of 3').count(), 1, 'The first run continues');
  await stop.click(); await t.toast('Long stopped at step 2'); assert.match(await ui.toast(), /Stopped by you/); assert.deepEqual(await t.log(), ['next']);
  assert.equal(await stop.count(), 0); assert(!await ui.pageButton('Long').isDisabled());
  // Stop also reaches into a built-in step.
  await ui.clear(); await ui.panel('Built in'); await page.waitForFunction(() => log.includes('discom:Utility North')); await stop.click(); await t.toast('Built in stopped at step 1');
  assert(!(await t.log()).some(entry => ['save', 'tariff:7'].includes(entry)));
  await ui.clear(); await ui.panel('Other'); await t.toast('Other finished'); assert.deepEqual(await t.log(), ['save'], 'A stopped run does not block the next one');
  assert.deepEqual(t.errors, []);
}

async function safeguards(browser) {
  const body = html.replace('<button id="next">', '<button id="next" data-testid="go">');
  const go = click('Next', at('data-testid', 'go'));
  const t = await seeded(browser, [flow('Go', [go]), flow('Own', [click('FEP', at('id', 'fep-launcher'))])], { body }), ui = driver(t), { page } = t;
  await page.locator('#next').evaluate(node => { node.textContent = 'Submit order'; });
  await ui.panel('Go'); await t.toast('Go stopped at step 1'); assert.match(await ui.toast(), /now says “Submit order”/); assert.deepEqual(await t.log(), []);
  await page.locator('#next').evaluate(node => { node.textContent = 'Continue'; });
  await ui.clear(); await ui.panel('Go'); await t.toast('Go finished'); assert.deepEqual(await t.log(), ['next']);
  // The extension's own controls cannot be picked, nor reached by a hand-written flow.
  await ui.open(); await ui.press('New flow'); await ui.press('+ Click something');
  await page.locator('#fep-launcher').click(); assert.equal(await ui.drawer.locator('li.step').count(), 0);
  await page.getByText('Click the button, link, or tab this step should press').waitFor(); await page.keyboard.press('Escape'); await ui.drawer.getByLabel('Flow name').waitFor();
  assert.equal(await ui.drawer.locator('li.step').count(), 0); await ui.press('Close');
  if (await page.locator('#fep-popup').isVisible()) await page.locator('#fep-launcher').click();
  await ui.clear(); await ui.panel('Own'); await t.toast('Own stopped at step 1'); assert.match(await ui.toast(), /not available/);
  assert.equal(await page.locator('#fep-popup').isVisible(), false, 'The launcher was not pressed');
  assert.deepEqual(t.errors, []);
}

// The extension's own messages must not count as text on the page.
async function waiting(browser) {
  const t = await seeded(browser, [flow('Waits', [{ type: 'wait', appear: 'Documents ready' }, click('Next')])]), ui = driver(t), { page } = t;
  const stop = page.getByRole('button', { name: 'Stop', exact: true });
  await ui.panel('Waits'); await page.waitForTimeout(600); assert.deepEqual(await t.log(), []);
  await page.evaluate(() => document.querySelector('h1').insertAdjacentHTML('afterend', '<p>Documents\n READY</p>')); await t.toast('Waits finished'); assert.deepEqual(await t.log(), ['next']);
  await page.evaluate(() => document.querySelector('h1 + p').remove()); await ui.clear();
  await ui.panel('Waits'); await stop.click(); await t.toast('Waits stopped at step 1'); // This message names the awaited text and stays on screen.
  await ui.panel('Waits'); await page.waitForTimeout(900);
  assert.deepEqual(await t.log(), [], 'The text in the extension\'s own message must not satisfy the wait');
  await stop.click();
}

async function live(browser) {
  const t = await seeded(browser, [flow('Live', [fill('load', '5'), click('Save')], { host: '*' }), flow('Only fills', [fill('load', '6')], { host: '*' })], { url: 'https://fep.freyrenergy.com/SALES/create-proposal/123' }), ui = driver(t), { page } = t;
  const dialog = page.getByRole('dialog').filter({ hasText: 'on live data?' });
  for (const leave of [() => ui.press('Cancel', dialog), () => page.keyboard.press('Escape'), () => ui.press('Close', dialog)]) {
    await ui.panel('Live'); await dialog.waitFor(); assert.deepEqual(await dialog.locator('li').allTextContents(), ['Fill “load” · 5', 'Click “Save”']);
    await leave(); await dialog.waitFor({ state: 'detached' }); await page.waitForTimeout(300); assert.deepEqual(await t.log(), [], 'Nothing runs unless it is confirmed');
  }
  assert.equal(await page.locator('#fep-api-toast').count(), 0);
  await ui.panel('Live'); await ui.press('Run on live data', dialog); await t.toast('Live finished'); assert.deepEqual(await t.log(), ['load:5', 'save']);
  await ui.clear(); await ui.panel('Only fills'); await t.toast('Only fills finished'); assert.deepEqual(await t.log(), ['load:6'], 'Filling alone needs no confirmation');
  // Testing a single step in the editor asks too.
  await ui.clear(); await ui.open(); assert.equal(await ui.drawer.locator('.badge.live').textContent(), 'PRODUCTION'); await ui.press('Edit', ui.card('Live')); await ui.press('Test', ui.step(1)); await ui.press('Cancel', dialog); await page.waitForTimeout(300); assert.deepEqual(await t.log(), []);
  assert.deepEqual(t.errors, []);
}

// Built-in steps look for a button by its text. A flow button with the same name must stay invisible to them.
async function namedSave(browser) {
  const body = '<!doctype html><meta charset="utf-8"><h1>Net metering</h1><div id="part"><h3>Application</h3><p><button id="real">Save</button></p></div><p id="tail">End</p><script>window.log=[];document.getElementById("real").onclick=()=>log.push("real save")</script>';
  for (const [page, id, before] of [['net-metering', 'part', 'Net metering'], ['le-and-tfr', 'nationalFeasibilityApplication', 'LE']]) {
    const t = await seeded(browser, [flow('Save', [{ type: 'wait', seconds: 0.5 }], { path: `/LE/${page}/*`, button: beside('Application') }), flow('Auto', [{ type: 'builtin', run: 'details' }], { path: `/LE/${page}/*` })], { url: `https://${UAT}/LE/${page}/5`, body: body.replace('id="part"', `id="${id}"`).replace('<h1>Net metering', `<h1>${before}`) }), ui = driver(t);
    await ui.pageButton('Save').waitFor(); assert.equal(await ui.pageButton('Save').textContent(), 'Save');
    await t.page.evaluate(() => document.querySelector('[data-fep-flow]').shadowRoot.querySelector('button').addEventListener('click', () => log.push('flow button')));
    await ui.panel('Auto'); await t.toast('Auto finished');
    assert.deepEqual(await t.log(), ['real save'], `${page}: only the site's Save is pressed`); assert.deepEqual(t.errors, []);
  }
}

(async () => {
  // Pages come from the fixture; host lookups are blocked so nothing can reach the real site.
  const browser = await chromium.launch({ headless: true, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    const failures = [];
    await Promise.all([building, placement, stopping, safeguards, waiting, live, namedSave].map(run => run(browser).catch(error => failures.push([run.name, error]))));
    for (const [name, error] of failures) console.error(`FAIL ${name}:`, error);
    if (failures.length) { process.exitCode = 1; return; }
    console.log('PASS: flow building, editing, every step type, panel and page buttons, re-insertion, page changes, failures, Stop, single run, changed labels, own controls, live-data confirmation, and Save lookups.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
