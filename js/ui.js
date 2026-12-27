  function renderMonthSummary(){
    const mh = thisMonthHistory();
    const total = mh.reduce((a,h)=>a+histAmount(h), 0);
    const statsEl = document.getElementById('monthStats');
    const tierEl = document.getElementById('tierBreakdown');

    statsEl.innerHTML = `
      <div class="stat"><span class="stat-num">¥${total.toLocaleString()}</span><span class="stat-label">合計</span></div>
      <div class="stat"><span class="stat-num">${mh.length}回</span><span class="stat-label">行った回数</span></div>
    `;

    if(mh.length === 0){
      tierEl.innerHTML = `<p class="empty-text">今月はまだ記録がありません</p>`;
      return;
    }

    const counts = { '高め':0, '普通':0, '安め':0 };
    const unknown = mh.filter(h => !(histAmount(h) > 0)).length;
    mh.forEach(h => { if(counts[h.tier] != null) counts[h.tier]++; });
    tierEl.innerHTML = Object.keys(counts).map(tier => `
      <span class="tier-breakdown-item"><span class="tier-dot ${tier}"></span>${TIER_LABEL[tier] || tier} ${counts[tier]}回</span>
    `).join('') + (unknown ? `<span class="tier-breakdown-item" style="color:var(--c-sub)">金額なし ${unknown}回</span>` : '');
  }

  /* ---- トースト（短い知らせ・元に戻す） ---- */
  let toastTimer = null;
  function showToast(msg, actionLabel, action, ms){
    hideToast();
    const el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);
    if(actionLabel && action){
      const btn = document.createElement('button');
      btn.textContent = actionLabel;
      btn.onclick = () => { hideToast(); action(); };
      el.appendChild(btn);
    }
    document.body.appendChild(el);
    toastTimer = setTimeout(hideToast, ms || (action ? 7000 : 2600));
  }
  function hideToast(){
    clearTimeout(toastTimer);
    const el = document.getElementById('toast');
    if(el) el.remove();
  }

  /* ---- 下から出るポップアップの共通部分。背景を押したら onBackdrop を呼ぶ ---- */
  function openSheet(id, html, onBackdrop, extraClass){
    const back = document.createElement('div');
    back.className = 'sheet-backdrop' + (extraClass ? ' ' + extraClass : '');
    back.id = id;
    back.innerHTML = html;
    back.addEventListener('click', (e) => { if(e.target === back) onBackdrop(); });
    document.body.appendChild(back);
    return back;
  }

  /* ---- データを守る案内（店が5件になったとき1回だけ） ---- */
  const NUDGE_KEY = 'meshi-nudge-seen';
  function maybeShowNudge(){
    if(session || !GOOGLE_CLIENT_ID || state.stores.length < 5) return;
    try{ if(localStorage.getItem(NUDGE_KEY)) return; localStorage.setItem(NUDGE_KEY, '1'); }catch(e){ return; }
    openSheet('nudge', `
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="nudgeTitle">
        <h2 id="nudgeTitle">登録したお店を守りませんか？</h2>
        <p>このアプリのデータは、いまはこの端末のブラウザだけに入っています。iPhone の Safari は、しばらく開かないと保存データを消すことがあります。</p>
        <p>・Googleでログインすると、データがクラウドにも保存されます。機種変更やデータが消えたときも元に戻せて、スマホとPCでも同じデータが使えます。<br>・ログインしたくない場合は、設定の「データのバックアップ」でファイルに書き出せます。<br>・ホーム画面に追加すると、データが消えにくくなります（共有ボタン →「ホーム画面に追加」）。</p>
        <div class="sheet-actions">
          <button class="primary tappable" onclick="closeNudge(true)">ログインの場所へ移動</button>
          <button class="text tappable" onclick="closeNudge(false)">あとで</button>
        </div>
      </div>`, () => closeNudge(false));
  }
  function closeNudge(goLogin){
    const el = document.getElementById('nudge');
    if(el) el.remove();
    if(goLogin){
      showTab('settings');
      const panel = document.getElementById('accountPanel');
      if(document.getElementById('accountBody').style.display === 'none') toggleAcc('accountBody','accountIcon');
      renderGoogleButton();
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

