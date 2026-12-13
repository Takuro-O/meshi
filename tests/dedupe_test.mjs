import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const b=await chromium.launch();let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const ctx=await b.newContext({viewport:{width:390,height:900}});const pg=await ctx.newPage();const errs=[];pg.on('pageerror',e=>errs.push(String(e)));
await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
await pg.route('**/*',r=>{const u=r.request().url();if(u==='https://takuro-o.github.io/meshi/')return r.fulfill({status:200,contentType:'text/html',body:html});return r.abort();});
await pg.goto('https://takuro-o.github.io/meshi/');await pg.waitForTimeout(300);
await pg.evaluate(()=>showTab('stores'));
const add=async(name)=>{await pg.fill('#nameInput',name);await pg.selectOption('#genreInput',{index:1});await pg.evaluate(()=>addStore());await pg.waitForTimeout(150);};
const n=()=>pg.evaluate(()=>state.stores.length);
await add('ラーメン太郎');ck('first add ok',await n()===1);
await add('ラーメン太郎');ck('exact dup → sheet, not added',await pg.locator('#dupSheet').isVisible()&&await n()===1);
ck('sheet names the existing store',(await pg.locator('#dupSheet').innerText()).includes('ラーメン太郎'));
await pg.locator('#dupSheet .text').click();ck('登録しない closes, still 1',!(await pg.locator('#dupSheet').count())&&await n()===1);
ck('input kept after cancel',(await pg.inputValue('#nameInput'))==='ラーメン太郎');
await pg.locator('#nameInput').fill('');
for(const v of ['ラーメン 太郎','ﾗｰﾒﾝ太郎','らーめん太郎'.replace('らーめん','ラーメン'),'ラーメン・太郎','ＲＡＭＥＮ']){
  const before=await n();await add(v);
  const shown=await pg.locator('#dupSheet').count()===1;
  const expect=v!=='ＲＡＭＥＮ';
  ck(`variant "${v}" ${expect?'detected':'not dup'}`,shown===expect&&await n()===(expect?before:before+1));
  if(shown)await pg.locator('#dupSheet .text').click();
}
// 別のお店として登録
await pg.fill('#nameInput','ラーメン太郎');await pg.selectOption('#genreInput',{index:1});await pg.evaluate(()=>addStore());await pg.waitForTimeout(100);
const before=await n();await pg.locator('#dupOk').click();await pg.waitForTimeout(150);
ck('別のお店として登録 adds',await n()===before+1&&!(await pg.locator('#dupSheet').count()));
// edit into a duplicate name
await pg.evaluate(()=>{state.stores.push({id:'e1',name:'うどん花',budget:700,genre:'うどん',tier:'安め',visits:0,favorite:3,lastVisitAt:null,areas:[]});renderAll();startEdit('e1');});
await pg.fill('#edit-name-e1','ラーメン太郎');await pg.evaluate(()=>saveEdit('e1'));await pg.waitForTimeout(100);
ck('edit to dup name → sheet',await pg.locator('#dupSheet').isVisible()&&(await pg.evaluate(()=>state.stores.find(s=>s.id==='e1').name))==='うどん花');
await pg.locator('#dupSheet .text').click();
await pg.evaluate(()=>{startEdit('e1');});await pg.fill('#edit-name-e1','うどん 花');await pg.evaluate(()=>saveEdit('e1'));await pg.waitForTimeout(100);
ck('edit to own spacing variant: no sheet',!(await pg.locator('#dupSheet').count())&&(await pg.evaluate(()=>state.stores.find(s=>s.id==='e1').name))==='うどん 花');
// merge across devices
const m=await pg.evaluate(()=>{
 const S=(id,name,v,extra={})=>({id,name,budget:null,genre:'ラーメン',tier:'普通',visits:v,favorite:3,lastVisitAt:null,areas:[],...extra});
 const a={stores:[S('a1','麺屋 武蔵',2,{areas:['家']}),S('a2','同名',0),S('a3','同名',0)],history:[],genres:['ラーメン']};
 const bb={stores:[S('b1','麺屋武蔵',5,{areas:['職場']}),S('a2','同名',0)],history:[{id:'h1',storeId:'b1',name:'麺屋武蔵',date:'2026-01-01'}],genres:['ラーメン']};
 return mergeStates(a,bb);});
ck('cross-device twins merged (a1/b1 → 1)',m.stores.filter(s=>/武蔵/.test(s.name)).length===1);
const mus=m.stores.find(s=>/武蔵/.test(s.name));
ck('merged keeps higher visits',mus.visits===5);
ck('merged unions scenes',mus.areas.includes('家')&&mus.areas.includes('職場'));
ck('history re-pointed to kept id',m.history[0].storeId===mus.id);
ck('same-id & same-device duplicates untouched (a2,a3 both kept)',m.stores.filter(s=>s.name==='同名').length===2);
const m2=await pg.evaluate(()=>{const S=(id,n)=>({id,name:n,budget:null,genre:'x',tier:'普通',visits:0,favorite:3,areas:[]});
 return mergeStates({stores:[S('1','A店')],history:[],genres:[]},{stores:[S('1','A店')],history:[],genres:[]}).stores.length;});
ck('identical state merge unchanged',m2===1);
ck('no page errors '+errs.join('|'),errs.length===0);
console.log(pass+' pass, '+fail+' fail');await b.close();
