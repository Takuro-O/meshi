import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const b = await chromium.launch(); let pass=0, fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
for (const [name,out] of [['ラーメン太郎','/tmp/share1.png'],['とても長い名前のレストラン　東京駅八重洲口店　別館プレミアムダイニング','/tmp/share2.png']]) {
  const ctx = await b.newContext({viewport:{width:390,height:844}, acceptDownloads:true});
  const p = await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript((n)=>{ localStorage.setItem('meshi-nudge-seen','1'); localStorage.setItem('meshi-gacha-data', JSON.stringify({stores:[{id:'a',name:n,addr:'東京都',budget:1200,genre:'ラーメン',tier:'普通',visits:0,favorite:3,lastVisitAt:null}],genres:['ラーメン'],history:[],household:{adults:1,children:0}})); },name);
  await p.route(/accounts\.google|fonts\.g|meshi-api/, r=>r.abort());
  await p.goto('file://'+process.cwd()+'/index.html'); await p.waitForTimeout(500);
  await p.click('#spinBtn');
  await p.waitForSelector('.slip-card',{timeout:15000});
  const btn = await p.$('button:has-text("シェア")'); ck('share button visible', !!btn);
  const dl = p.waitForEvent('download',{timeout:8000}).catch(()=>null);
  await btn.click(); const d = await dl;
  ck('download triggered', !!d && d.suggestedFilename()==='meshi-kuji.png');
  if(d){ const path=await d.path(); const fs=await import('node:fs'); const buf=fs.readFileSync(path); ck('PNG', buf.slice(0,4).toString('hex')==='89504e47'); fs.copyFileSync(path,out); }
  ck('no errors', errs.length===0);
  await ctx.close();
}
console.log(pass+' pass, '+fail+' fail'); await b.close();
