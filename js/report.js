  // 注意：月は 0 始まり（12月 = 「2026-11」）。画面に出すときは +1 すること。
  function monthKey(d){
    return `${d.getFullYear()}-${d.getMonth()}`;
  }

  // 月ごとの集計（合計・回数・金額なしの回数・ジャンル別）。新しい月が先頭。
  function monthlySummary(){
    const map = new Map();
    for(const h of state.history){
      const key = monthKey(new Date(h.date));
      let m = map.get(key);
      if(!m){ m = { month: key, total: 0, count: 0, unknown: 0, byGenre: {} }; map.set(key, m); }
      const amt = histAmount(h);
      m.count++;
      if(amt > 0){ m.total += amt; m.byGenre[h.genre || 'その他'] = (m.byGenre[h.genre || 'その他'] || 0) + amt; }
      else m.unknown++;
    }
    const ym = (k) => { const [y, m] = k.split('-').map(Number); return y * 12 + m; };   // 「2026-9」と「2026-12」を正しく比べる
    return [...map.values()].sort((a,b) => ym(b.month) - ym(a.month));
  }
  function thisMonthHistory(){
    const key = monthKey(new Date());
    return state.history.filter(h => monthKey(new Date(h.date)) === key);
  }

  /* ---- 外食レポート ---- */
  // 今月は無料。過去の月は、購入できる状態（proUiOn）になったら Pro のみ。
  const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${y}年${m + 1}月`; };
  const prevMonthKey = (key) => { const [y, m] = key.split('-').map(Number); return m === 0 ? `${y - 1}-11` : `${y}-${m - 1}`; };
  const canViewMonth = (key) => key === monthKey(new Date()) || !proUiOn() || isPro();

  function monthReport(key){
    const rows = state.history.filter(h => monthKey(new Date(h.date)) === key);
    const r = { key, count: rows.length, total: 0, known: 0, unknown: 0, byGenre: {}, stores: {} };
    for(const h of rows){
      const amt = histAmount(h);
      const name = h.name || '（名前なし）';
      const st = r.stores[name] || (r.stores[name] = { name, count: 0, total: 0 });
      st.count++;
      if(amt > 0){
        r.total += amt; r.known++; st.total += amt;
        const g = h.genre || 'その他';
        r.byGenre[g] = (r.byGenre[g] || 0) + amt;
      }else r.unknown++;
    }
    r.avg = r.known ? Math.round(r.total / r.known) : 0;
    // ジャンルは金額の多い順に5つまで。残りは「その他」にまとめる
    const gs = Object.entries(r.byGenre).sort((a, b) => b[1] - a[1]);
    r.genres = gs.slice(0, 5).map(([name, amt]) => ({ name, amt }));
    const rest = gs.slice(5).reduce((a, [, v]) => a + v, 0);
    if(rest > 0) r.genres.push({ name: 'その他', amt: rest });
    r.topStores = Object.values(r.stores).sort((a, b) => b.count - a.count || b.total - a.total).slice(0, 3);
    return r;
  }
  function reportMonths(){
    const set = new Set(state.history.map(h => monthKey(new Date(h.date))));
    set.add(monthKey(new Date()));
    const ym = (k) => { const [y, m] = k.split('-').map(Number); return y * 12 + m; };
    return [...set].sort((a, b) => ym(b) - ym(a));
  }
  let reportKey = null;

  const yen = (n) => '¥' + Math.round(n).toLocaleString();
  function reportDiffText(r){
    const prev = monthReport(prevMonthKey(r.key));
    if(!(prev.total > 0) || !(r.total > 0)) return '';
    const d = r.total - prev.total;
    if(d === 0) return '先月と同じ金額です';
    const pct = Math.round(Math.abs(d) / prev.total * 100);
    return `先月より ${yen(Math.abs(d))} ${d > 0 ? '多い' : '少ない'}（${pct}%）`;
  }

  function reportBodyHtml(r){
    if(r.count === 0){
      return `<p class="report-note" style="text-align:center;padding:20px 0;">この月の記録はありません。<br>お店に行ったら記録をつけると、ここに集計されます。</p>`;
    }
    const diff = reportDiffText(r);
    const maxG = r.genres.length ? Math.max(...r.genres.map(g => g.amt)) : 0;
    return `
      <div class="report-stats">
        <div class="report-stat main"><span class="num">${yen(r.total)}</span><span class="lbl">この月の外食 合計</span></div>
        <div class="report-stat"><span class="num">${r.count}回</span><span class="lbl">行った回数</span></div>
        <div class="report-stat"><span class="num">${r.avg ? yen(r.avg) : '—'}</span><span class="lbl">1回あたり</span></div>
      </div>
      ${diff ? `<p class="report-diff">${esc(diff)}</p>` : ''}
      ${r.genres.length ? `<div class="report-sec"><h3>ジャンル別</h3>${r.genres.map(g => `
        <div class="rbar"><div class="rbar-top"><span>${esc(g.name)}</span><span>${yen(g.amt)}（${Math.round(g.amt / r.total * 100)}%）</span></div>
        <div class="rbar-track"><span style="width:${Math.max(3, Math.round(g.amt / maxG * 100))}%"></span></div></div>`).join('')}</div>` : ''}
      <div class="report-sec"><h3>よく行ったお店</h3>${r.topStores.map((s, i) => `
        <div class="rtop"><span>${i + 1}. ${esc(s.name)}</span><span>${s.count}回${s.total > 0 ? '・' + yen(s.total) : ''}</span></div>`).join('')}</div>
      ${r.unknown ? `<p class="report-note">金額が入っていない記録が ${r.unknown} 回あります（合計には入れていません）。「行った記録」から、金額を直せます。</p>` : ''}`;
  }

  function closeReport(){ const el = document.getElementById('reportSheet'); if(el) el.remove(); }
  function openReport(){
    track('report_open');
    reportKey = monthKey(new Date());
    renderReport();
  }
  function reportMove(dir){
    const months = reportMonths();
    const i = months.indexOf(reportKey) + dir;   // dir=+1 は古い月へ
    if(i < 0 || i >= months.length) return;
    reportKey = months[i];
    renderReport();
  }
  function renderReport(){
    const months = reportMonths();
    const idx = months.indexOf(reportKey);
    const locked = !canViewMonth(reportKey);
    const r = monthReport(reportKey);
    let el = document.getElementById('reportSheet');
    const keepScroll = el ? el.firstElementChild.scrollTop : 0;
    if(el) el.remove();
    el = document.createElement('div');
    el.className = 'sheet-backdrop';
    el.id = 'reportSheet';
    const lockHtml = `<div class="report-lock"><b>🔒 過去の月のレポートは Pro で見られます</b>
      <p>今月のレポートは、いつでも無料で見られます。記録そのものは、ずっと無料で残ります。</p>
      <div class="sheet-actions"><button class="primary tappable" onclick="closeReport();openAccountPanel()">${session ? 'Pro にする' : 'ログインして Pro にする'}</button></div></div>`;
    el.innerHTML = `<div class="sheet report-sheet" role="dialog" aria-modal="true" aria-label="外食レポート">
      <div class="report-head"><h2>📊 外食レポート</h2><button class="report-close tappable" onclick="closeReport()" aria-label="閉じる">×</button></div>
      <div class="report-nav">
        <button class="tappable" onclick="reportMove(1)" aria-label="前の月" ${idx >= months.length - 1 ? 'disabled' : ''}>◀</button>
        <b>${esc(monthLabel(reportKey))}</b>
        <button class="tappable" onclick="reportMove(-1)" aria-label="次の月" ${idx <= 0 ? 'disabled' : ''}>▶</button>
      </div>
      ${locked ? lockHtml : reportBodyHtml(r)}
      ${(!locked && r.count > 0) ? `<div class="sheet-actions"><button class="secondary tappable" id="reportSaveBtn" onclick="saveReportImage()">画像で保存</button></div>` : ''}
    </div>`;
    el.addEventListener('click', (e) => { if(e.target === el) closeReport(); });
    document.body.appendChild(el);
    el.firstElementChild.scrollTop = keepScroll;
  }

