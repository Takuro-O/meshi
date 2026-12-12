import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:360,height:780},hasTouch:true});
  await ctx.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{const st=document.createElement('style');st.textContent='.tab-page{display:flex !important}.tab-bar{display:none !important}';document.head.appendChild(st)})});
const pg=await ctx.newPage();
let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const errs=[];pg.on('pageerror',e=>errs.push(String(e)));
await pg.route(/fonts\.g|accounts\.google|gstatic|meshi-api/,r=>r.abort());
await pg.goto('file://'+process.cwd()+'/index.html');
await pg.evaluate(()=>localStorage.clear());await pg.reload();
const ev=(f)=>pg.evaluate(f);
ck('default areas 家/職場',JSON.stringify(await ev(()=>state.areas))==='["家","職場"]');
await pg.evaluate(()=>addSamples());
ck('scene row hidden before tagging',await ev(()=>document.getElementById('sceneRow').style.display==='none'));
const n=await ev(()=>state.stores.length);
// tag store0=家, store1=職場, store2=家+職場
await pg.evaluate(()=>{state.stores[0].areas=['家'];state.stores[1].areas=['職場'];state.stores[2].areas=['家','職場'];save();renderAll();});
ck('scene row shows after tagging',await ev(()=>document.getElementById('sceneRow').style.display!=='none'));
ck('row has すべて+2 chips',await pg.locator('#sceneRow .scene-chip').count()===3);
const ids=await ev(()=>state.stores.map(s=>s.id));
ck('no scene: all candidates',await ev(()=>candidates().length)===n);
await pg.locator('#sceneRow .scene-chip',{hasText:'家'}).click();
let c=await ev(()=>candidates().map(s=>s.id));
ck('家: excludes 職場-only store',!c.includes(ids[1]));
ck('家: includes 家 store, both-tag store, untagged',c.includes(ids[0])&&c.includes(ids[2])&&c.includes(ids[3]));
ck('家: count = n-1',c.length===n-1);
ck('status shows 場面：家',(await pg.locator('#resultArea').innerText()).includes('場面：家'));
await pg.reload();
ck('scene persists after reload',await ev(()=>activeArea)==='家');
await pg.locator('#sceneRow .scene-chip',{hasText:'職場'}).click();
c=await ev(()=>candidates().map(s=>s.id));
ck('職場: excludes 家-only',!c.includes(ids[0])&&c.includes(ids[1])&&c.includes(ids[2]));
await pg.locator('#sceneRow .scene-chip',{hasText:'職場'}).click();
ck('tap active again → すべて',await ev(()=>activeArea)===null&&await ev(()=>candidates().length)===n);
// spin respects scene
await pg.locator('#sceneRow .scene-chip',{hasText:'家'}).click();
let ok=true;for(let i=0;i<25;i++){const r=await ev(()=>{const l=candidates();return l.every(s=>inScene(s));});ok=ok&&r;}
ck('inScene holds for candidates',ok);
// add form preselects active area
const pre=await ev(()=>[...addAreas]);
ck('add form preselects active scene',JSON.stringify(pre)==='["家"]');
await pg.evaluate(()=>{const b=document.getElementById('addBody');if(b.style.display==='none')toggleAcc('addBody','addIcon')});await pg.fill('#nameInput','テスト店');await pg.selectOption('#genreInput','ラーメン');await pg.evaluate(()=>addStore());
await pg.evaluate(()=>document.getElementById('nudge')?.remove());ck('new store tagged with active scene',JSON.stringify(await ev(()=>state.stores.at(-1).areas))==='["家"]');
// edit store tags via UI
await pg.evaluate(()=>{startEdit(state.stores[3].id)});
await pg.locator('.store-edit .scene-chip',{hasText:'職場'}).click();
await pg.evaluate(()=>saveEdit(state.stores[3].id));
ck('edit saves tags',JSON.stringify(await ev(()=>state.stores[3].areas))==='["職場"]');
ck('list shows tag',(await pg.locator('#listBody .area-tag').count())>=4);
// add / remove area
await pg.evaluate(()=>{const b=document.getElementById('settingsBody');if(b.style.display==='none')toggleAcc('settingsBody','settingsIcon');document.querySelectorAll('#settingsBody .set-acc').forEach(d=>d.open=true)});await pg.fill('#newAreaInput','出張先');await pg.evaluate(()=>addArea());
ck('add area',await ev(()=>state.areas.includes('出張先')));
await pg.evaluate(()=>{const b=document.getElementById('settingsBody');if(b.style.display==='none')toggleAcc('settingsBody','settingsIcon');document.querySelectorAll('#settingsBody .set-acc').forEach(d=>d.open=true)});await pg.fill('#newAreaInput','出張先');await pg.evaluate(()=>addArea());
ck('dup area rejected',await ev(()=>state.areas.filter(a=>a==='出張先').length)===1);
for(let i=0;i<10;i++){await pg.evaluate(()=>{const b=document.getElementById('settingsBody');if(b.style.display==='none')toggleAcc('settingsBody','settingsIcon');document.querySelectorAll('#settingsBody .set-acc').forEach(d=>d.open=true)});await pg.fill('#newAreaInput','場'+i);await pg.evaluate(()=>addArea());}
ck('max 8 areas',await ev(()=>state.areas.length)===8);
await pg.evaluate(()=>removeArea('家'));
ck('remove area strips tags',await ev(()=>state.stores.every(s=>!(s.areas||[]).includes('家'))));
ck('active scene reset when its area removed',await ev(()=>activeArea)===null);
// merge keeps union
const m=await ev(()=>mergeStates({stores:[],history:[],genres:[],areas:['家','A']},{stores:[],history:[],genres:[],areas:['B','A']}).areas);
ck('merge unions areas',JSON.stringify(m)==='["家","A","B"]');
const old=await ev(()=>{const x={stores:[{id:'1',name:'x',genre:'その他',tier:'普通'}],history:[],genres:['その他'],visitCounter:0,genreCooldowns:{},tierCooldowns:{},household:{adults:1,children:0}};adoptState(x);return JSON.stringify(state.areas)});
ck('adopt remote without areas → defaults',old==='["家","職場"]');
await pg.evaluate(()=>{state.stores=[{id:'q',name:'a',genre:'その他',budget:null,tier:'普通',visits:0,favorite:3,lastVisitAt:null},{id:'r',name:'b',genre:'その他',budget:null,tier:'普通',visits:0,favorite:3,lastVisitAt:null,areas:['家']}];state.areas=['家','職場'];save();renderAll();});
ck('legacy store without areas works in scene',await ev(()=>{activeArea='職場';return candidates().map(s=>s.id).join()})==='q');
for(const w of [320,360,430]){await pg.setViewportSize({width:w,height:780});ck('no h-overflow '+w,await ev(()=>document.documentElement.scrollWidth)<=w);}
await pg.setViewportSize({width:360,height:780});
await pg.evaluate(()=>{activeArea='家';state.stores=state.stores.slice(0,2);renderAll();window.scrollTo(0,0)});
await pg.waitForTimeout(400);
await pg.screenshot({path:'/tmp/scene.png'});
ck('no page errors '+errs.join('|'),errs.length===0);
console.log(pass+' pass, '+fail+' fail');await b.close();
