// Current extension UI on a local demo page. No live customer pages or API calls.
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const version=require('../manifest.json').version;
const out=path.join(root,'store-assets',version);
const captures=path.join(out,'source-captures');
for(const dir of [out,captures,...['screenshots','icons','promo'].map(dir=>path.join(out,dir))])fs.mkdirSync(dir,{recursive:true});
const mark=fs.readFileSync(path.join(root,'icons/mark.svg'),'utf8');
const data=file=>'data:image/png;base64,'+fs.readFileSync(file).toString('base64');
const fixture=`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:13px Arial,sans-serif;color:#23303c;background:#f4f5f6}header{height:64px;padding:0 28px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e3e5e7;background:white}header strong{font-size:16px}header span{font-size:11px;color:#7a858d}.shell{display:flex;padding:24px;gap:22px}nav{width:178px;background:#fff;border:1px solid #e4e6e8;border-radius:10px;padding:16px 0;flex-shrink:0}nav p{padding:12px 18px;margin:0;font-size:12px;color:#7b8590}nav .on{background:#eef3e2;color:#57731b;border-left:3px solid #8eae36}main{flex:1;min-width:0}.intro{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.intro h1{font-size:20px;margin:0}.intro small{font-size:10px;color:#8b939b}.form{background:#fff;border:1px solid #e2e5e7;border-radius:10px;padding:24px}.form h2{font-size:14px;margin:0 0 24px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:22px 18px}label{display:block;color:#64717e;font-size:11px}input,select{display:block;margin-top:8px;width:100%;padding:11px 12px;border:1px solid #dce1e5;border-radius:6px;background:white;font:13px Arial;color:#26333f}.tag{display:inline-block;font-size:10px;padding:5px 9px;background:#edf2df;color:#6d852b;border-radius:4px}.note{font-size:11px;color:#89939d;margin-top:22px}.install{display:flex;align-items:center;gap:0;flex-wrap:wrap;row-gap:10px;padding:18px 0}.ant-tag{font-size:11px}.details{display:flex;justify-content:space-between;gap:16px;padding:20px 0;border-bottom:1px solid #e6e9eb}.details span{display:block;color:#8a949d;font-size:10px;margin-bottom:8px}.details strong{font-weight:500;font-size:14px}.stages{margin-top:25px;display:grid;gap:12px}.stage{border:1px solid #e4e8eb;border-radius:7px;padding:18px;display:flex;justify-content:space-between;font-size:12px}.stage small{color:#81933d}</style><header><strong>FEP <span> / Demo workspace</span></strong><span>UAT · Demo data</span></header><div class=shell><nav><p>Customer details</p><p>Project type</p><p>Subsidy requirements</p><p class=on>System type</p><p>Area & structure</p><p>Payback period</p></nav><main><div class=intro><h1>Project details</h1><small>DEMO PROJECT</small></div><section class=form><h2>System type</h2><div class=fields><label>Current Contract Load<input name=load value="5.5"></label><label>Current Grid/Home Phase<select name=phase><option>1 Phase</option><option selected>3 Phase</option></select></label><label>Required Solar System Size<input name=size value="5.75 kW"></label><label>Required Solar Inverter Phase<select><option>3 Phase</option></select></label><label>Available Roof Area<input name=roof value=1500></label><label>Structure Type<select><option>Flat Roof</option></select></label></div><p class=note>Demo values used to show the extension. No customer records.</p></section></main></div>`;
const install=`<div class=intro><h1>Demo Home</h1><span class=tag>Installation</span></div><section class=form><h2>Project tracker</h2><div class=details><div><span>Project ID</span><strong class=ant-tag>Project ID : 2000000001</strong></div><div class=ant-descriptions-item><span class=ant-descriptions-item-label>System Size</span><strong class=ant-descriptions-item-content>5.75 kW</strong></div><div><span>Environment</span><strong>UAT</strong></div></div><div class=install><span class=ant-tag>Installation</span></div><div class=stages><div class=stage>Site survey<small>Completed</small></div><div class=stage>Pre installation<small>Ready</small></div><div class=stage>Post installation<small>Ready</small></div><div class=stage>Quality check<small>Ready</small></div></div><p class=note>Demo workspace · Requests use the current project.</p></section>`;
const specs=[
 ['01-workspace','YOUR FEP WORKSPACE','Less typing.<br>More done.','Fill supported forms from one compact panel.','Lead forms · Proposals · Purchase orders','workspace'],
 ['02-custom-fields','CUSTOMIZE THIS PAGE','Your fields.<br>Your values.','Save the values you use most. Apply them at the right point in the form.','Exact dropdown values. Rules for each page.','rules'],
 ['03-other-curls','OTHER cURLS','Save a request.<br>Or send it once.','Keep reusable settings for payments, surveys, installation, and QC.','One place to edit your requests.','requests'],
 ['04-review-send','REVIEW & SEND','Know what<br>you’re sending.','Check the environment and final payload before you send.','One-time edits leave saved settings unchanged.','review'],
 ['05-installation','INSTALLATION & QC','Keep the next<br>step close.','Pre Installation, Post Installation, and QC actions sit together.','Project IDs and system size follow the page.','installation']
];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:740}});page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:fixture}));
  await page.addInitScript(version=>{
   localStorage.setItem('fep-master-last-seen-version',JSON.stringify(version));
   localStorage.setItem('fep-crumble-promo-v1',JSON.stringify({disabled:true}));
   window.chrome={runtime:{getManifest:()=>({version}),sendMessage:async()=>{throw Error('Store capture must never submit requests');}},storage:{local:{get:async(keys,callback)=>{const result={};for(const key of Array.isArray(keys)?keys:[keys])result[key]=JSON.parse(localStorage.getItem(key)||'null');callback?.(result);return result;},set:async data=>{for(const [key,value]of Object.entries(data))localStorage.setItem(key,JSON.stringify(value));}}}};
  },version);
  const inject=async()=>{await page.addStyleTag({path:path.join(root,'ui.css')});for(const file of ['custom-tools.js','builder.js','payment-tools.js','request-defaults.js','request-tools.js','content.js'])await page.addScriptTag({path:path.join(root,file)});};
  await page.goto('https://uat-fep.freyrenergy.com/SALES/my-projects/project-details/create-proposal/000000000000000000000001');await inject();
  await page.locator('#fep-launcher').waitFor();
  // Reposition through the launcher's existing drag gesture.
  let box=await page.locator('#fep-launcher').boundingBox();await page.mouse.move(box.x+20,box.y+20);await page.mouse.down();await page.mouse.move(920,650,{steps:10});await page.mouse.up();
  await page.locator('#fep-launcher').click();
  await page.screenshot({path:path.join(captures,'workspace.png')});
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:1000,height:1040});
  await page.evaluate(()=>FepBuilder.open());
  const drawer=page.locator('#fep-builder');
  for(const [selector,value]of [['input[name=load]','5.5'],['select[name=phase]','3 Phase']]){
   const label=await page.locator(selector).evaluate(node=>FepCustomTools.engine.labelOf(node).toLowerCase());
   const row=drawer.locator(`.row[data-name="${label}"]`);await row.locator('.row-head').click();await row.getByLabel('My value').check();
   await row.getByLabel(selector.startsWith('select')?'Option text':'Value',{exact:true}).fill(value);
   await row.getByRole('button',{name:'Save',exact:true}).click();await drawer.getByRole('status').filter({hasText:'Saved'}).waitFor();
  }
  await page.getByRole('dialog').screenshot({path:path.join(captures,'rules.png')});
  await drawer.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>FepRequestTools.open());
  await page.getByRole('button',{name:'QC Form',exact:true}).waitFor();
  await page.getByRole('dialog').screenshot({path:path.join(captures,'requests.png')});
  await page.getByRole('button',{name:'Pre-installation',exact:true}).click();
  await page.getByLabel('variables.input.projectDetails.projectName',{exact:true}).fill('Demo Home');
  await page.getByLabel('variables.input.customerDetails.nameofClientOnSite',{exact:true}).fill('Demo Customer');
  await page.evaluate(()=>FepRequestTools.configure({getEndpoint:()=> 'https://uat-fep-api.freyrenergy.com:444/api/v1/graphql',getContext:()=>({projectId:'000000000000000000000001',uniqueId:2000000001,systemSize:5.75})}));
  await page.getByRole('button',{name:'Review & send now',exact:true}).click();
  await page.getByRole('dialog').screenshot({path:path.join(captures,'review.png')});
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.setViewportSize({width:1000,height:740});
  await page.goto('https://uat-fep.freyrenergy.com/SE/project-tracker/project-details/000000000000000000000001');
  await page.locator('main').evaluate((node,html)=>node.innerHTML=html,install);
  await page.locator('nav').evaluate(node=>node.innerHTML='<p>Overview</p><p>Proposals</p><p>Purchase order</p><p class="on">Installation</p><p>Documents</p>');
  await inject();await page.getByRole('button',{name:'Fill QC Form',exact:true}).waitFor();
  await page.screenshot({path:path.join(captures,'installation.png')});
  assert.deepEqual(errors,[],'Capture pages have no runtime errors');

  const design=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});
  const base=`*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}body{font-family:Arial,Helvetica,sans-serif;background:#f3f2ee;color:#242529;-webkit-font-smoothing:antialiased}.brand{display:flex;align-items:center;gap:12px;font-size:14px;font-weight:600}.brand svg{width:34px;height:34px}.version{font-size:11px;color:#8b8b86;margin-left:14px;font-weight:400}.head{position:absolute;top:40px;left:56px;right:56px;display:flex;justify-content:space-between;align-items:center}.head small{font-size:10px;letter-spacing:1.2px;color:#8a8b85}.copy{position:absolute;left:56px;top:204px;width:370px}.eyebrow{font-size:10px;font-weight:600;letter-spacing:2px;color:#777d68;margin-bottom:24px}h1{font-size:57px;line-height:1.045;letter-spacing:-2.7px;margin:0;font-weight:600}.description{font-size:17px;line-height:1.6;color:#777a75;margin-top:26px;max-width:318px}.detail{margin-top:38px;font-size:12px;line-height:1.65;color:#53594e;max-width:310px;border-left:2px solid #a4b46d;padding-left:14px}.screen{position:absolute;left:477px;top:121px;width:747px;height:595px;background:#e9e9e3;border:1px solid #dedfd7;border-radius:24px;display:flex;justify-content:center;align-items:center;overflow:hidden}.screen img{max-width:100%;max-height:100%;object-fit:contain}.screen.dialog{padding:20px;background:#e9e9e3}.screen.dialog img{max-height:555px;max-width:667px;border-radius:16px;box-shadow:0 16px 40px #22232612}.screen.full img{width:100%;height:100%;object-fit:contain}.foot{position:absolute;bottom:35px;left:56px;right:56px;border-top:1px solid #d9dcd1;padding-top:16px;display:flex;justify-content:space-between;font-size:10px;color:#92948b}.num{color:#697158;font-variant-numeric:tabular-nums}`;
  for(let i=0;i<specs.length;i++){
   const [file,eyebrow,title,description,detail,capture]=specs[i];
   const isFull=['workspace','installation'].includes(capture);
   await design.setContent(`<style>${base}${[2,3].includes(i)?'h1{font-size:50px;letter-spacing:-2.2px}':''}</style><div class=head><div class=brand>${mark}<span>FEP Master Autofill Suite<span class=version>${version}</span></span></div><small>BUILT FOR FEP</small></div><div class=copy><div class=eyebrow>${eyebrow}</div><h1>${title}</h1><p class=description>${description}</p><div class=detail>${detail}</div></div><div class="screen ${isFull?'full':'dialog'}"><img src="${data(path.join(captures,capture+'.png'))}"></div><div class=foot><span>Actual extension UI · Demo data</span><span class=num>0${i+1} / 05</span></div>`);
   await design.screenshot({path:path.join(out,'screenshots',file+'.png')});
  }
  // Same vector mark as the shipped extension, with the store's recommended 16 px padding.
  for(const size of [128,256,512]){
   await design.setViewportSize({width:size,height:size});
   await design.setContent(`<style>html,body{margin:0;background:transparent;width:100%;height:100%;display:grid;place-items:center}svg{width:75%;height:75%;display:block}</style>${mark}`);
   await design.screenshot({path:path.join(out,'icons',`store-icon-${size}.png`),omitBackground:true});
  }
  for(const size of [16,32,48])fs.copyFileSync(path.join(root,`icons/icon${size}.png`),path.join(out,'icons',`toolbar-icon-${size}.png`));
  await design.setViewportSize({width:440,height:280});
  await design.setContent(`<style>${base}body{background:#242529;color:#f3f3ef}.tile{padding:26px 30px}.brand{font-size:12px;color:#c9cbc4}.brand svg{width:28px;height:28px;border:1px solid #494b48;border-radius:9px}h1{font-size:43px;letter-spacing:-1.8px;margin-top:27px;line-height:1.02}.line{height:2px;width:35px;background:#b4c781;margin-top:22px}.tagline{font-size:11px;color:#aeb2a8;margin-top:14px}</style><div class=tile><div class=brand>${mark}FEP Master Autofill Suite</div><h1>Less typing.<br>More done.</h1><div class=line></div><div class=tagline>Forms, saved values & requests.</div></div>`);
  await design.screenshot({path:path.join(out,'promo','small-promo-440x280.png')});
  await design.setViewportSize({width:1400,height:560});
  await design.setContent(`<style>${base}body{background:#242529;color:#f4f4ef}.marquee{position:absolute;left:86px;top:80px;right:86px}.brand{font-size:17px;color:#c6c9c0}.brand svg{width:40px;height:40px}h1{font-size:82px;letter-spacing:-3.8px;margin-top:68px}.sub{font-size:22px;color:#b3b9a8;line-height:1.5;margin-top:24px}.glyph{position:absolute;right:80px;top:125px;width:288px;height:288px;border:1px solid #41453b;border-radius:72px;display:grid;place-items:center}.glyph svg{width:240px;height:240px}.accent{height:3px;width:60px;background:#b4c781;margin-top:38px}</style><div class=marquee><div class=brand>${mark}FEP Master Autofill Suite</div><h1>Less typing.<br>More done.</h1><div class=sub>Autofill forms. Save your values.<br>Edit and send requests, right in FEP.</div><div class=accent></div></div><div class=glyph>${mark}</div>`);
  await design.screenshot({path:path.join(out,'promo','marquee-1400x560.png')});
  const listing=`STORE TITLE\nFEP Master Autofill Suite\n\nPROMO TITLE\nLess typing. More done.\n\nSHORT DESCRIPTION\nFill FEP forms, save custom field values, and edit or send payment, survey, installation, and QC requests.\n\nOVERVIEW\nSpend less time filling FEP forms.\n\nFEP Master Autofill Suite helps you fill supported forms and manage common requests without leaving FEP.\n\n• Autofill leads, proposals, and purchase orders.\n• Save custom field values, including exact dropdown options.\n• Edit reusable requests or review and send them once.\n• Use payment, survey, Pre Installation, Post Installation, and QC actions.\n• Work across UAT, QA, staging, and production.\n\nSaved rules and request settings stay in Chrome’s local storage. Review details before sending a request. Requires access to a supported FEP environment.\n\nWHAT'S NEW — ${version}\nOther cURLS now lets you save changes for future runs or send a request once. Includes QC, updated installation forms, one-click advance payments, and a cleaner workspace.\n`;
  assert(listing.split('SHORT DESCRIPTION\n')[1].split('\n')[0].length<=132);
  fs.writeFileSync(path.join(out,'listing-copy.txt'),listing);
  const guide=`# Chrome Web Store assets — ${version}\n\nUpload the files below in the Store listing section. These are listing assets, not the extension upload ZIP.\n\n- Store icon: icons/store-icon-128.png (128 × 128; 96 × 96 artwork with 16 px transparent padding).\n- Screenshots: screenshots/01 through 05, in order (all 1280 × 800, opaque RGB PNG).\n- Small promo tile: promo/small-promo-440x280.png.\n- Marquee promo tile: promo/marquee-1400x560.png.\n- Copy: listing-copy.txt contains the title, promotional headline, short description, overview, and update notes.\n- Larger 256/512 icon exports are included for future use. Toolbar icons match the shipped extension.\n\nThe screenshots show the actual ${version} extension running against a local demo FEP-style page. No customer account was opened and no requests were submitted. Source UI captures are in source-captures/. Promotional captions are separate from the product UI. The icons retain the existing extension mark; this pack does not change your published extension package.\n\nSpecs checked against Google's official documentation on 1 November 2026:\nhttps://developer.chrome.com/docs/webstore/images\nhttps://developer.chrome.com/docs/webstore/best-listing\n`;
  fs.writeFileSync(path.join(out,'UPLOAD-GUIDE.md'),guide);
  const preview=`<!doctype html><meta charset=utf-8><title>FEP store assets ${version}</title><style>body{font:15px/1.6 Arial;margin:36px;background:#eee;color:#222}h1{letter-spacing:-1px}main{max-width:1280px;margin:auto}img{max-width:100%;display:block;border:1px solid #ddd;margin:18px 0 40px}section{display:flex;align-items:center;gap:24px}section img{width:128px}a{color:#333}</style><main><h1>FEP Master Autofill Suite · Store assets</h1><p>Version ${version} · <a href="listing-copy.txt">Listing copy</a> · <a href="UPLOAD-GUIDE.md">Upload guide</a></p><section><img src="icons/store-icon-128.png"><div><b>Less typing. More done.</b><br>Five screenshots, two promo graphics, and matching icons.</div></section>${specs.map(([file])=>`<img src="screenshots/${file}.png">`).join('')}<img src="promo/small-promo-440x280.png"><img src="promo/marquee-1400x560.png"></main>`;
  fs.writeFileSync(path.join(out,'preview.html'),preview);
  const manifest=[];
  for(const dir of ['screenshots','promo','icons'])for(const file of fs.readdirSync(path.join(out,dir))){const buffer=fs.readFileSync(path.join(out,dir,file));manifest.push({file:dir+'/'+file,width:buffer.readUInt32BE(16),height:buffer.readUInt32BE(20),colorType:buffer[25]});}
  for(const item of manifest.filter(item=>item.file.startsWith('screenshots/'))){assert.equal(item.width,1280);assert.equal(item.height,800);assert.equal(item.colorType,2);}
  for(const item of manifest.filter(item=>item.file.startsWith('promo/')))assert.equal(item.colorType,2);
  fs.writeFileSync(path.join(out,'asset-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify({folder:out,assets:manifest},null,2));
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
