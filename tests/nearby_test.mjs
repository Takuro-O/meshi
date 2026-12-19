import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
const mod = await import(new URL('../worker/index.js', import.meta.url).href);
const sdb = new DatabaseSync(':memory:');
sdb.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url),'utf8'));
sdb.prepare("INSERT INTO users (sub,email,name,data,version,updated_at) VALUES ('u1','a@b','A',NULL,0,'x')").run();
const DB = { prepare(sql){ let args=[]; const st=sdb.prepare(sql); const o={ bind(...a){args=a;return o;},
  async run(){ const r=st.run(...args); return { meta:{ changes:Number(r.changes) } }; },
  async first(){ return st.get(...args) ?? null; } }; return o; } };
const b64u=b=>Buffer.from(b).toString('base64url');
const body=b64u(JSON.stringify({sub:'u1',exp:Math.floor(Date.now()/1000)+3600}));
const token=body+'.'+createHmac('sha256','secret').update(body).digest('base64url');
let placesCalls=0, placesMode='ok', lastReq=null;
globalThis.fetch = async (url, init) => { placesCalls++; lastReq={url,init};
  if(placesMode==='fail') return new Response('x',{status:500});
  return new Response(JSON.stringify({places:[
    {id:'a',displayName:{text:'らーめん太郎'},primaryType:'ramen_restaurant',types:['restaurant'],formattedAddress:'東京1',rating:4.2,userRatingCount:300,currentOpeningHours:{openNow:true}},
    {id:'b',displayName:{text:'無名の店'},primaryType:'restaurant',rating:4.8,userRatingCount:3},
    {id:'c',displayName:{text:'低評価'},primaryType:'cafe',rating:3.0,userRatingCount:500},
    {id:'h',displayName:{text:'グランドホテル'},primaryType:'hotel',types:['lodging','restaurant'],formattedAddress:'東京9',rating:4.5,userRatingCount:900},
    {id:'d',displayName:{text:'うどん屋'},primaryType:'restaurant',types:['japanese_restaurant'],rating:3.9,userRatingCount:80},
  ]}),{status:200}); };
const env={DB,SESSION_SECRET:'secret',GOOGLE_MAPS_KEY:'k',ALLOWED_ORIGINS:'https://takuro-o.github.io',NEARBY_MONTHLY_LIMIT:'5'};
const call=async(b,tok=token,e=env)=>{const r=await mod.default.fetch(new Request('https://x/nearby',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json',Origin:'https://takuro-o.github.io'},body:JSON.stringify(b)}),e);return {s:r.status,j:await r.json()};};
let pass=0,fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
let r=await call({lat:35.68,lng:139.76});
ck('200 + filtered 2 places',r.s===200&&r.j.places.length===2); ck('genre mapped',r.j.places[0].genre==='ラーメン'&&r.j.places[1].genre==='和食'); ck('remaining 4',r.j.remaining===4);
ck('hotel (primaryType hotel) excluded',!r.j.places.some(p=>p.id==='h'));
ck('nearby endpoint w/o keyword',lastReq.url.endsWith(':searchNearby')&&JSON.parse(lastReq.init.body).includedTypes.includes('bar'));
ck('key sent in header, not in url',lastReq.init.headers['X-Goog-Api-Key']==='k'&&!lastReq.url.includes('k=')); 
ck('field mask has rating',lastReq.init.headers['X-Goog-FieldMask'].includes('places.rating'));
r=await call({lat:35.68,lng:139.76,keyword:'  ラーメン  '});
{const b=JSON.parse(lastReq.init.body); ck('keyword -> searchText',lastReq.url.endsWith(':searchText')&&b.textQuery==='ラーメン'&&b.locationRestriction.rectangle.low.latitude<35.68&&b.locationRestriction.rectangle.high.longitude>139.76); ck('keyword result ok + hotel excluded',r.s===200&&r.j.places.length===2&&!r.j.places.some(p=>p.id==='h'));}
r=await call({lat:35.68,lng:139.76,keyword:'あ'.repeat(100)}); ck('keyword truncated to 30',JSON.parse(lastReq.init.body).textQuery.length===30);
ck('non-string keyword 400',(await call({lat:35,lng:139,keyword:123})).s===400);
ck('bad coords 400',(await call({lat:'a',lng:1})).s===400); ck('out of range 400',(await call({lat:100,lng:1})).s===400);
ck('no token 401',(await call({lat:1,lng:1},'bad')).s===401);
placesMode='fail'; r=await call({lat:35,lng:139}); ck('upstream 502',r.s===502);
placesMode='ok'; await call({lat:35,lng:139}); r=await call({lat:35,lng:139}); ck('last ok remaining 0',r.s===200&&r.j.remaining===0);
const before=placesCalls; r=await call({lat:35,lng:139}); ck('next blocked 429 without calling Google',r.s===429&&placesCalls===before);
r=await call({lat:35,lng:139},token,{...env,GOOGLE_MAPS_KEY:undefined}); ck('not configured 503',r.s===503);
// global cap
const sdb2=new DatabaseSync(':memory:'); sdb2.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url),'utf8'));
for(const u of ['u1','u2']) sdb2.prepare("INSERT INTO users (sub,email,name,data,version,updated_at) VALUES (?,?,?,NULL,0,'x')").run(u,'e','n');
const DB2={prepare(sql){let args=[];const st=sdb2.prepare(sql);const o={bind(...a){args=a;return o;},async run(){const r=st.run(...args);return{meta:{changes:Number(r.changes)}};},async first(){return st.get(...args)??null;}};return o;}};
const tok2=(sub)=>{const bd=b64u(JSON.stringify({sub,exp:Math.floor(Date.now()/1000)+3600}));return bd+'.'+createHmac('sha256','secret').update(bd).digest('base64url');};
const envG={...env,DB:DB2,NEARBY_MONTHLY_LIMIT:'5',NEARBY_GLOBAL_LIMIT:'2'};
await call({lat:35,lng:139},tok2('u1'),envG); await call({lat:35,lng:139},tok2('u2'),envG);
const c0=placesCalls; r=await call({lat:35,lng:139},tok2('u1'),envG); ck('global cap -> busy 429, Google not called',r.s===429&&r.j.error==='busy'&&placesCalls===c0);
const g=sdb2.prepare("SELECT count FROM nearby_usage WHERE sub='__global__'").get(); ck('global count stays at 2',g.count===2);
// per-user limit refunds global
const sdb3=null; const envH={...env,DB:DB2,NEARBY_MONTHLY_LIMIT:'1',NEARBY_GLOBAL_LIMIT:'100'};
sdb2.exec("DELETE FROM nearby_usage"); await call({lat:35,lng:139},tok2('u1'),envH); r=await call({lat:35,lng:139},tok2('u1'),envH);
ck('per-user limit -> limit 429',r.s===429&&r.j.error==='limit'); ck('global refunded on user-limit',sdb2.prepare("SELECT count FROM nearby_usage WHERE sub='__global__'").get().count===1);
placesMode='fail'; sdb2.exec("DELETE FROM nearby_usage"); await call({lat:35,lng:139},tok2('u2'),envH);
ck('upstream failure refunds both',sdb2.prepare("SELECT COALESCE(SUM(count),0) c FROM nearby_usage").get().c===0);
console.log(`${pass} pass, ${fail} fail`); process.exit(fail?1:0);
