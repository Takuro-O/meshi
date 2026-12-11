import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:360,height:780},hasTouch:true});
const pg=await ctx.newPage();
let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const errs=[];pg.on('pageerror',e=>errs.push(String(e)));
await pg.route(/fonts\.g|accounts\.google|gstatic|meshi-api/,r=>r.abort());
await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
await pg.goto('file://'+process.cwd()+'/index.html');
await pg.evaluate(()=>localStorage.clear());await pg.reload();
const ev=(f,a)=>pg.evaluate(f,a);
const vis=async id=>await ev((id)=>{const e=document.getElementById(id);const r=e&&e.getBoundingClientRect();return !!e&&r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'},id);
const active=()=>ev(()=>[...document.querySelectorAll('.tab-page.active')].map(e=>e.id).join());
ck('starts on home',await active()==='tab-home');
ck('tab bar visible, 4 buttons',await pg.locator('#tabBar .tab-btn').count()===4&&await vis('tabBar'));
ck('home: machine+spin visible',await vis('spinBtn'));
ck('home: add form not visible',!(await vis('nameInput')));
ck('home: empty-state has お店を登録する',(await pg.locator('#resultArea').innerText()).includes('お店を登録する'));
await pg.locator('#resultArea button',{hasText:'お店を登録する'}).click();
ck('empty-state button → stores tab',await active()==='tab-stores');
ck('stores: add form visible',await vis('nameInput'));
ck('stores: list not shown on home',!(await vis('spinBtn')));
await pg.locator('#tabBar [data-tab=home]').click();
await pg.evaluate(()=>addSamples());
ck('home: filter panel visible with stores',await vis('filterPanel'));
await pg.locator('#tabBar [data-tab=stores]').click();
ck('stores: list open by default',await vis('listBody')&&(await pg.locator('#listBody .store-row').count())>0);
ck('stores: add panel + list both visible',await vis('addBody'));
await pg.locator('#tabBar [data-tab=log]').click();
ck('log tab: month panel + history + report',await vis('monthPanel')&&await vis('histBody')&&await vis('reportPanel'));
ck('log: no settings',!(await vis('settingsBody')));
await pg.locator('#tabBar [data-tab=settings]').click();
ck('settings: settings body open',await vis('settingsBody'));
ck('settings: footer legal links',await pg.locator('#tab-settings .legal-links a').count()===3);
ck('settings: how panel present',await vis('howPanel'));
// active state styling
ck('active tab-btn marked',await ev(()=>document.querySelector('#tabBar .tab-btn.active').dataset.tab)==='settings'&&await pg.locator('#tabBar [aria-current=page]').count()===1);
// last content not covered by bar
await pg.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
const gap=await ev(()=>{const f=document.querySelector('#tab-settings .legal-links').getBoundingClientRect();const t=document.getElementById('tabBar').getBoundingClientRect();return t.top-f.bottom});
ck('footer links clear of tab bar (gap '+Math.round(gap)+')',gap>=0);
// cross-tab calls
await pg.locator('#tabBar [data-tab=home]').click();
await pg.evaluate(()=>openSettings());
ck('openSettings → settings tab',await active()==='tab-settings');
await pg.locator('#tabBar [data-tab=log]').click();
await pg.evaluate(()=>openAccountPanel());
ck('openAccountPanel → settings tab',await active()==='tab-settings');
await pg.locator('#tabBar [data-tab=stores]').click();
await pg.evaluate(()=>openNearby());
ck('openNearby (logged out) → settings tab',await active()==='tab-settings');
// goal link from log tab
await pg.locator('#tabBar [data-tab=log]').click();
await pg.evaluate(()=>{const b=document.querySelector('#goalBox button');b&&b.click()});
ck('goal link → settings',await active()==='tab-settings');
// toast above tab bar
await pg.evaluate(()=>showToast('テスト'));
const tg=await ev(()=>{const t=document.querySelector('.toast').getBoundingClientRect();const b=document.getElementById('tabBar').getBoundingClientRect();return b.top-t.bottom});
ck('toast above tab bar ('+Math.round(tg)+')',tg>=0);
// sheet covers bar
await pg.evaluate(()=>{document.querySelector('.toast')?.remove();});
// scroll resets on tab change
await pg.waitForTimeout(700); // 前の smooth scroll が終わるのを待つ
await pg.locator('#tabBar [data-tab=stores]').click();
ck('scroll reset on tab change',await ev(()=>window.scrollY)===0);
// add store from stores tab still works
await pg.fill('#nameInput','タブ店');await pg.selectOption('#genreInput','ラーメン');await pg.evaluate(()=>addStore());
ck('add store works',await ev(()=>state.stores.some(s=>s.name==='タブ店')));
for(const w of [320,360,430]){await pg.setViewportSize({width:w,height:780});for(const t of ['home','stores','log','settings']){await pg.evaluate(t=>showTab(t),t);const sw=await ev(()=>document.documentElement.scrollWidth);if(sw>w)ck(`overflow ${w} ${t}: ${sw}`,false);}}
ck('no h-overflow 320-430 on all tabs',true);
await pg.setViewportSize({width:360,height:780});
for(const t of ['home','stores','log','settings']){await pg.evaluate(t=>showTab(t),t);await pg.waitForTimeout(150);await pg.screenshot({path:`/tmp/tab_${t}.png`});}
// tab bar height / tap targets
const hh=await ev(()=>Math.min(...[...document.querySelectorAll('#tabBar .tab-btn')].map(b=>b.getBoundingClientRect().height)));
ck('tab tap height >=44 ('+Math.round(hh)+')',hh>=44);
ck('no page errors '+errs.join('|'),errs.length===0);
console.log(pass+' pass, '+fail+' fail');await b.close();
