const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function dropdown(id,label,values,current=''){
 return `<div class="ant-form-item"><label>${label}</label><div class="ant-select" data-testid="${id}"><div class="ant-select-selector"><input readonly aria-controls="${id}-list"><span class="ant-select-selection-item">${current}</span></div></div></div><div class="ant-select-dropdown" style="display:none"><div id="${id}-list">${values.map(value=>`<div class="ant-select-item-option ${value==='Choose relationship'?'ant-select-item-option-disabled':''}" ${value==='Choose relationship'?'aria-disabled="true"':''}><span class="ant-select-item-option-content">${value}</span></div>`).join('')}</div></div>`;
}
function input(id,label,placeholder='',value='',disabled=false){return `<div class="ant-form-item"><label for="${id}">${label}</label><input id="${id}" placeholder="${placeholder}" value="${value}" ${disabled?'disabled':''}></div>`;}
const fields=disabled=>input('applicantName','Applicant Name','Applicant Name','CUSTOMER NAME',disabled)+input('pan','Pan Number','','ABCDE1234F',disabled)+input('applicantMobile','Mobile Number of the applicant','Enter Mobile number','',disabled)+input('applicantEmail','Email of the Applicant','Email of the Applicant','',disabled);
const html=`<meta charset="utf-8"><style>body{font:13px Arial;padding:20px}.ant-form-item{margin:8px 0}.ant-select-selector{padding:8px;border:1px solid #ddd}.ant-select-selector input{width:1px}.ant-select-item-option{padding:8px}.ant-select-item-option-disabled{color:#aaa}input{padding:8px}.ant-select-dropdown{background:#fff;position:relative;z-index:9999}</style>`+
 dropdown('site','Site Status',['Ready Building'])+dropdown('name-change','Name Change Required',['No'])+dropdown('category-change','Category Change Required',['No'])+
 dropdown('finance','Is project under finance',['No','Yes'],'No')+dropdown('different','Is the loan applicant different from the customer?',['No','Yes'],'No')+
 input('phoneNumber','Customer Mobile Number','','2281260455',true)+'<div id="applicant-fields">'+fields(true)+'</div>'+
 dropdown('gender','Gender',['Male','Female'])+dropdown('tenure','Tenure',['24 months'])+dropdown('marital','Marital Status',['Married'])+input('dob','Date of Birth')+
 input('amount','Amount to be financed','Amount to be financed')+input('bill','Monthly Power bill','Monthly Power bill')+dropdown('profession','Profession',['Salaried'])+
 input('income','Monthly Income','Monthly Income')+input('mother','Mother name','Mother')+input('company','Name of the Company','Name of the Company')+
 input('companyEmail','Email of the Company','Email of the Company')+input('companyContact','Mobile Number of the company')+dropdown('jan','Financed through Jan Samarth',['Yes','No'])+input('janSamarthBankName','Bank');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(15000);
  await page.route('**/*',route=>{assert.equal(route.request().method(),'GET','Autofill must not submit or check credit');return route.fulfill({contentType:'text/html',body:html});});
  await page.goto('https://uat-fep.freyrenergy.com/SALES/my-projects/project-details/generate-po/6b1b823aec2666d1e4466db8');
  await page.evaluate(({dropdownSource,fieldsSource})=>{
   const makeDropdown=new Function('return '+dropdownSource)();
   const makeFields=new Function('input','return '+fieldsSource)(function(id,label,placeholder='',value='',disabled=false){return `<div class="ant-form-item"><label for="${id}">${label}</label><input id="${id}" placeholder="${placeholder}" value="${value}" ${disabled?'disabled':''}></div>`;});
   window.events=[];window.savedRules=[];
   document.addEventListener('mousedown',event=>{const selector=event.target.closest('.ant-select-selector');if(selector){const id=selector.parentElement.dataset.testid;document.getElementById(id+'-list').parentElement.style.display='block';}});
   document.addEventListener('click',event=>{
    const option=event.target.closest('.ant-select-item-option');if(!option)return;
    if(option.getAttribute('aria-disabled')==='true'){events.push('disabled-option');return;}
    const list=option.parentElement,id=list.id.replace(/-list$/,''),value=option.textContent;
    document.querySelector(`[data-testid="${id}"] .ant-select-selection-item`).textContent=value;list.parentElement.style.display='none';events.push(id+':'+value);
    if(id==='different'){
     document.getElementById('applicant-fields').innerHTML=makeFields(true);
     if(value==='Yes')setTimeout(()=>{document.getElementById('applicant-fields').innerHTML=makeDropdown('relationship','Relationship Type',['Choose relationship','Spouse','Parent'])+makeFields(false);events.push('applicant-ready');},100);
    }
   });
   document.addEventListener('input',event=>{
    const input=event.target;
    if(input.id==='applicantMobile' && input.value && !/^[45]\d{9}$/.test(input.value))input.value='';
    if(input.id==='pan' && input.value && !/^[A-Z]{3}P[A-Z][1-9]\d{3}[A-Z]$/.test(input.value))input.value='';
    events.push(input.id+':'+input.value);
   });
   const version='1.0.5';window.chrome={runtime:{getManifest:()=>({version})},storage:{local:{get:async(keys,callback)=>{const values={'fep-master-last-seen-version':version,'fep-custom-fields-v1':savedRules,'fep-crumble-promo-v1':{disabled:true}};callback?.(values);return values;},set:async()=>{}}}};
  },{dropdownSource:dropdown.toString(),fieldsSource:fields.toString()});
  await page.addStyleTag({path:path.join(root,'ui.css')});
  for(const file of ['custom-tools.js','payment-tools.js','request-defaults.js','request-tools.js','content.js'])await page.addScriptTag({path:path.join(root,file)});
  const run=async(name='Finance')=>{
   await page.evaluate(()=>{document.getElementById('fep-launcher')?.removeAttribute('data-state');document.getElementById('fep-api-toast')?.remove();});
   await page.locator('#fep-launcher').click();await page.getByRole('button',{name,exact:true}).click();
   await page.waitForFunction(()=>document.getElementById('fep-launcher').dataset.state==='done');
   assert.equal(await page.locator('#fep-api-toast').filter({hasText:'Autofill stopped'}).count(),0,'Finance run completes');
  };
  const phones=new Set(),pans=new Set(),emails=new Set();
  for(let index=0;index<3;index++){
   await run();
   assert.equal(await page.locator('[data-testid=different] .ant-select-selection-item').textContent(),'Yes');
   assert.equal(await page.locator('[data-testid=relationship] .ant-select-selection-item').textContent(),'Spouse');
   const phone=await page.locator('#applicantMobile').inputValue(),pan=await page.locator('#pan').inputValue(),email=await page.locator('#applicantEmail').inputValue(),name=await page.locator('#applicantName').inputValue();
   assert.match(phone,/^[45]\d{9}$/);assert.match(pan,/^[A-Z]{3}P[A-Z][1-9]\d{3}[A-Z]$/);assert.equal(pan[4],name.split(' ').at(-1)[0]);
   assert.match(email,/^applicant\.[a-z0-9]+\.[a-f0-9]{32}@example\.com$/);assert(email.split('@')[0].length<=64);
   assert(!phones.has(phone));assert(!pans.has(pan));assert(!emails.has(email));phones.add(phone);pans.add(pan);emails.add(email);
   assert.equal(await page.locator('#phoneNumber').inputValue(),'2281260455','Customer mobile is untouched');
   assert.notEqual(name,'CUSTOMER NAME');
  }
  const events=await page.evaluate(()=>events);assert(!events.includes('disabled-option'),'Skip disabled relationship option');
  assert(events.indexOf('different:Yes')<events.indexOf('applicant-ready'));
  // Explicit saved applicant values still participate at the correct field step.
  await page.evaluate(()=>{savedRules=[{id:'applicant-email',name:'Applicant Email',host:location.hostname,path:'/SALES/my-projects/project-details/generate-po/*',enabled:true,value:'custom-applicant@example.com',locator:{kind:'id',value:'applicantEmail',type:'text',count:1,occurrence:0}}];});
  await run();assert.equal(await page.locator('#applicantEmail').inputValue(),'custom-applicant@example.com');
  await page.evaluate(()=>savedRules=[]);
  await run('Non Finance');
  assert.equal(await page.locator('[data-testid=finance] .ant-select-selection-item').textContent(),'No','Non Finance retains its original mode');
  assert.equal(await page.locator('#phoneNumber').inputValue(),'2281260455');
  console.log('PASS: actual Finance flow selects a different applicant and enabled relationship before dependent fields; repeated runs produce fresh 4/5 mobile, PAN format/surname, and unique email; customer mobile unchanged; custom rules and Non Finance preserved. No submissions.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
