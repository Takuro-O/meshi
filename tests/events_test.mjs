import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const mod = await import(new URL('../worker/index.js', import.meta.url).href);
const sdb = new DatabaseSync(':memory:');
sdb.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url),'utf8'));
const DB = { prepare(sql){ let args=[]; const st=sdb.prepare(sql); const o={ bind(...a){args=a;return o;},
  async run(){ const r=st.run(...args); return { meta:{ changes:Number(r.changes) } }; }, async first(){ return st.get(...args) ?? null; } }; return o; } };
const env={DB,SESSION_SECRET:'secret',ALLOWED_ORIGINS:'https://takuro-o.github.io'};
const post=async(body,{origin='https://takuro-o.github.io',e=env,raw}={})=>{const r=await mod.default.fetch(new Request('https://api.test/event',{method:'POST',headers:{Origin:origin,'Content-Type':'text/plain'},body:raw??JSON.stringify(body)}),e);return {s:r.status,h:r.headers};};
let pass=0,fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const day=new Date(Date.now()+9*3600e3).toISOString().slice(0,10);
const cnt=(name)=>sdb.prepare('SELECT count FROM event_counts WHERE day=? AND name=?').get(day,name)?.count??0;
const D1='a1b2c3d4e5f60718', D2='ffeeddccbbaa9988';

let r=await post({name:'spin',did:D1}); ck('204 for valid event',r.s===204);
ck('CORS header for allowed origin',r.h.get('Access-Control-Allow-Origin')==='https://takuro-o.github.io');
ck('count incremented',cnt('spin')===1);
await post({name:'spin',did:D1}); ck('count increments again',cnt('spin')===2);
ck('same device counted once as active',cnt('_active')===1);
await post({name:'visit',did:D2}); ck('second device → 2 active',cnt('_active')===2);
ck('active rows hold hashes only (no raw id)',sdb.prepare('SELECT h FROM active_devices').all().every(x=>x.h.length===32&&x.h!==D1&&x.h!==D2));
ck('hash differs by device',new Set(sdb.prepare('SELECT h FROM active_devices').all().map(x=>x.h)).size===2);
// no personal data stored anywhere
const dump=JSON.stringify([sdb.prepare('SELECT * FROM event_counts').all(),sdb.prepare('SELECT * FROM active_devices').all()]);
ck('raw device id never stored',!dump.includes(D1)&&!dump.includes(D2));
// validation
ck('unknown event → 400',(await post({name:'drop table',did:D1})).s===400);
ck('non-string name → 400',(await post({name:5})).s===400);
ck('bad json → 400',(await post(null,{raw:'not json'})).s===400);
ck('oversize → 413',(await post(null,{raw:JSON.stringify({name:'spin',pad:'x'.repeat(600)})})).s===413);
ck('bad did ignored but event counted',(await post({name:'visit',did:'<script>'})).s===204&&cnt('visit')===2&&cnt('_active')===2);
ck('no did → counted, not active',(await post({name:'visit'})).s===204&&cnt('visit')===3&&cnt('_active')===2);
ck('GET not handled as event',(await mod.default.fetch(new Request('https://api.test/event',{method:'GET',headers:{Origin:'https://takuro-o.github.io'}}),env)).status!==204);
ck('other origin gets no CORS header',(await post({name:'spin',did:D1},{origin:'https://evil.example'})).h.get('Access-Control-Allow-Origin')===null);
// DB failure must not break the app
const badEnv={...env,DB:{prepare(){throw new Error('db down')}}};
ck('DB error still 204',(await post({name:'spin',did:D1},{e:badEnv})).s===204);
// active cap
sdb.prepare("INSERT INTO event_counts (day,name,count) VALUES (?,'_active',20000) ON CONFLICT(day,name) DO UPDATE SET count=20000").run(day);
const before=sdb.prepare('SELECT COUNT(*) c FROM active_devices').get().c;
await post({name:'spin',did:'0123456789abcdef'});
ck('cap: new device not added past limit',sdb.prepare('SELECT COUNT(*) c FROM active_devices').get().c===before);
ck('cap: events still counted',cnt('spin')>=3);
// every client-side event name is accepted by the server
const client=readFileSync(new URL('../index.html', import.meta.url),'utf8');
const names=new Set([...client.matchAll(/track\('([a-z_]+)'\)/g)].map(m=>m[1]));
['tab_stores','tab_log','tab_settings'].forEach(n=>names.add(n));
const bad=[];for(const n of names){const x=await post({name:n,did:D1});if(x.s!==204)bad.push(n);}
ck('all client event names accepted ('+names.size+')',bad.length===0);
console.log(pass+' pass, '+fail+' fail');
