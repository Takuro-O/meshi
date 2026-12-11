import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
const mod = await import(new URL('../worker/index.js', import.meta.url).href);
const sdb = new DatabaseSync(':memory:');
sdb.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url),'utf8'));
sdb.prepare("INSERT INTO users (sub,email,name,data,version,updated_at) VALUES ('u1','a@b.jp','A',NULL,0,'x')").run();
sdb.prepare("INSERT INTO users (sub,email,name,data,version,updated_at) VALUES ('u2',NULL,'B',NULL,0,'x')").run();
const DB = { prepare(sql){ let args=[]; const st=sdb.prepare(sql); const o={ bind(...a){args=a;return o;},
  async run(){ const r=st.run(...args); return { meta:{ changes:Number(r.changes) } }; }, async first(){ return st.get(...args) ?? null; } }; return o; } };
const b64u=b=>Buffer.from(b).toString('base64url');
const tokFor=(sub)=>{const body=b64u(JSON.stringify({sub,exp:Math.floor(Date.now()/1000)+3600}));return body+'.'+createHmac('sha256','secret').update(body).digest('base64url');};
let stripeCalls=[], stripeFail=false;
globalThis.fetch = async (url, init) => { stripeCalls.push({url,init});
  if(stripeFail) return new Response('{}',{status:500});
  if(String(url).endsWith('/v1/checkout/sessions')) return new Response(JSON.stringify({url:'https://checkout.stripe.com/c/pay/cs_test_1'}),{status:200});
  if(String(url).endsWith('/v1/billing_portal/sessions')) return new Response(JSON.stringify({url:'https://billing.stripe.com/p/session/x'}),{status:200});
  return new Response('{}',{status:404}); };
const env={DB,SESSION_SECRET:'secret',ALLOWED_ORIGINS:'https://takuro-o.github.io',STRIPE_SECRET_KEY:'sk_test_x',STRIPE_WEBHOOK_SECRET:'whsec_test',PRICE_MONTHLY:'price_m',PRICE_YEARLY:'price_y',APP_URL:'https://takuro-o.github.io/meshi/'};
const req=async(method,path,{tok,body,headers,e=env,raw}={})=>{const h={Origin:'https://takuro-o.github.io',...(headers||{})}; if(tok)h.Authorization='Bearer '+tok; const r=await mod.default.fetch(new Request('https://x'+path,{method,headers:h,body:raw??(body?JSON.stringify(body):undefined)}),e); return {s:r.status,j:await r.json()};};
const sign=(payload,t=Math.floor(Date.now()/1000),secret='whsec_test')=>`t=${t},v1=${createHmac('sha256',secret).update(t+'.'+payload).digest('hex')}`;
const hook=async(event,opts={})=>{const raw=JSON.stringify(event);return req('POST','/stripe/webhook',{raw,headers:{'Stripe-Signature':opts.sig??sign(raw,opts.t)},e:opts.e});};
let pass=0,fail=0; const ck=(n,c)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',n)};
const T=Math.floor(Date.now()/1000);
const status=async(sub)=>(await req('GET','/billing/status',{tok:tokFor(sub)})).j;

// status before purchase
let r=await req('GET','/billing/status',{tok:tokFor('u1')}); ck('status: enabled, not pro',r.s===200&&r.j.enabled===true&&r.j.pro===false);
ck('status unauthorized',(await req('GET','/billing/status',{tok:'bad'})).s===401);
ck('status shows disabled w/o config',(await req('GET','/billing/status',{tok:tokFor('u1'),e:{...env,STRIPE_SECRET_KEY:undefined}})).j.enabled===false);
// checkout
r=await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'monthly'}}); ck('checkout returns url',r.s===200&&r.j.url.startsWith('https://checkout.stripe.com'));
const sent=new URLSearchParams(stripeCalls.at(-1).init.body);
ck('checkout params',sent.get('mode')==='subscription'&&sent.get('line_items[0][price_data][unit_amount]')==='200'&&sent.get('line_items[0][price_data][recurring][interval]')==='month'&&sent.get('line_items[0][price_data][currency]')==='jpy'&&sent.get('client_reference_id')==='u1'&&sent.get('subscription_data[metadata][sub]')==='u1'&&sent.get('customer_email')==='a@b.jp'&&sent.get('success_url')==='https://takuro-o.github.io/meshi/?billing=success');
ck('secret key sent as bearer only',stripeCalls.at(-1).init.headers.Authorization==='Bearer sk_test_x'&&!String(stripeCalls.at(-1).url).includes('sk_test'));
await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'yearly'}}); ck('yearly uses yearly price',new URLSearchParams(stripeCalls.at(-1).init.body).get('line_items[0][price_data][unit_amount]')==='1980'&&new URLSearchParams(stripeCalls.at(-1).init.body).get('line_items[0][price_data][recurring][interval]')==='year');
ck('no email -> no customer_email',(await req('POST','/billing/checkout',{tok:tokFor('u2'),body:{plan:'monthly'}}),!new URLSearchParams(stripeCalls.at(-1).init.body).has('customer_email')));
ck('bad plan 400',(await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'weekly'}})).s===400);
ck('checkout 503 when not configured',(await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'monthly'},e:{...env,STRIPE_SECRET_KEY:undefined}})).s===503);
stripeFail=true; ck('checkout upstream 502',(await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'monthly'}})).s===502); stripeFail=false;
ck('portal without customer 404',(await req('POST','/billing/portal',{tok:tokFor('u1')})).s===404);

