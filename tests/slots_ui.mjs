import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch(); let pass=0, fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const mk = (n)=>JSON.stringify({stores:Array.from({length:n},(_,i)=>({id:'s'+i,name:'店'+i,budget:1000,genre:'和食',tier:'mid',visits:0,favorite:3,lastVisitAt:null})),genres:['和食'],history:[],household:1});
async function page({stores=30, flag=true, session=false, status=null, extra=null, url='file://'+process.cwd()+'/index.html'}={}){
  const ctx = await b.newContext({viewport:{width:390,height:844}, geolocation:{latitude:35.68,longitude:139.76}, permissions:['geolocation']});
  await ctx.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='.tab-page{display:flex !important}.tab-bar{display:none !important}';document.head.appendChild(st)})});
  const p = await ctx.newPage(); p.errs=[]; p.calls=[];
  p.on('pageerror',e=>p.errs.push(e.message));
  await p.addInitScript(([d,flag,session,extra])=>{ localStorage.setItem('meshi-nudge-seen','1'); localStorage.setItem('meshi-gacha-data', d); if(flag) localStorage.setItem('meshi-pro-ui','1'); if(session) localStorage.setItem('meshi-session', JSON.stringify({token:'t',user:{email:'a@b.jp',name:'A'}})); if(extra!=null) localStorage.setItem('meshi-extra-slots', String(extra)); },[mk(stores),flag,session,extra]);
  await p.route('https://meshi-api.takstore.workers.dev/**', async r=>{ const u=new URL(r.request().url()); p.calls.push(r.request().method()+' '+u.pathname+' '+(r.request().postData()||''));
    const h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','content-type':'application/json'};
    if(r.request().method()==='OPTIONS') return r.fulfill({status:204,headers:h});
    if(u.pathname==='/billing/status') return r.fulfill({status:200,headers:h,body:JSON.stringify(typeof status==='function'?status():status)});
    if(u.pathname==='/billing/slots-checkout') return r.fulfill({status:200,headers:h,body:JSON.stringify({url:'https://checkout.stripe.com/c/pay/cs_test_x'})});
    if(u.pathname==='/data') return r.fulfill({status:200,headers:h,body:JSON.stringify({data:null,version:0})});
    if(u.pathname==='/nearby') return r.fulfill({status:200,headers:h,body:JSON.stringify({places:[{id:'ChIJabc',name:'近所のラーメン',genre:'ラーメン',address:'東京都千代田区1-1',rating:4.2,reviews:100,openNow:true}],remaining:14})});
    r.fulfill({status:404,headers:h,body:'{}'}); });
  await p.route('https://checkout.stripe.com/**', r=>r.fulfill({status:200,contentType:'text/html',body:'checkout'}));
  await p.route(/accounts\.google|fonts\.g/, r=>r.abort());
  await p.goto(url); await p.waitForTimeout(600); return p;
}
const addManual = async (p, name)=>{ await p.evaluate(()=>{const e=document.getElementById('addBody'); if(e) e.style.display='flex';}); await p.fill('#nameInput',name); await p.selectOption('#genreInput',{index:1}); await p.evaluate(()=>addStore()); await p.waitForTimeout(200); };
const cnt = p=>p.evaluate(()=>JSON.parse(localStorage.getItem('meshi-gacha-data')).stores.length);

// 1 flag off: no cap, no info
let p = await page({stores:30, flag:false});
ck('flag off: slotInfo hidden', await p.$eval('#slotInfo',e=>e.style.display==='none'));
await addManual(p,'新店A'); ck('flag off: 31st added', await cnt(p)===31); ck('flag off: no errors', p.errs.length===0);

