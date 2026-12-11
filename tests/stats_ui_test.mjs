import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const b=await chromium.launch();
let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
async function mk(url='https://takuro-o.github.io/meshi/'){
  const ctx=await b.newContext({viewport:{width:390,height:800}});const pg=await ctx.newPage();
  pg.events=[];pg.errs=[];pg.on('pageerror',e=>pg.errs.push(String(e)));
  await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
  await pg.route('**/*',async r=>{const u=r.request().url();
    if(u==='https://takuro-o.github.io/meshi/'||u==='https://takuro-o.github.io/meshi/index.html')return r.fulfill({status:200,contentType:'text/html',body:html});
    if(u.includes('meshi-api.takstore.workers.dev/event')){pg.events.push({body:r.request().postData(),ct:r.request().headers()['content-type'],method:r.request().method()});return r.fulfill({status:204,body:''});}
    if(u.includes('meshi-api')||/fonts\.g|accounts\.google|gstatic/.test(u))return r.abort();
    return r.abort();});
  await pg.goto(url);await pg.waitForTimeout(300);return pg;}
const names=(pg)=>pg.events.map(e=>JSON.parse(e.body).name);
const P=await mk();
ck('app_open sent on load',names(P).includes('app_open'));
const first=JSON.parse(P.events[0].body);
ck('payload has only name+did',Object.keys(first).sort().join()==='did,name'&&/^[0-9a-f]{24}$/.test(first.did));
ck('sent as text/plain (no preflight)',P.events[0].ct.startsWith('text/plain')&&P.events[0].method==='POST');
const did1=first.did;
await P.evaluate(()=>{addSamples();});
await P.evaluate(()=>showTab('stores'));await P.evaluate(()=>showTab('log'));await P.evaluate(()=>showTab('home'));
ck('tab events',['tab_stores','tab_log'].every(n=>names(P).includes(n))&&!names(P).includes('tab_home'));
await P.locator('#spinBtn').click();await P.waitForTimeout(1000);
ck('spin event',names(P).includes('spin'));
await P.evaluate(()=>reroll());await P.waitForTimeout(1000);
ck('reroll event',names(P).includes('reroll'));
await P.evaluate(()=>confirmVisit());
ck('visit event',names(P).includes('visit'));
ck('route click event',await P.evaluate(()=>{const a=document.querySelector('#tab-home .btn-route');return !a||a.getAttribute('onclick').includes('route_click')}));
// no personal data in any payload
const all=P.events.map(e=>e.body).join('|');
ck('no store names / emails / coords in payloads',!/@|駅前|ラーメン|lat|lng|http/.test(all));
// reload keeps same device id
await P.reload();await P.waitForTimeout(300);
const did2=JSON.parse(P.events.at(-1).body).did;
ck('device id stable across reloads',did1===did2);
// opt out
await P.evaluate(()=>showTab('settings'));
ck('checkbox default checked',await P.locator('#statsChk').isChecked());
await P.locator('#statsChk').uncheck();
const n0=P.events.length;
await P.evaluate(()=>{showTab('stores');track('spin')});await P.waitForTimeout(200);
ck('opt-out: nothing sent',P.events.length===n0);
await P.reload();await P.waitForTimeout(300);
ck('opt-out persists; no app_open',P.events.length===n0&&!(await P.evaluate(()=>statsOn())));
await P.evaluate(()=>showTab('settings'));
ck('checkbox reflects opt-out',!(await P.locator('#statsChk').isChecked()));
await P.locator('#statsChk').check();await P.evaluate(()=>track('spin'));await P.waitForTimeout(200);
ck('opt back in: sending resumes',P.events.length===n0+1);
// local file never sends
const F=await b.newPage();let sent=0;F.on('request',r=>{if(r.url().includes('/event'))sent++});
await F.route(/meshi-api|fonts\.g|accounts\.google|gstatic/,r=>r.abort());await F.goto('file://'+process.cwd()+'/index.html');await F.waitForTimeout(300);
ck('file:// does not send',sent===0);
ck('no page errors '+P.errs.join('|'),P.errs.length===0);
console.log(pass+' pass, '+fail+' fail');await b.close();
