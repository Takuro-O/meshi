  // 画像を、共有シート（スマホ）か、ダウンロード（PCなど）で渡す
  async function shareOrSaveImage(blob, fname, title, text){
    const file = new File([blob], fname, { type: 'image/png' });
    if(navigator.canShare && navigator.canShare({ files: [file] })){
      try{ await navigator.share(text ? { files: [file], title, text } : { files: [file], title }); }
      catch(e){ if(e && e.name !== 'AbortError') throw e; }
    }else{
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      showToast('画像を保存しました');
    }
  }

  // おみくじ結果の画像（1080×1350）。住所や現在地は入れない
  const SHARE_URL = 'https://takuro-o.github.io/meshi/';
  /* ---- データのバックアップ（ファイルに書き出す／読み込む） ---- */
  const BACKUP_MAX_BYTES = 5 * 1024 * 1024;
  async function exportData(){
    track('backup_export');
    const payload = { app: 'meshi', version: 1, exportedAt: new Date().toISOString(), data: state };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const d = new Date();
    const fname = `meshi-backup-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.json`;
    const file = new File([blob], fname, { type: 'application/json' });
    try{
      if(navigator.canShare && navigator.canShare({ files: [file] })){
        await navigator.share({ files: [file], title: '今日のメシくじ バックアップ' });
        return;
      }
    }catch(e){ if(e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    showToast('バックアップを保存しました');
  }
  // 読み込んだファイルは信用せず、形と中身を確かめて、使える部分だけ取り込む
  function sanitizeImport(d){
    const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
    const num = (v) => (Number.isFinite(v) ? v : 0);
    // IDは画面の属性やonclickに入るので、英数字・_・- だけにする（同じ変換を店と履歴の参照の両方に掛けるので、つながりは保たれる）
    const safeId = (v) => str(String(v == null ? '' : v), 40).replace(/[^A-Za-z0-9_-]/g, '_');
    const seen = new Set();
    const stores = (Array.isArray(d.stores) ? d.stores : []).slice(0, 1000).filter(s => s && typeof s === 'object' && typeof s.name === 'string' && s.name.trim()).map(s => {
      let id = safeId(s.id) || uid();
      while(seen.has(id)) id = uid();
      seen.add(id);
      return {
        id, name: str(s.name, 100), genre: str(s.genre, 20) || 'その他',
        budget: s.budget > 0 && Number.isFinite(s.budget) ? Math.round(s.budget) : null,
        visits: Math.max(0, Math.round(num(s.visits))), favorite: Math.min(5, Math.max(1, Math.round(num(s.favorite)) || 3)),
        lastVisitAt: Number.isFinite(s.lastVisitAt) ? s.lastVisitAt : null, skips: Math.max(0, Math.round(num(s.skips))),
        addr: str(s.addr, 200), placeId: str(s.placeId, 200),
        areas: Array.isArray(s.areas) ? s.areas.filter(a => typeof a === 'string').map(a => a.slice(0, 8)).slice(0, AREA_MAX) : [],
      };
    });
    const hseen = new Set();
    const history = (Array.isArray(d.history) ? d.history : []).slice(0, HISTORY_MAX).filter(h => h && typeof h === 'object' && typeof h.name === 'string' && typeof h.date === 'string' && !Number.isNaN(new Date(h.date).getTime())).map(h => {
      let id = safeId(h.id) || uid();
      while(hseen.has(id)) id = uid();
      hseen.add(id);
      const out = { id, storeId: safeId(h.storeId), name: str(h.name, 100), genre: str(h.genre, 20), date: h.date, tier: str(h.tier, 4), budget: Math.max(0, num(h.budget)) };
      if(Number.isFinite(h.total)) out.total = Math.max(0, Math.round(h.total));
      if(h.actual) out.actual = true;
      if(Number.isFinite(h.editedAt)) out.editedAt = h.editedAt;
      return out;
    });
    const strList = (v, max) => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, max)))].slice(0, 60) : []);
    return normalizeData({
      stores, history, genres: [...new Set([...strList(d.genres, 10), ...stores.map(x => x.genre), 'その他'])], areas: Array.isArray(d.areas) ? strList(d.areas, 8) : undefined,
      visitCounter: Math.max(0, Math.round(num(d.visitCounter))), genreCooldowns: {}, tierCooldowns: {},
      monthlyBudget: d.monthlyBudget, household: d.household,
    });
  }
  async function importData(input){
    const f = input.files && input.files[0];
    input.value = '';
    if(!f) return;
    if(f.size > BACKUP_MAX_BYTES){ showToast('ファイルが大きすぎます'); return; }
    let obj;
    try{ obj = JSON.parse(await f.text()); }catch(e){ showToast('読み込めませんでした。バックアップのファイルを選んでください'); return; }
    if(!obj || obj.app !== 'meshi' || !obj.data || typeof obj.data !== 'object' || !Array.isArray(obj.data.stores)){
      showToast('読み込めませんでした。バックアップのファイルを選んでください'); return;
    }
    const incoming = sanitizeImport(obj.data);
    track('backup_import');
    const beforeStores = state.stores.length, beforeHist = state.history.length;
    state = mergeStates(state, incoming);
    state.areas = normAreas(state.areas);
    save();
    refreshGenreSelectOptions();
    renderAll();
    showToast(`読み込みました（お店 +${Math.max(0, state.stores.length - beforeStores)}件、記録 +${Math.max(0, state.history.length - beforeHist)}件）`);
  }

  async function shareResult(btn){
    track('share_result');
    if(!result) return;
    if(btn) btn.disabled = true;
    try{
      const blob = await drawResultImage(result, resultPhrase);
      await shareOrSaveImage(blob, 'meshi-kuji.png', '今日のメシくじ', `今日のメシくじは「${result.name}」でした！\n${SHARE_URL}`);
    }catch(e){
      showToast('画像を作れませんでした。もう一度お試しください');
    }finally{
      if(btn) btn.disabled = false;
    }
  }
  async function drawResultImage(store, phrase){
    try{ if(document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(res => setTimeout(res, 1500))]); }catch(e){}
    const W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const FONT = "'Zen Maru Gothic','Noto Sans JP','Hiragino Sans',sans-serif";
    const rr = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    // 日本語は1文字ずつ数えて折り返す。収まらなければ文字を小さくする
    const wrap = (text, maxW) => { const lines = []; let cur = ''; for(const ch of String(text)){ if(g.measureText(cur + ch).width > maxW && cur){ lines.push(cur); cur = ch; } else cur += ch; } if(cur) lines.push(cur); return lines; };
    const fitLine = (t, max) => { t = String(t); if(g.measureText(t).width <= max) return t; while(t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
    g.fillStyle = '#FBF9F4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#FFFFFF'; g.strokeStyle = '#E6E1D6'; g.lineWidth = 3;
    rr(80, 90, W - 160, H - 180, 48); g.fill(); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#6B665A'; g.font = `700 40px ${FONT}`; g.fillText('今日のメシくじ', W / 2, 200);
    // 判子
    g.save(); g.translate(W - 230, 330); g.rotate(-0.12);
    g.strokeStyle = '#C6432A'; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 72, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#C6432A'; g.font = `900 78px ${FONT}`; g.textBaseline = 'middle'; g.fillText(TIER_MARK[store.tier] || '並', 0, 6);
    g.restore(); g.textBaseline = 'alphabetic';
    g.fillStyle = '#C6432A';
    let psize = 44;   // 運勢の一言は1行に収める（収まらなければ文字を小さくする）
    for(;;){ g.font = `700 ${psize}px ${FONT}`; if(g.measureText(phrase || '今日の一軒').width <= 600 || psize <= 30) break; psize -= 2; }
    g.fillText(fitLine(phrase || '今日の一軒', 600), W / 2 - 90, 380);
    // 店名
    let size = 130, lines;
    for(;;){ g.font = `900 ${size}px ${FONT}`; lines = wrap(store.name, W - 280); if(lines.length <= 3 || size <= 60) break; size -= 8; }
    if(lines.length > 3){ lines = lines.slice(0, 3); lines[2] = lines[2].slice(0, -1) + '…'; }
    const lh = size * 1.25, blockH = lines.length * lh;
    let y = 700 - blockH / 2 + size;
    g.fillStyle = '#2B2B28';
    lines.forEach((l, i) => g.fillText(l, W / 2, y + i * lh));
    const bottom = y + (lines.length - 1) * lh;
    // ジャンル
    g.font = `700 38px ${FONT}`;
    const gw = g.measureText(store.genre || '').width + 64;
    rr(W / 2 - gw / 2, bottom + 50, gw, 70, 35); g.fillStyle = '#33475E'; g.fill();
    g.fillStyle = '#FFFFFF'; g.fillText(store.genre || '', W / 2, bottom + 98);
    if(store.budget){
      g.fillStyle = '#6B665A'; g.font = `500 36px ${FONT}`;
      g.fillText(`1人あたり ¥${store.budget.toLocaleString()}`, W / 2, bottom + 190);
    }
    g.fillStyle = '#6B665A'; g.font = `500 30px ${FONT}`;
    g.fillText('迷ったら、おみくじで決めよう', W / 2, H - 200);
    g.fillStyle = '#33475E'; g.font = `700 32px ${FONT}`;
    g.fillText('takuro-o.github.io/meshi', W / 2, H - 150);
    return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/png'));
  }

  // 画像（1080×1350）を作って、共有シートか、ダウンロードで渡す
  async function saveReportImage(){
    track('report_save');
    const btn = document.getElementById('reportSaveBtn');
    if(btn) btn.disabled = true;
    try{
      if(!canViewMonth(reportKey)) return;
      const r = monthReport(reportKey);
      const blob = await drawReportImage(r);
      const fname = `meshi-report-${reportKey.split('-')[0]}-${String(Number(reportKey.split('-')[1]) + 1).padStart(2, '0')}.png`;
      await shareOrSaveImage(blob, fname, `外食レポート ${monthLabel(reportKey)}`);
    }catch(e){
      showToast('画像を作れませんでした。もう一度お試しください');
    }finally{
      if(btn) btn.disabled = false;
    }
  }
  async function drawReportImage(r){
    try{ if(document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(res => setTimeout(res, 1500))]); }catch(e){}
    const W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const FONT = "'Zen Maru Gothic','Noto Sans JP','Hiragino Sans',sans-serif";
    const rr = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };   // roundRect が使えない古い端末向け
    const fit = (text, max) => { let t = String(text); while(g.measureText(t).width > max && t.length > 1) t = t.slice(0, -1); return t === String(text) ? t : t + '…'; };
    g.fillStyle = '#FBF9F4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#FFFFFF'; g.strokeStyle = '#E6E1D6'; g.lineWidth = 3;
    rr(48, 48, W - 96, H - 96, 40); g.fill(); g.stroke();
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.fillStyle = '#2B2B28'; g.font = `700 44px ${FONT}`; g.fillText('外食レポート', 100, 150);
    g.fillStyle = '#6B665A'; g.font = `500 34px ${FONT}`; g.textAlign = 'right'; g.fillText(monthLabel(r.key), W - 100, 150);
    g.textAlign = 'left';
    g.fillStyle = '#C6432A'; g.font = `900 120px ${FONT}`; g.fillText(yen(r.total), 100, 300);
    g.fillStyle = '#6B665A'; g.font = `500 34px ${FONT}`;
    g.fillText(`${r.count}回行って、1回あたり ${r.avg ? yen(r.avg) : '—'}`, 100, 360);
    const diff = reportDiffText(r);
    if(diff){ g.fillText(diff, 100, 410); }
    let y = 500;
    g.fillStyle = '#2B2B28'; g.font = `700 38px ${FONT}`; g.fillText('ジャンル別', 100, y); y += 34;
    const maxG = r.genres.length ? Math.max(...r.genres.map(x => x.amt)) : 0;
    for(const gr of r.genres){
      g.fillStyle = '#2B2B28'; g.font = `500 32px ${FONT}`;
      g.fillText(fit(gr.name, 420), 100, y + 40);
      g.textAlign = 'right'; g.fillStyle = '#6B665A';
      g.fillText(`${yen(gr.amt)}（${Math.round(gr.amt / r.total * 100)}%）`, W - 100, y + 40); g.textAlign = 'left';
      g.fillStyle = '#E6E1D6'; rr(100, y + 56, W - 200, 18, 9); g.fill();
      g.fillStyle = '#33475E'; rr(100, y + 56, Math.max(24, (W - 200) * gr.amt / maxG), 18, 9); g.fill();
      y += 96;
    }
    y += 56;
    g.fillStyle = '#2B2B28'; g.font = `700 38px ${FONT}`; g.fillText('よく行ったお店', 100, y); y += 20;
    r.topStores.forEach((s, i) => {
      g.fillStyle = '#2B2B28'; g.font = `500 32px ${FONT}`;
      g.fillText(fit(`${i + 1}. ${s.name}`, 600), 100, y + 52);
      g.textAlign = 'right'; g.fillStyle = '#6B665A';
      g.fillText(`${s.count}回${s.total > 0 ? '・' + yen(s.total) : ''}`, W - 100, y + 52); g.textAlign = 'left';
      y += 70;
    });
    g.fillStyle = '#6B665A'; g.font = `500 28px ${FONT}`; g.textAlign = 'center';
    g.fillText('今日のメシくじ', W / 2, H - 90);
    return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/png'));
  }

