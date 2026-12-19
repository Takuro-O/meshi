  /* ================= Pro（月額課金） ================= */
  // 有料機能がそろうまで、購入ボタンは出さない。テストするときだけ localStorage.setItem('meshi-pro-ui','1') で表示。

  /* ---- 登録枠（無料30件、+10件100円の買い切り） ---- */
  // 購入できる状態になるまで上限はかけない（proUiOn と同じ合図）。
  // すでに上限を超えている人は、いまの登録をそのまま使える（足すときだけ止まる）

  function closeSlotsSheet(){ const el = document.getElementById('slotsSheet'); if(el) el.remove(); }
  function openSlotsSheet(){
    track('slots_open');
    closeSlotsSheet();
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.id = 'slotsSheet';
    let inner;
    if(!session){
      inner = `<h2>登録枠がいっぱいです（${state.stores.length} / ${slotLimit()} 件）</h2>
        <p>無料で登録できるのは ${FREE_STORES} 件までです。ログインすると、枠を追加できます（10件ごとに100円・買い切り）。</p>
        <div class="sheet-actions">
          <button class="primary tappable" onclick="closeSlotsSheet();openAccountPanel()">ログインする</button>
          <button class="text tappable" onclick="closeSlotsSheet()">閉じる</button>
        </div>`;
    }else if(billing && billing.slotsEnabled){
      inner = `<h2>登録枠がいっぱいです（${state.stores.length} / ${slotLimit()} 件）</h2>
        <p>枠を追加できます。買い切りで、期限はありません。</p>
        <div class="sheet-actions">
          <button class="primary tappable" onclick="buySlots(1,this)">+10件　100円</button>
          <button class="secondary tappable" onclick="buySlots(3,this)">+30件　300円</button>
          <button class="secondary tappable" onclick="buySlots(5,this)">+50件　400円</button>
          <button class="text tappable" onclick="closeSlotsSheet()">閉じる</button>
        </div>`;
    }else{
      inner = `<h2>登録枠がいっぱいです（${state.stores.length} / ${slotLimit()} 件）</h2>
        <p>枠の追加は、いま準備中です。もうしばらくお待ちください。</p>
        <div class="sheet-actions"><button class="text tappable" onclick="closeSlotsSheet()">閉じる</button></div>`;
    }
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="登録枠">${inner}</div>`;
    back.addEventListener('click', (e) => { if(e.target === back) closeSlotsSheet(); });
    document.body.appendChild(back);
  }
  function openAccountPanel(){
    showTab('settings');
    const body = document.getElementById('accountBody');
    if(body && body.style.display === 'none') toggleAcc('accountBody','accountIcon');
    renderGoogleButton();
    const panel = document.getElementById('accountPanel');
    if(panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function buySlots(units, btn){
    track('checkout_slots');
    if(btn) btn.disabled = true;
    try{
      const r = await api('/billing/slots-checkout', { method: 'POST', body: JSON.stringify({ units }) });
      if(r.status === 200 && r.body && isSafeRedirect(r.body.url)){ location.href = r.body.url; return; }
      if(r.status === 401){ closeSlotsSheet(); logout(true); return; }
      showToast(r.status === 503 ? '準備中です。もうしばらくお待ちください' : '決済画面を開けませんでした。もう一度お試しください');
    }catch(e){
      showToast('通信できませんでした。電波の良い場所でお試しください');
    }
    if(btn) btn.disabled = false;
  }
  const PRO_CACHE_KEY = 'meshi-pro-cache';   // 通信できないときも、Proの人にレポートを見せるため、直近の状態を控えておく
  const cachedPro = () => { try{ return !!session && localStorage.getItem(PRO_CACHE_KEY) === '1'; }catch(e){ return false; } };
  const isPro = () => billing ? !!billing.pro : cachedPro();

  async function loadBilling(){
    if(!session || !proUiOn()){ billing = null; renderPro(); return; }
    try{
      const r = await api('/billing/status', { method: 'GET' });
      if(r.status === 401){ logout(true); return; }
      billing = r.status === 200 ? r.body : null;
      if(billing && Number.isInteger(billing.extraSlots)){ try{ localStorage.setItem(EXTRA_SLOTS_KEY, String(billing.extraSlots)); }catch(e){} }
      if(billing){ try{ localStorage.setItem(PRO_CACHE_KEY, billing.pro ? '1' : '0'); }catch(e){} }
    }catch(e){ billing = null; }
    renderPro();
    renderSlotInfo();
  }
  const fmtDate = (sec) => new Date(sec * 1000).toLocaleDateString('ja-JP', { year:'numeric', month:'long', day:'numeric' });

  function renderPro(){
    const box = document.getElementById('proBox');
    if(!box) return;
    if(!session || !proUiOn() || !billing || !billing.enabled){ box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = '';
    if(billing.pro){
      const endLine = billing.cancelAtPeriodEnd
        ? (billing.periodEnd ? `${fmtDate(billing.periodEnd)} で終了します（解約済み）。それまでは使えます。` : '解約済みです。期間の終わりまで使えます。')
        : (billing.periodEnd ? `次回の更新日：${fmtDate(billing.periodEnd)}` : '');
      box.innerHTML = `<h3>✨ Pro をご利用中</h3>
        <p>お店の登録枠 +10件 が付いています。</p>
        ${billing.status === 'past_due' ? '<p class="pro-warn">お支払いを確認できていません。支払い方法を更新してください。</p>' : ''}
        ${endLine ? `<p>${esc(endLine)}</p>` : ''}
        <button class="account-btn tappable" id="proPortalBtn" onclick="openPortal()">支払い・解約の管理</button>`;
    }else{
      box.innerHTML = `<h3>✨ Pro にする</h3>
        <p>外食レポート（過去の月のふり返り・画像で保存）が使えて、お店の登録枠も +10件 増えます。いつでも解約できます。</p>
        <div class="pro-plans">
          <button class="tappable" onclick="startCheckout('monthly', this)">月額 200円<small>毎月</small></button>
          <button class="tappable" onclick="startCheckout('yearly', this)">年額 1,980円<small>約17%おトク</small></button>
        </div>`;
    }
  }

  async function startCheckout(plan, btn){
    track('checkout_pro');
    if(btn) btn.disabled = true;
    try{
      const r = await api('/billing/checkout', { method: 'POST', body: JSON.stringify({ plan }) });
      if(r.status === 200 && r.body && isSafeRedirect(r.body.url)){ location.href = r.body.url; return; }
      if(r.status === 409){ showToast('すでに Pro です'); await loadBilling(); return; }
      if(r.status === 401){ logout(true); return; }
      showToast(r.status === 503 ? '準備中です。もうしばらくお待ちください' : '決済画面を開けませんでした。もう一度お試しください');
    }catch(e){
      showToast('通信できませんでした。電波の良い場所でお試しください');
    }
    if(btn) btn.disabled = false;
  }

  async function openPortal(){
    const btn = document.getElementById('proPortalBtn');
    if(btn) btn.disabled = true;
    try{
      const r = await api('/billing/portal', { method: 'POST', body: '{}' });
      if(r.status === 200 && r.body && isSafeRedirect(r.body.url)){ location.href = r.body.url; return; }
      showToast('管理画面を開けませんでした。もう一度お試しください');
    }catch(e){
      showToast('通信できませんでした。電波の良い場所でお試しください');
    }
    if(btn) btn.disabled = false;
  }

  // 決済画面から戻ってきたとき。Stripeからの通知が届くまで数秒かかることがあるので、少し待って確認する。
  async function handleBillingReturn(){
    let flag = null;
    try{
      const u = new URL(location.href);
      flag = u.searchParams.get('billing');
      if(flag){ u.searchParams.delete('billing'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash); }
    }catch(e){}
    if(!flag) return;
    if(flag === 'cancel'){ showToast('決済をキャンセルしました'); return; }
    if(flag === 'slots_success' && session){
      showToast('ありがとうございます！反映しています…', null, null, 6000);
      const before = extraSlots();
      for(let i = 0; i < 6; i++){
        await loadBilling();
        if(extraSlots() > before){ showToast(`登録枠が増えました（あと ${slotsLeft()} 件）`); return; }
        await new Promise(r => setTimeout(r, 2000));
      }
      showToast('反映に時間がかかっています。少ししてから、もう一度開いてください');
      return;
    }
    if(flag !== 'success' || !session) return;
    showToast('ありがとうございます！反映しています…', null, null, 6000);
    for(let i = 0; i < 6; i++){
      await loadBilling();
      if(isPro()){ showToast('Pro が有効になりました ✨'); return; }
      await new Promise(r => setTimeout(r, 2000));
    }
    showToast('反映に時間がかかっています。少ししてから、もう一度開いてください');
  }

