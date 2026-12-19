
  const STORAGE_KEY = 'meshi-gacha-data';
  const DEFAULT_AREAS = ['家','職場'];
  const AREA_MAX = 8;
  const AREA_KEY = 'meshi-area';   // いま選んでいる場面（この端末だけの設定）
  const normAreas = (a) => Array.isArray(a) ? [...new Set(a.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()))].slice(0, AREA_MAX) : DEFAULT_AREAS.slice();
  const DEFAULT_GENRES = ['焼肉','ラーメン','うどん','牛丼','寿司','イタリアン','洋食','中華','和食','カフェ','カレー','焼き鳥','ハンバーガー','ファミレス','その他'];
  const TIER_MARK = { '高め':'祝', '普通':'並', '安め':'軽' };
  // 保存データのキーは「安め/普通/高め」のまま。画面に出す言い方だけ変える
  const TIER_LABEL = { '安め':'お手軽', '普通':'普通', '高め':'ご褒美' };
  const TIER_LOW_MAX = 800;     // この金額以下は「安め」
  const TIER_HIGH_MIN = 2000;   // この金額以上は「高め」

  const CHILD_RATE = 0.5;   // 子どもは大人の半額で計算
  function normalizeHousehold(h){
    const a = Math.round(Number(h && h.adults));
    const c = Math.round(Number(h && h.children));
    return {
      adults: Number.isFinite(a) ? Math.min(9, Math.max(1, a)) : 1,
      children: Number.isFinite(c) ? Math.min(9, Math.max(0, c)) : 0,
    };
  }
  // 1人あたりの金額 × この係数 ＝ 家族の合計
  function partyFactor(){
    const h = normalizeHousehold(state.household);
    return h.adults + h.children * CHILD_RATE;
  }
  function partyTotal(unit){ return Math.round(unit * partyFactor()); }
  const HISTORY_MAX = 800;   // 毎日記録しても約2年ぶん
  function histAmount(h){ return h.total != null ? h.total : (h.budget || 0); }   // 古い履歴は1人ぶん

  function genreOptionsHtml(selected){
    return state.genres.map(g => `<option value="${esc(g)}"${g===selected?' selected':''}>${esc(g)}</option>`).join('');
  }

  function normalizeData(data){
    data.stores = (data.stores || []).map(s => ({
      favorite: 3,
      lastVisitAt: null,
      genre: 'その他',
      ...s,
      areas: Array.isArray(s.areas) ? s.areas : [],
    }));
    data.areas = normAreas(data.areas);
    // 価格帯は予算から固定の金額基準で決める（登録順や店数で変わらない）
    data.stores = data.stores.map(s => ({
      ...s,
      budget: (s.budget > 0) ? s.budget : null,
      tier: classifyTier(s.budget),
    }));
    data.visitCounter = data.visitCounter || 0;
    data.genreCooldowns = data.genreCooldowns || {};
    data.tierCooldowns = data.tierCooldowns || {};
    data.monthlyBudget = data.monthlyBudget > 0 ? data.monthlyBudget : null;
    data.household = normalizeHousehold(data.household);
    data.genres = (data.genres && data.genres.length) ? data.genres : DEFAULT_GENRES.slice();
    data.history = data.history || [];
    return data;
  }

  function loadData(){
    try{
      const raw = localStorage.getItem(STORAGE_KEY);
      if(raw) return normalizeData(JSON.parse(raw));
    }catch(e){}
    return { stores: [], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: DEFAULT_GENRES.slice(), areas: DEFAULT_AREAS.slice(), monthlyBudget: null, household: { adults: 1, children: 0 } };
  }

  let state = loadData();
  let activeArea = null;
  try{ activeArea = localStorage.getItem(AREA_KEY) || null; }catch(e){}
  const storeAreas = (s) => Array.isArray(s.areas) ? s.areas : [];
  // 場面を選んでいるとき：タグなしのお店は、どの場面でも出る
  const inScene = (s) => !activeArea || storeAreas(s).length === 0 || storeAreas(s).includes(activeArea);
  const newStoreAreas = () => activeArea ? [activeArea] : [];
  const excludedGenres = new Set();
  const selectedTiers = new Set();   // 空 = すべての価格帯
  let phase = 'idle'; // idle | drawing | revealed
  let result = null;
  let decided = null;   // 「ここに決めた」直後の案内（ルートを開く・金額を直す）
  let editingId = null;

  function saveLocal(){
    try{
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      document.getElementById('saveError').style.display = 'none';
    }catch(e){
      document.getElementById('saveError').style.display = 'block';
    }
  }

  function save(){
    saveLocal();
    markDirty();
    scheduleSync();
  }

  const haptic = (type='light') => navigator.vibrate?.(type === 'heavy' ? 30 : 10);
  const uid = () => Math.random().toString(36).slice(2,10);

  const COOLDOWN = 3;

  // 予算から価格帯を判定する純粋関数（固定の金額基準）。予算が未入力なら「普通」。
  function classifyTier(budget){
    if(!(budget > 0)) return '普通';
    if(budget >= TIER_HIGH_MIN) return '高め';
    if(budget <= TIER_LOW_MAX) return '安め';
    return '普通';
  }

