  /* ================= 近くのお店を探す ================= */
  // 現在地の近くの評価の高いお店を一覧で見せ、気に入った店だけを「登録」する。
  // おみくじには自動で入らない（知らない店が突然当たらないように）。
  function closeNearby(){ const el = document.getElementById('nearbySheet'); if(el) el.remove(); }
  function openNearbySheet(html){
    closeNearby();
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.id = 'nearbySheet';
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="近くのお店">${html}</div>`;
    back.addEventListener('click', (e) => { if(e.target === back) closeNearby(); });
    document.body.appendChild(back);
  }
  const nearbyMsg = (title, text, extra) => `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="sheet-actions">${extra || ''}<button class="text tappable" onclick="closeNearby()">閉じる</button></div>`;

  async function openNearby(){
    track('nearby_open');
    if(!session){
      showToast('近くのお店を探すには、ログインが必要です');
      showTab('settings');
      const body = document.getElementById('accountBody');
      if(body && body.style.display === 'none') toggleAcc('accountBody','accountIcon');
      renderGoogleButton();
      const panel = document.getElementById('accountPanel');
      if(panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    openNearbyChooser();
  }

  // 何を探すか選ぶ画面（ジャンルのチップ／キーワード入力／指定なし）
  const NEARBY_QUICK = ['ラーメン','居酒屋','カフェ','寿司','焼肉','カレー','定食','中華','イタリアン'];
  function openNearbyChooser(){
    const chips = NEARBY_QUICK.map(k => `<button type="button" class="budget-chip tappable" onclick="runNearby(${JSON.stringify(k).replace(/"/g,'&quot;')})">${esc(k)}</button>`).join('');
    openNearbySheet(`
      <h2>近くのお店を探す</h2>
      <p>食べたいものを選ぶか、キーワードを入れてください。</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">${chips}</div>
      <form onsubmit="event.preventDefault();runNearby(document.getElementById('nearbyKw').value);" style="display:flex;gap:8px;">
        <input id="nearbyKw" type="text" maxlength="30" placeholder="キーワード（例：焼き鳥、うどん）" style="flex:1;min-width:0;padding:12px;border-radius:12px;border:1px solid var(--c-line);background:var(--c-paper);font-size:16px;color:var(--c-ink);">
        <button type="submit" class="nearby-add tappable">探す</button>
      </form>
      <div class="sheet-actions"><button class="secondary tappable" onclick="runNearby('')">指定なしで探す</button><button class="text tappable" onclick="closeNearby()">閉じる</button></div>`);
  }

  function runNearby(keyword){
    keyword = String(keyword || '').replace(/\s+/g,' ').trim().slice(0,30);
    track('nearby_search');
    if(!navigator.geolocation){ openNearbySheet(nearbyMsg('位置情報が使えません', 'この端末では現在地を取得できませんでした。')); return; }
    openNearbySheet(`<h2>近くのお店</h2><p>現在地を取得しています…</p>`);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      openNearbySheet(`<h2>近くのお店</h2><p>${keyword ? esc(keyword) + ' のお店を' : 'お店を'}探しています…</p>`);
      let r;
      try{ r = await api('/nearby', { method: 'POST', body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, keyword }) }); }
      catch(e){ openNearbySheet(nearbyMsg('通信できませんでした', '電波の良い場所で、もう一度お試しください。')); return; }
      if(r.status === 401){ logout(); openNearbySheet(nearbyMsg('ログインが切れました', '設定から、もう一度ログインしてください。')); return; }
      if(r.status === 429 && r.body && r.body.error === 'busy'){ openNearbySheet(nearbyMsg('いま混み合っています', 'この機能は、今月の利用が上限に達しました。来月またお試しください。')); return; }
      if(r.status === 429){ openNearbySheet(nearbyMsg('今月の回数を使い切りました', '近くのお店を探せるのは、月に15回までです。来月またお試しください。')); return; }
      if(r.status === 503){ openNearbySheet(nearbyMsg('準備中です', 'この機能はまだ使えません。もうしばらくお待ちください。')); return; }
      if(r.status !== 200 || !r.body){ openNearbySheet(nearbyMsg('探せませんでした', 'しばらくしてから、もう一度お試しください。（今回は回数に数えません）')); return; }
      renderNearby(r.body.places || [], r.body.remaining, keyword);
    }, (err) => {
      const denied = err && err.code === 1;
      openNearbySheet(nearbyMsg(denied ? '位置情報の許可が必要です' : '現在地を取得できませんでした',
        denied ? 'ブラウザの設定で、このサイトの位置情報を許可してください。' : '電波の良い場所で、もう一度お試しください。'));
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }

  let nearbyPlaces = [];
  function renderNearby(places, remaining, keyword){
    nearbyPlaces = places;
    const registered = new Set(state.stores.map(s => normName(s.name)));
    const registeredIds = new Set(state.stores.map(s => s.placeId).filter(Boolean));
    const isReg = (p) => registered.has(normName(p.name)) || (p.id && registeredIds.has(p.id));
    const items = places.map((p, i) => { const nm = splitStoreName(p.name); return `
      <div class="nearby-item">
        <div class="nearby-info">
          <span class="nearby-name">${esc(nm.main)}</span>
          ${nm.branch ? `<span class="nearby-branch">${esc(nm.branch)}</span>` : ''}
          <span class="nearby-meta">${esc(p.genre)} ・ ★${Number(p.rating).toFixed(1)}（${Number(p.reviews).toLocaleString()}件）${p.openNow === true ? ' ・ <span class="nearby-open">営業中</span>' : p.openNow === false ? ' ・ 営業時間外' : ''}</span>
          <span class="nearby-meta">${esc(tidyAddress(p.address))}</span>
        </div>
        <button class="nearby-add tappable" id="nearbyAdd${i}" onclick="addNearby(${i})" ${isReg(p) ? 'disabled' : ''}>${isReg(p) ? '登録済み' : '登録'}</button>
      </div>`; }).join('');
    openNearbySheet(`
      <h2>${keyword ? esc(keyword) + ' ・ ' : ''}近くのお店（約1km以内）</h2>
      <p>口コミで評判のお店を、近くから探しました。気になったら「登録」して、メシくじに入れましょう。</p>
      ${places.length ? `<div class="nearby-list">${items}</div>` : '<p>ぴったりのお店が見つかりませんでした…。キーワードを変えるか、少し場所を移動して、もう一度試してみてください。（評価3.5以上・口コミ30件以上のお店だけを表示しています）</p>'}
      <p>今月の残り：${Number(remaining)}回</p>
      <div class="sheet-actions"><button class="secondary tappable" onclick="openNearbyChooser()">条件を変えて探す</button><button class="text tappable" onclick="closeNearby()">閉じる</button></div>`);
  }

  function addNearby(i){
    const p = nearbyPlaces[i];
    if(!p || state.stores.some(s => (p.id && s.placeId === p.id) || normName(s.name) === normName(p.name))) return;
    if(!canAddStore()){ closeNearby(); openSlotsSheet(); return; }
    if(!state.genres.includes(p.genre)) state.genres.push(p.genre);
    state.stores.push({ id: uid(), name: p.name, addr: p.address || '', placeId: p.id || '', budget: null, genre: p.genre, tier: classifyTier(null), visits: 0, favorite: 3, lastVisitAt: null, areas: newStoreAreas() });
    track('nearby_add');
    save();
    haptic();
    refreshGenreSelectOptions();
    renderAll();
    const btn = document.getElementById('nearbyAdd' + i);
    if(btn){ btn.disabled = true; btn.textContent = '登録済み'; }
  }

