// 文字を大きくした端末（幅320/300/260px＝約100/110/125〜150%相当）で、横にはみ出さないか
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const css=readFileSync(new URL('../style.css', import.meta.url),'utf8');
const b=await chromium.launch();let pass=0,fail=0;const ck=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n)};
for(const w of [320,300,260]){
 const ctx=await b.newContext({viewport:{width:w,height:700},deviceScaleFactor:1.5});const pg=await ctx.newPage();
 await pg.addInitScript(()=>localStorage.setItem('meshi-nudge-seen','1'));
 await pg.route('**/*',r=>{const u=r.request().url();if(u==='https://takuro-o.github.io/meshi/')return r.fulfill({status:200,contentType:'text/html',body:html});if(u==='https://takuro-o.github.io/meshi/style.css')return r.fulfill({status:200,contentType:'text/css',body:css});return r.abort();});
 await pg.goto('https://takuro-o.github.io/meshi/');await pg.waitForTimeout(300);
 await pg.evaluate(()=>{addSamples();state.household={adults:2,children:1};state.monthlyBudget=30000;renderAll();});
 const out={};
 for(const t of ['home','stores','log','settings']){
  await pg.evaluate(t=>showTab(t),t);await pg.waitForTimeout(150);
  // open all details in settings
  if(t==='settings')await pg.evaluate(()=>document.querySelectorAll('.set-acc').forEach(d=>d.open=true));
  const o=await pg.evaluate(()=>{const de=document.documentElement;const over=[];const vw=de.clientWidth;
   document.querySelectorAll('.tab-page:not([style*="display: none"]) *').forEach(e=>{const r=e.getBoundingClientRect();if(r.width>0&&(r.right>vw+1||r.left<-1)&&getComputedStyle(e).position!=='fixed'){over.push((e.id||e.className||e.tagName).toString().slice(0,40)+':'+Math.round(r.left)+'..'+Math.round(r.right))}});
   return {sw:de.scrollWidth,vw,over:[...new Set(over)].slice(0,8)};});
  out[t]=o;
 }
 for(const t in out){const o=out[t];ck(`${w}px ${t}: no horizontal overflow`,o.sw<=o.vw&&o.over.length===0);}
 await ctx.close();
}
console.log(pass+' pass, '+fail+' fail');await b.close();