// webhook security
const ev=(type,object,created=T)=>({id:'evt_'+Math.random(),type,created,data:{object}});
ck('webhook bad signature 400',(await hook(ev('checkout.session.completed',{}),{sig:'t='+T+',v1=deadbeef'})).s===400);
ck('webhook wrong secret 400',(await hook(ev('x',{}),{sig:sign(JSON.stringify(ev('x',{})),T,'whsec_other')})).s===400);
const evOld=ev('x',{}); ck('webhook stale timestamp 400',(await hook(evOld,{t:T-1000})).s===400);
ck('webhook missing header 400',(await req('POST','/stripe/webhook',{raw:'{}'})).s===400);
ck('webhook 503 w/o secret',(await hook(ev('x',{}),{e:{...env,STRIPE_WEBHOOK_SECRET:undefined}})).s===503);
const tampered=JSON.stringify(ev('checkout.session.completed',{mode:'subscription',client_reference_id:'u2',customer:'cus_X',subscription:'sub_X',payment_status:'paid'}));
ck('tampered body rejected',(await req('POST','/stripe/webhook',{raw:tampered+' ',headers:{'Stripe-Signature':sign(tampered)}})).s===400);
ck('nothing granted by rejected calls',(await status('u2')).pro===false);

// purchase flow
r=await hook(ev('checkout.session.completed',{mode:'subscription',client_reference_id:'u1',customer:'cus_1',subscription:'sub_1',payment_status:'paid'},T)); ck('checkout.completed 200',r.s===200);
ck('now pro',(await status('u1')).pro===true);
ck('already_pro blocks 2nd checkout',(await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'monthly'}})).s===409);
await hook(ev('customer.subscription.updated',{id:'sub_1',customer:'cus_1',status:'active',cancel_at_period_end:false,metadata:{sub:'u1'},items:{data:[{current_period_end:T+2592000}]}},T+1));
let st=await status('u1'); ck('period end read from items',st.pro&&st.periodEnd===T+2592000&&st.cancelAtPeriodEnd===false);
await hook(ev('customer.subscription.updated',{id:'sub_1',customer:'cus_1',status:'active',cancel_at_period_end:true,metadata:{sub:'u1'},current_period_end:T+2592000},T+2));
st=await status('u1'); ck('cancel scheduled: still pro, flag set',st.pro&&st.cancelAtPeriodEnd===true);
r=await req('POST','/billing/portal',{tok:tokFor('u1')}); ck('portal url',r.s===200&&r.j.url.includes('billing.stripe.com')&&new URLSearchParams(stripeCalls.at(-1).init.body).get('customer')==='cus_1');
await hook(ev('customer.subscription.updated',{id:'sub_1',customer:'cus_1',status:'active',cancel_at_period_end:false,metadata:{sub:'u1'},current_period_end:T+1},T-50));
ck('stale event ignored (still cancel flag)',(await status('u1')).cancelAtPeriodEnd===true);
await hook(ev('customer.subscription.deleted',{id:'sub_1',customer:'cus_1',status:'canceled',metadata:{sub:'u1'}},T+3));
ck('deleted -> not pro',(await status('u1')).pro===false);
// resubscribe
r=await req('POST','/billing/checkout',{tok:tokFor('u1'),body:{plan:'yearly'}}); ck('re-checkout allowed after cancel',r.s===200);
ck('re-checkout reuses customer',new URLSearchParams(stripeCalls.at(-1).init.body).get('customer')==='cus_1'&&!new URLSearchParams(stripeCalls.at(-1).init.body).has('customer_email'));
await hook(ev('customer.subscription.created',{id:'sub_2',customer:'cus_1',status:'active',cancel_at_period_end:false,metadata:{sub:'u1'},current_period_end:T+99999},T+10));
ck('new sub (event before checkout.completed) takes over',(await status('u1')).pro===true);
await hook(ev('checkout.session.completed',{mode:'subscription',client_reference_id:'u1',customer:'cus_1',subscription:'sub_2',payment_status:'paid'},T+10));
st=await status('u1'); ck('checkout.completed after keeps period end',st.pro&&st.periodEnd===T+99999);
await hook(ev('customer.subscription.deleted',{id:'sub_1',customer:'cus_1',status:'canceled',metadata:{sub:'u1'}},T+20));
ck('late "deleted" of OLD sub does not revoke new sub',(await status('u1')).pro===true);
// no metadata -> look up by customer
await hook(ev('customer.subscription.updated',{id:'sub_2',customer:'cus_1',status:'past_due',cancel_at_period_end:false,current_period_end:T+99999},T+30));
ck('past_due keeps pro (grace) via customer lookup',(await status('u1')).pro===true&&(await status('u1')).status==='past_due');
await hook(ev('customer.subscription.updated',{id:'sub_2',customer:'cus_1',status:'unpaid',cancel_at_period_end:false,current_period_end:T+99999},T+40));
ck('unpaid -> not pro',(await status('u1')).pro===false);
// other users unaffected, non-subscription checkout ignored
await hook(ev('checkout.session.completed',{mode:'payment',client_reference_id:'u2',customer:'cus_9',payment_status:'paid'},T+50));
ck('one-time payment ignored',(await status('u2')).pro===false);
ck('unrelated event ok 200',(await hook(ev('invoice.paid',{id:'in_1'}))).s===200);
console.log(`${pass} pass, ${fail} fail`); process.exit(fail?1:0);
