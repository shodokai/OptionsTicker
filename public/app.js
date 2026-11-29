(() => {
  'use strict';

  const MAX_BUFFER = 600;
  const UI_PREFS_KEY = 'uw_livevol_tape_prefs_v2';

  // Complete catalog of Unusual Whales real-time option trade fields
  const ALL_COLUMNS = [
    // 1. Contract & Time
    { key: 'time',          label: 'TIME',          uwField: 'executed_at',         group: 'Contract & Time',       num: false, filterIcon: true,  defaultOn: true },
    { key: 'date',          label: 'DATE',          uwField: 'executed_at',         group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'symbol',        label: 'SYMBOL',        uwField: 'underlying_symbol',   group: 'Contract & Time',       num: false, filterIcon: true,  defaultOn: true },
    { key: 'option',        label: 'OPTION',        uwField: 'contract',            group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: true },
    { key: 'optionChain',   label: 'OSI SYMBOL',    uwField: 'option_symbol',       group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'optionType',    label: 'TYPE',          uwField: 'option_type',         group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'strike',        label: 'STRIKE',        uwField: 'strike',              group: 'Contract & Time',       num: true,  filterIcon: false, defaultOn: false },
    { key: 'expiry',        label: 'EXPIRY',        uwField: 'expiry',              group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'dte',           label: 'DTE',           uwField: 'dte',                 group: 'Contract & Time',       num: true,  filterIcon: false, defaultOn: false },

    // 2. Execution & Quotes
    { key: 'qty',           label: 'QTY',           uwField: 'size',                group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'price',         label: 'PRICE',         uwField: 'price',               group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'premium',       label: 'PREMIUM',       uwField: 'premium',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'side',          label: 'SIDE',          uwField: 'tags / side',         group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: false },
    { key: 'exec',          label: 'EXEC TYPE',     uwField: 'exec',                group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: false },
    { key: 'theo',          label: 'THEO',          uwField: 'theo',                group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'market',        label: 'MARKET',        uwField: 'nbbo_bid×ask',        group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: true },
    { key: 'bid',           label: 'NBBO BID',      uwField: 'nbbo_bid',            group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ask',           label: 'NBBO ASK',      uwField: 'nbbo_ask',            group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'mid',           label: 'NBBO MID',      uwField: 'mid',                 group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'spread',        label: 'SPREAD',        uwField: 'ask-bid',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ewmaBid',       label: 'EWMA BID',      uwField: 'ewma_nbbo_bid',       group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ewmaAsk',       label: 'EWMA ASK',      uwField: 'ewma_nbbo_ask',       group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'underlying',    label: 'UNDERLYING',    uwField: 'underlying_price',    group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'otmPct',        label: '% OTM',         uwField: 'otm_pct',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },

    // 3. IV & Greeks
    { key: 'tradeIv',       label: 'TRADE IV',      uwField: 'implied_volatility',  group: 'IV & Greeks',           num: true,  filterIcon: true,  defaultOn: true },
    { key: 'delta',         label: 'DELTA',         uwField: 'delta',               group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'gamma',         label: 'GAMMA',         uwField: 'gamma',               group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'theta',         label: 'THETA',         uwField: 'theta',               group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'vega',          label: 'VEGA',          uwField: 'vega',                group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'rho',           label: 'RHO',           uwField: 'rho',                 group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'netDelta',      label: 'NET DELTA',     uwField: 'size×100×delta',      group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },

    // 4. Volume & Open Interest
    { key: 'dailyVol',      label: 'DAILY VOL',     uwField: 'volume',              group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'oi',            label: 'OPEN INT',      uwField: 'open_interest',       group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'volOi',         label: 'VOL / OI',      uwField: 'volume/oi',           group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'volOiRatio',    label: 'VOL/OI RATIO',  uwField: 'volume_oi_ratio',     group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'tradesCnt',     label: 'TRADES COUNT',  uwField: 'trade_count',         group: 'Volume & OI',           num: true,  filterIcon: true,  defaultOn: true },
    { key: 'askVol',        label: 'ASK VOL',       uwField: 'ask_vol',             group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'bidVol',        label: 'BID VOL',       uwField: 'bid_vol',             group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'midVol',        label: 'MID VOL',       uwField: 'mid_vol',             group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'multiVol',      label: 'MULTI VOL',     uwField: 'multi_vol',           group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'stockMultiVol', label: 'STK MULTI VOL', uwField: 'stock_multi_vol',     group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'noSideVol',     label: 'NO-SIDE VOL',   uwField: 'no_side_vol',         group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'askPrem',       label: 'ASK PREM',      uwField: 'total_ask_side_prem', group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'bidPrem',       label: 'BID PREM',      uwField: 'total_bid_side_prem', group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },

    // 5. Venue, Flags & UW Rules
    { key: 'exchange',      label: 'EXCHANGE',      uwField: 'exchange',            group: 'Venue, Flags & Rules',  num: false, filterIcon: true,  defaultOn: true },
    { key: 'condition',     label: 'CONDITION',     uwField: 'condition',           group: 'Venue, Flags & Rules',  num: false, filterIcon: true,  defaultOn: true },
    { key: 'tradeCode',     label: 'TRADE CODE',    uwField: 'trade_code',          group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'reportFlags',   label: 'REPORT FLAGS',  uwField: 'report_flags',        group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'tags',          label: 'UW TAGS',       uwField: 'tags',                group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'opening',       label: 'OPENING',       uwField: 'all_opening_trades',  group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasSweep',      label: 'SWEEP FLAG',    uwField: 'has_sweep',           group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasFloor',      label: 'FLOOR FLAG',    uwField: 'has_floor',           group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasMultileg',   label: 'MULTILEG FLAG', uwField: 'has_multileg',        group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'canceled',      label: 'CANCELED',      uwField: 'canceled',            group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'alertRule',     label: 'ALERT RULE',    uwField: 'rule_name',           group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'source',        label: 'CHANNEL',       uwField: 'channel',             group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'tradeId',       label: 'TRADE ID',      uwField: 'id',                  group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'rule',          label: 'MIN RULE',      uwField: 'override',            group: 'Venue, Flags & Rules',  num: true,  filterIcon: false, defaultOn: false }
  ];

  const VALID_COL_KEYS = new Set(ALL_COLUMNS.map(c => c.key));
  const DEFAULT_COL_KEYS = ALL_COLUMNS.filter(c => c.defaultOn).map(c => c.key);

  let serverConfig = {
    defaultVolume: 100,
    volumeBasis: 'size',
    scope: 'watchlist', // 'watchlist' | 'symbol'
    focusedSymbol: '',
    wsChannelMode: 'both',
    mode: 'sim',
    restPollIntervalMs: 5000,
    activeWatchlistId: 'wl_main',
    watchlists: [
      { id: 'wl_main', name: 'Main Watchlist', symbols: [] }
    ],
    portfolio: []
  };

  let uwStatus = {
    mode: 'sim',
    status: 'simulated',
    hasApiKey: false,
    apiKeyMasked: null,
    joinedChannels: [],
    confirmedChannels: [],
    msgsTotal: 0,
    msgsPerSec: 0,
    lastError: null,
    rateLimitRemaining: null
  };

  let prefs = loadPrefs();
  let rawPrints = [];
  let pausedQueue = [];
  let livePrices = {};
  let autoScroll = true;
  let sortCol = 'time';
  let sortDir = 'desc';
  let lastUndo = null;
  let wlInlineMode = null; // 'rename' | 'saveas' | 'new' | null
  let colSearchQuery = '';
  let toastTimer = null;
  let configSaveTimer = null;
  let symbolFocusTimer = null;
  let audioCtx = null;

  function loadPrefs() {
    const defaults = {
      symbolSearch: '',
      type: 'ALL',
      sweepsOnly: false,
      showDimmed: false,
      soundEnabled: false,
      maxRows: 100,
      dockOpen: true,
      visibleCols: [...DEFAULT_COL_KEYS]
    };
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
      const merged = { ...defaults, ...parsed };
      if (Array.isArray(merged.visibleCols)) {
        const cleaned = merged.visibleCols.filter(k => VALID_COL_KEYS.has(k));
        merged.visibleCols = cleaned.length >= 3 ? cleaned : [...DEFAULT_COL_KEYS];
      } else {
        merged.visibleCols = [...DEFAULT_COL_KEYS];
      }
      return merged;
    } catch {
      return defaults;
    }
  }

  function savePrefs() {
    try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  }

  function sanitizeSymbol(str) {
    return String(str || '').trim().replace(/^\$/, '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '').slice(0, 8);
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getWatchlists() {
    if (Array.isArray(serverConfig.watchlists) && serverConfig.watchlists.length > 0) {
      return serverConfig.watchlists;
    }
    return [{
      id: serverConfig.activeWatchlistId || 'wl_main',
      name: 'Main Watchlist',
      symbols: serverConfig.portfolio || []
    }];
  }

  function getActiveWatchlist() {
    const lists = getWatchlists();
    return lists.find(w => w.id === serverConfig.activeWatchlistId) || lists[0];
  }

  function isSymbolScope() {
    return serverConfig.scope === 'symbol';
  }

  function getEntry(sym) {
    return (serverConfig.portfolio || []).find(p => p.symbol === sym) || null;
  }

  function getEffectiveRule(sym) {
    const entry = getEntry(sym);
    if (entry && entry.volumeOverride !== null && entry.volumeOverride !== undefined && entry.volumeOverride !== '') {
      return { threshold: Number(entry.volumeOverride), isOverride: true, inPortfolio: true, enabled: entry.enabled !== false };
    }
    return {
      threshold: Number(serverConfig.defaultVolume || 0),
      isOverride: false,
      inPortfolio: Boolean(entry),
      enabled: entry ? entry.enabled !== false : true
    };
  }

  function evaluatePrint(p) {
    const rule = getEffectiveRule(p.symbol);

    if (isSymbolScope()) {
      const target = sanitizeSymbol(serverConfig.focusedSymbol);
      if (!target || p.symbol !== target) {
        return { visible: false, passesVolume: false, rule };
      }
    } else {
      if (!rule.inPortfolio || !rule.enabled) {
        return { visible: false, passesVolume: false, rule };
      }
      if (prefs.symbolSearch && !p.symbol.includes(prefs.symbolSearch.toUpperCase())) {
        return { visible: false, passesVolume: false, rule };
      }
    }

    if (prefs.type !== 'ALL' && p.type !== prefs.type) {
      return { visible: false, passesVolume: false, rule };
    }
    if (prefs.sweepsOnly && p.exec !== 'SWEEP') {
      return { visible: false, passesVolume: false, rule };
    }

    const metric = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
    const passesVolume = metric >= rule.threshold;
    if (!passesVolume && !prefs.showDimmed) {
      return { visible: false, passesVolume: false, rule };
    }
    return { visible: true, passesVolume, rule };
  }

  function fmtPremium(val) {
    if (val === null || val === undefined) return '—';
    const n = Number(val) || 0;
    if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
    return `$${Math.round(n).toLocaleString()}`;
  }

  function sideClass(side) {
    const s = String(side || '').toUpperCase();
    if (s.includes('ASK')) return 'side-ask';
    if (s.includes('BID')) return 'side-bid';
    return 'side-mid';
  }

  function playChime(side) {
    if (!prefs.soundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = String(side).includes('ASK') ? 680 : String(side).includes('BID') ? 440 : 540;
      gain.gain.setValueAtTime(0.025, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.07);
    } catch { /* ignore */ }
  }

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const els = {
    tabTape: $('tab-tape'),
    tabWatchlist: $('tab-watchlist'),
    tabWatchlistCount: $('tab-watchlist-count'),
    btnBackfill: $('btn-backfill'),
    btnTestPrint: $('btn-test-print'),
    btnSound: $('btn-sound'),
    btnStatus: $('btn-status'),
    statusText: $('status-text'),
    statusRate: $('status-rate'),

    errorStrip: $('error-strip'),
    errorStripText: $('error-strip-text'),
    btnErrRest: $('btn-err-rest'),
    btnErrSettings: $('btn-err-settings'),

    btnColumns: $('btn-columns'),
    scopeSymbol: $('scope-symbol'),
    scopeWatchlist: $('scope-watchlist'),

    watchlistScopeControls: $('watchlist-scope-controls'),
    toolbarWatchlistSelect: $('toolbar-watchlist-select'),
    tapeSearch: $('tape-search'),

    symbolScopeControls: $('symbol-scope-controls'),
    symbolFocusInput: $('symbol-focus-input'),
    symbolDatalist: $('symbol-datalist'),
    symbolDropdown: $('symbol-dropdown'),

    filtersCount: $('filters-count'),
    btnResetFilters: $('btn-reset-filters'),

    chipSymbol: $('chip-symbol'),
    chipSymbolLabel: $('chip-symbol-label'),
    chipSymbolVal: $('chip-symbol-val'),
    chipSymbolClear: $('chip-symbol-clear'),
    chipQty: $('chip-qty'),
    chipQtyLabel: $('chip-qty-label'),
    chipQtyVal: $('chip-qty-val'),
    chipQtyClear: $('chip-qty-clear'),

    btnSweeps: $('btn-sweeps'),
    btnDimmed: $('btn-dimmed'),
    btnAutoscroll: $('btn-autoscroll'),
    autoscrollTrack: $('autoscroll-track'),
    queuedCount: $('queued-count'),
    rowsSelect: $('rows-select'),
    btnClearTape: $('btn-clear-tape'),
    btnExportCsv: $('btn-export-csv'),

    dock: $('watchlist-dock'),
    dockWatchlistSelect: $('dock-watchlist-select'),
    btnWlRename: $('btn-wl-rename'),
    btnWlSaveAs: $('btn-wl-saveas'),
    btnWlNew: $('btn-wl-new'),
    btnWlDelete: $('btn-wl-delete'),
    wlInlineForm: $('wl-inline-form'),
    wlInlineLabel: $('wl-inline-label'),
    wlInlineInput: $('wl-inline-input'),
    btnWlCancel: $('btn-wl-cancel'),

    defaultVolInput: $('default-vol-input'),
    volumeBasisSelect: $('volume-basis-select'),
    btnBulkEdit: $('btn-bulk-edit'),
    addSymForm: $('add-sym-form'),
    addSymInput: $('add-sym-input'),
    dockList: $('dock-list'),
    dockStatus: $('dock-status'),
    btnResetOverrides: $('btn-reset-overrides'),
    btnCopyPortfolio: $('btn-copy-portfolio'),
    btnHideDock: $('btn-hide-dock'),

    tapeScroll: $('tape-scroll'),
    tapeThead: $('tape-thead'),
    tapeTbody: $('tape-tbody'),
    tapeEmpty: $('tape-empty'),

    footShown: $('foot-shown'),
    footFiltered: $('foot-filtered'),
    footAskCnt: $('foot-ask-cnt'),
    footBidCnt: $('foot-bid-cnt'),
    footMidCnt: $('foot-mid-cnt'),
    footPrem: $('foot-prem'),
    footOvr: $('foot-ovr'),

    popColumns: $('popover-columns'),
    columnsActiveCount: $('columns-active-count'),
    columnsSearch: $('columns-search'),
    btnColsDefault: $('btn-cols-default'),
    btnColsAll: $('btn-cols-all'),
    columnsChecklist: $('columns-checklist'),

    popQty: $('popover-qty'),
    popDefaultVol: $('pop-default-vol'),
    popVolBasis: $('pop-vol-basis'),
    popOpenOverrides: $('pop-open-overrides'),

    modalUw: $('modal-uw'),
    uwForm: $('uw-form'),
    uwApiKey: $('uw-api-key'),
    uwKeyHint: $('uw-key-hint'),
    uwPersistEnv: $('uw-persist-env'),
    uwMode: $('uw-mode'),
    uwChannels: $('uw-channels'),
    uwRestRow: $('uw-rest-row'),
    uwRestSec: $('uw-rest-sec'),
    uwTelemetry: $('uw-telemetry'),
    uwChanList: $('uw-chan-list'),
    btnUwReconnect: $('btn-uw-reconnect'),

    modalBulk: $('modal-bulk'),
    bulkWlName: $('bulk-wl-name'),
    bulkSaveNew: $('bulk-save-new'),
    bulkTextarea: $('bulk-textarea'),
    bulkCount: $('bulk-count'),
    btnSaveBulk: $('btn-save-bulk'),

    modalTest: $('modal-test'),
    testForm: $('test-form'),
    testSym: $('test-sym'),
    testType: $('test-type'),
    testQty: $('test-qty'),
    testExec: $('test-exec'),
    testPreview: $('test-preview'),

    modalDetail: $('modal-detail'),
    detailTitle: $('detail-title'),
    detailSub: $('detail-sub'),
    detailBody: $('detail-body'),
    detailFilterSym: $('detail-filter-sym'),

    toast: $('toast'),
    toastMsg: $('toast-msg'),
    toastUndo: $('toast-undo'),
    toastClose: $('toast-close')
  };

  function showToast(msg, withUndo = false) {
    els.toastMsg.textContent = msg;
    els.toastUndo.classList.toggle('hidden', !withUndo);
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 5000);
  }

  function closePopovers() {
    els.popColumns.classList.add('hidden');
    els.popQty.classList.add('hidden');
  }

  function openModal(el) { closePopovers(); el.classList.remove('hidden'); }
  function closeModal(el) { el.classList.add('hidden'); }

  function setDockOpen(open) {
    prefs.dockOpen = open;
    savePrefs();
    els.dock.classList.toggle('hidden', !open);
    els.tabWatchlist.classList.toggle('active', open);
    els.tabTape.classList.toggle('active', !open);
  }

  // Server Config Persistence
  async function persistServerConfig(partial, immediate = true) {
    serverConfig = { ...serverConfig, ...partial };
    const push = async () => {
      try {
        const res = await fetch('/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(partial)
        });
        if (res.ok) {
          const data = await res.json();
          serverConfig = data.config;
          uwStatus = data.status;
          renderStatus();
        }
      } catch (err) {
        showToast(`Sync failed: ${err.message}`);
      }
    };
    clearTimeout(configSaveTimer);
    if (immediate) await push();
    else configSaveTimer = setTimeout(push, 220);
  }

  function updateActiveWatchlistSymbols(nextSymbols, immediate = true) {
    const active = getActiveWatchlist();
    const nextLists = getWatchlists().map(w =>
      w.id === active.id ? { ...w, symbols: nextSymbols } : w
    );
    serverConfig.watchlists = nextLists;
    serverConfig.portfolio = nextSymbols;
    return persistServerConfig({
      watchlists: nextLists,
      activeWatchlistId: active.id,
      portfolio: nextSymbols
    }, immediate);
  }

  // Render UW Connection Status
  function renderStatus() {
    const mode = uwStatus.mode || serverConfig.mode;
    const st = uwStatus.status;
    let cls = 'sim';
    let label = 'Demo · Sim';

    if (mode === 'ws') {
      if (st === 'connected') { cls = 'live'; label = 'UW WS · Live'; }
      else if (st === 'connecting' || st === 'reconnecting') { cls = 'warn'; label = 'UW WS · Connecting'; }
      else if (st === 'error') { cls = 'err'; label = 'UW WS · Error'; }
      else { cls = 'warn'; label = 'UW WS · Offline'; }
    } else if (mode === 'rest') {
      if (st === 'connected') { cls = 'live'; label = 'UW REST · Live'; }
      else if (st === 'connecting') { cls = 'warn'; label = 'UW REST · Connecting'; }
      else if (st === 'error') { cls = 'err'; label = 'UW REST · Error'; }
    }

    els.btnStatus.className = `status-btn ${cls}`;
    els.statusText.textContent = label;
    els.statusRate.textContent = (mode !== 'sim' && st === 'connected') ? `${uwStatus.msgsPerSec || 0}/s` : '';

    if (uwStatus.lastError && mode !== 'sim') {
      els.errorStripText.textContent = uwStatus.lastError;
      els.errorStrip.classList.remove('hidden');
      els.btnErrRest.classList.toggle('hidden', !(uwStatus.lastError.includes('403') && mode === 'ws'));
    } else {
      els.errorStrip.classList.add('hidden');
    }

    const joined = uwStatus.joinedChannels || [];
    const confirmed = new Set(uwStatus.confirmedChannels || []);
    const rl = uwStatus.rateLimitRemaining !== null && uwStatus.rateLimitRemaining !== undefined
      ? ` · Rate rem: ${uwStatus.rateLimitRemaining}`
      : '';
    els.uwTelemetry.textContent = `Status: ${st} · Mode: ${mode.toUpperCase()} · ${uwStatus.msgsPerSec || 0} msg/s · ${uwStatus.msgsTotal || 0} total${rl}`;
    els.uwChanList.innerHTML = joined.length > 0
      ? joined.map(c => `<span class="chan-pill mono ${confirmed.has(c) ? 'ok' : ''}">${escHtml(c)}</span>`).join('')
      : 'No active WebSocket channels';

    els.uwKeyHint.textContent = uwStatus.hasApiKey
      ? `Saved token: ${uwStatus.apiKeyMasked} (leave blank to keep)`
      : 'No API token configured yet.';
  }

  // Render Toolbar Controls & Filter Chips
  function renderToolbar() {
    const watchlists = getWatchlists();
    const activeWl = getActiveWatchlist();
    const portfolio = serverConfig.portfolio || [];
    const activePort = portfolio.filter(p => p.enabled !== false);
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined).length;
    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);

    els.defaultVolInput.value = serverConfig.defaultVolume;
    els.volumeBasisSelect.value = serverConfig.volumeBasis;
    els.popDefaultVol.value = serverConfig.defaultVolume;
    els.popVolBasis.value = serverConfig.volumeBasis;
    els.rowsSelect.value = String(prefs.maxRows);
    els.tapeSearch.value = prefs.symbolSearch;
    els.btnSound.textContent = prefs.soundEnabled ? '🔊' : '🔇';
    els.btnSweeps.classList.toggle('active', prefs.sweepsOnly);
    els.btnDimmed.classList.toggle('active', prefs.showDimmed);
    els.btnColumns.textContent = `COLUMNS (${prefs.visibleCols.length})`;

    // Scope buttons: SYMBOL | WATCHLIST (no MARKET)
    els.scopeSymbol.classList.toggle('active', symMode);
    els.scopeWatchlist.classList.toggle('active', !symMode);
    els.symbolScopeControls.classList.toggle('hidden', !symMode);
    els.watchlistScopeControls.classList.toggle('hidden', symMode);

    // Watchlist dropdowns (top toolbar + left dock)
    const wlOptionsHtml = watchlists.map(w => {
      const cnt = (w.symbols || []).length;
      const sel = w.id === activeWl.id ? 'selected' : '';
      return `<option value="${escHtml(w.id)}" ${sel}>${escHtml(w.name)} (${cnt})</option>`;
    }).join('');
    els.toolbarWatchlistSelect.innerHTML = wlOptionsHtml;
    els.dockWatchlistSelect.innerHTML = wlOptionsHtml;
    els.btnWlDelete.classList.toggle('hidden', watchlists.length <= 1);

    // Symbol mode controls (input + datalist + watchlist symbol dropdown)
    if (document.activeElement !== els.symbolFocusInput) {
      els.symbolFocusInput.value = focused;
    }
    els.symbolDatalist.innerHTML = portfolio.map(p => `<option value="${escHtml(p.symbol)}"></option>`).join('');

    const inList = portfolio.some(p => p.symbol === focused);
    const symOpts = [];
    if (!focused) {
      symOpts.push('<option value="">Select from watchlist...</option>');
    } else if (!inList) {
      symOpts.push(`<option value="${escHtml(focused)}" selected>${escHtml(focused)} (custom)</option>`);
    }
    for (const p of portfolio) {
      const ovr = p.volumeOverride !== null && p.volumeOverride !== undefined ? ` [≥${p.volumeOverride}]` : '';
      symOpts.push(`<option value="${escHtml(p.symbol)}" ${focused === p.symbol ? 'selected' : ''}>${escHtml(p.symbol)}${ovr}</option>`);
    }
    els.symbolDropdown.innerHTML = symOpts.join('');

    document.querySelectorAll('.type-btn').forEach(btn => {
      btn.classList.toggle('active-blue', btn.dataset.type === prefs.type);
    });

    // Filter chips
    let filterCount = 1; // Always scoped to either SYMBOL or WATCHLIST
    if (symMode) {
      els.chipSymbolLabel.textContent = 'SYMBOL';
      els.chipSymbolVal.textContent = focused ? `= ${focused}` : 'Type or pick...';
      els.chipSymbolClear.classList.remove('hidden');
      els.chipSymbolClear.title = 'Return to Watchlist view';
    } else if (prefs.symbolSearch) {
      els.chipSymbolLabel.textContent = 'WATCHLIST';
      els.chipSymbolVal.textContent = `${activeWl.name} (~${prefs.symbolSearch})`;
      els.chipSymbolClear.classList.remove('hidden');
      els.chipSymbolClear.title = 'Clear watchlist filter';
    } else {
      els.chipSymbolLabel.textContent = 'WATCHLIST';
      els.chipSymbolVal.textContent = `${activeWl.name} (${activePort.length})`;
      els.chipSymbolClear.classList.add('hidden');
    }

    const basisShort = serverConfig.volumeBasis === 'volume' ? 'VOL' : 'QTY';
    els.chipQtyLabel.textContent = basisShort;
    const ovrSuffix = ovrCount > 0 ? ` · ${ovrCount} ovr` : '';
    els.chipQtyVal.textContent = `≥ ${Number(serverConfig.defaultVolume || 0).toLocaleString()}${ovrSuffix}`;
    if (serverConfig.defaultVolume > 0 || ovrCount > 0) filterCount++;
    if (prefs.type !== 'ALL') filterCount++;
    if (prefs.sweepsOnly) filterCount++;

    els.filtersCount.textContent = filterCount;
    els.tabWatchlistCount.textContent = `${activeWl.name} (${portfolio.length})`;
    els.footOvr.textContent = `${ovrCount} override${ovrCount === 1 ? '' : 's'}`;
  }

  // Render Table Header
  function renderTableHeader() {
    const visibleSet = new Set(prefs.visibleCols);
    const cols = ALL_COLUMNS.filter(c => visibleSet.has(c.key));
    const hasQtyRule = serverConfig.defaultVolume > 0 || (serverConfig.portfolio || []).some(p => p.volumeOverride !== null);

    const funnelSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>`;

    els.tapeThead.innerHTML = `<tr>${cols.map(col => {
      const isSort = sortCol === col.key;
      const sortArrow = isSort ? (sortDir === 'desc' ? ' ▾' : ' ▴') : '';
      const isActiveFunnel = col.key === 'qty' && hasQtyRule;
      const funnel = col.filterIcon
        ? `<span class="funnel-icon ${isActiveFunnel ? 'active-box' : ''}" data-funnel="${col.key}">${funnelSvg}</span>`
        : '';

      if (col.num) {
        return `<th class="num" data-sort="${col.key}" title="UW field: ${escHtml(col.uwField)}"><span class="th-inner right">${funnel}<span>${escHtml(col.label)}${sortArrow}</span></span></th>`;
      }
      return `<th data-sort="${col.key}" title="UW field: ${escHtml(col.uwField)}"><span class="th-inner"><span>${escHtml(col.label)}${sortArrow}</span>${funnel}</span></th>`;
    }).join('')}</tr>`;
  }

  // Render Grouped UW Columns Checklist Popover
  function renderColumnsChecklist() {
    const vis = new Set(prefs.visibleCols);
    const q = colSearchQuery.trim().toLowerCase();
    els.columnsActiveCount.textContent = `${vis.size} / ${ALL_COLUMNS.length} fields visible`;

    const groups = new Map();
    for (const col of ALL_COLUMNS) {
      if (q && !col.label.toLowerCase().includes(q) && !col.uwField.toLowerCase().includes(q) && !col.key.toLowerCase().includes(q)) {
        continue;
      }
      if (!groups.has(col.group)) groups.set(col.group, []);
      groups.get(col.group).push(col);
    }

    if (groups.size === 0) {
      els.columnsChecklist.innerHTML = `<div style="padding:14px 6px; text-align:center; color:var(--text-muted);">No UW fields match "${escHtml(colSearchQuery)}"</div>`;
      return;
    }

    let html = '';
    for (const [groupName, cols] of groups.entries()) {
      html += `<div class="col-group-title">${escHtml(groupName)}</div><div class="col-group-grid">`;
      for (const col of cols) {
        html += `
          <label class="col-check-item" title="UW field: ${escHtml(col.uwField)}">
            <span class="col-check-left">
              <input type="checkbox" data-col-key="${col.key}" ${vis.has(col.key) ? 'checked' : ''} />
              <span>${escHtml(col.label)}</span>
            </span>
            <span class="col-uw-field">${escHtml(col.uwField)}</span>
          </label>
        `;
      }
      html += '</div>';
    }
    els.columnsChecklist.innerHTML = html;
  }

  // Render Left Watchlist & Overrides Dock
  function renderDock() {
    const portfolio = serverConfig.portfolio || [];
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined).length;
    els.btnResetOverrides.classList.toggle('hidden', ovrCount === 0);

    const enabledCount = portfolio.filter(p => p.enabled !== false).length;
    els.dockStatus.textContent = `${enabledCount}/${portfolio.length} active`;

    if (portfolio.length === 0) {
      els.dockList.innerHTML = `<div style="padding:20px 10px; text-align:center; color:var(--text-muted);">No symbols in <strong>${escHtml(getActiveWatchlist().name)}</strong> yet.<br/>Add tickers above or use Bulk Edit.</div>`;
      return;
    }

    const counts = {};
    for (const p of rawPrints) {
      const rule = getEffectiveRule(p.symbol);
      const metric = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
      if (metric >= rule.threshold) counts[p.symbol] = (counts[p.symbol] || 0) + 1;
    }

    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);

    els.dockList.innerHTML = portfolio.map(item => {
      const hasOvr = item.volumeOverride !== null && item.volumeOverride !== undefined && item.volumeOverride !== '';
      const isSelected = symMode && focused === item.symbol;
      const spot = livePrices[item.symbol];
      const c = counts[item.symbol] || 0;

      return `
        <div class="dock-row ${isSelected ? 'selected' : ''} ${item.enabled === false ? 'muted' : ''}" data-dock-row="${item.symbol}">
          <input type="checkbox" data-toggle-sym="${item.symbol}" ${item.enabled !== false ? 'checked' : ''} title="${item.enabled !== false ? 'Mute' : 'Unmute'} ${item.symbol} in Watchlist view" style="accent-color:var(--green); cursor:pointer; margin:0;" />
          <button type="button" class="dock-sym-btn" data-select-sym="${item.symbol}" title="Click to display ${item.symbol} in SYMBOL view">
            <span>${item.symbol}</span>
            <span class="dock-tick-badge" data-dock-cnt="${item.symbol}">${c > 0 ? c : ''}</span>
          </button>
          <span class="dock-spot mono" data-dock-spot="${item.symbol}">${spot !== undefined ? Number(spot).toFixed(2) : '—'}</span>
          <input
            type="number"
            min="0"
            step="10"
            data-ovr-input="${item.symbol}"
            value="${hasOvr ? item.volumeOverride : ''}"
            placeholder="${serverConfig.defaultVolume}"
            title="${hasOvr ? `${item.symbol} override: ≥ ${item.volumeOverride}` : `Inheriting default (${serverConfig.defaultVolume}). Type a number to override.`}"
            class="num-input dock-ovr-input ${hasOvr ? 'overridden' : ''}"
          />
          <div class="dock-actions">
            ${hasOvr ? `<button type="button" class="row-icon-btn" data-clear-ovr="${item.symbol}" title="Revert to default (${serverConfig.defaultVolume})">↺</button>` : ''}
            <button type="button" class="row-icon-btn del" data-del-sym="${item.symbol}" title="Remove ${item.symbol}">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function updateDockLiveNumbers() {
    const counts = {};
    for (const p of rawPrints) {
      const rule = getEffectiveRule(p.symbol);
      const metric = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
      if (metric >= rule.threshold) counts[p.symbol] = (counts[p.symbol] || 0) + 1;
    }
    for (const item of serverConfig.portfolio || []) {
      const cntEl = els.dockList.querySelector(`[data-dock-cnt="${item.symbol}"]`);
      if (cntEl) cntEl.textContent = counts[item.symbol] > 0 ? counts[item.symbol] : '';
      const spotEl = els.dockList.querySelector(`[data-dock-spot="${item.symbol}"]`);
      if (spotEl && livePrices[item.symbol] !== undefined) {
        spotEl.textContent = Number(livePrices[item.symbol]).toFixed(2);
      }
    }
  }

  function fmtOptNum(v, decimals = 2) {
    return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Number(v).toFixed(decimals) : '—';
  }

  function fmtOptInt(v) {
    return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Math.round(Number(v)).toLocaleString() : '—';
  }

  // Build Single Table Cell for Any UW Option Trade Field
  function buildCell(colKey, p, ev) {
    switch (colKey) {
      case 'time':
        return `<td class="col-side mono">${escHtml(p.timeStr)}</td>`;
      case 'date':
        return `<td class="mono">${escHtml(p.dateStr || '—')}</td>`;
      case 'symbol':
        return `<td class="col-side mono" style="font-weight:700;">${escHtml(p.symbol)}</td>`;
      case 'option':
        return `<td class="col-side">${escHtml(p.optionLabel || `${p.symbol} ${p.expiry} ${Number(p.strike).toFixed(2)} ${p.type[0]}`)}</td>`;
      case 'optionChain':
        return `<td class="mono" style="color:var(--text-muted);">${escHtml(p.optionChain || '—')}</td>`;
      case 'optionType': {
        const isCall = p.type === 'CALL';
        return `<td class="mono" style="color:${isCall ? 'var(--green-tape)' : 'var(--red-tape)'}; font-weight:700;">${escHtml(p.type)}</td>`;
      }
      case 'strike':
        return `<td class="num num-font">${fmtOptNum(p.strike, 2)}</td>`;
      case 'expiry':
        return `<td class="mono">${escHtml(p.expiryIso || p.expiry || '—')}</td>`;
      case 'dte':
        return `<td class="num num-font">${p.dte !== null && p.dte !== undefined ? `${p.dte}d` : '—'}</td>`;
      case 'qty': {
        const dot = ev.rule.isOverride
          ? `<span class="qty-ovr-dot" title="${p.symbol} custom override: ≥ ${ev.rule.threshold}"></span>`
          : '';
        return `<td class="num num-font" title="Rule: ≥ ${ev.rule.threshold} (${ev.rule.isOverride ? `${p.symbol} override` : 'default'})">${dot}${Number(p.size).toLocaleString()}</td>`;
      }
      case 'price':
        return `<td class="num num-font">${fmtOptNum(p.price, 2)}</td>`;
      case 'premium':
        return `<td class="num num-font">${fmtPremium(p.premium)}</td>`;
      case 'side': {
        const sc = sideClass(p.side);
        const col = sc === 'side-ask' ? 'var(--green-tape)' : sc === 'side-bid' ? 'var(--red-tape)' : 'var(--text-bright)';
        return `<td class="mono" style="color:${col}; font-weight:600;">${escHtml(p.side || 'MID')}</td>`;
      }
      case 'exec':
        return `<td class="mono" style="color:${p.exec === 'SWEEP' ? 'var(--amber-bright)' : 'var(--text)'};">${escHtml(p.exec || '—')}</td>`;
      case 'theo':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.theo, 2)}</td>`;
      case 'market': {
        const mkt = (p.bid !== null && p.bid !== undefined && p.ask !== null && p.ask !== undefined)
          ? `${Number(p.bid).toFixed(2)} x ${Number(p.ask).toFixed(2)}`
          : '—';
        return `<td class="num-font">${mkt}</td>`;
      }
      case 'bid':
        return `<td class="num num-font">${fmtOptNum(p.bid, 2)}</td>`;
      case 'ask':
        return `<td class="num num-font">${fmtOptNum(p.ask, 2)}</td>`;
      case 'mid': {
        const midVal = p.mid ?? ((p.bid !== null && p.ask !== null) ? (Number(p.bid) + Number(p.ask)) / 2 : null);
        return `<td class="num num-font">${fmtOptNum(midVal, 2)}</td>`;
      }
      case 'spread': {
        const spVal = p.spread ?? ((p.bid !== null && p.ask !== null) ? Math.max(0, Number(p.ask) - Number(p.bid)) : null);
        return `<td class="num num-font">${fmtOptNum(spVal, 2)}</td>`;
      }
      case 'ewmaBid':
        return `<td class="num num-font">${fmtOptNum(p.ewmaBid, 2)}</td>`;
      case 'ewmaAsk':
        return `<td class="num num-font">${fmtOptNum(p.ewmaAsk, 2)}</td>`;
      case 'underlying':
        return `<td class="num num-font">${fmtOptNum(p.spot, 2)}</td>`;
      case 'otmPct': {
        if (p.otmPct === null || p.otmPct === undefined) return '<td class="num num-font">—</td>';
        const v = Number(p.otmPct);
        const sign = v > 0 ? '+' : '';
        return `<td class="num num-font" style="color:${v <= 0 ? 'var(--amber-bright)' : 'var(--text)'};">${sign}${v.toFixed(2)}%</td>`;
      }
      case 'tradeIv':
        return `<td class="num num-font">${p.ivPct !== null && p.ivPct !== undefined ? `${Number(p.ivPct).toFixed(2)}%` : '—'}</td>`;
      case 'delta':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.delta, 3)}</td>`;
      case 'gamma':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.gamma, 4)}</td>`;
      case 'theta':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.theta, 4)}</td>`;
      case 'vega':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.vega, 4)}</td>`;
      case 'rho':
        return `<td class="num num-font">${fmtOptNum(p.greeks?.rho, 4)}</td>`;
      case 'netDelta': {
        const nd = p.netDelta ?? (p.greeks?.delta !== null && p.greeks?.delta !== undefined ? Math.round(p.size * 100 * p.greeks.delta) : null);
        if (nd === null) return '<td class="num num-font">—</td>';
        return `<td class="num num-font" style="color:${nd >= 0 ? 'var(--green-tape)' : 'var(--red-tape)'};">${nd > 0 ? '+' : ''}${nd.toLocaleString()}</td>`;
      }
      case 'dailyVol':
        return `<td class="num num-font">${fmtOptInt(p.dailyVol)}</td>`;
      case 'oi':
        return `<td class="num num-font">${fmtOptInt(p.oi)}</td>`;
      case 'volOi':
        return `<td class="num num-font">${Number(p.dailyVol || 0).toLocaleString()}/${Number(p.oi || 0).toLocaleString()}</td>`;
      case 'volOiRatio':
        return `<td class="num num-font">${p.volOiRatio !== null && p.volOiRatio !== undefined ? `${Number(p.volOiRatio).toFixed(2)}x` : '—'}</td>`;
      case 'tradesCnt':
        return `<td class="num num-font">${p.tradeCount ?? 1}</td>`;
      case 'askVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.ask)}</td>`;
      case 'bidVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.bid)}</td>`;
      case 'midVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.mid)}</td>`;
      case 'multiVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.multi)}</td>`;
      case 'stockMultiVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.stockMulti)}</td>`;
      case 'noSideVol':
        return `<td class="num num-font">${fmtOptInt(p.sideVols?.noSide)}</td>`;
      case 'askPrem':
        return `<td class="num num-font">${fmtPremium(p.askPrem)}</td>`;
      case 'bidPrem':
        return `<td class="num num-font">${fmtPremium(p.bidPrem)}</td>`;
      case 'exchange':
        return `<td>${escHtml(p.exchange || 'OPRA')}</td>`;
      case 'condition':
        return `<td>${escHtml(p.condition || p.exec || 'AutoExecution')}</td>`;
      case 'tradeCode':
        return `<td class="mono" style="color:var(--text-muted);">${escHtml(p.tradeCode || '—')}</td>`;
      case 'reportFlags':
        return `<td class="mono" style="color:var(--text-muted);">${Array.isArray(p.reportFlags) && p.reportFlags.length > 0 ? escHtml(p.reportFlags.join(', ')) : '—'}</td>`;
      case 'tags':
        return `<td class="mono">${Array.isArray(p.tags) && p.tags.length > 0 ? escHtml(p.tags.join(', ')) : '—'}</td>`;
      case 'opening':
        return `<td class="mono" style="color:${p.isOpening ? 'var(--amber-bright)' : 'var(--text-dim)'};">${p.isOpening ? 'OPEN' : '—'}</td>`;
      case 'hasSweep':
        return `<td class="mono" style="color:${p.hasSweep || p.exec === 'SWEEP' ? 'var(--amber-bright)' : 'var(--text-dim)'};">${p.hasSweep || p.exec === 'SWEEP' ? 'YES' : '—'}</td>`;
      case 'hasFloor':
        return `<td class="mono" style="color:${p.hasFloor || p.exec === 'FLOOR' ? 'var(--amber-bright)' : 'var(--text-dim)'};">${p.hasFloor || p.exec === 'FLOOR' ? 'YES' : '—'}</td>`;
      case 'hasMultileg':
        return `<td class="mono" style="color:${p.hasMultileg || p.exec === 'MULTI' ? 'var(--blue)' : 'var(--text-dim)'};">${p.hasMultileg || p.exec === 'MULTI' ? 'YES' : '—'}</td>`;
      case 'canceled':
        return `<td class="mono" style="color:${p.canceled ? 'var(--red-tape)' : 'var(--text-dim)'};">${p.canceled ? 'CANCELED' : '—'}</td>`;
      case 'alertRule':
        return `<td class="mono" style="color:var(--amber);">${escHtml(p.alertRule || '—')}</td>`;
      case 'source':
        return `<td class="mono" style="color:var(--text-muted);">${escHtml(p.source || '—')}</td>`;
      case 'tradeId':
        return `<td class="mono" style="color:var(--text-dim);" title="${escHtml(p.id)}">${escHtml(String(p.id || '').slice(0, 12))}</td>`;
      case 'rule':
        return `<td class="num mono" style="color:${ev.rule.isOverride ? 'var(--amber)' : 'var(--text-muted)'};">&ge;${ev.rule.threshold}${ev.rule.isOverride ? '*' : ''}</td>`;
      default:
        return '<td>—</td>';
    }
  }

  function buildRowHTML(p, ev, animate = false) {
    const sCls = sideClass(p.side);
    const flash = animate
      ? (sCls === 'side-ask' ? 'flash-ask' : sCls === 'side-bid' ? 'flash-bid' : 'flash-mid')
      : '';
    const visCols = prefs.visibleCols;
    const tds = visCols.map(k => buildCell(k, p, ev)).join('');
    return `<tr data-print-id="${escHtml(p.id)}" class="${sCls} ${flash} ${ev.passesVolume ? '' : 'dimmed'}">${tds}</tr>`;
  }

  function sortValue(p, key) {
    switch (key) {
      case 'time':
      case 'date': return p.timestamp || 0;
      case 'symbol': return p.symbol || '';
      case 'option': return p.optionLabel || '';
      case 'optionChain': return p.optionChain || '';
      case 'optionType': return p.type || '';
      case 'strike': return p.strike ?? 0;
      case 'expiry': return p.expiryIso || '';
      case 'dte': return p.dte ?? -1;
      case 'qty': return p.size || 0;
      case 'price': return p.price || 0;
      case 'premium': return p.premium || 0;
      case 'side': return p.side || '';
      case 'exec': return p.exec || '';
      case 'theo': return p.greeks?.theo ?? -1;
      case 'bid': return p.bid ?? -1;
      case 'ask': return p.ask ?? -1;
      case 'mid': return p.mid ?? -1;
      case 'spread': return p.spread ?? -1;
      case 'ewmaBid': return p.ewmaBid ?? -1;
      case 'ewmaAsk': return p.ewmaAsk ?? -1;
      case 'underlying': return p.spot ?? -1;
      case 'otmPct': return p.otmPct ?? -999;
      case 'tradeIv': return p.ivPct ?? -1;
      case 'delta': return p.greeks?.delta ?? -999;
      case 'gamma': return p.greeks?.gamma ?? -999;
      case 'theta': return p.greeks?.theta ?? -999;
      case 'vega': return p.greeks?.vega ?? -999;
      case 'rho': return p.greeks?.rho ?? -999;
      case 'netDelta': return p.netDelta ?? 0;
      case 'dailyVol': return p.dailyVol || 0;
      case 'oi': return p.oi || 0;
      case 'volOi':
      case 'volOiRatio': return p.volOiRatio ?? 0;
      case 'tradesCnt': return p.tradeCount || 0;
      case 'askVol': return p.sideVols?.ask ?? -1;
      case 'bidVol': return p.sideVols?.bid ?? -1;
      case 'midVol': return p.sideVols?.mid ?? -1;
      case 'multiVol': return p.sideVols?.multi ?? -1;
      case 'stockMultiVol': return p.sideVols?.stockMulti ?? -1;
      case 'noSideVol': return p.sideVols?.noSide ?? -1;
      case 'askPrem': return p.askPrem || 0;
      case 'bidPrem': return p.bidPrem || 0;
      case 'exchange': return p.exchange || '';
      case 'condition': return p.condition || '';
      case 'tradeCode': return p.tradeCode || '';
      case 'reportFlags': return (p.reportFlags || []).join(',');
      case 'tags': return (p.tags || []).join(',');
      case 'opening': return p.isOpening ? 1 : 0;
      case 'hasSweep': return p.hasSweep ? 1 : 0;
      case 'hasFloor': return p.hasFloor ? 1 : 0;
      case 'hasMultileg': return p.hasMultileg ? 1 : 0;
      case 'canceled': return p.canceled ? 1 : 0;
      case 'alertRule': return p.alertRule || '';
      case 'source': return p.source || '';
      case 'tradeId': return p.id || '';
      case 'rule': return getEffectiveRule(p.symbol).threshold;
      default: return p.timestamp || 0;
    }
  }

  function getFilteredRows() {
    const matched = [];
    let filteredOut = 0;
    let askCnt = 0, bidCnt = 0, midCnt = 0, totalPrem = 0;
    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);

    for (const p of rawPrints) {
      const rule = getEffectiveRule(p.symbol);
      const inScope = symMode
        ? (Boolean(focused) && p.symbol === focused)
        : (rule.inPortfolio && rule.enabled);
      const ev = evaluatePrint(p);
      if (ev.visible) {
        matched.push({ p, ev });
        if (ev.passesVolume) {
          const sc = sideClass(p.side);
          if (sc === 'side-ask') askCnt++;
          else if (sc === 'side-bid') bidCnt++;
          else midCnt++;
          totalPrem += p.premium || 0;
        } else if (inScope) {
          filteredOut++;
        }
      } else if (inScope) {
        filteredOut++;
      }
    }

    if (sortCol !== 'time' || sortDir !== 'desc') {
      matched.sort((a, b) => {
        const va = sortValue(a.p, sortCol);
        const vb = sortValue(b.p, sortCol);
        const cmp = typeof va === 'string' ? va.localeCompare(vb) : (va - vb);
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }

    return { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem };
  }

  function renderTapeFull() {
    const { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem } = getFilteredRows();
    const limit = Number(prefs.maxRows || 100);
    const slice = matched.slice(0, limit);

    els.tapeTbody.innerHTML = slice.map(({ p, ev }) => buildRowHTML(p, ev, false)).join('');
    els.tapeEmpty.classList.toggle('hidden', slice.length > 0);

    els.footShown.textContent = `${slice.length} / ${matched.length} rows`;
    els.footFiltered.textContent = `${filteredOut} filtered`;
    els.footAskCnt.textContent = `${askCnt} Ask`;
    els.footBidCnt.textContent = `${bidCnt} Bid`;
    els.footMidCnt.textContent = `${midCnt} Mid`;
    els.footPrem.textContent = `Prem: ${fmtPremium(totalPrem)}`;
    updateDockLiveNumbers();
  }

  function ingestBatch(batch) {
    if (!Array.isArray(batch) || batch.length === 0) return;

    if (!autoScroll) {
      for (const p of batch) {
        pausedQueue.unshift(p);
        if (pausedQueue.length > 300) pausedQueue.pop();
      }
      els.queuedCount.textContent = `(+${pausedQueue.length})`;
      els.queuedCount.classList.remove('hidden');
      return;
    }

    let prepended = '';
    let lastSide = null;
    const fastPrepend = sortCol === 'time' && sortDir === 'desc';

    for (const p of batch) {
      rawPrints.unshift(p);
      if (rawPrints.length > MAX_BUFFER) rawPrints.pop();
      if (p.spot !== null && p.spot !== undefined) livePrices[p.symbol] = p.spot;

      const ev = evaluatePrint(p);
      if (ev.visible) {
        if (fastPrepend) prepended = buildRowHTML(p, ev, true) + prepended;
        if (ev.passesVolume) lastSide = p.side;
      }
    }

    if (fastPrepend && prepended) {
      els.tapeEmpty.classList.add('hidden');
      els.tapeTbody.insertAdjacentHTML('afterbegin', prepended);
      const limit = Number(prefs.maxRows || 100);
      while (els.tapeTbody.children.length > limit) {
        els.tapeTbody.removeChild(els.tapeTbody.lastElementChild);
      }
      if (lastSide) playChime(lastSide);
      const { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem } = getFilteredRows();
      els.footShown.textContent = `${Math.min(matched.length, limit)} / ${matched.length} rows`;
      els.footFiltered.textContent = `${filteredOut} filtered`;
      els.footAskCnt.textContent = `${askCnt} Ask`;
      els.footBidCnt.textContent = `${bidCnt} Bid`;
      els.footMidCnt.textContent = `${midCnt} Mid`;
      els.footPrem.textContent = `Prem: ${fmtPremium(totalPrem)}`;
      updateDockLiveNumbers();
    } else {
      renderTapeFull();
      if (lastSide) playChime(lastSide);
    }
  }

  // Trade Detail & Quick Symbol Override Modal
  function openDetail(id) {
    const p = rawPrints.find(x => x.id === id);
    if (!p) return;
    const rule = getEffectiveRule(p.symbol);
    const metricVal = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
    const passes = metricVal >= rule.threshold;
    const g = p.greeks || {};
    const fmtG = (v, d = 3) => (v !== null && v !== undefined) ? Number(v).toFixed(d) : '—';

    els.detailTitle.textContent = p.optionLabel || `${p.symbol} ${p.expiry} ${p.strike} ${p.type[0]}`;
    els.detailSub.textContent = `${p.dateStr || ''} ${p.timeStr} · ${p.optionChain || ''} · ${p.exchange} · ${p.condition || p.exec} · ${p.side}`;

    els.detailBody.innerHTML = `
      <div class="info-box" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <div>
          <div style="color:var(--amber); font-weight:700; text-transform:uppercase; font-size:10px;">
            Volume Rule (${serverConfig.volumeBasis === 'volume' ? 'Daily Vol' : 'Print Qty'})
          </div>
          <div class="mono" style="margin-top:2px; color:var(--text-bright);">
            ${metricVal.toLocaleString()} ${passes ? '≥' : '<'} ${rule.threshold.toLocaleString()}
            <span style="color:var(--text-muted);">(${rule.isOverride ? `${p.symbol} override` : 'global default'})</span>
          </div>
        </div>
        <span style="font-weight:700; color:${passes ? 'var(--green-tape)' : 'var(--red-tape)'};">${passes ? 'PASSED' : 'FILTERED'}</span>
      </div>

      <div class="grid-2">
        <div class="stat-cell"><div class="stat-cell-label">Qty / Premium</div><div class="stat-cell-val mono">${p.size.toLocaleString()} · ${fmtPremium(p.premium)}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Price / Theo</div><div class="stat-cell-val mono">$${Number(p.price).toFixed(2)} / ${g.theo !== null && g.theo !== undefined ? `$${Number(g.theo).toFixed(2)}` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">NBBO / EWMA</div><div class="stat-cell-val mono">${p.bid !== null && p.ask !== null ? `${Number(p.bid).toFixed(2)} x ${Number(p.ask).toFixed(2)}` : '—'}${p.ewmaBid !== null && p.ewmaBid !== undefined ? ` (EWMA ${Number(p.ewmaBid).toFixed(2)}×${Number(p.ewmaAsk).toFixed(2)})` : ''}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Underlying / % OTM / IV</div><div class="stat-cell-val mono">${p.spot !== null ? Number(p.spot).toFixed(2) : '—'} · ${p.otmPct !== null && p.otmPct !== undefined ? `${p.otmPct}%` : '—'} · ${p.ivPct !== null ? `${Number(p.ivPct).toFixed(2)}%` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Vol / OI · Trades</div><div class="stat-cell-val mono">${p.dailyVol.toLocaleString()} / ${p.oi.toLocaleString()} (${p.volOiRatio ?? 0}x) · ${p.tradeCount ?? 1}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Greeks (Δ / Γ / Θ / ν / ρ)</div><div class="stat-cell-val mono">${fmtG(g.delta, 2)} / ${fmtG(g.gamma, 3)} / ${fmtG(g.theta, 3)} / ${fmtG(g.vega, 3)} / ${fmtG(g.rho, 3)}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Side Vols (Ask/Bid/Mid/Multi)</div><div class="stat-cell-val mono">${fmtOptInt(p.sideVols?.ask)} / ${fmtOptInt(p.sideVols?.bid)} / ${fmtOptInt(p.sideVols?.mid)} / ${fmtOptInt(p.sideVols?.multi)}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">UW Tags &amp; Trade Code</div><div class="stat-cell-val mono">${escHtml((p.tags || []).join(', ') || '—')} ${p.tradeCode ? `[${escHtml(p.tradeCode)}]` : ''}</div></div>
      </div>

      <div class="info-box" style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span style="color:var(--text);">Quick override <strong class="mono">${escHtml(p.symbol)}</strong> Min Qty in <strong>${escHtml(getActiveWatchlist().name)}</strong>:</span>
        <div style="display:flex; align-items:center; gap:5px;">
          <input id="detail-ovr-input" type="number" min="0" step="10" value="${rule.isOverride ? rule.threshold : ''}" placeholder="${serverConfig.defaultVolume}" class="num-input" />
          <button id="detail-ovr-save" type="button" class="btn-xs btn-xs-blue">Apply</button>
        </div>
      </div>
    `;

    $('detail-ovr-save').onclick = () => {
      const raw = $('detail-ovr-input').value.trim();
      const val = raw === '' ? null : Math.max(0, Math.floor(Number(raw) || 0));
      const list = [...(serverConfig.portfolio || [])];
      const existing = list.find(x => x.symbol === p.symbol);
      if (existing) existing.volumeOverride = val;
      else list.unshift({ symbol: p.symbol, volumeOverride: val, enabled: true });
      updateActiveWatchlistSymbols(list, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
      closeModal(els.modalDetail);
      showToast(val !== null ? `Set ${p.symbol} Min Qty override to ${val}` : `Reverted ${p.symbol} to default (${serverConfig.defaultVolume})`);
    };

    els.detailFilterSym.textContent = `Switch to SYMBOL view: ${p.symbol}`;
    els.detailFilterSym.onclick = () => {
      switchToSymbolScope(p.symbol);
      closeModal(els.modalDetail);
    };

    openModal(els.modalDetail);
  }

  // Export CSV (exports all visible columns dynamically)
  function cellPlainValue(colKey, p, ev) {
    switch (colKey) {
      case 'time': return p.timeStr ?? '';
      case 'date': return p.dateStr ?? '';
      case 'symbol': return p.symbol ?? '';
      case 'option': return p.optionLabel || p.optionChain || '';
      case 'optionChain': return p.optionChain ?? '';
      case 'optionType': return p.type ?? '';
      case 'strike': return p.strike ?? '';
      case 'expiry': return p.expiryIso || p.expiry || '';
      case 'dte': return p.dte ?? '';
      case 'qty': return p.size ?? '';
      case 'price': return p.price ?? '';
      case 'premium': return p.premium ?? '';
      case 'side': return p.side ?? '';
      case 'exec': return p.exec ?? '';
      case 'theo': return p.greeks?.theo ?? '';
      case 'market': return (p.bid !== null && p.ask !== null) ? `${p.bid} x ${p.ask}` : '';
      case 'bid': return p.bid ?? '';
      case 'ask': return p.ask ?? '';
      case 'mid': return p.mid ?? '';
      case 'spread': return p.spread ?? '';
      case 'ewmaBid': return p.ewmaBid ?? '';
      case 'ewmaAsk': return p.ewmaAsk ?? '';
      case 'underlying': return p.spot ?? '';
      case 'otmPct': return p.otmPct ?? '';
      case 'tradeIv': return p.ivPct ?? '';
      case 'delta': return p.greeks?.delta ?? '';
      case 'gamma': return p.greeks?.gamma ?? '';
      case 'theta': return p.greeks?.theta ?? '';
      case 'vega': return p.greeks?.vega ?? '';
      case 'rho': return p.greeks?.rho ?? '';
      case 'netDelta': return p.netDelta ?? '';
      case 'dailyVol': return p.dailyVol ?? '';
      case 'oi': return p.oi ?? '';
      case 'volOi': return `${p.dailyVol ?? 0}/${p.oi ?? 0}`;
      case 'volOiRatio': return p.volOiRatio ?? '';
      case 'tradesCnt': return p.tradeCount ?? 1;
      case 'askVol': return p.sideVols?.ask ?? '';
      case 'bidVol': return p.sideVols?.bid ?? '';
      case 'midVol': return p.sideVols?.mid ?? '';
      case 'multiVol': return p.sideVols?.multi ?? '';
      case 'stockMultiVol': return p.sideVols?.stockMulti ?? '';
      case 'noSideVol': return p.sideVols?.noSide ?? '';
      case 'askPrem': return p.askPrem ?? '';
      case 'bidPrem': return p.bidPrem ?? '';
      case 'exchange': return p.exchange ?? '';
      case 'condition': return p.condition || p.exec || '';
      case 'tradeCode': return p.tradeCode ?? '';
      case 'reportFlags': return (p.reportFlags || []).join(';');
      case 'tags': return (p.tags || []).join(';');
      case 'opening': return p.isOpening ? 'OPEN' : '';
      case 'hasSweep': return p.hasSweep ? 'true' : 'false';
      case 'hasFloor': return p.hasFloor ? 'true' : 'false';
      case 'hasMultileg': return p.hasMultileg ? 'true' : 'false';
      case 'canceled': return p.canceled ? 'true' : 'false';
      case 'alertRule': return p.alertRule ?? '';
      case 'source': return p.source ?? '';
      case 'tradeId': return p.id ?? '';
      case 'rule': return ev.rule.threshold;
      default: return '';
    }
  }

  function exportVisibleCsv() {
    const { matched } = getFilteredRows();
    const rows = matched.slice(0, Number(prefs.maxRows || 100));
    const visCols = ALL_COLUMNS.filter(c => prefs.visibleCols.includes(c.key));
    const header = visCols.map(c => `"${c.label.replace(/"/g, '""')}"`);
    const lines = [header.join(',')];
    for (const { p, ev } of rows) {
      const vals = visCols.map(c => {
        const raw = String(cellPlainValue(c.key, p, ev));
        return /[",\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
      });
      lines.push(vals.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trade-tape-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`Exported ${rows.length} rows (${visCols.length} columns) to CSV`);
  }

  // Scope Switching Helpers
  function switchToWatchlistScope(watchlistId = null) {
    const partial = { scope: 'watchlist' };
    if (watchlistId) {
      const targetWl = getWatchlists().find(w => w.id === watchlistId);
      if (targetWl) {
        partial.activeWatchlistId = targetWl.id;
        serverConfig.activeWatchlistId = targetWl.id;
        serverConfig.portfolio = targetWl.symbols || [];
      }
    }
    serverConfig.scope = 'watchlist';
    persistServerConfig(partial, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
  }

  function switchToSymbolScope(symInput = null, focusBox = false) {
    let target = symInput !== null ? sanitizeSymbol(symInput) : sanitizeSymbol(serverConfig.focusedSymbol);
    if (!target) {
      const firstActive = (serverConfig.portfolio || []).find(p => p.enabled !== false) || (serverConfig.portfolio || [])[0];
      target = firstActive ? firstActive.symbol : 'NVDA';
    }
    serverConfig.scope = 'symbol';
    serverConfig.focusedSymbol = target;
    persistServerConfig({ scope: 'symbol', focusedSymbol: target }, true);
    renderToolbar();
    renderDock();
    renderTapeFull();
    if (focusBox) {
      setTimeout(() => {
        els.symbolFocusInput.focus();
        els.symbolFocusInput.select();
      }, 20);
    }
  }

  // Watchlist Manager Inline Form Helpers
  function openWlInlineForm(mode) {
    wlInlineMode = mode;
    const activeWl = getActiveWatchlist();
    if (mode === 'rename') {
      els.wlInlineLabel.textContent = 'Rename Active Watchlist';
      els.wlInlineInput.value = activeWl.name;
    } else if (mode === 'saveas') {
      els.wlInlineLabel.textContent = `Save Current (${(serverConfig.portfolio || []).length} symbols) As`;
      els.wlInlineInput.value = `${activeWl.name} Copy`;
    } else if (mode === 'new') {
      els.wlInlineLabel.textContent = 'New Empty Watchlist Name';
      els.wlInlineInput.value = '';
    }
    els.wlInlineForm.classList.remove('hidden');
    setTimeout(() => {
      els.wlInlineInput.focus();
      els.wlInlineInput.select();
    }, 20);
  }

  function closeWlInlineForm() {
    wlInlineMode = null;
    els.wlInlineForm.classList.add('hidden');
  }

  // Portfolio Symbol Helpers
  function addSymbols(text) {
    const list = [...(serverConfig.portfolio || [])];
    const added = [];
    const updated = [];
    for (const tok of text.split(/[\s,;]+/).map(t => t.trim()).filter(Boolean)) {
      const [rawS, rawO] = tok.split(':');
      const sym = sanitizeSymbol(rawS);
      if (!sym) continue;
      const ovr = (rawO !== undefined && rawO !== '' && !isNaN(Number(rawO))) ? Math.max(0, Math.floor(Number(rawO))) : undefined;
      const ex = list.find(x => x.symbol === sym);
      if (!ex) {
        list.unshift({ symbol: sym, volumeOverride: ovr !== undefined ? ovr : null, enabled: true });
        added.push(sym);
      } else if (ovr !== undefined) {
        ex.volumeOverride = ovr;
        updated.push(sym);
      }
    }
    if (added.length > 0 || updated.length > 0) {
      updateActiveWatchlistSymbols(list, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
      showToast(added.length > 0 ? `Added ${added.join(', ')} to ${getActiveWatchlist().name}` : `Updated ${updated.join(', ')}`);
    } else {
      showToast('Symbol already in watchlist or invalid');
    }
  }

  function deleteSymbol(sym) {
    const list = [...(serverConfig.portfolio || [])];
    const idx = list.findIndex(x => x.symbol === sym);
    if (idx === -1) return;
    lastUndo = {
      type: 'symbol',
      watchlistId: getActiveWatchlist().id,
      item: { ...list[idx] },
      index: idx
    };
    list.splice(idx, 1);
    updateActiveWatchlistSymbols(list, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Removed ${sym} from ${getActiveWatchlist().name}`, true);
  }

  function handleUndo() {
    if (!lastUndo) return;
    if (lastUndo.type === 'symbol') {
      const lists = getWatchlists().map(w => {
        if (w.id !== lastUndo.watchlistId) return w;
        const nextSyms = [...(w.symbols || [])];
        if (!nextSyms.some(x => x.symbol === lastUndo.item.symbol)) {
          nextSyms.splice(Math.min(lastUndo.index, nextSyms.length), 0, lastUndo.item);
        }
        return { ...w, symbols: nextSyms };
      });
      serverConfig.watchlists = lists;
      const active = getActiveWatchlist();
      serverConfig.portfolio = active.symbols || [];
      persistServerConfig({ watchlists: lists, activeWatchlistId: active.id, portfolio: serverConfig.portfolio }, true);
    } else if (lastUndo.type === 'watchlist') {
      serverConfig.watchlists = lastUndo.watchlists;
      serverConfig.activeWatchlistId = lastUndo.activeWatchlistId;
      serverConfig.portfolio = getActiveWatchlist().symbols || [];
      persistServerConfig({
        watchlists: serverConfig.watchlists,
        activeWatchlistId: serverConfig.activeWatchlistId,
        portfolio: serverConfig.portfolio
      }, true);
    }
    lastUndo = null;
    els.toast.classList.add('hidden');
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
  }

  function toggleAutoScroll() {
    autoScroll = !autoScroll;
    els.autoscrollTrack.classList.toggle('on', autoScroll);
    if (autoScroll && pausedQueue.length > 0) {
      const flush = pausedQueue.reverse();
      pausedQueue = [];
      els.queuedCount.classList.add('hidden');
      ingestBatch(flush);
    }
  }

  async function triggerBackfill() {
    if (!uwStatus.hasApiKey) {
      openUwModal();
      showToast('Enter your Unusual Whales API token to backfill live flow');
      return;
    }
    els.btnBackfill.disabled = true;
    els.btnBackfill.textContent = '↻ Loading...';
    try {
      const symbols = isSymbolScope() && serverConfig.focusedSymbol ? [serverConfig.focusedSymbol] : undefined;
      const res = await fetch('/api/backfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'flow-alerts', limit: 100, symbols })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backfill failed');
      showToast(`Backfilled ${data.added} new prints (${data.fetched} fetched)`);
    } catch (err) {
      showToast(err.message);
    } finally {
      els.btnBackfill.disabled = false;
      els.btnBackfill.textContent = '↻ Backfill REST';
    }
  }

  function openUwModal() {
    els.uwApiKey.value = '';
    els.uwMode.value = serverConfig.mode || 'sim';
    els.uwChannels.value = serverConfig.wsChannelMode || 'both';
    els.uwRestSec.value = Math.round((serverConfig.restPollIntervalMs || 5000) / 1000);
    els.uwRestRow.classList.toggle('hidden', els.uwMode.value !== 'rest');
    renderStatus();
    openModal(els.modalUw);
  }

  function updateTestPreview() {
    const sym = sanitizeSymbol(els.testSym.value);
    const qty = Math.max(0, Math.floor(Number(els.testQty.value) || 0));
    if (!sym) { els.testPreview.textContent = 'Enter a symbol to preview rule matching.'; return; }
    const r = getEffectiveRule(sym);
    const pass = qty >= r.threshold;
    els.testPreview.innerHTML = `<strong class="mono">${escHtml(sym)}</strong> · Active threshold: <strong class="mono">≥ ${r.threshold}</strong> (${r.isOverride ? 'override' : 'default'}) → <strong style="color:${pass ? 'var(--green-tape)' : 'var(--red-tape)'};">${pass ? 'PASSES' : 'FILTERED'}</strong>`;
  }

  // Local WebSocket Connection
  function connectStream() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${location.host}/stream`);

    sock.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === 'init') {
        serverConfig = msg.config;
        uwStatus = msg.status;
        livePrices = { ...livePrices, ...(msg.prices || {}) };
        rawPrints = Array.isArray(msg.prints) ? msg.prints : [];
        renderStatus();
        renderToolbar();
        renderTableHeader();
        renderDock();
        renderTapeFull();
      } else if (msg.type === 'config') {
        serverConfig = msg.config;
        if (msg.status) uwStatus = msg.status;
        renderStatus();
        renderToolbar();
        renderTableHeader();
        renderDock();
        renderTapeFull();
      } else if (msg.type === 'status') {
        uwStatus = msg.status;
        renderStatus();
      } else if (msg.type === 'prints') {
        ingestBatch(msg.prints);
      } else if (msg.type === 'prices') {
        Object.assign(livePrices, msg.prices || {});
        updateDockLiveNumbers();
      } else if (msg.type === 'clear') {
        rawPrints = [];
        pausedQueue = [];
        els.queuedCount.classList.add('hidden');
        renderTapeFull();
      }
    };

    sock.onclose = () => setTimeout(connectStream, 2000);
  }

  // Event Listeners
  els.tabTape.addEventListener('click', () => setDockOpen(false));
  els.tabWatchlist.addEventListener('click', () => setDockOpen(!prefs.dockOpen));
  els.btnHideDock.addEventListener('click', () => setDockOpen(false));

  els.btnBackfill.addEventListener('click', triggerBackfill);
  $('btn-empty-backfill').addEventListener('click', triggerBackfill);
  els.btnStatus.addEventListener('click', openUwModal);
  els.btnErrSettings.addEventListener('click', openUwModal);
  els.btnErrRest.addEventListener('click', () => {
    persistServerConfig({ mode: 'rest' }, true);
    showToast('Switched to Unusual Whales REST Live Polling');
  });

  els.btnSound.addEventListener('click', () => {
    prefs.soundEnabled = !prefs.soundEnabled;
    savePrefs();
    renderToolbar();
    if (prefs.soundEnabled) playChime('ASK');
  });

  // COLUMNS Popover (all UW real-time option trade fields)
  els.btnColumns.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = !els.popColumns.classList.contains('hidden');
    closePopovers();
    if (!wasOpen) {
      colSearchQuery = '';
      els.columnsSearch.value = '';
      renderColumnsChecklist();
      const rect = els.btnColumns.getBoundingClientRect();
      els.popColumns.style.top = `${rect.bottom + 4}px`;
      els.popColumns.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 572))}px`;
      els.popColumns.classList.remove('hidden');
    }
  });

  els.columnsSearch.addEventListener('input', (e) => {
    colSearchQuery = e.target.value;
    renderColumnsChecklist();
  });

  els.btnColsDefault.addEventListener('click', () => {
    prefs.visibleCols = [...DEFAULT_COL_KEYS];
    savePrefs();
    renderColumnsChecklist();
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
  });

  els.btnColsAll.addEventListener('click', () => {
    prefs.visibleCols = ALL_COLUMNS.map(c => c.key);
    savePrefs();
    renderColumnsChecklist();
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
  });

  els.columnsChecklist.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-col-key]');
    if (!chk) return;
    const key = chk.dataset.colKey;
    const set = new Set(prefs.visibleCols);
    if (chk.checked) set.add(key);
    else if (set.size > 3) set.delete(key);
    else { chk.checked = true; return; }
    prefs.visibleCols = ALL_COLUMNS.map(c => c.key).filter(k => set.has(k));
    savePrefs();
    els.columnsActiveCount.textContent = `${prefs.visibleCols.length} / ${ALL_COLUMNS.length} fields visible`;
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
  });

  // Scope Buttons: SYMBOL | WATCHLIST
  els.scopeSymbol.addEventListener('click', () => {
    switchToSymbolScope(null, true);
  });

  els.scopeWatchlist.addEventListener('click', () => {
    switchToWatchlistScope();
  });

  // Watchlist Selection (Top Toolbar & Left Dock)
  els.toolbarWatchlistSelect.addEventListener('change', (e) => {
    closeWlInlineForm();
    switchToWatchlistScope(e.target.value);
    showToast(`Switched to watchlist: ${getActiveWatchlist().name}`);
  });

  els.dockWatchlistSelect.addEventListener('change', (e) => {
    closeWlInlineForm();
    const targetWl = getWatchlists().find(w => w.id === e.target.value);
    if (!targetWl) return;
    serverConfig.activeWatchlistId = targetWl.id;
    serverConfig.portfolio = targetWl.symbols || [];
    persistServerConfig({ activeWatchlistId: targetWl.id, scope: 'watchlist' }, true);
    serverConfig.scope = 'watchlist';
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Active watchlist: ${targetWl.name}`);
  });

  // Watchlist Management Buttons (Rename / Save As / + New / Delete)
  els.btnWlRename.addEventListener('click', () => openWlInlineForm('rename'));
  els.btnWlSaveAs.addEventListener('click', () => openWlInlineForm('saveas'));
  els.btnWlNew.addEventListener('click', () => openWlInlineForm('new'));
  els.btnWlCancel.addEventListener('click', closeWlInlineForm);

  els.wlInlineForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = els.wlInlineInput.value.trim().slice(0, 40);
    if (!name) {
      showToast('Enter a watchlist name');
      return;
    }
    const lists = [...getWatchlists()];
    const active = getActiveWatchlist();

    if (wlInlineMode === 'rename') {
      const nextLists = lists.map(w => w.id === active.id ? { ...w, name } : w);
      serverConfig.watchlists = nextLists;
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: active.id }, true);
      showToast(`Renamed watchlist to "${name}"`);
    } else if (wlInlineMode === 'saveas') {
      const newId = `wl_${Date.now().toString(36)}`;
      const cloned = structuredClone(serverConfig.portfolio || []);
      const nextLists = [...lists, { id: newId, name, symbols: cloned }];
      serverConfig.watchlists = nextLists;
      serverConfig.activeWatchlistId = newId;
      serverConfig.portfolio = cloned;
      serverConfig.scope = 'watchlist';
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: newId, scope: 'watchlist' }, true);
      showToast(`Saved ${cloned.length} symbols as watchlist "${name}"`);
    } else if (wlInlineMode === 'new') {
      const newId = `wl_${Date.now().toString(36)}`;
      const nextLists = [...lists, { id: newId, name, symbols: [] }];
      serverConfig.watchlists = nextLists;
      serverConfig.activeWatchlistId = newId;
      serverConfig.portfolio = [];
      serverConfig.scope = 'watchlist';
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: newId, scope: 'watchlist' }, true);
      showToast(`Created empty watchlist "${name}"`);
      setTimeout(() => els.addSymInput.focus(), 30);
    }

    closeWlInlineForm();
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
  });

  els.btnWlDelete.addEventListener('click', () => {
    const lists = getWatchlists();
    if (lists.length <= 1) return;
    const active = getActiveWatchlist();
    lastUndo = {
      type: 'watchlist',
      watchlists: structuredClone(lists),
      activeWatchlistId: active.id
    };
    const nextLists = lists.filter(w => w.id !== active.id);
    const nextActive = nextLists[0];
    serverConfig.watchlists = nextLists;
    serverConfig.activeWatchlistId = nextActive.id;
    serverConfig.portfolio = nextActive.symbols || [];
    closeWlInlineForm();
    persistServerConfig({ watchlists: nextLists, activeWatchlistId: nextActive.id }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Deleted watchlist "${active.name}"`, true);
  });

  // SYMBOL Mode Input & Dropdown
  els.symbolFocusInput.addEventListener('input', (e) => {
    const sym = sanitizeSymbol(e.target.value);
    serverConfig.scope = 'symbol';
    serverConfig.focusedSymbol = sym;
    renderDock();
    renderTapeFull();
    clearTimeout(symbolFocusTimer);
    if (sym) {
      symbolFocusTimer = setTimeout(() => {
        persistServerConfig({ scope: 'symbol', focusedSymbol: sym }, true).then(() => {
          renderToolbar();
          renderDock();
          renderTapeFull();
        });
      }, 300);
    }
  });

  els.symbolFocusInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(symbolFocusTimer);
      const sym = sanitizeSymbol(els.symbolFocusInput.value);
      if (sym) {
        switchToSymbolScope(sym, false);
        els.symbolFocusInput.blur();
      }
    }
  });

  els.symbolDropdown.addEventListener('change', (e) => {
    const sym = sanitizeSymbol(e.target.value);
    if (sym) switchToSymbolScope(sym, false);
  });

  els.tapeSearch.addEventListener('input', (e) => {
    prefs.symbolSearch = e.target.value.trim().toUpperCase();
    savePrefs();
    renderToolbar();
    renderTapeFull();
  });

  // Chips & Filter Actions
  els.chipSymbol.addEventListener('click', (e) => {
    if (e.target === els.chipSymbolClear) return;
    if (isSymbolScope()) {
      els.symbolFocusInput.focus();
      els.symbolFocusInput.select();
    } else {
      setDockOpen(!prefs.dockOpen);
    }
  });

  els.chipSymbolClear.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isSymbolScope()) {
      switchToWatchlistScope();
    } else {
      prefs.symbolSearch = '';
      savePrefs();
      renderToolbar();
      renderTapeFull();
    }
  });

  els.chipQty.addEventListener('click', (e) => {
    if (e.target === els.chipQtyClear) return;
    e.stopPropagation();
    const wasOpen = !els.popQty.classList.contains('hidden');
    closePopovers();
    if (!wasOpen) {
      els.popDefaultVol.value = serverConfig.defaultVolume;
      els.popVolBasis.value = serverConfig.volumeBasis;
      const rect = els.chipQty.getBoundingClientRect();
      els.popQty.style.top = `${rect.bottom + 4}px`;
      els.popQty.style.left = `${Math.min(rect.left, window.innerWidth - 230)}px`;
      els.popQty.classList.remove('hidden');
    }
  });

  els.chipQtyClear.addEventListener('click', (e) => {
    e.stopPropagation();
    persistServerConfig({ defaultVolume: 0 }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
  });

  function updateGlobalDefaultVol(val) {
    const clean = Math.max(0, Math.floor(Number(val) || 0));
    serverConfig.defaultVolume = clean;
    els.defaultVolInput.value = clean;
    els.popDefaultVol.value = clean;
    els.dockList.querySelectorAll('[data-ovr-input]').forEach(inp => { inp.placeholder = String(clean); });
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
    persistServerConfig({ defaultVolume: clean }, false);
  }

  els.defaultVolInput.addEventListener('input', (e) => updateGlobalDefaultVol(e.target.value));
  els.popDefaultVol.addEventListener('input', (e) => updateGlobalDefaultVol(e.target.value));

  els.volumeBasisSelect.addEventListener('change', (e) => {
    persistServerConfig({ volumeBasis: e.target.value }, true);
    renderToolbar();
    renderTapeFull();
  });
  els.popVolBasis.addEventListener('change', (e) => {
    persistServerConfig({ volumeBasis: e.target.value }, true);
    renderToolbar();
    renderTapeFull();
  });

  document.querySelectorAll('.pop-qty-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      updateGlobalDefaultVol(btn.dataset.val);
      closePopovers();
    });
  });

  els.popOpenOverrides.addEventListener('click', () => {
    closePopovers();
    setDockOpen(true);
  });

  document.querySelectorAll('.type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      prefs.type = btn.dataset.type;
      savePrefs();
      renderToolbar();
      renderTapeFull();
    });
  });

  els.btnSweeps.addEventListener('click', () => {
    prefs.sweepsOnly = !prefs.sweepsOnly;
    savePrefs();
    renderToolbar();
    renderTapeFull();
  });

  els.btnDimmed.addEventListener('click', () => {
    prefs.showDimmed = !prefs.showDimmed;
    savePrefs();
    renderToolbar();
    renderTapeFull();
  });

  function resetTapeFilters() {
    prefs.symbolSearch = '';
    prefs.type = 'ALL';
    prefs.sweepsOnly = false;
    prefs.showDimmed = false;
    savePrefs();
    switchToWatchlistScope();
  }
  els.btnResetFilters.addEventListener('click', resetTapeFilters);
  $('btn-empty-reset').addEventListener('click', resetTapeFilters);

  els.btnAutoscroll.addEventListener('click', toggleAutoScroll);
  els.rowsSelect.addEventListener('change', (e) => {
    prefs.maxRows = Number(e.target.value) || 100;
    savePrefs();
    renderTapeFull();
  });

  els.btnClearTape.addEventListener('click', async () => {
    await fetch('/api/clear', { method: 'POST' });
    rawPrints = [];
    renderTapeFull();
  });
  els.btnExportCsv.addEventListener('click', exportVisibleCsv);

  // Table Sorting & Funnel Clicks
  els.tapeThead.addEventListener('click', (e) => {
    const funnel = e.target.closest('[data-funnel]');
    if (funnel && funnel.dataset.funnel === 'qty') {
      e.stopPropagation();
      setDockOpen(true);
      els.defaultVolInput.focus();
      return;
    }
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    if (sortCol === key) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    else { sortCol = key; sortDir = 'desc'; }
    renderTableHeader();
    renderTapeFull();
  });

  els.tapeTbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-print-id]');
    if (tr) openDetail(tr.dataset.printId);
  });

  // Left Dock Symbol Events
  els.addSymForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = els.addSymInput.value.trim();
    if (!raw) return;
    addSymbols(raw);
    els.addSymInput.value = '';
  });

  els.dockList.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del-sym]');
    if (del) { deleteSymbol(del.dataset.delSym); return; }

    const clr = e.target.closest('[data-clear-ovr]');
    if (clr) {
      const sym = clr.dataset.clearOvr;
      const next = (serverConfig.portfolio || []).map(p => p.symbol === sym ? { ...p, volumeOverride: null } : p);
      updateActiveWatchlistSymbols(next, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
      showToast(`${sym} reverted to default (${serverConfig.defaultVolume})`);
      return;
    }

    const sel = e.target.closest('[data-select-sym]');
    if (sel) {
      const sym = sel.dataset.selectSym;
      if (isSymbolScope() && sanitizeSymbol(serverConfig.focusedSymbol) === sym) {
        switchToWatchlistScope();
      } else {
        switchToSymbolScope(sym, false);
      }
    }
  });

  els.dockList.addEventListener('change', (e) => {
    const tog = e.target.closest('[data-toggle-sym]');
    if (!tog) return;
    const sym = tog.dataset.toggleSym;
    const next = (serverConfig.portfolio || []).map(p => p.symbol === sym ? { ...p, enabled: tog.checked } : p);
    updateActiveWatchlistSymbols(next, true);
    renderToolbar();
    renderDock();
    renderTapeFull();
  });

  els.dockList.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-ovr-input]');
    if (!inp) return;
    const sym = inp.dataset.ovrInput;
    const raw = inp.value.trim();
    const nextVal = raw === '' ? null : Math.max(0, Math.floor(Number(raw) || 0));
    const next = (serverConfig.portfolio || []).map(p => p.symbol === sym ? { ...p, volumeOverride: nextVal } : p);
    inp.classList.toggle('overridden', nextVal !== null);
    updateActiveWatchlistSymbols(next, false);
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
  });

  els.dockList.addEventListener('focusout', (e) => {
    if (e.target.matches('[data-ovr-input]')) renderDock();
  });

  els.btnResetOverrides.addEventListener('click', () => {
    const next = (serverConfig.portfolio || []).map(p => ({ ...p, volumeOverride: null }));
    updateActiveWatchlistSymbols(next, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`All overrides cleared in ${getActiveWatchlist().name} (default: ${serverConfig.defaultVolume})`);
  });

  els.btnCopyPortfolio.addEventListener('click', () => {
    const txt = (serverConfig.portfolio || []).map(p => p.volumeOverride !== null ? `${p.symbol}:${p.volumeOverride}` : p.symbol).join('\n');
    navigator.clipboard?.writeText(txt).then(() => showToast(`Copied ${getActiveWatchlist().name}`));
  });

  // Bulk Edit Modal (supports naming watchlist or saving as new watchlist)
  function updateBulkCount() {
    const syms = new Set(els.bulkTextarea.value.split(/[\s,;]+/).map(t => sanitizeSymbol(t.split(':')[0])).filter(Boolean));
    els.bulkCount.textContent = `${syms.size} symbol${syms.size === 1 ? '' : 's'}`;
  }

  els.btnBulkEdit.addEventListener('click', () => {
    const activeWl = getActiveWatchlist();
    els.bulkWlName.value = activeWl.name;
    els.bulkSaveNew.checked = false;
    els.bulkTextarea.value = (serverConfig.portfolio || []).map(p => p.volumeOverride !== null ? `${p.symbol}:${p.volumeOverride}` : p.symbol).join('\n');
    updateBulkCount();
    openModal(els.modalBulk);
    setTimeout(() => els.bulkTextarea.focus(), 40);
  });

  els.bulkTextarea.addEventListener('input', updateBulkCount);
  $('btn-preset-mega').addEventListener('click', () => {
    els.bulkTextarea.value = 'NVDA:250\nSPY:500\nQQQ:300\nAAPL\nMSFT\nTSLA:200\nMETA\nAMZN\nGOOGL';
    updateBulkCount();
  });
  $('btn-preset-semi').addEventListener('click', () => {
    els.bulkTextarea.value = 'NVDA:250\nAMD:150\nAVGO\nSMH:200\nMU\nSPY:500\nQQQ:300';
    updateBulkCount();
  });

  els.btnSaveBulk.addEventListener('click', () => {
    const prevMap = new Map((serverConfig.portfolio || []).map(p => [p.symbol, p]));
    const next = [];
    const seen = new Set();
    for (const tok of els.bulkTextarea.value.split(/[\s,;]+/).map(t => t.trim()).filter(Boolean)) {
      const [rawS, rawO] = tok.split(':');
      const sym = sanitizeSymbol(rawS);
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      const prev = prevMap.get(sym);
      const ovr = (rawO !== undefined && rawO !== '' && !isNaN(Number(rawO))) ? Math.max(0, Math.floor(Number(rawO))) : null;
      next.push({ symbol: sym, volumeOverride: ovr, enabled: prev ? prev.enabled : true });
    }

    const activeWl = getActiveWatchlist();
    const customName = els.bulkWlName.value.trim().slice(0, 40) || activeWl.name;
    const lists = [...getWatchlists()];

    if (els.bulkSaveNew.checked) {
      const newId = `wl_${Date.now().toString(36)}`;
      const nextLists = [...lists, { id: newId, name: customName, symbols: next }];
      serverConfig.watchlists = nextLists;
      serverConfig.activeWatchlistId = newId;
      serverConfig.portfolio = next;
      serverConfig.scope = 'watchlist';
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: newId, scope: 'watchlist' }, true);
      showToast(`Created watchlist "${customName}" (${next.length} symbols)`);
    } else {
      const nextLists = lists.map(w => w.id === activeWl.id ? { ...w, name: customName, symbols: next } : w);
      serverConfig.watchlists = nextLists;
      serverConfig.portfolio = next;
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: activeWl.id, portfolio: next }, true);
      showToast(`Saved "${customName}" (${next.length} symbols)`);
    }

    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    closeModal(els.modalBulk);
  });

  // UW Modal Events
  els.uwMode.addEventListener('change', () => {
    els.uwRestRow.classList.toggle('hidden', els.uwMode.value !== 'rest');
  });
  els.uwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const apiKey = els.uwApiKey.value.trim();
    const mode = els.uwMode.value;
    const wsChannelMode = els.uwChannels.value;
    const restPollIntervalMs = Math.max(2, Math.min(60, Number(els.uwRestSec.value) || 5)) * 1000;
    try {
      if (apiKey) {
        const r = await fetch('/api/credentials', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey, persistEnv: els.uwPersistEnv.checked, connectMode: mode === 'sim' ? undefined : mode })
        });
        if (!r.ok) throw new Error((await r.json()).error || 'Failed to save API key');
      }
      await persistServerConfig({ mode, wsChannelMode, restPollIntervalMs }, true);
      closeModal(els.modalUw);
      showToast(`Unusual Whales mode: ${mode.toUpperCase()}`);
    } catch (err) {
      showToast(err.message);
    }
  });
  els.btnUwReconnect.addEventListener('click', async () => {
    await fetch('/api/reconnect', { method: 'POST' });
    showToast('Reconnecting...');
  });

  // Test Print Modal
  els.btnTestPrint.addEventListener('click', () => {
    const sym = (isSymbolScope() && serverConfig.focusedSymbol)
      ? serverConfig.focusedSymbol
      : (serverConfig.portfolio?.[0]?.symbol || 'NVDA');
    els.testSym.value = sym;
    els.testQty.value = Math.max(getEffectiveRule(sym).threshold, 100);
    updateTestPreview();
    openModal(els.modalTest);
  });
  els.testSym.addEventListener('input', updateTestPreview);
  els.testQty.addEventListener('input', updateTestPreview);
  els.testForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const sym = sanitizeSymbol(els.testSym.value);
    const size = Math.max(1, Math.floor(Number(els.testQty.value) || 1));
    if (!sym) return;
    await fetch('/api/test-print', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: sym, type: els.testType.value, size, exec: els.testExec.value })
    });
    closeModal(els.modalTest);
    showToast(`Injected ${sym} ${size} cts`);
  });

  // Global Dismiss & Keyboard Shortcuts
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal($(btn.dataset.close)));
  });
  [els.modalUw, els.modalBulk, els.modalTest, els.modalDetail].forEach(m => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); });
  });
  document.addEventListener('click', (e) => {
    if (!els.popColumns.contains(e.target) && e.target !== els.btnColumns) els.popColumns.classList.add('hidden');
    if (!els.popQty.contains(e.target) && !els.chipQty.contains(e.target)) els.popQty.classList.add('hidden');
  });
  els.toastUndo.addEventListener('click', handleUndo);
  els.toastClose.addEventListener('click', () => els.toast.classList.add('hidden'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePopovers();
      closeWlInlineForm();
      [els.modalUw, els.modalBulk, els.modalTest, els.modalDetail].forEach(closeModal);
      return;
    }
    const tag = e.target?.tagName || '';
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) {
      e.preventDefault();
      toggleAutoScroll();
    }
  });

  // Boot
  setDockOpen(prefs.dockOpen);
  renderTableHeader();
  renderToolbar();
  connectStream();
})();
