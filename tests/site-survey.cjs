const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const project='000000000000000000000123';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(8000);
  const expected=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/site-survey.json'),'utf8'));
  expected.variables.project=project;expected.variables.surveyDetails.projectSize.projectSize=8.25;
  let calls=[],mode='ok';
  await page.route('**/*',route=>{
   const request=route.request();
   if(request.method()==='POST'){
    calls.push({url:request.url(),payload:request.postDataJSON()});
    if(mode==='network')return route.abort();
    if(mode==='plain')return route.fulfill({status:502,contentType:'text/plain',body:'Bad gateway'});
    const data=mode==='graphql'?{errors:[{message:'Survey rejected'}]}:mode==='failed'?{success:false,message:'Invalid survey'}:{data:{saveSurvey:{message:'Survey saved'}}};
    return route.fulfill({status:mode==='http'?422:200,contentType:'application/json',body:JSON.stringify(data)});
   }
   const status=request.url().includes('project-tracker')?'Site Survey':'Won';
   return route.fulfill({contentType:'text/html',body:`<h1>Survey test project</h1><span class="ant-tag">${status}</span><div class="ant-descriptions-item"><span class="ant-descriptions-item-label">System Size</span><span class="ant-descriptions-item-content">8.25 kW</span></div>`});
  });
  await page.addInitScript(()=>{
   localStorage.setItem('fep-master-last-seen-version','"1.0.5"');
   window.chrome={runtime:{getManifest:()=>({version:'1.0.5'})},storage:{local:{
    get:async(keys,callback)=>{const result={};for(const key of Array.isArray(keys)?keys:[keys])result[key]=JSON.parse(localStorage.getItem(key)||'null');callback?.(result);return result;},
    set:async data=>{for(const [key,value]of Object.entries(data))localStorage.setItem(key,JSON.stringify(value));}
   }}};
  });
  const inject=async()=>{await page.addStyleTag({path:path.join(root,'ui.css')});for(const file of ['custom-tools.js','payment-tools.js','request-defaults.js','request-tools.js','content.js'])await page.addScriptTag({path:path.join(root,file)});};
  const button=()=>page.getByRole('button',{name:'Fill Site Survey Form',exact:true});
  let index=0;
  for(const [front,api]of [['uat-fep','uat-fep-api'],['qa-fep','qa-fep-api'],['stg-fep','stg-fep-api'],['fep','fep-api']]){
   const area=index++%2?'SE/project-tracker':'SALES/my-projects';
   await page.goto(`https://${front}.freyrenergy.com/${area}/project-details/${project}`);await inject();
   await button().click();await page.getByText('✓ Site Survey submitted',{exact:true}).waitFor();
   assert.equal(calls.at(-1).url,`https://${api}.freyrenergy.com:444/api/v1/graphql`);
   assert.deepEqual(calls.at(-1).payload,expected,'Complete supplied cURL preserved except live project ID and size');
   assert(await button().isEnabled());
   // The same default and endpoint must also be used by Other cURLS.
   await page.evaluate(()=>FepRequestTools.open());
   await page.getByRole('button',{name:'Site Survey',exact:true}).click();
   await page.getByRole('button',{name:'Review & send now',exact:true}).click();
   if(!await page.getByLabel('Payload to send',{exact:true}).count())throw new Error('Survey review did not open: '+(await page.getByRole('status').allTextContents()).join(' '));
   assert.deepEqual(JSON.parse(await page.getByLabel('Payload to send',{exact:true}).inputValue()),expected);
   await page.getByRole('button',{name:'Send request',exact:true}).click();
   await page.getByRole('status').filter({hasText:'Request sent. Saved configuration unchanged.'}).waitFor();
   assert.equal(calls.at(-1).url,`https://${api}.freyrenergy.com:444/api/v1/graphql`);
   assert.deepEqual(calls.at(-1).payload,expected);
   await page.getByRole('button',{name:'Close',exact:true}).click();
  }
  await page.evaluate(()=>FepRequestTools.open());await page.getByRole('button',{name:'Site Survey',exact:true}).click();
  await page.getByLabel('variables.surveyDetails.surveyName',{exact:true}).fill('My saved survey engineer');
  await page.getByRole('button',{name:'Save for future runs',exact:true}).click();await page.getByRole('status').filter({hasText:'Saved. Future runs'}).waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();await page.reload();await inject();
  await button().click();await page.getByText('✓ Site Survey submitted',{exact:true}).waitFor();assert.equal(calls.at(-1).payload.variables.surveyDetails.surveyName,'My saved survey engineer');
  await page.evaluate(()=>FepRequestTools.open());await page.getByRole('button',{name:'Site Survey',exact:true}).click();
  await page.getByRole('button',{name:'Reset to default',exact:true}).click();await page.getByRole('status').filter({hasText:'Default restored'}).waitFor();
  await page.getByRole('button',{name:'Close',exact:true}).click();await button().click();await page.getByText('✓ Site Survey submitted',{exact:true}).waitFor();assert.deepEqual(calls.at(-1).payload,expected);
  for(const next of ['graphql','http','failed','plain','network']){
   mode=next;await button().click();
   await page.getByText(['plain','network'].includes(next)?'✗ Site Survey error':'✗ Site Survey failed',{exact:true}).waitFor();assert(await button().isEnabled());
  }
  const count=calls.length;await page.locator('.ant-descriptions-item').evaluate(node=>node.remove());
  await button().click();await page.getByText('✗ Could not find project size on this page.',{exact:true}).waitFor();assert.equal(calls.length,count,'Missing size does not send the sample project size');
  console.log('PASS: new survey default matches full cURL; live IDs/size and fixed supplied coordinates; inline and workspace endpoints across all four environments; saved overrides/reset; GraphQL/HTTP/invalid-response/network failures and missing size. All sends simulated.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
