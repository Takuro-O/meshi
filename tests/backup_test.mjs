import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const b=await chromium.launch();
let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
async function mk(){const ctx=await b.newContext({viewport:{width:390,height:800},acceptDownloads:true});const pg=await ctx.newPage();pg.errs=[];pg.on('pageerror',e=>pg.errs.push(String(e)));
 await pg.route(/fonts\.g|accounts\.google|gstatic|meshi-api/,r=>r.abort());await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
 await pg.goto('file://'+process.cwd()+'/index.html');return pg;}
const A=await mk();
await A.evaluate(()=>{localStorage.clear();});await A.reload();
await A.evaluate(()=>{addSamples();state.stores[0].areas=['家'];state.stores[0].favorite=5;state.areas.push('出張先');state.history.push({id:'h1',storeId:state.stores[0].id,name:state.stores[0].name,genre:state.stores[0].genre,budget:900,total:1800,tier:'普通',date:new Date().toISOString()});save();renderAll();});
const N0=await A.evaluate(()=>state.stores.length);
await A.evaluate(()=>showTab('settings'));
ck('backup panel visible',await A.locator('#backupPanel').isVisible());
const [dl]=await Promise.all([A.waitForEvent('download'),A.locator('#backupPanel button',{hasText:'書き出す'}).click()]);
const path='/tmp/meshi-backup.json';await dl.saveAs(path);
ck('filename pattern',/^meshi-backup-\d{8}\.json$/.test(dl.suggestedFilename()));
const j=JSON.parse(fs.readFileSync(path,'utf8'));
ck('payload shape',j.app==='meshi'&&j.version===1&&Array.isArray(j.data.stores)&&j.data.stores.length===N0);
// import into fresh browser
const B=await mk();await B.evaluate(()=>localStorage.clear());await B.reload();
await B.evaluate(()=>showTab('settings'));
await B.setInputFiles('#importFile',path);await B.waitForTimeout(300);
const sb=await B.evaluate(()=>({n:state.stores.length,h:state.history.length,a:state.areas,t:state.stores[0].areas,f:state.stores[0].favorite}));
ck('import restores stores/history',sb.n===N0&&sb.h===1);
ck('import restores areas & tags',sb.a.includes('出張先')&&JSON.stringify(sb.t)==='["家"]'&&sb.f===5);
ck('toast shows counts',(await B.locator('.toast').innerText()).includes('お店 +'+N0+'件'));
// re-import: no duplicates
await B.setInputFiles('#importFile',path);await B.waitForTimeout(300);
ck('re-import does not duplicate',await B.evaluate(()=>state.stores.length)===N0&&await B.evaluate(()=>state.history.length)===1);
// merge with existing different local data
const C=await mk();await C.evaluate(()=>{localStorage.clear()});await C.reload();
await C.evaluate(()=>{state.stores.push({id:'local1',name:'ローカル店',genre:'その他',budget:null,tier:'普通',visits:0,favorite:3,lastVisitAt:null,areas:[]});save();renderAll();});
await C.setInputFiles('#importFile',path);await C.waitForTimeout(300);
ck('import merges with local',await C.evaluate(()=>state.stores.length)===N0+1&&await C.evaluate(()=>state.stores.some(s=>s.id==='local1')));
// hostile file
const bad={app:'meshi',version:1,data:{stores:[{id:1,name:'<img src=x onerror="window.__x=1">',genre:'<b>g</b>',budget:'abc',favorite:99,areas:['<i>',5]},{name:''},null,'x',{name:123}],history:[{name:'h',date:'not-a-date'},{id:'q',name:'ok',date:'2026-12-01T00:00:00Z',budget:'x'}],genres:[1,'焼肉',{}],areas:'oops',household:{adults:-5,children:'a'},monthlyBudget:-1}};
fs.writeFileSync('/tmp/bad.json',JSON.stringify(bad));
const D=await mk();await D.evaluate(()=>{localStorage.clear()});await D.reload();
await D.setInputFiles('#importFile','/tmp/bad.json');await D.waitForTimeout(300);
const r=await D.evaluate(()=>({n:state.stores.length,names:state.stores.map(s=>s.name),fav:state.stores[0]&&state.stores[0].favorite,bud:state.stores[0]&&state.stores[0].budget,h:state.history.length,x:window.__x,areas:state.areas,hh:state.household,mb:state.monthlyBudget,gen:state.genres.includes('<b>g</b>')}));
ck('hostile: only valid store kept',r.n===1&&r.fav===5&&r.bud===null);
ck('hostile: bad history dropped',r.h===1);
ck('hostile: no script executed',r.x===undefined);
ck('hostile: areas/household/budget sane',Array.isArray(r.areas)&&r.areas.length>=1&&r.hh.adults>=1&&r.mb===null);
await D.evaluate(()=>showTab('stores'));
ck('hostile: name rendered escaped',(await D.locator('#listBody .store-row .name').first().innerText()).startsWith('<img'));
ck('hostile: no injected img in list',await D.locator('#listBody img').count()===0);
// wrong files
for(const [n,c] of [['not json','hello'],['wrong app',JSON.stringify({app:'x',data:{stores:[]}})],['no stores',JSON.stringify({app:'meshi',data:{}})]]){
 fs.writeFileSync('/tmp/w.json',c);const before=await D.evaluate(()=>state.stores.length);
 await D.setInputFiles('#importFile','/tmp/w.json');await D.waitForTimeout(250);
 ck('rejects '+n,await D.evaluate(()=>state.stores.length)===before&&(await D.locator('.toast').innerText()).includes('読み込めませんでした'));}
fs.writeFileSync('/tmp/big.json','x'.repeat(5*1024*1024+10));
await D.setInputFiles('#importFile','/tmp/big.json');await D.waitForTimeout(250);
ck('rejects too large',(await D.locator('.toast').innerText()).includes('大きすぎ'));
// copy
await D.evaluate(()=>showTab('settings'));
const t=await D.locator('#accountTitle').innerText();
ck('account title copy',t.includes('バックアップ'));
ck('no errors',[A,B,C,D].every(p=>p.errs.length===0));
await A.screenshot({path:'/tmp/backup.png'});
console.log(pass+' pass, '+fail+' fail');await b.close();
