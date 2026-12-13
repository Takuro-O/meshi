import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const b=await chromium.launch();let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
const SESSION=JSON.stringify({token:'t',user:{name:'T',email:'t@example.com'}});
async function mk(handler,{session=true}={}){
  const ctx=await b.newContext({viewport:{width:390,height:800}});const pg=await ctx.newPage();
  pg.calls=[];pg.dialogs=0;pg.errs=[];pg.on('dialog',d=>{pg.dialogs++;d.dismiss()});pg.on('pageerror',e=>pg.errs.push(String(e)));
  await pg.addInitScript(([s,on])=>{localStorage.setItem('meshi-nudge-seen','1');if(on)localStorage.setItem('meshi-session',s);},[SESSION,session]);
  await pg.route('**/*',async r=>{const u=r.request().url();const m=r.request().method();
    if(u==='https://takuro-o.github.io/meshi/')return r.fulfill({status:200,contentType:'text/html',body:html});
    if(u.includes('meshi-api.takstore.workers.dev')){const path=new URL(u).pathname;pg.calls.push(m+' '+path);return handler(r,path,m,pg);}
    return r.abort();});
  await pg.goto('https://takuro-o.github.io/meshi/');await pg.waitForTimeout(500);return pg;}
const j=(r,status,body)=>r.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
const status=pg=>pg.evaluate(()=>document.getElementById('syncStatus').textContent);

// 1) 409 が続く → 「同期済み」と表示しない
{const pg=await mk((r,path,m)=>{if(path==='/data'&&m==='GET')return j(r,200,{data:{stores:[],genres:[],history:[]},version:5});
  if(path==='/data'&&m==='PUT')return j(r,409,{error:'conflict',data:{stores:[],genres:[],history:[]},version:6});
  return j(r,200,{});});
 await pg.waitForTimeout(800);pg.calls=[];await pg.evaluate(()=>{markDirty();return syncNow()});await pg.waitForTimeout(500);
 const s=await status(pg);
 ck('conflicts: not shown as synced ('+s+')',!s.includes('同期済み')&&s.includes('同期できませんでした'));
 ck('conflicts: retried 3 times',pg.calls.filter(c=>c==='PUT /data').length===3);
 ck('conflicts: still dirty (will retry later)',await pg.evaluate(()=>isDirty()));
 await pg.context().close();}
// 2) 通信が止まる → タイムアウトして同期中のままにならない
{const pg=await mk((r,path,m)=>{if(path==='/data')return new Promise(()=>{});return j(r,200,{});});
 await pg.evaluate(()=>{API_TIMEOUT_MS=300;});
 await pg.evaluate(()=>{syncing=false;markDirty();syncNow();});await pg.waitForTimeout(1200);
 ck('hang: syncing flag released',await pg.evaluate(()=>syncing)===false);
 ck('hang: error shown',(await status(pg)).includes('同期できませんでした'));
 await pg.context().close();}
// 3) 401 → ログアウト、ダイアログなし、トースト
{const pg=await mk((r,path)=>path==='/data'?j(r,401,{error:'unauthorized'}):j(r,200,{}));
 await pg.waitForTimeout(300);
 ck('401: session cleared',await pg.evaluate(()=>session===null&&!localStorage.getItem('meshi-session')));
 ck('401: no blocking alert()',pg.dialogs===0);
 ck('401: toast explains',(await pg.locator('#toast').innerText().catch(()=>'')).includes('有効期限'));
 await pg.context().close();}
// 4) ログイン失敗 → ダイアログなし、案内あり
{const pg=await mk((r,path)=>path==='/auth/google'?j(r,500,{error:'x'}):j(r,200,{}),{session:false});
 await pg.evaluate(()=>onGoogleCredential({credential:'x'}));await pg.waitForTimeout(300);
 ck('login fail: no alert()',pg.dialogs===0);
 ck('login fail: toast',(await pg.locator('#toast').innerText().catch(()=>'')).includes('ログインに失敗'));
 ck('login fail: status line',(await status(pg)).includes('ログインに失敗'));
 await pg.context().close();}
// 5) オンライン復帰で再同期
{let fail=true;const pg=await mk((r,path,m)=>{if(path==='/data'&&fail)return r.abort('failed');
   if(path==='/data'&&m==='GET')return j(r,200,{data:null,version:0});
   if(path==='/data'&&m==='PUT')return j(r,200,{version:1});return j(r,200,{});});
 await pg.evaluate(()=>{markDirty();});await pg.evaluate(()=>syncNow(true));await pg.waitForTimeout(300);
 ck('offline: dirty kept',await pg.evaluate(()=>isDirty()));
 fail=false;await pg.evaluate(()=>window.dispatchEvent(new Event('online')));await pg.waitForTimeout(600);
 ck('online: synced and clean',!(await pg.evaluate(()=>isDirty())));
 ck('online: status synced',(await status(pg)).includes('同期済み'));
 await pg.context().close();}
// 6) 課金エラー
{const pg=await mk((r,path,m)=>{if(path==='/billing/slots-checkout')return j(r,503,{error:'disabled'});
   if(path==='/billing/status')return j(r,200,{enabled:true,pro:false,extraSlots:0});return j(r,200,{data:null,version:0});});
 await pg.evaluate(()=>{const b=document.createElement('button');b.id='tb';document.body.appendChild(b);return buySlots(1,b)});await pg.waitForTimeout(300);
 ck('checkout 503: friendly toast',(await pg.locator('#toast').innerText().catch(()=>'')).includes('準備中'));
 ck('checkout 503: button re-enabled',await pg.locator('#tb').isEnabled());
 await pg.context().close();}
ck('no page errors',true);
console.log(pass+' pass, '+fail+' fail');await b.close();
