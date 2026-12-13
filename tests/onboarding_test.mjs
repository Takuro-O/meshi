import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const b=await chromium.launch();let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const ctx=await b.newContext({viewport:{width:390,height:800}});const pg=await ctx.newPage();const errs=[];pg.on('pageerror',e=>errs.push(String(e)));
await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
await pg.route('**/*',r=>{const u=r.request().url();if(u==='https://takuro-o.github.io/meshi/')return r.fulfill({status:200,contentType:'text/html',body:html});return r.abort();});
await pg.goto('https://takuro-o.github.io/meshi/');await pg.waitForTimeout(300);
const txt=s=>pg.locator(s).innerText();
ck('guide shown when empty',await pg.locator('#resultArea .guide').count()===1);
ck('3 steps',await pg.locator('#resultArea .guide-steps li').count()===3);
ck('spin disabled when empty',await pg.locator('#spinBtn').isDisabled());
await pg.locator('.btn-sample-main').click();await pg.waitForTimeout(200);
ck('samples added (10)',await pg.evaluate(()=>state.stores.length)===10);
ck('guide gone',await pg.locator('#resultArea .guide').count()===0);
ck('spin enabled',await pg.locator('#spinBtn').isEnabled());
await pg.evaluate(()=>showTab('stores'));
ck('sample banner visible',await pg.locator('#sampleBanner').isVisible());
ck('banner says 10',(await txt('#sampleBanner')).includes('10件'));
// visited sample is no longer treated as sample; a custom store stays
await pg.evaluate(()=>{state.stores[0].visits=1;state.stores.push({id:'x1',name:'自分の店',budget:900,genre:'ラーメン',tier:'安め',visits:0,favorite:3,lastVisitAt:null,areas:[]});renderAll();});
ck('banner counts only untouched samples (9)',(await txt('#sampleBanner')).includes('9件'));
await pg.locator('#sampleBanner button').click();await pg.waitForTimeout(200);
const names=await pg.evaluate(()=>state.stores.map(s=>s.name));
ck('own + visited sample kept',names.length===2&&names.includes('自分の店'));
ck('banner hidden after removal',!(await pg.locator('#sampleBanner').isVisible()));
// undo restores
await pg.locator('.toast button, #toast button').first().click().catch(()=>{});await pg.waitForTimeout(200);
ck('undo restores 11',await pg.evaluate(()=>state.stores.length)===11);
// hint for few stores
await pg.evaluate(()=>{state.stores=[{id:'a',name:'店A',budget:900,genre:'ラーメン',tier:'安め',visits:0,favorite:3,lastVisitAt:null,areas:[]}];renderAll();showTab('home');});
ck('few-stores hint',(await txt('#resultArea')).includes('あと2店'));
await pg.evaluate(()=>{state.stores=[];renderAll();});
ck('guide returns when emptied',await pg.locator('#resultArea .guide').count()===1);
ck('no page errors '+errs.join('|'),errs.length===0);
console.log(pass+' pass, '+fail+' fail');await b.close();
