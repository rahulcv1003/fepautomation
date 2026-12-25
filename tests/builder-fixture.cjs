// Shared page for the builder tests: Ant-style controls, repeated labels, a radio
// group, a parent and child dropdown, tabs, and buttons. Storage is simulated.
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const item = (label, control) => `<div class="ant-form-item"><div class="ant-form-item-label"><label>${label}</label></div>${control}</div>`;
const select = (id, options) => `<div class="ant-select" data-testid="${id}"><div class="ant-select-selector"><input readonly aria-controls="${id}_list"><span class="ant-select-selection-item"></span></div></div><div class="ant-select-dropdown" style="display:none"><div id="${id}_list">${options.map(option => `<div class="ant-select-item-option"><span class="ant-select-item-option-content">${option}</span></div>`).join('')}</div></div>`;
const html = `<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;margin:24px;width:760px}.ant-form-item{margin:10px 0}.ant-select-selector{border:1px solid #bbb;min-height:28px;width:260px;display:flex}.ant-select-selector input{width:20px;border:0}.ant-select-dropdown{border:1px solid #999;background:#fff;width:260px}</style>
<h1>Create proposal</h1><div role="tablist"><button role="tab" id="tab-basic">Basic</button><button role="tab" id="tab-extra">Extra</button></div>
${item('DISCOM', select('discom', ['Utility North', 'Utility South']))}
<div id="subsidyEnergyRequirements">${item('Subsidy', '<div class="ant-radio-group"><label><input type="radio" name="subsidy" value="Yes"> Yes</label><label><input type="radio" name="subsidy" value="No"> No</label></div>')}</div>
${item('Current Contract Load', '<input name="load">')}
${item('Current Grid/Home Phase', select('phase', ['1 Phase', '3 Phase']))}
${item('Required Solar System Size', select('size', ['Size for 1 Phase']))}
${item('Required Solar Inverter Phase', select('inverter', ['1', '3']))}
${item('Available Roof Area', '<input name="roof">')}
<div id="cards"><div class="card" id="flat"><div>Flat Roof</div></div><div class="card"><div>Sloped</div></div></div>
${item('Pincode', '<input class="pin">')}${item('Pincode', '<input class="pin">')}
${item('Grid tariff', '<input name="tariff">')}
${item('Visit date', '<input type="date" name="visit">')}
${item('Notes', '<textarea name="notes"></textarea>')}
<label><input type="checkbox" name="agree"> Terms accepted</label>
<div id="extra" hidden>${item('Coupon', '<input name="coupon">')}</div>
<p><button id="next">Next</button> <button id="save">Save</button> <a href="#help">Help</a></p>
<script>
window.log=[];
document.querySelectorAll('.ant-select').forEach(box=>{const id=box.dataset.testid,list=document.getElementById(id+'_list'),popup=list.parentElement;
 box.querySelector('.ant-select-selector').onmousedown=()=>{popup.style.display='block'};
 box.querySelector('input').onkeydown=event=>{if(event.key==='Escape')popup.style.display='none'};
 document.addEventListener('mousedown',event=>{if(!popup.contains(event.target)&&!box.contains(event.target))popup.style.display='none'});
 list.onclick=event=>{const option=event.target.closest('.ant-select-item-option');if(!option)return;const value=option.textContent;box.querySelector('.ant-select-selection-item').textContent=value;popup.style.display='none';log.push(id+':'+value);
  if(id==='phase')document.getElementById('size_list').innerHTML='<div class="ant-select-item-option"><span class="ant-select-item-option-content">Size for '+value+'</span></div>';};});
document.querySelectorAll('input,textarea').forEach(node=>node.addEventListener('change',()=>log.push((node.name||node.className)+':'+(node.type==='radio'||node.type==='checkbox'?node.value+'='+node.checked:node.value))));
document.getElementById('tab-extra').onclick=()=>{setTimeout(()=>{document.getElementById('extra').hidden=false},400)};
document.getElementById('flat').onclick=()=>log.push('flat');
document.getElementById('next').onclick=()=>log.push('next');
document.getElementById('save').onclick=()=>log.push('save');
</script>`;
const FILES = ['custom-tools.js', 'builder.js', 'payment-tools.js', 'request-defaults.js', 'request-tools.js', 'content.js'];
async function setup(browser, { url = 'https://uat-fep.freyrenergy.com/SALES/create-proposal/123', stored = {}, files = FILES, body = html, viewport = { width: 1280, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body }));
  await page.addInitScript(({ stored, version }) => {
    const data = JSON.parse(localStorage.getItem('store') || 'null') || { 'fep-master-last-seen-version': version, 'fep-crumble-promo-v1': { disabled: true }, ...stored };
    const persist = () => localStorage.setItem('store', JSON.stringify(data)); persist();
    window.store = data; window.sent = [];
    window.chrome = { runtime: { getManifest: () => ({ version }), sendMessage: async request => { sent.push(request); return { ok: true, status: 200, data: { success: true } }; } }, storage: { local: {
      get: async (keys, callback) => { const result = {}; for (const key of [].concat(keys)) if (key in data) result[key] = JSON.parse(JSON.stringify(data[key])); callback?.(result); return result; },
      set: async values => { Object.assign(data, JSON.parse(JSON.stringify(values))); persist(); }
    } } };
  }, { stored, version: require('../manifest.json').version });
  const inject = async () => { await page.addStyleTag({ path: path.join(root, 'ui.css') }); for (const file of files) await page.addScriptTag({ path: path.join(root, file) }); await page.locator('#fep-launcher').waitFor(); };
  await page.goto(url); await inject();
  return { page, context, errors, inject, rules: () => page.evaluate(() => store['fep-custom-fields-v1'] || []), flows: () => page.evaluate(() => store['fep-flows-v1'] || []), log: () => page.evaluate(() => log), toast: textValue => page.locator('#fep-api-toast').filter({ hasText: textValue }).waitFor({ timeout: 25000 }) };
}
module.exports = { setup, html, FILES, root };
