import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch(); let pass=0, fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const now = new Date();
const mdate = (back, day=10) => { const d = new Date(now.getFullYear(), now.getMonth()-back, day, 12); return d.toISOString(); };
const H = (i,back,name,genre,total,extra={}) => ({id:'h'+i,storeId:'s'+i,name,genre,budget:total?total/2:0,total,tier:'普通',date:mdate(back),...extra});
const hist = [
  H(1,0,'ラーメン太郎','ラーメン',2000), H(2,0,'ラーメン太郎','ラーメン',1800), H(3,0,'カフェ空','カフェ',900), H(4,0,'金額なし食堂','和食',0,{total:0,budget:0}),
  H(5,1,'寿司まる','寿司',6000), H(6,1,'ラーメン太郎','ラーメン',1500),
  H(7,3,'古い店','和食',3000), H(8,14,'去年の店','和食',1000),
];
const data = JSON.stringify({stores:[{id:'s1',name:'ラーメン太郎',budget:900,genre:'ラーメン',tier:'mid',visits:0,favorite:3,lastVisitAt:null}],genres:['ラーメン','カフェ','和食','寿司'],history:hist,household:{adults:1,children:0}});
async function page({flag=false, session=false, status=null, w=390}={}){
  const ctx = await b.newContext({viewport:{width:w,height:800}, acceptDownloads:true});
  await ctx.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='.tab-page{display:flex !important}.tab-bar{display:none !important}';document.head.appendChild(st)})});
  const p = await ctx.newPage(); p.errs=[]; p.on('pageerror',e=>p.errs.push(e.message));
  await p.addInitScript(([d,flag,session])=>{ localStorage.setItem('meshi-nudge-seen','1'); localStorage.setItem('meshi-gacha-data', d); if(flag) localStorage.setItem('meshi-pro-ui','1'); if(session) localStorage.setItem('meshi-session', JSON.stringify({token:'t',user:{email:'a@b.jp',name:'A'}})); },[data,flag,session]);
  await p.route('https://meshi-api.takstore.workers.dev/**', async r=>{ const u=new URL(r.request().url());
    const h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','content-type':'application/json'};
    if(r.request().method()==='OPTIONS') return r.fulfill({status:204,headers:h});
    if(u.pathname==='/billing/status') return r.fulfill({status:200,headers:h,body:JSON.stringify(status)});
    if(u.pathname==='/data') return r.fulfill({status:200,headers:h,body:JSON.stringify({data:null,version:0})});
    r.fulfill({status:404,headers:h,body:'{}'}); });
  await p.route(/accounts\.google|fonts\.g/, r=>r.abort());
  await p.goto('file://'+process.cwd()+'/index.html'); await p.waitForTimeout(600); return p;
}
const txt = p=>p.textContent('#reportSheet');
// 1 flag off: everything free
let p = await page();
await p.click('#reportPanel button'); await p.waitForSelector('#reportSheet');
let t = await txt(p);
ck('current: total ¥4,700', t.includes('¥4,700'));
ck('current: 4 visits', t.includes('4回'));
ck('current: avg ¥1,567', t.includes('¥1,567'));
ck('current: genre ラーメン 3,800 (81%)', t.includes('ラーメン') && t.includes('¥3,800（81%）'));
ck('current: top store 太郎 2回', t.includes('1. ラーメン太郎') && t.includes('2回・¥3,800'));
ck('current: unknown note', t.includes('金額が入っていない記録が 1 回'));
ck('current: diff vs last month (7,500 -> 4,700 = 2,800 less, 37%)', t.includes('先月より ¥2,800 少ない（37%）'));
ck('title has this month', t.includes(`${now.getFullYear()}年${now.getMonth()+1}月`));
ck('next button disabled at newest', await p.$eval('.report-nav button:last-child',e=>e.disabled));
await p.click('.report-nav button:first-child'); t = await txt(p);
ck('prev month total ¥7,500', t.includes('¥7,500') && t.includes('2回'));
ck('prev month: no diff (month before has none)', !t.includes('先月より'));
ck('flag off: past month not locked', !t.includes('🔒'));
// month with gap: skip empty months => 3 months ago next
await p.click('.report-nav button:first-child'); t = await txt(p);
ck('skips empty months to 3 months ago', t.includes('¥3,000'));
await p.click('.report-nav button:first-child'); t = await txt(p);
ck('oldest (14 months ago) reachable', t.includes('¥1,000'));
ck('prev button disabled at oldest', await p.$eval('.report-nav button:first-child',e=>e.disabled));
ck('no errors', p.errs.length===0);
// image download
await p.click('.report-nav button:last-child'); await p.click('.report-nav button:last-child'); await p.click('.report-nav button:last-child');
const dl = p.waitForEvent('download',{timeout:8000}).catch(()=>null);
await p.click('#reportSaveBtn'); const d = await dl;
ck('image download triggered', !!d && /^meshi-report-\d{4}-\d{2}\.png$/.test(d.suggestedFilename()));
if(d){ const path = await d.path(); const fs = await import('node:fs'); const buf = fs.readFileSync(path); ck('PNG signature', buf.slice(0,8).toString('hex')==='89504e470d0a1a0a'); fs.copyFileSync(path,'/tmp/report.png'); }
await p.click('.report-close'); ck('close removes sheet', !(await p.$('#reportSheet')));
// 2 flag on, logged out, non-pro: past locked, current free
p = await page({flag:true});
await p.click('#reportPanel button'); t = await txt(p);
ck('flag on: current free', t.includes('¥4,700') && !t.includes('🔒'));
await p.click('.report-nav button:first-child'); t = await txt(p);
ck('flag on non-pro: past locked', t.includes('🔒') && !t.includes('¥7,500'));
ck('locked: no save button', !(await p.$('#reportSaveBtn')));
ck('locked: asks login', t.includes('ログインして Pro にする'));
// 3 pro
p = await page({flag:true, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:10,pro:true}});
await p.click('#reportPanel button'); await p.click('.report-nav button:first-child'); t = await txt(p);
ck('pro: past visible', t.includes('¥7,500') && !t.includes('🔒'));
ck('pro cache stored', await p.evaluate(()=>localStorage.getItem('meshi-pro-cache'))==='1');
// 4 logged-in non-pro
p = await page({flag:true, session:true, status:{enabled:true,slotsEnabled:true,extraSlots:0,pro:false}});
await p.click('#reportPanel button'); await p.click('.report-nav button:first-child'); t = await txt(p);
ck('non-pro logged in: locked, button says Pro にする', t.includes('🔒') && t.includes('Pro にする') && !t.includes('ログインして'));
await p.click('#reportSheet .sheet-actions .primary'); await p.waitForTimeout(300);
ck('lock CTA closes report and opens account', !(await p.$('#reportSheet')));
// 5 offline with cached pro
const ctxp = await page({flag:true, session:true, status:null});
await ctxp.addInitScript(()=>localStorage.setItem('meshi-pro-cache','1')); await ctxp.reload(); await ctxp.waitForTimeout(800);
await ctxp.click('#reportPanel button'); await ctxp.click('.report-nav button:first-child'); t = await txt(ctxp);
ck('offline cached pro: past visible', t.includes('¥7,500'));
// 6 empty state
const e = await b.newContext({viewport:{width:390,height:800}});await e.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='.tab-page{display:flex !important}.tab-bar{display:none !important}';document.head.appendChild(st)})}); const ep = await e.newPage(); await ep.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1')); await ep.route(/accounts\.google|fonts\.g|meshi-api/, r=>r.abort());
await ep.goto('file://'+process.cwd()+'/index.html'); await ep.waitForTimeout(400); await ep.click('#reportPanel button'); t = await txt(ep);
ck('empty: message, no save btn', t.includes('この月の記録はありません') && !(await ep.$('#reportSaveBtn')));
// 7 widths: no horizontal overflow
for (const w of [320,360,430]) { const q = await page({w}); await q.click('#reportPanel button'); const o = await q.evaluate(()=>{const s=document.querySelector('.report-sheet'); return s.scrollWidth<=s.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth;}); ck('no overflow at '+w, o); if(w===320) await q.waitForTimeout(500), await q.screenshot({path:'/tmp/rep320.png'}); }
console.log(pass+' pass, '+fail+' fail'); await b.close();
