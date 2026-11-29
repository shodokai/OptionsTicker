(() => {
  'use strict';

  const MAX_BUFFER = 600;
  const UI_PREFS_KEY = 'uw_livevol_tape_prefs_v2';

  // Column catalog mirroring LiveVol Trade Tape + optional extra columns
  const ALL_COLUMNS = [
    { key: 'time',       label: 'TIME',         num: false, filterIcon: true,  defaultOn: true },
    { key: 'symbol',     label: 'SYMBOL',       num: false, filterIcon: true,  defaultOn: true },
    { key: 'option',     label: 'OPTION',       num: false, filterIcon: false, defaultOn: true },
    { key: 'qty',        label: 'QTY',          num: true,  filterIcon: true,  defaultOn: true },
    { key: 'price',      label: 'PRICE',        num: true,  filterIcon: true,  defaultOn: true },
    { key: 'theo',       label: 'THEO',         num: true,  filterIcon: true,  defaultOn: true },
    { key: 'market',     label: 'MARKET',       num: false, filterIcon: false, defaultOn: true },
    { key: 'underlying', label: 'UNDERLYING',   num: true,  filterIcon: true,  defaultOn: true },
    { key: 'exchange',   label: 'EXCHANGE',     num: false, filterIcon: true,  defaultOn: true },
    { key: 'condition',  label: 'CONDITION',    num: false, filterIcon: true,  defaultOn: true },
    { key: 'tradesCnt',  label: 'TRADES COUNT', num: true,  filterIcon: true,  defaultOn: true },
    { key: 'tradeIv',    label: 'TRADE IV',     num: true,  filterIcon: true,  defaultOn: true },
    // Optional columns toggleable via COLUMNS button
    { key: 'rule',       label: 'MIN RULE',     num: true,  filterIcon: false, defaultOn: false },
    { key: 'premium',    label: 'PREMIUM',      num: true,  filterIcon: false, defaultOn: false },
    { key: 'volOi',      label: 'VOL / OI',     num: true,  filterIcon: false, defaultOn: false },
    { key: 'delta',      label: 'DELTA',        num: true,  filterIcon: false, defaultOn: false }
  ];

  let serverConfig = {
    defaultVolume: 100,
    volumeBasis: 'size',
    scope: 'portfolio', // 'portfolio' (WATCHLIST) | 'all' (MARKET)
    wsChannelMode: 'both',
    mode: 'sim',
    restPollIntervalMs: 5000,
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
  let lastDeleted = null;
  let toastTimer = null;
  let configSaveTimer = null;
  let audioCtx = null;

  function loadPrefs() {
    const defaults = {
      selectedSymbols: [],
      symbolSearch: '',
      type: 'ALL',
      sweepsOnly: false,
      showDimmed: false,
      soundEnabled: false,
      maxRows: 100,
      dockOpen: true,
      visibleCols: ALL_COLUMNS.filter(c => c.defaultOn).map(c => c.key)
    };
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
      return { ...defaults, ...parsed };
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
    if (serverConfig.scope === 'portfolio') {
      if (!rule.inPortfolio || !rule.enabled) return { visible: false, passesVolume: false, rule };
    } else if (rule.inPortfolio && !rule.enabled) {
      return { visible: false, passesVolume: false, rule };
    }

    if (prefs.selectedSymbols.length > 0 && !prefs.selectedSymbols.includes(p.symbol)) {
      return { visible: false, passesVolume: false, rule };
    }
    if (prefs.symbolSearch && !p.symbol.includes(prefs.symbolSearch.toUpperCase())) {
      return { visible: false, passesVolume: false, rule };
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
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
    return `$${Math.round(val).toLocaleString()}`;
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
    scopeMarket: $('scope-market'),
    scopeWatchlist: $('scope-watchlist'),
    symbolDropdown: $('symbol-dropdown'),
    tapeSearch: $('tape-search'),
    filtersCount: $('filters-count'),
    btnResetFilters: $('btn-reset-filters'),

    chipSymbol: $('chip-symbol'),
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
          body: JSON.stringify(serverConfig)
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
      ? joined.map(c => `<span class="chan-pill mono ${confirmed.has(c) ? 'ok' : ''}">${c}</span>`).join('')
      : 'No active WebSocket channels';

    els.uwKeyHint.textContent = uwStatus.hasApiKey
      ? `Saved token: ${uwStatus.apiKeyMasked} (leave blank to keep)`
      : 'No API token configured yet.';
  }

  // Render Toolbar Controls & Filter Chips
  function renderToolbar() {
    const portfolio = serverConfig.portfolio || [];
    const activePort = portfolio.filter(p => p.enabled !== false);
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined).length;

    els.defaultVolInput.value = serverConfig.defaultVolume;
    els.volumeBasisSelect.value = serverConfig.volumeBasis;
    els.popDefaultVol.value = serverConfig.defaultVolume;
    els.popVolBasis.value = serverConfig.volumeBasis;
    els.rowsSelect.value = String(prefs.maxRows);
    els.tapeSearch.value = prefs.symbolSearch;
    els.btnSound.textContent = prefs.soundEnabled ? '🔊' : '🔇';
    els.btnSweeps.classList.toggle('active', prefs.sweepsOnly);
    els.btnDimmed.classList.toggle('active', prefs.showDimmed);

    // Scope buttons: SYMBOL | MARKET | WATCHLIST
    const isSymbolScope = prefs.selectedSymbols.length === 1;
    const isMarketScope = !isSymbolScope && serverConfig.scope === 'all';
    const isWatchlistScope = !isSymbolScope && serverConfig.scope === 'portfolio';

    els.scopeSymbol.classList.toggle('active', isSymbolScope);
    els.scopeMarket.classList.toggle('active', isMarketScope);
    els.scopeWatchlist.classList.toggle('active', isWatchlistScope);

    document.querySelectorAll('.type-btn').forEach(btn => {
      btn.classList.toggle('active-blue', btn.dataset.type === prefs.type);
    });

    // Symbol dropdown
    const curSingle = prefs.selectedSymbols.length === 1 ? prefs.selectedSymbols[0] : '';
    const opts = [`<option value="">All (${activePort.length})</option>`]
      .concat(portfolio.map(p => {
        const ovr = p.volumeOverride !== null && p.volumeOverride !== undefined ? ` [≥${p.volumeOverride}]` : '';
        return `<option value="${p.symbol}" ${curSingle === p.symbol ? 'selected' : ''}>${p.symbol}${ovr}</option>`;
      }));
    els.symbolDropdown.innerHTML = opts.join('');

    // Filter chips (exact LiveVol 2-line style)
    let filterCount = 0;
    if (prefs.selectedSymbols.length > 0) {
      els.chipSymbolVal.textContent = `in ${prefs.selectedSymbols.slice(0, 3).join(', ')}${prefs.selectedSymbols.length > 3 ? ` +${prefs.selectedSymbols.length - 3}` : ''}`;
      filterCount++;
    } else if (prefs.symbolSearch) {
      els.chipSymbolVal.textContent = `~ ${prefs.symbolSearch}`;
      filterCount++;
    } else if (serverConfig.scope === 'portfolio') {
      els.chipSymbolVal.textContent = `in Watchlist (${activePort.length})`;
      filterCount++;
    } else {
      els.chipSymbolVal.textContent = 'in All';
    }

    const basisShort = serverConfig.volumeBasis === 'volume' ? 'VOL' : 'QTY';
    els.chipQtyLabel.textContent = basisShort;
    const ovrSuffix = ovrCount > 0 ? ` · ${ovrCount} ovr` : '';
    els.chipQtyVal.textContent = `≥ ${Number(serverConfig.defaultVolume || 0).toLocaleString()}${ovrSuffix}`;
    if (serverConfig.defaultVolume > 0 || ovrCount > 0) filterCount++;
    if (prefs.type !== 'ALL') filterCount++;
    if (prefs.sweepsOnly) filterCount++;

    els.filtersCount.textContent = filterCount;
    els.tabWatchlistCount.textContent = `${portfolio.length}${ovrCount > 0 ? ` · ${ovrCount} ovr` : ''}`;
    els.footOvr.textContent = `${ovrCount} override${ovrCount === 1 ? '' : 's'}`;
  }

  // Render Table Header (Amber uppercase + active QTY funnel box)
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
        return `<th class="num" data-sort="${col.key}"><span class="th-inner right">${funnel}<span>${col.label}${sortArrow}</span></span></th>`;
      }
      return `<th data-sort="${col.key}"><span class="th-inner"><span>${col.label}${sortArrow}</span>${funnel}</span></th>`;
    }).join('')}</tr>`;
  }

  // Render Columns Checklist Popover
  function renderColumnsChecklist() {
    const vis = new Set(prefs.visibleCols);
    els.columnsChecklist.innerHTML = ALL_COLUMNS.map(col => `
      <label class="col-check-item">
        <input type="checkbox" data-col-key="${col.key}" ${vis.has(col.key) ? 'checked' : ''} />
        <span>${col.label}</span>
      </label>
    `).join('');
  }

  // Render Left Watchlist & Overrides Dock
  function renderDock() {
    const portfolio = serverConfig.portfolio || [];
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined).length;
    els.btnResetOverrides.classList.toggle('hidden', ovrCount === 0);

    const enabledCount = portfolio.filter(p => p.enabled !== false).length;
    els.dockStatus.textContent = `${enabledCount}/${portfolio.length} active`;

    if (portfolio.length === 0) {
      els.dockList.innerHTML = `<div style="padding:20px 10px; text-align:center; color:var(--text-muted);">No symbols yet. Add tickers above or use Bulk Edit.</div>`;
      return;
    }

    const counts = {};
    for (const p of rawPrints) {
      if (evaluatePrint(p).passesVolume) counts[p.symbol] = (counts[p.symbol] || 0) + 1;
    }

    els.dockList.innerHTML = portfolio.map(item => {
      const hasOvr = item.volumeOverride !== null && item.volumeOverride !== undefined && item.volumeOverride !== '';
      const isSelected = prefs.selectedSymbols.includes(item.symbol);
      const spot = livePrices[item.symbol];
      const c = counts[item.symbol] || 0;

      return `
        <div class="dock-row ${isSelected ? 'selected' : ''} ${item.enabled === false ? 'muted' : ''}" data-dock-row="${item.symbol}">
          <input type="checkbox" data-toggle-sym="${item.symbol}" ${item.enabled !== false ? 'checked' : ''} title="${item.enabled !== false ? 'Mute' : 'Unmute'} ${item.symbol}" style="accent-color:var(--green); cursor:pointer; margin:0;" />
          <button type="button" class="dock-sym-btn" data-select-sym="${item.symbol}" title="Click to filter tape to ${item.symbol}">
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
      if (evaluatePrint(p).passesVolume) counts[p.symbol] = (counts[p.symbol] || 0) + 1;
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

  // Build Single LiveVol-Style Table Row
  function buildCell(colKey, p, ev) {
    switch (colKey) {
      case 'time':
        return `<td class="col-side mono">${p.timeStr}</td>`;
      case 'symbol':
        return `<td class="col-side">${p.symbol}</td>`;
      case 'option':
        return `<td class="col-side">${p.optionLabel || `${p.symbol} ${p.expiry} ${Number(p.strike).toFixed(2)} ${p.type[0]}`}</td>`;
      case 'qty': {
        const dot = ev.rule.isOverride
          ? `<span class="qty-ovr-dot" title="${p.symbol} custom override: ≥ ${ev.rule.threshold}"></span>`
          : '';
        return `<td class="num num-font" title="Rule: ≥ ${ev.rule.threshold} (${ev.rule.isOverride ? `${p.symbol} override` : 'default'})">${dot}${Number(p.size).toLocaleString()}</td>`;
      }
      case 'price':
        return `<td class="num num-font">${Number(p.price).toFixed(2)}</td>`;
      case 'theo': {
        const theo = p.greeks?.theo;
        return `<td class="num num-font">${theo !== null && theo !== undefined ? Number(theo).toFixed(2) : '—'}</td>`;
      }
      case 'market': {
        const mkt = (p.bid !== null && p.ask !== null)
          ? `${Number(p.bid).toFixed(2)} x ${Number(p.ask).toFixed(2)}`
          : '—';
        return `<td class="num-font">${mkt}</td>`;
      }
      case 'underlying':
        return `<td class="num num-font">${p.spot !== null && p.spot !== undefined ? Number(p.spot).toFixed(2) : '—'}</td>`;
      case 'exchange':
        return `<td>${p.exchange || 'OPRA'}</td>`;
      case 'condition':
        return `<td>${p.condition || p.exec || 'AutoExecution'}</td>`;
      case 'tradesCnt':
        return `<td class="num num-font">${p.tradeCount ?? 1}</td>`;
      case 'tradeIv':
        return `<td class="num num-font">${p.ivPct !== null && p.ivPct !== undefined ? Number(p.ivPct).toFixed(2) : '0.00'}</td>`;
      case 'rule':
        return `<td class="num mono" style="color:${ev.rule.isOverride ? 'var(--amber)' : 'var(--text-muted)'};">&ge;${ev.rule.threshold}${ev.rule.isOverride ? '*' : ''}</td>`;
      case 'premium':
        return `<td class="num num-font">${fmtPremium(p.premium)}</td>`;
      case 'volOi':
        return `<td class="num num-font">${Number(p.dailyVol).toLocaleString()}/${Number(p.oi).toLocaleString()}</td>`;
      case 'delta':
        return `<td class="num num-font">${p.greeks?.delta !== null && p.greeks?.delta !== undefined ? Number(p.greeks.delta).toFixed(2) : '—'}</td>`;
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
    return `<tr data-print-id="${p.id}" class="${sCls} ${flash} ${ev.passesVolume ? '' : 'dimmed'}">${tds}</tr>`;
  }

  function sortValue(p, key) {
    switch (key) {
      case 'time': return p.timestamp || 0;
      case 'symbol': return p.symbol || '';
      case 'qty': return p.size || 0;
      case 'price': return p.price || 0;
      case 'theo': return p.greeks?.theo ?? -1;
      case 'underlying': return p.spot ?? -1;
      case 'exchange': return p.exchange || '';
      case 'condition': return p.condition || '';
      case 'tradesCnt': return p.tradeCount || 0;
      case 'tradeIv': return p.ivPct ?? -1;
      case 'premium': return p.premium || 0;
      case 'delta': return p.greeks?.delta ?? 0;
      default: return p.timestamp || 0;
    }
  }

  function getFilteredRows() {
    const matched = [];
    let filteredOut = 0;
    let askCnt = 0, bidCnt = 0, midCnt = 0, totalPrem = 0;

    for (const p of rawPrints) {
      const rule = getEffectiveRule(p.symbol);
      const inScope = serverConfig.scope === 'all' ? (!rule.inPortfolio || rule.enabled) : (rule.inPortfolio && rule.enabled);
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
      // Update footer stats cleanly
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
    els.detailSub.textContent = `${p.timeStr} · ${p.exchange} · ${p.condition || p.exec} · ${p.side}`;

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
        <div class="stat-cell"><div class="stat-cell-label">Market (NBBO)</div><div class="stat-cell-val mono">${p.bid !== null && p.ask !== null ? `${Number(p.bid).toFixed(2)} x ${Number(p.ask).toFixed(2)}` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Underlying / Trade IV</div><div class="stat-cell-val mono">${p.spot !== null ? Number(p.spot).toFixed(2) : '—'} · ${p.ivPct !== null ? `${Number(p.ivPct).toFixed(2)}%` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Vol / OI · Trades</div><div class="stat-cell-val mono">${p.dailyVol.toLocaleString()} / ${p.oi.toLocaleString()} · ${p.tradeCount ?? 1}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Greeks (Δ / Γ / Θ / ν)</div><div class="stat-cell-val mono">${fmtG(g.delta, 2)} / ${fmtG(g.gamma, 3)} / ${fmtG(g.theta, 3)} / ${fmtG(g.vega, 3)}</div></div>
      </div>

      <div class="info-box" style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span style="color:var(--text);">Quick override <strong class="mono">${p.symbol}</strong> Min Qty:</span>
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
      persistServerConfig({ portfolio: list }, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
      closeModal(els.modalDetail);
      showToast(val !== null ? `Set ${p.symbol} Min Qty override to ${val}` : `Reverted ${p.symbol} to default (${serverConfig.defaultVolume})`);
    };

    els.detailFilterSym.onclick = () => {
      prefs.selectedSymbols = [p.symbol];
      savePrefs();
      renderToolbar();
      renderDock();
      renderTapeFull();
      closeModal(els.modalDetail);
    };

    openModal(els.modalDetail);
  }

  // Export CSV
  function exportVisibleCsv() {
    const { matched } = getFilteredRows();
    const rows = matched.slice(0, Number(prefs.maxRows || 100));
    const header = ['TIME', 'SYMBOL', 'OPTION', 'QTY', 'PRICE', 'THEO', 'BID', 'ASK', 'UNDERLYING', 'EXCHANGE', 'CONDITION', 'TRADES_COUNT', 'TRADE_IV', 'SIDE', 'PREMIUM'];
    const lines = [header.join(',')];
    for (const { p } of rows) {
      const vals = [
        p.timeStr, p.symbol, `"${p.optionLabel || p.optionChain}"`, p.size, p.price,
        p.greeks?.theo ?? '', p.bid ?? '', p.ask ?? '', p.spot ?? '',
        p.exchange, p.condition || p.exec, p.tradeCount ?? 1, p.ivPct ?? '', p.side, p.premium
      ];
      lines.push(vals.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trade-tape-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`Exported ${rows.length} rows to CSV`);
  }

  // Portfolio Helpers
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
      persistServerConfig({ portfolio: list }, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
      showToast(added.length > 0 ? `Added ${added.join(', ')}` : `Updated ${updated.join(', ')}`);
    } else {
      showToast('Symbol already in watchlist or invalid');
    }
  }

  function deleteSymbol(sym) {
    const list = [...(serverConfig.portfolio || [])];
    const idx = list.findIndex(x => x.symbol === sym);
    if (idx === -1) return;
    lastDeleted = { item: { ...list[idx] }, index: idx };
    list.splice(idx, 1);
    prefs.selectedSymbols = prefs.selectedSymbols.filter(s => s !== sym);
    savePrefs();
    persistServerConfig({ portfolio: list }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Removed ${sym}`, true);
  }

  function undoDelete() {
    if (!lastDeleted) return;
    const list = [...(serverConfig.portfolio || [])];
    if (!list.some(x => x.symbol === lastDeleted.item.symbol)) {
      list.splice(Math.min(lastDeleted.index, list.length), 0, lastDeleted.item);
      persistServerConfig({ portfolio: list }, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
    }
    lastDeleted = null;
    els.toast.classList.add('hidden');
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
      const res = await fetch('/api/backfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'flow-alerts', limit: 100 })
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
    els.testPreview.innerHTML = `<strong class="mono">${sym}</strong> · Active threshold: <strong class="mono">≥ ${r.threshold}</strong> (${r.isOverride ? 'override' : 'default'}) → <strong style="color:${pass ? 'var(--green-tape)' : 'var(--red-tape)'};">${pass ? 'PASSES' : 'FILTERED'}</strong>`;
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

  // COLUMNS Popover
  els.btnColumns.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasOpen = !els.popColumns.classList.contains('hidden');
    closePopovers();
    if (!wasOpen) {
      renderColumnsChecklist();
      const rect = els.btnColumns.getBoundingClientRect();
      els.popColumns.style.top = `${rect.bottom + 4}px`;
      els.popColumns.style.left = `${rect.left}px`;
      els.popColumns.classList.remove('hidden');
    }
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
    renderTableHeader();
    renderTapeFull();
  });

  // Scope Buttons: SYMBOL | MARKET | WATCHLIST
  els.scopeSymbol.addEventListener('click', () => {
    const first = prefs.selectedSymbols[0] || serverConfig.portfolio?.[0]?.symbol;
    if (first) {
      prefs.selectedSymbols = [first];
      savePrefs();
      renderToolbar();
      renderDock();
      renderTapeFull();
    }
  });
  els.scopeMarket.addEventListener('click', () => {
    prefs.selectedSymbols = [];
    savePrefs();
    persistServerConfig({ scope: 'all' }, true);
    renderToolbar();
    renderDock();
    renderTapeFull();
  });
  els.scopeWatchlist.addEventListener('click', () => {
    prefs.selectedSymbols = [];
    savePrefs();
    persistServerConfig({ scope: 'portfolio' }, true);
    renderToolbar();
    renderDock();
    renderTapeFull();
  });

  els.symbolDropdown.addEventListener('change', (e) => {
    const sym = e.target.value;
    prefs.selectedSymbols = sym ? [sym] : [];
    savePrefs();
    renderToolbar();
    renderDock();
    renderTapeFull();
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
    setDockOpen(!prefs.dockOpen);
  });
  els.chipSymbolClear.addEventListener('click', (e) => {
    e.stopPropagation();
    prefs.selectedSymbols = [];
    prefs.symbolSearch = '';
    savePrefs();
    renderToolbar();
    renderDock();
    renderTapeFull();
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
    prefs.selectedSymbols = [];
    prefs.symbolSearch = '';
    prefs.type = 'ALL';
    prefs.sweepsOnly = false;
    prefs.showDimmed = false;
    savePrefs();
    renderToolbar();
    renderDock();
    renderTapeFull();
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

  // Left Dock Events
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
      persistServerConfig({ portfolio: next }, true);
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
      const idx = prefs.selectedSymbols.indexOf(sym);
      if (idx === -1) prefs.selectedSymbols.push(sym);
      else prefs.selectedSymbols.splice(idx, 1);
      savePrefs();
      renderToolbar();
      renderDock();
      renderTapeFull();
    }
  });

  els.dockList.addEventListener('change', (e) => {
    const tog = e.target.closest('[data-toggle-sym]');
    if (!tog) return;
    const sym = tog.dataset.toggleSym;
    const next = (serverConfig.portfolio || []).map(p => p.symbol === sym ? { ...p, enabled: tog.checked } : p);
    persistServerConfig({ portfolio: next }, true);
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
    serverConfig.portfolio = (serverConfig.portfolio || []).map(p => p.symbol === sym ? { ...p, volumeOverride: nextVal } : p);
    inp.classList.toggle('overridden', nextVal !== null);
    renderToolbar();
    renderTableHeader();
    renderTapeFull();
    persistServerConfig({ portfolio: serverConfig.portfolio }, false);
  });

  els.dockList.addEventListener('focusout', (e) => {
    if (e.target.matches('[data-ovr-input]')) renderDock();
  });

  els.btnResetOverrides.addEventListener('click', () => {
    const next = (serverConfig.portfolio || []).map(p => ({ ...p, volumeOverride: null }));
    persistServerConfig({ portfolio: next }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`All overrides cleared (default: ${serverConfig.defaultVolume})`);
  });

  els.btnCopyPortfolio.addEventListener('click', () => {
    const txt = (serverConfig.portfolio || []).map(p => p.volumeOverride !== null ? `${p.symbol}:${p.volumeOverride}` : p.symbol).join('\n');
    navigator.clipboard?.writeText(txt).then(() => showToast('Copied watchlist & overrides'));
  });

  // Bulk Edit Modal
  function updateBulkCount() {
    const syms = new Set(els.bulkTextarea.value.split(/[\s,;]+/).map(t => sanitizeSymbol(t.split(':')[0])).filter(Boolean));
    els.bulkCount.textContent = `${syms.size} symbol${syms.size === 1 ? '' : 's'}`;
  }
  els.btnBulkEdit.addEventListener('click', () => {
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
    prefs.selectedSymbols = prefs.selectedSymbols.filter(s => seen.has(s));
    savePrefs();
    persistServerConfig({ portfolio: next }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    closeModal(els.modalBulk);
    showToast(`Saved ${next.length} symbols`);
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
    const sym = prefs.selectedSymbols[0] || serverConfig.portfolio?.[0]?.symbol || 'NVDA';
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
  els.toastUndo.addEventListener('click', undoDelete);
  els.toastClose.addEventListener('click', () => els.toast.classList.add('hidden'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePopovers();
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