// 2 flag on, logged out, at cap
p = await page({stores:30});
ck('cap: info shows 30/30', (await p.textContent('#slotInfo')).includes('30 / 30'));
await addManual(p,'新店B'); ck('cap: not added', await cnt(p)===30);
ck('cap: sheet asks login', (await p.textContent('#slotsSheet')).includes('ログインする'));
ck('cap: no errors', p.errs.length===0);
// 3 29 stores: can add 30th, then blocked
p = await page({stores:29}); await addManual(p,'新店C'); ck('29->30 ok', await cnt(p)===30);
await addManual(p,'新店D'); ck('30->31 blocked', await cnt(p)===30 && !!(await p.$('#slotsSheet')));
// 4 over cap existing (35): usable, add blocked
p = await page({stores:35}); ck('over-cap: info shows 35 / 30', (await p.textContent('#slotInfo')).includes('35 / 30'));
ck('over-cap: still shows result machine (no crash)', p.errs.length===0);
await addManual(p,'新店E'); ck('over-cap: add blocked, data intact', await cnt(p)===35);
// 5 logged in with slots enabled -> buy
p = await page({stores:30, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:0,pro:false}});
await addManual(p,'新店F'); ck('login: buy buttons', (await p.textContent('#slotsSheet')).includes('+10件　100円'));
const nav = p.waitForURL(/checkout\.stripe\.com/,{timeout:4000}).then(()=>true).catch(()=>false);
await p.click('#slotsSheet button:has-text("+30件")'); ck('buy: redirect to checkout', await nav);
ck('buy: units=3 sent', p.calls.some(c=>c.includes('slots-checkout')&&c.includes('"units":3')));
// 6 extraSlots 10 -> 31st allowed up to 40
p = await page({stores:30, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:10,pro:false}});
ck('extra: info 30 / 40', (await p.textContent('#slotInfo')).includes('30 / 40'));
await addManual(p,'新店G'); ck('extra: 31st added', await cnt(p)===31);
ck('extra: cached', await p.evaluate(()=>localStorage.getItem('meshi-extra-slots'))==='10');
// 7 offline fallback to cache
p = await page({stores:30, session:true, extra:20, status:null});
ck('offline cache: 30 / 50', (await p.textContent('#slotInfo')).includes('/ 50'));
// 8 not configured slots
p = await page({stores:30, session:true, status:{enabled:true,slotsEnabled:false,extraSlots:0,pro:false}});
await addManual(p,'新店H'); ck('unconfigured: preparing msg', (await p.textContent('#slotsSheet')).includes('準備中'));
// 9 return from checkout w/ polling
let n=0; p = await page({stores:30, session:true, status:()=>({enabled:true,slotsEnabled:true,extraSlots:(++n>=3?10:0),pro:false}), url:'file://'+process.cwd()+'/index.html?billing=slots_success'});
await p.waitForFunction(()=>(document.getElementById('slotInfo').textContent||'').includes('/ 40'),null,{timeout:15000});
ck('return: slots reflect', (await p.textContent('#slotInfo')).includes('30 / 40')); ck('return: toast shown', await p.waitForFunction(()=>(document.getElementById('toast')?.textContent||'').includes('増えました'),null,{timeout:8000}).then(()=>true).catch(()=>false));
ck('return: param removed', !p.url().includes('billing='));
// 10 nearby add -> placeId + addr in route
p = await page({stores:3, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:0,pro:false}});
await p.evaluate(()=>{const e=document.getElementById('addBody'); if(e) e.style.display='flex';});
await p.click('.nearby-btn'); await p.click('text=指定なしで探す'); await p.waitForSelector('#nearbyAdd0'); await p.click('#nearbyAdd0'); await p.waitForTimeout(200);
const st = await p.evaluate(()=>JSON.parse(localStorage.getItem('meshi-gacha-data')).stores.at(-1));
ck('nearby: placeId+addr saved', st.placeId==='ChIJabc' && st.addr==='東京都千代田区1-1');
const hrefs = await p.$$eval('a[href*="maps/dir"]', a=>a.map(x=>x.href));
ck('route url has place id', hrefs.some(h=>h.includes('destination_place_id=ChIJabc')));
ck('route url for manual store has none', hrefs.some(h=>!h.includes('destination_place_id')));
// 11 nearby at cap
p = await page({stores:30, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:0,pro:false}});
await p.evaluate(()=>{const e=document.getElementById('addBody'); if(e) e.style.display='flex';});
await p.click('.nearby-btn'); await p.click('text=指定なしで探す'); await p.waitForSelector('#nearbyAdd0'); await p.click('#nearbyAdd0'); await p.waitForTimeout(200);
ck('nearby at cap: not added, slots sheet', await cnt(p)===30 && !!(await p.$('#slotsSheet')));
console.log(pass+' pass, '+fail+' fail'); await b.close();
