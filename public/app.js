(() => {
  'use strict';

  const MAX_BUFFER = 15000;
  const RENDER_CHUNK = 400;
  const UI_PREFS_KEY = 'uw_livevol_tape_prefs_v2';
  const PREFS_SCHEMA_VERSION = 3;

  // Complete catalog of Unusual Whales real-time option trade fields
  const ALL_COLUMNS = [
    // 1. Contract & Time
    { key: 'time',          label: 'TIME',          uwField: 'executed_at',               group: 'Contract & Time',       num: false, filterIcon: true,  defaultOn: true },
    { key: 'rh',            label: 'RH',            uwField: 'repeated_hits',             group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: true },
    { key: 'date',          label: 'DATE',          uwField: 'executed_at',               group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'symbol',        label: 'SYMBOL',        uwField: 'underlying_symbol',         group: 'Contract & Time',       num: false, filterIcon: true,  defaultOn: true },
    { key: 'option',        label: 'OPTION',        uwField: 'contract',                  group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: true },
    { key: 'optionChain',   label: 'OSI SYMBOL',    uwField: 'option_chain_id',           group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'optionType',    label: 'TYPE',          uwField: 'option_type',               group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'strike',        label: 'STRIKE',        uwField: 'strike',                    group: 'Contract & Time',       num: true,  filterIcon: false, defaultOn: false },
    { key: 'expiry',        label: 'EXPIRY',        uwField: 'expiry',                    group: 'Contract & Time',       num: false, filterIcon: false, defaultOn: false },
    { key: 'dte',           label: 'DTE',           uwField: 'dte',                       group: 'Contract & Time',       num: true,  filterIcon: false, defaultOn: false },

    // 2. Execution & Quotes
    { key: 'qty',           label: 'QTY',           uwField: 'size',                      group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'price',         label: 'PRICE',         uwField: 'price',                     group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'premium',       label: 'PREMIUM',       uwField: 'premium',                   group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'side',          label: 'SIDE',          uwField: 'tags / side',               group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: false },
    { key: 'exec',          label: 'EXEC TYPE',     uwField: 'exec',                      group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: false },
    { key: 'theo',          label: 'THEO',          uwField: 'theo (UW model mid price)', group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'market',        label: 'MARKET',        uwField: 'nbbo_bid×ask',              group: 'Execution & Quotes',    num: false, filterIcon: false, defaultOn: true },
    { key: 'bid',           label: 'NBBO BID',      uwField: 'nbbo_bid',                  group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ask',           label: 'NBBO ASK',      uwField: 'nbbo_ask',                  group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'nbboBidSize',   label: 'BID SIZE',      uwField: 'nbbo_bid_size',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'nbboAskSize',   label: 'ASK SIZE',      uwField: 'nbbo_ask_size',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'mid',           label: 'NBBO MID',      uwField: 'mid',                       group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'spread',        label: 'SPREAD',        uwField: 'ask-bid',                   group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ewmaBid',       label: 'EWMA BID',      uwField: 'ewma_nbbo_bid',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'ewmaAsk',       label: 'EWMA ASK',      uwField: 'ewma_nbbo_ask',             group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },
    { key: 'underlying',    label: 'UNDERLYING',    uwField: 'underlying_price',          group: 'Execution & Quotes',    num: true,  filterIcon: true,  defaultOn: true },
    { key: 'otmPct',        label: '% OTM',         uwField: 'otm_pct',                   group: 'Execution & Quotes',    num: true,  filterIcon: false, defaultOn: false },

    // 3. IV & Greeks
    { key: 'tradeIv',       label: 'TRADE IV',      uwField: 'implied_volatility',        group: 'IV & Greeks',           num: true,  filterIcon: true,  defaultOn: true },
    { key: 'delta',         label: 'DELTA',         uwField: 'delta',                     group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'gamma',         label: 'GAMMA',         uwField: 'gamma',                     group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'theta',         label: 'THETA',         uwField: 'theta',                     group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'vega',          label: 'VEGA',          uwField: 'vega',                      group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'rho',           label: 'RHO',           uwField: 'rho',                       group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'netDelta',      label: 'NET DELTA',     uwField: 'size×100×delta',            group: 'IV & Greeks',           num: true,  filterIcon: false, defaultOn: false },

    // 4. Volume & Open Interest
    { key: 'dailyVol',      label: 'DAILY VOL',     uwField: 'volume',                    group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'oi',            label: 'OPEN INT',      uwField: 'open_interest',             group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'volOi',         label: 'VOL / OI',      uwField: 'volume/oi',                 group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'volOiRatio',    label: 'VOL/OI RATIO',  uwField: 'volume_oi_ratio',           group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'tradesCnt',     label: 'TRADES COUNT',  uwField: 'trade_count',               group: 'Volume & OI',           num: true,  filterIcon: true,  defaultOn: true },
    { key: 'askVol',        label: 'ASK VOL',       uwField: 'ask_vol',                   group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'bidVol',        label: 'BID VOL',       uwField: 'bid_vol',                   group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'midVol',        label: 'MID VOL',       uwField: 'mid_vol',                   group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'multiVol',      label: 'MULTI VOL',     uwField: 'multi_vol',                 group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'stockMultiVol', label: 'STK MULTI VOL', uwField: 'stock_multi_vol',           group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'noSideVol',     label: 'NO-SIDE VOL',   uwField: 'no_side_vol',               group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'askPrem',       label: 'ASK PREM',      uwField: 'total_ask_side_prem',       group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },
    { key: 'bidPrem',       label: 'BID PREM',      uwField: 'total_bid_side_prem',       group: 'Volume & OI',           num: true,  filterIcon: false, defaultOn: false },

    // 5. Venue, Flags, Company & UW Rules
    { key: 'exchange',      label: 'EXCHANGE',      uwField: 'exchange',                  group: 'Venue, Flags & Rules',  num: false, filterIcon: true,  defaultOn: true },
    { key: 'condition',     label: 'CONDITION',     uwField: 'upstream_condition_detail', group: 'Venue, Flags & Rules',  num: false, filterIcon: true,  defaultOn: true },
    { key: 'tradeCode',     label: 'TRADE CODE',    uwField: 'trade_code',                group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'reportFlags',   label: 'REPORT FLAGS',  uwField: 'report_flags',              group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'tags',          label: 'UW TAGS',       uwField: 'tags',                      group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'opening',       label: 'OPENING',       uwField: 'all_opening_trades',        group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasSweep',      label: 'SWEEP FLAG',    uwField: 'has_sweep',                 group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasFloor',      label: 'FLOOR FLAG',    uwField: 'has_floor',                 group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'hasMultileg',   label: 'MULTILEG FLAG', uwField: 'has_multileg',              group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'canceled',      label: 'CANCELED',      uwField: 'canceled',                  group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'alertRule',     label: 'ALERT RULE',    uwField: 'rule_name',                 group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'fullName',      label: 'COMPANY',       uwField: 'full_name',                 group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'sector',        label: 'SECTOR',        uwField: 'sector',                    group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'industry',      label: 'INDUSTRY',      uwField: 'industry_type',             group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'marketcap',     label: 'MARKET CAP',    uwField: 'marketcap',                 group: 'Venue, Flags & Rules',  num: true,  filterIcon: false, defaultOn: false },
    { key: 'earningsDate',  label: 'NEXT EARNINGS', uwField: 'next_earnings_date',        group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'issueType',     label: 'ISSUE TYPE',    uwField: 'issue_type',                group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'source',        label: 'CHANNEL',       uwField: 'channel',                   group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'tradeId',       label: 'TRADE ID',      uwField: 'id',                        group: 'Venue, Flags & Rules',  num: false, filterIcon: false, defaultOn: false },
    { key: 'rule',          label: 'MIN RULE',      uwField: 'override',                  group: 'Venue, Flags & Rules',  num: true,  filterIcon: false, defaultOn: false }
  ];

  const VALID_COL_KEYS = new Set(ALL_COLUMNS.map(c => c.key));
  const DEFAULT_COL_KEYS = ALL_COLUMNS.filter(c => c.defaultOn).map(c => c.key);

  // LiveVol-style Options Chain Columns (ordered inner-to-outer from STRIKE, mirrored for Calls & Puts)
  const OPT_CHAIN_COLUMNS = [
    { key: 'bid',      label: 'BID',     group: 'Quotes & Liquidity', defaultOn: true  },
    { key: 'mid',      label: 'THEO',    group: 'Quotes & Liquidity', defaultOn: true  },
    { key: 'ask',      label: 'ASK',     group: 'Quotes & Liquidity', defaultOn: true  },
    { key: 'last',      label: 'LAST',    group: 'Quotes & Liquidity', defaultOn: false },
    { key: 'highPrice', label: 'HIGH',    group: 'Quotes & Liquidity', defaultOn: false },
    { key: 'lowPrice',  label: 'LOW',     group: 'Quotes & Liquidity', defaultOn: false },
    { key: 'avgPrice',  label: 'AVG PX',  group: 'Quotes & Liquidity', defaultOn: false },
    { key: 'spread',    label: 'SPREAD',  group: 'Quotes & Liquidity', defaultOn: false },
    { key: 'theo',      label: 'THEO',    group: 'Quotes & Liquidity', defaultOn: false },

    { key: 'iv',       label: 'MIDIV',   group: 'IV & Greeks',        defaultOn: true  },
    { key: 'theoIv',   label: 'LIVE IV', group: 'IV & Greeks',        defaultOn: false },
    { key: 'delta',    label: 'DELTA',   group: 'IV & Greeks',        defaultOn: true  },
    { key: 'gamma',    label: 'GAMMA',   group: 'IV & Greeks',        defaultOn: false },
    { key: 'theta',    label: 'THETA',   group: 'IV & Greeks',        defaultOn: false },
    { key: 'vega',     label: 'VEGA',    group: 'IV & Greeks',        defaultOn: false },
    { key: 'rho',      label: 'RHO',     group: 'IV & Greeks',        defaultOn: false },
    { key: 'charm',    label: 'CHARM',   group: 'IV & Greeks',        defaultOn: false },
    { key: 'vanna',    label: 'VANNA',   group: 'IV & Greeks',        defaultOn: false },

    { key: 'volume',   label: 'VOL',     group: 'Volume & OI',        defaultOn: true  },
    { key: 'askVol',   label: 'ASK VOL', group: 'Volume & OI',        defaultOn: false },
    { key: 'bidVol',   label: 'BID VOL', group: 'Volume & OI',        defaultOn: false },
    { key: 'sweepVol', label: 'SWEEP',   group: 'Volume & OI',        defaultOn: false },
    { key: 'multiVol', label: 'MULTI',   group: 'Volume & OI',        defaultOn: false },
    { key: 'volOi',    label: 'VOL/OI',  group: 'Volume & OI',        defaultOn: false },
    { key: 'premium',  label: 'PREM',    group: 'Volume & OI',        defaultOn: false },
    { key: 'oi',       label: 'OI',      group: 'Volume & OI',        defaultOn: true  },
    { key: 'oiChg',    label: 'OI CHG',  group: 'Volume & OI',        defaultOn: false }
  ];
  const VALID_OPT_COL_KEYS = new Set(OPT_CHAIN_COLUMNS.map(c => c.key));
  const DEFAULT_OPT_COL_KEYS = OPT_CHAIN_COLUMNS.filter(c => c.defaultOn).map(c => c.key);
  const OPT_COL_MAP = new Map(OPT_CHAIN_COLUMNS.map(c => [c.key, c]));
  // Default LiveVol order: Calls read cOI cVOL cDELTA cMIDIV cBID cTHEO cASK | STRIKE | pBID pTHEO pASK pMIDIV pDELTA pVOL pOI
  const DEFAULT_OPT_CALL_COLS = ['oi', 'volume', 'delta', 'iv', 'bid', 'mid', 'ask'];
  const DEFAULT_OPT_PUT_COLS = ['bid', 'mid', 'ask', 'iv', 'delta', 'volume', 'oi'];

  const RH_COLUMNS = [
    { key: 'time',       label: 'TIME',            num: false, style: 'width:78px;' },
    { key: 'symbol',     label: 'SYMBOL',          num: false, style: 'width:65px;' },
    { key: 'contract',   label: 'CONTRACT',        num: false, style: 'min-width:130px;' },
    { key: 'rule',       label: 'ACTION / RULE',   num: false, style: 'min-width:170px;' },
    { key: 'trades',     label: 'TRADES',          num: true,  style: 'width:65px;' },
    { key: 'qty',        label: 'TOTAL QTY',       num: true,  style: 'width:80px;' },
    { key: 'premium',    label: 'TOTAL PREM',      num: true,  style: 'width:95px;' },
    { key: 'askBidPrem', label: 'ASK vs BID PREM', num: true,  style: 'width:135px;' },
    { key: 'volOi',      label: 'VOL / OI',        num: true,  style: 'width:75px;' },
    { key: 'flags',      label: 'FLAGS',           num: false, style: 'width:90px;' },
    { key: 'iv',         label: 'IV',              num: true,  style: 'width:60px;' },
    { key: 'theo',       label: 'THEO',            num: true,  style: 'width:65px;' }
  ];
  const RH_COL_MAP = new Map(RH_COLUMNS.map(c => [c.key, c]));
  const DEFAULT_RH_COL_KEYS = RH_COLUMNS.map(c => c.key);
  const VALID_RH_COL_KEYS = new Set(DEFAULT_RH_COL_KEYS);

  // LiveVol-style Time & Sales Columns
  const TS_COLUMNS = [
    { key: 'time',      label: 'TIME',          num: false },
    { key: 'symbol',    label: 'SYMBOL',        num: false },
    { key: 'option',    label: 'OPTION',        num: false },
    { key: 'size',      label: 'QTY',           num: true  },
    { key: 'price',     label: 'PRICE',         num: true  },
    { key: 'theo',      label: 'THEO',          num: true  },
    { key: 'exchange',  label: 'EXCHANGE',      num: false },
    { key: 'condition', label: 'CONDITION',     num: false },
    { key: 'spot',      label: 'STK PX',        num: true  },
    { key: 'market',    label: 'OPTION MARKET', num: false },
    { key: 'optSize',   label: 'OPTION SIZE',   num: false },
    { key: 'iv',        label: 'TRADE IV',      num: true  },
    { key: 'premium',   label: 'PREMIUM',       num: true  },
    { key: 'tradeId',   label: 'TRADE ID',      num: false }
  ];
  const TS_COL_MAP = new Map(TS_COLUMNS.map(c => [c.key, c]));
  const DEFAULT_TS_COL_KEYS = TS_COLUMNS.map(c => c.key);
  const VALID_TS_COL_KEYS = new Set(DEFAULT_TS_COL_KEYS);

  // LiveVol-style Volatility Chart Series Definitions (matches HV/IV Comparison box)
  const VC_IV_DEFS = [
    { key: 'iv30',  label: 'IV30',  defaultColor: '#ef4444', defaultOn: true  },
    { key: 'iv60',  label: 'IV60',  defaultColor: '#eab308', defaultOn: true  },
    { key: 'iv90',  label: 'IV90',  defaultColor: '#22c55e', defaultOn: false },
    { key: 'iv120', label: 'IV120', defaultColor: '#2d8a6e', defaultOn: false },
    { key: 'iv180', label: 'IV180', defaultColor: '#f59e0b', defaultOn: false },
    { key: 'iv360', label: 'IV360', defaultColor: '#e5d79b', defaultOn: true  }
  ];
  const VC_HV_DEFS = [
    { key: 'hv10',  label: 'HV10',  defaultColor: '#f8fafc', defaultOn: false },
    { key: 'hv20',  label: 'HV20',  defaultColor: '#0ea5e9', defaultOn: false },
    { key: 'hv30',  label: 'HV30',  defaultColor: '#64748b', defaultOn: false },
    { key: 'hv60',  label: 'HV60',  defaultColor: '#2563eb', defaultOn: true  },
    { key: 'hv90',  label: 'HV90',  defaultColor: '#4f46e5', defaultOn: false },
    { key: 'hv120', label: 'HV120', defaultColor: '#7c3aed', defaultOn: false },
    { key: 'hv180', label: 'HV180', defaultColor: '#e832d8', defaultOn: false },
    { key: 'hv360', label: 'HV360', defaultColor: '#f48fb1', defaultOn: true  }
  ];
  // Legend display order matches LiveVol: HV terms first, then IV terms
  const VC_ALL_DEFS = [...VC_HV_DEFS, ...VC_IV_DEFS];
  const VC_DEF_MAP = new Map(VC_ALL_DEFS.map(d => [d.key, d]));
  const VC_VALID_TERMS = new Set(VC_ALL_DEFS.map(d => d.key));
  const VC_DEFAULT_ENABLED = VC_ALL_DEFS.filter(d => d.defaultOn).map(d => d.key);
  const VC_DEFAULT_COLORS = Object.fromEntries(VC_ALL_DEFS.map(d => [d.key, d.defaultColor]));
  const VC_VALID_RANGES = new Set(['3M', '6M', '1Y', '2Y', '3Y']);

  // LiveVol-Style Pro Scanner Field Catalog (all UW /api/screener/stocks fields)
  const SCAN_FIELD_CATALOG = [
    // Price
    { key: 'close', label: 'Last Price', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'one_day_perc', label: '1D Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'intraday_change', label: 'Intraday Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'one_week_perc', label: '1W Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'one_month_perc', label: '1M Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'three_month_perc', label: '3M Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'six_month_perc', label: '6M Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'ytd_perc', label: 'YTD Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'one_year_perc', label: '1Y Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'five_year_perc', label: '5Y Change %', cat: 'Price', type: 'num', fmt: 'pctSigned' },
    { key: 'open', label: 'Open', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'high', label: 'Day High', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'low', label: 'Day Low', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'prev_close', label: 'Prev Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'bid', label: 'Bid', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'ask', label: 'Ask', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'bid_quantity', label: 'Bid Size', cat: 'Price', type: 'num', fmt: 'int' },
    { key: 'ask_quantity', label: 'Ask Size', cat: 'Price', type: 'num', fmt: 'int' },
    { key: 'bid_ask_spread', label: 'Bid-Ask Spread', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'week_52_high', label: '52W High', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'week_52_low', label: '52W Low', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'log_52w_range_position_perc', label: '52W Range Pos %', cat: 'Price', type: 'num', fmt: 'pct' },
    { key: 'distance_to_52w_high_30d_stddevs', label: 'Dist to 52W High (StdDevs)', cat: 'Price', type: 'num', fmt: 'dec2' },
    { key: 'distance_to_52w_low_30d_stddevs', label: 'Dist to 52W Low (StdDevs)', cat: 'Price', type: 'num', fmt: 'dec2' },
    { key: 'one_week_close', label: '1W Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'one_month_close', label: '1M Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'three_month_close', label: '3M Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'six_month_close', label: '6M Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'ytd_close', label: 'YTD Start Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'one_year_close', label: '1Y Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'five_year_close', label: '5Y Ago Close', cat: 'Price', type: 'num', fmt: 'price' },
    { key: 'one_day_return_stddevs', label: '1D Return StdDevs', cat: 'Price', type: 'num', fmt: 'dec2' },
    { key: 'one_week_return_stddevs', label: '1W Return StdDevs', cat: 'Price', type: 'num', fmt: 'dec2' },
    { key: 'one_month_return_stddevs', label: '1M Return StdDevs', cat: 'Price', type: 'num', fmt: 'dec2' },
    { key: 'z_score', label: 'Z-Score (30D)', cat: 'Price', type: 'num', fmt: 'dec2' },

    // Volatility
    { key: 'iv30d', label: 'IV30', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'iv_rank', label: 'IV Rank (1Y)', cat: 'Volatility', type: 'num', fmt: 'dec1' },
    { key: 'iv_rank_1m', label: 'IV Rank (1M)', cat: 'Volatility', type: 'num', fmt: 'dec1' },
    { key: 'iv_percentile_1y', label: 'IV Percentile (1Y)', cat: 'Volatility', type: 'num', fmt: 'dec1' },
    { key: 'iv_percentile_1m', label: 'IV Percentile (1M)', cat: 'Volatility', type: 'num', fmt: 'dec1' },
    { key: 'iv30d_1d', label: 'IV30 1D Ago', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'iv30d_1w', label: 'IV30 1W Ago', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'iv30d_1m', label: 'IV30 1M Ago', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'realized_volatility', label: 'Realized Vol', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv1', label: 'HV1 (1D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv5', label: 'HV5 (5D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv7', label: 'HV7 (7D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv14', label: 'HV14 (14D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv30', label: 'HV30 (30D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv60', label: 'HV60 (60D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv90', label: 'HV90 (90D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv180', label: 'HV180 (180D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'hv365', label: 'HV365 (365D)', cat: 'Volatility', type: 'num', fmt: 'pct' },
    { key: 'steepness_180_30', label: 'IV Steepness 180/30', cat: 'Volatility', type: 'num', fmt: 'dec2' },
    { key: 'variance_risk_premium', label: 'Variance Risk Prem', cat: 'Volatility', type: 'num', fmt: 'pctSigned' },

    // Volatility Differences & Implied Moves
    { key: 'iv30_vs_hv30', label: 'IV30 - HV30', cat: 'Volatility Differences', type: 'num', fmt: 'dec2Signed' },
    { key: 'iv30_vs_hv60', label: 'IV30 - HV60', cat: 'Volatility Differences', type: 'num', fmt: 'dec2Signed' },
    { key: 'iv30_1d_chg', label: 'IV30 1D Change', cat: 'Volatility Differences', type: 'num', fmt: 'dec2Signed' },
    { key: 'iv30_1w_chg', label: 'IV30 1W Change', cat: 'Volatility Differences', type: 'num', fmt: 'dec2Signed' },
    { key: 'iv30_1m_chg', label: 'IV30 1M Change', cat: 'Volatility Differences', type: 'num', fmt: 'dec2Signed' },
    { key: 'implied_move_1', label: 'Implied Move 1D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_1', label: 'Implied Move 1D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_5', label: 'Implied Move 5D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_5', label: 'Implied Move 5D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_7', label: 'Implied Move 7D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_7', label: 'Implied Move 7D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_14', label: 'Implied Move 14D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_14', label: 'Implied Move 14D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_30', label: 'Implied Move 30D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_30', label: 'Implied Move 30D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_60', label: 'Implied Move 60D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_60', label: 'Implied Move 60D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_90', label: 'Implied Move 90D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_90', label: 'Implied Move 90D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_180', label: 'Implied Move 180D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_180', label: 'Implied Move 180D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },
    { key: 'implied_move_365', label: 'Implied Move 365D ($)', cat: 'Volatility Differences', type: 'num', fmt: 'price' },
    { key: 'implied_move_perc_365', label: 'Implied Move 365D (%)', cat: 'Volatility Differences', type: 'num', fmt: 'pct' },

    // Options Volume & OI
    { key: 'total_option_volume', label: 'Option Volume', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_30_day_option_volume', label: 'Avg 30D Option Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'option_volume_ratio', label: 'Option Vol / 30D Avg', cat: 'Options Volume & OI', type: 'num', fmt: 'ratio' },
    { key: 'call_volume', label: 'Call Volume', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_volume', label: 'Put Volume', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_call_ratio', label: 'Put / Call Ratio', cat: 'Options Volume & OI', type: 'num', fmt: 'dec2' },
    { key: 'avg_30_day_call_volume', label: 'Avg 30D Call Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_30_day_put_volume', label: 'Avg 30D Put Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_7_day_call_volume', label: 'Avg 7D Call Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_7_day_put_volume', label: 'Avg 7D Put Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_3_day_call_volume', label: 'Avg 3D Call Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_3_day_put_volume', label: 'Avg 3D Put Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_day_option_volume', label: 'Prev 1D Option Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_2_day_option_volume', label: 'Prev 2D Option Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_3_day_option_volume', label: 'Prev 3D Option Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_4_day_option_volume', label: 'Prev 4D Option Vol', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_call_volume', label: 'Prev Call Volume', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_put_volume', label: 'Prev Put Volume', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'total_open_interest', label: 'Total Open Interest', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'call_open_interest', label: 'Call Open Interest', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_open_interest', label: 'Put Open Interest', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_call_oi', label: 'Prev Call OI', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'prev_put_oi', label: 'Prev Put OI', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_30_day_call_oi', label: 'Avg 30D Call OI', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'avg_30_day_put_oi', label: 'Avg 30D Put OI', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'call_volume_ask_side', label: 'Call Vol Ask Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'call_volume_bid_side', label: 'Call Vol Bid Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'call_volume_mid_side', label: 'Call Vol Mid Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_volume_ask_side', label: 'Put Vol Ask Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_volume_bid_side', label: 'Put Vol Bid Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },
    { key: 'put_volume_mid_side', label: 'Put Vol Mid Side', cat: 'Options Volume & OI', type: 'num', fmt: 'int' },

    // Options Flow & GEX
    { key: 'net_premium', label: 'Net Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'moneySigned' },
    { key: 'call_premium', label: 'Call Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'put_premium', label: 'Put Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'net_call_premium', label: 'Net Call Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'moneySigned' },
    { key: 'net_put_premium', label: 'Net Put Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'moneySigned' },
    { key: 'call_premium_mid_side', label: 'Call Prem Mid Side', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'put_premium_mid_side', label: 'Put Prem Mid Side', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'bullish_premium', label: 'Bullish Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'bearish_premium', label: 'Bearish Premium', cat: 'Options Flow & GEX', type: 'num', fmt: 'money' },
    { key: 'repeated_hits', label: 'Repeated Hits', cat: 'Options Flow & GEX', type: 'num', fmt: 'int' },
    { key: 'cum_dir_delta', label: 'Cum Dir Delta', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'cum_dir_gamma', label: 'Cum Dir Gamma', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'cum_dir_vega', label: 'Cum Dir Vega', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_net_gex', label: 'Net GEX', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_call_gex', label: 'Call GEX', cat: 'Options Flow & GEX', type: 'num', fmt: 'compact' },
    { key: 'gex_daily_put_gex', label: 'Put GEX', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_ratio', label: 'GEX Ratio', cat: 'Options Flow & GEX', type: 'num', fmt: 'dec2' },
    { key: 'gex_net_change', label: 'GEX Net Change', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_perc_change', label: 'GEX Change %', cat: 'Options Flow & GEX', type: 'num', fmt: 'pctSigned' },
    { key: 'gex_daily_net_delta', label: 'Net Delta Exposure', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_call_delta', label: 'Call Delta Exposure', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_put_delta', label: 'Put Delta Exposure', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_net_vanna', label: 'Net Vanna', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_call_vanna', label: 'Call Vanna', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_put_vanna', label: 'Put Vanna', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_net_charm', label: 'Net Charm', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_call_charm', label: 'Call Charm', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_daily_put_charm', label: 'Put Charm', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_gamma_per_one_percent_move_oi', label: 'GEX / 1% Move (OI)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_gamma_per_one_percent_move_vol', label: 'GEX / 1% Move (Vol)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_gamma_per_one_percent_move_dir', label: 'GEX / 1% Move (Dir)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_delta_per_one_percent_move_oi', label: 'DEX / 1% Move (OI)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_delta_per_one_percent_move_vol', label: 'DEX / 1% Move (Vol)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_vanna_per_one_percent_move_oi', label: 'Vanna / 1% Move (OI)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_vanna_per_one_percent_move_vol', label: 'Vanna / 1% Move (Vol)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_vanna_per_one_percent_move_dir', label: 'Vanna / 1% Move (Dir)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_charm_per_one_percent_move_oi', label: 'Charm / 1% Move (OI)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_charm_per_one_percent_move_vol', label: 'Charm / 1% Move (Vol)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },
    { key: 'gex_charm_per_one_percent_move_dir', label: 'Charm / 1% Move (Dir)', cat: 'Options Flow & GEX', type: 'num', fmt: 'compactSigned' },

    // Underlying Volume
    { key: 'stock_volume', label: 'Stock Volume', cat: 'Underlying Volume', type: 'num', fmt: 'compact' },
    { key: 'avg30_volume', label: 'Avg 30D Stock Vol', cat: 'Underlying Volume', type: 'num', fmt: 'compact' },
    { key: 'relative_volume', label: 'Relative Volume', cat: 'Underlying Volume', type: 'num', fmt: 'ratio' },
    { key: 'short_int', label: 'Short Interest %', cat: 'Underlying Volume', type: 'num', fmt: 'pct' },
    { key: 'etf_share_flow', label: 'ETF Share Flow', cat: 'Underlying Volume', type: 'num', fmt: 'compactSigned' },
    { key: 'reg_sho_status', label: 'Reg SHO Status', cat: 'Underlying Volume', type: 'str', fmt: 'str' },

    // Events
    { key: 'next_earnings_date', label: 'Next Earnings Date', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'days_to_earnings', label: 'Days to Earnings', cat: 'Events', type: 'num', fmt: 'int' },
    { key: 'last_earnings_date', label: 'Last Earnings Date', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'last_earnings_price', label: 'Last Earnings Price', cat: 'Events', type: 'num', fmt: 'price' },
    { key: 'er_time', label: 'Earnings Time', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'earnings_perc', label: 'Last Earnings Move %', cat: 'Events', type: 'num', fmt: 'pctSigned' },
    { key: 'rv_1d_last_12q', label: '12Q Avg Earnings Move %', cat: 'Events', type: 'num', fmt: 'pct' },
    { key: 'next_dividend_date', label: 'Next Dividend Date', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'days_to_dividend', label: 'Days to Dividend', cat: 'Events', type: 'num', fmt: 'int' },
    { key: 'latest_dividend_date', label: 'Latest Div Ex-Date', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'latest_dividend_payment_date', label: 'Latest Div Pay Date', cat: 'Events', type: 'str', fmt: 'str' },
    { key: 'latest_dividend', label: 'Latest Dividend ($)', cat: 'Events', type: 'num', fmt: 'price' },
    { key: 'ttm_dividend', label: 'TTM Dividend ($)', cat: 'Events', type: 'num', fmt: 'price' },
    { key: 'dividend_yield', label: 'Dividend Yield %', cat: 'Events', type: 'num', fmt: 'pct' },

    // Fundamental & Insiders
    { key: 'symbol', label: 'Symbol', cat: 'Fundamental', type: 'str', fmt: 'sym' },
    { key: 'full_name', label: 'Company Name', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'sector', label: 'Sector', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'industry_type', label: 'Industry', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'issue_type', label: 'Issue Type', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'is_index', label: 'Is Index', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'has_options', label: 'Has Options', cat: 'Fundamental', type: 'str', fmt: 'str' },
    { key: 'marketcap', label: 'Market Cap', cat: 'Fundamental', type: 'num', fmt: 'money' },
    { key: 'beta', label: 'Beta', cat: 'Fundamental', type: 'num', fmt: 'dec2' },
    { key: 'shares_outstanding', label: 'Shares Outstanding', cat: 'Fundamental', type: 'num', fmt: 'compact' },
    { key: 'shares_outstanding_growth_4q', label: 'Shares Growth 4Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'shares_outstanding_growth_8q', label: 'Shares Growth 8Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'shares_outstanding_growth_12q', label: 'Shares Growth 12Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'eps_growth_4q', label: 'EPS Growth 4Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'eps_growth_8q', label: 'EPS Growth 8Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'eps_growth_12q', label: 'EPS Growth 12Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'eps_growth_16q', label: 'EPS Growth 16Q %', cat: 'Fundamental', type: 'num', fmt: 'pctSigned' },
    { key: 'insider_buy_volume_3m', label: 'Insider Buy Vol 3M', cat: 'Fundamental', type: 'num', fmt: 'int' },
    { key: 'insider_sell_volume_3m', label: 'Insider Sell Vol 3M', cat: 'Fundamental', type: 'num', fmt: 'int' },
    { key: 'insider_buy_volume_6m', label: 'Insider Buy Vol 6M', cat: 'Fundamental', type: 'num', fmt: 'int' },
    { key: 'insider_sell_volume_6m', label: 'Insider Sell Vol 6M', cat: 'Fundamental', type: 'num', fmt: 'int' },
    { key: 'insider_buy_volume_12m', label: 'Insider Buy Vol 12M', cat: 'Fundamental', type: 'num', fmt: 'int' },
    { key: 'insider_sell_volume_12m', label: 'Insider Sell Vol 12M', cat: 'Fundamental', type: 'num', fmt: 'int' },

    // Technicals
    { key: 'rsi_14', label: 'RSI (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'mfi_14', label: 'MFI (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'adx_14', label: 'ADX (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'cci_14', label: 'CCI (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'willr_14', label: 'Williams %R (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'aroon_14_up', label: 'Aroon Up (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'aroon_14_down', label: 'Aroon Down (14)', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'atr_14', label: 'ATR (14)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'obv', label: 'OBV', cat: 'Technicals', type: 'num', fmt: 'compactSigned' },
    { key: 'sma_10', label: 'SMA 10', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'sma_14', label: 'SMA 14', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'sma_20', label: 'SMA 20', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'sma_50', label: 'SMA 50', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'sma_200', label: 'SMA 200', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'ema_9', label: 'EMA 9', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'ema_14', label: 'EMA 14', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'ema_20', label: 'EMA 20', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'ema_21', label: 'EMA 21', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'ema_50', label: 'EMA 50', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'macd_12_26_9', label: 'MACD', cat: 'Technicals', type: 'num', fmt: 'dec2' },
    { key: 'macd_12_26_9_signal', label: 'MACD Signal', cat: 'Technicals', type: 'num', fmt: 'dec2' },
    { key: 'macd_12_26_9_histogram', label: 'MACD Histogram', cat: 'Technicals', type: 'num', fmt: 'dec2Signed' },
    { key: 'bb_14_2_upper', label: 'Bollinger Upper (14,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'bb_14_2_middle', label: 'Bollinger Mid (14,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'bb_14_2_lower', label: 'Bollinger Lower (14,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'bb_20_2_upper', label: 'Bollinger Upper (20,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'bb_20_2_middle', label: 'Bollinger Mid (20,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'bb_20_2_lower', label: 'Bollinger Lower (20,2)', cat: 'Technicals', type: 'num', fmt: 'price' },
    { key: 'stoch_5_3_3_k', label: 'Stochastic %K', cat: 'Technicals', type: 'num', fmt: 'dec1' },
    { key: 'stoch_5_3_3_d', label: 'Stochastic %D', cat: 'Technicals', type: 'num', fmt: 'dec1' }
  ];
  const SCAN_FIELD_MAP = new Map(SCAN_FIELD_CATALOG.map(f => [f.key, f]));

  const EXAMPLE_SCANS = [
    {
      id: 'ex_unusual_opt_vol',
      name: 'Unusual Option Volume',
      description: 'Option Volume >= 1.5x 30-day average (min 2,000 contracts)',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'one_day_perc', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'option_volume_ratio', sort: 'desc', op: '>=', val: '1.5', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '2000', val2: '', show: true },
        { key: 'avg_30_day_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'sector', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_top_opt_vol',
      name: 'Top Option Volume',
      description: 'Highest total option volume today',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'one_day_perc', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'desc', op: 'none', val: '', val2: '', show: true },
        { key: 'call_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'put_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'put_call_ratio', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_high_iv',
      name: 'High Implied Volatility',
      description: 'IV30 >= 50% with active options volume (>= 1,000)',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'desc', op: '>=', val: '50', val2: '', show: true },
        { key: 'iv_rank', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '1000', val2: '', show: true },
        { key: 'next_earnings_date', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_high_ivr',
      name: 'High IV Rank (>= 60)',
      description: 'Elevated 1Y IV Rank for premium selling setups',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv_rank', sort: 'desc', op: '>=', val: '60', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30_vs_hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '1000', val2: '', show: true }
      ]
    },
    {
      id: 'ex_low_ivr',
      name: 'Low IV Rank (<= 25)',
      description: 'Compressed 1Y IV Rank for debit/long vol setups',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv_rank', sort: 'asc', op: '<=', val: '25', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '1000', val2: '', show: true }
      ]
    },
    {
      id: 'ex_rich_vol',
      name: 'IV30 > HV30 (Rich Vol)',
      description: 'Implied volatility trading above 30D realized volatility',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30_vs_hv30', sort: 'desc', op: '>', val: '0', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv_rank', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '1000', val2: '', show: true }
      ]
    },
    {
      id: 'ex_cheap_vol',
      name: 'HV30 > IV30 (Cheap Vol)',
      description: 'Realized volatility exceeding 30D implied volatility',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30_vs_hv30', sort: 'asc', op: '<', val: '0', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'hv30', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: '>=', val: '1000', val2: '', show: true }
      ]
    },
    {
      id: 'ex_earnings_7d',
      name: 'Earnings In Next 7 Days',
      description: 'Upcoming earnings reports within 0 to 7 days',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'next_earnings_date', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'days_to_earnings', sort: 'asc', op: 'range', val: '0', val2: '7', show: true },
        { key: 'er_time', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'implied_move_perc_7', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'rv_1d_last_12q', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_dividends',
      name: 'Upcoming Dividends',
      description: 'Ex-dividend dates within the next 14 days',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'next_dividend_date', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'days_to_dividend', sort: 'asc', op: 'range', val: '0', val2: '14', show: true },
        { key: 'latest_dividend', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'dividend_yield', sort: 'none', op: '>', val: '0', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_gainers',
      name: 'Biggest Gainers',
      description: 'Top 1D percentage gainers',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'one_day_perc', sort: 'desc', op: '>', val: '0', val2: '', show: true },
        { key: 'relative_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_losers',
      name: 'Biggest Losers',
      description: 'Top 1D percentage decliners',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'one_day_perc', sort: 'asc', op: '<', val: '0', val2: '', show: true },
        { key: 'relative_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_bull_flow',
      name: 'Bullish Flow Leaders',
      description: 'Highest bullish option premium today',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'bullish_premium', sort: 'desc', op: '>', val: '0', val2: '', show: true },
        { key: 'bearish_premium', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'net_premium', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'repeated_hits', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    },
    {
      id: 'ex_short_int',
      name: 'High Short Interest',
      description: 'Short Interest >= 10% of float',
      fields: [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'short_int', sort: 'desc', op: '>=', val: '10', val2: '', show: true },
        { key: 'one_day_perc', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'total_option_volume', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'iv30d', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ]
    }
  ];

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
      { id: 'wl_main', name: '', symbols: [] }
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
  let rawPrints = []; // Always sorted newest -> oldest (timestamp desc) for the active trading day
  const seenClientIds = new Set();
  let rawAlerts = []; // Flow alerts (RepeatedHits) for active trading day
  const seenAlertIds = new Set();
  const rhTradeMap = new Map(); // tradeId -> rhInfo
  let activeView = 'tape'; // 'tape' | 'rh'
  let renderedRowCount = RENDER_CHUNK;
  let lastMatchedCache = [];
  let pausedQueue = [];
  let livePrices = {};
  let prevCloses = {};
  let autoScroll = true;
  let sortCol = 'time'; // Default sort: time descending (most recent at top -> backwards to start of day)
  let sortDir = 'desc';
  let rhSortCol = 'time'; // Default sort: latest repeated hit at top
  let rhSortDir = 'desc';
  let dockSortCol = 'totVol'; // LiveVol style: 'totVol' | 'symbol' | 'last' | 'change'
  let dockSortDir = 'desc';
  let openDockQtySymbol = null;
  let openDockAlertSymbol = null;
  let activeMoveAlerts = {};
  let symbolStatsCache = { valid: false, stats: {} };
  let lastUndo = null;
  let wlModalMode = 'new'; // 'new' | 'rename'
  let colSearchQuery = '';
  let optColSearchQuery = '';
  let toastTimer = null;
  let configSaveTimer = null;
  let symbolFocusTimer = null;
  let audioCtx = null;

  function loadPrefs() {
    const defaults = {
      schemaVersion: PREFS_SCHEMA_VERSION,
      symbolSearch: '',
      type: 'ALL',
      sweepsOnly: false,
      showDimmed: false,
      rhOnly: false,
      rhSoundEnabled: true,
      rhThreshold: 250000,
      soundEnabled: false,
      maxRows: 0, // 0 = All Day (from most recent back to start of trading day)
      dockOpen: true,
      quoteBoxSymbol: '',
      quoteBoxCollapsed: false,
      visibleCols: [...DEFAULT_COL_KEYS],
      optVisibleCols: [...DEFAULT_OPT_COL_KEYS],
      optCallCols: [...DEFAULT_OPT_CALL_COLS],
      optPutCols: [...DEFAULT_OPT_PUT_COLS],
      rhColOrder: [...DEFAULT_RH_COL_KEYS],
      vcRange: '2Y',
      vcEnabled: [...VC_DEFAULT_ENABLED],
      vcColors: { ...VC_DEFAULT_COLORS },
      vcComparisons: [],
      customScans: [],
      activeScanId: EXAMPLE_SCANS[0].id,
      tsColOrder: [...DEFAULT_TS_COL_KEYS]
    };
    try {
      const parsed = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
      const merged = { ...defaults, ...parsed };
      if ((parsed.schemaVersion || 0) < PREFS_SCHEMA_VERSION) {
        merged.maxRows = 0;
        merged.schemaVersion = PREFS_SCHEMA_VERSION;
      }
      if (![0, 250, 500, 1000].includes(Number(merged.maxRows))) {
        merged.maxRows = 0;
      } else {
        merged.maxRows = Number(merged.maxRows);
      }
      if (Array.isArray(merged.visibleCols)) {
        const cleaned = merged.visibleCols.filter(k => VALID_COL_KEYS.has(k));
        merged.visibleCols = cleaned.length >= 3 ? cleaned : [...DEFAULT_COL_KEYS];
      } else {
        merged.visibleCols = [...DEFAULT_COL_KEYS];
      }
      if (!merged.visibleCols.includes('rh')) {
        const timeIdx = merged.visibleCols.indexOf('time');
        if (timeIdx !== -1) merged.visibleCols.splice(timeIdx + 1, 0, 'rh');
        else merged.visibleCols.unshift('rh');
      }
      if (Array.isArray(merged.optVisibleCols)) {
        const cleanedOpt = merged.optVisibleCols.filter(k => VALID_OPT_COL_KEYS.has(k));
        merged.optVisibleCols = cleanedOpt.length >= 1 ? cleanedOpt : [...DEFAULT_OPT_COL_KEYS];
      } else {
        merged.optVisibleCols = [...DEFAULT_OPT_COL_KEYS];
      }
      if (Array.isArray(parsed.optCallCols)) {
        const cleanedCall = parsed.optCallCols.filter(k => VALID_OPT_COL_KEYS.has(k));
        merged.optCallCols = cleanedCall.length >= 1 ? cleanedCall : [...DEFAULT_OPT_CALL_COLS];
      } else {
        merged.optCallCols = [...DEFAULT_OPT_CALL_COLS];
      }
      if (Array.isArray(parsed.optPutCols)) {
        const cleanedPut = parsed.optPutCols.filter(k => VALID_OPT_COL_KEYS.has(k));
        merged.optPutCols = cleanedPut.length >= 1 ? cleanedPut : [...DEFAULT_OPT_PUT_COLS];
      } else {
        merged.optPutCols = [...DEFAULT_OPT_PUT_COLS];
      }
      if (Array.isArray(parsed.rhColOrder)) {
        const cleanedRh = parsed.rhColOrder.filter(k => VALID_RH_COL_KEYS.has(k));
        merged.rhColOrder = cleanedRh.length >= 1 ? cleanedRh : [...DEFAULT_RH_COL_KEYS];
      } else {
        merged.rhColOrder = [...DEFAULT_RH_COL_KEYS];
      }
      if (!VC_VALID_RANGES.has(merged.vcRange)) {
        merged.vcRange = '2Y';
      }
      if (Array.isArray(parsed.vcEnabled)) {
        merged.vcEnabled = Array.from(new Set(parsed.vcEnabled.filter(k => VC_VALID_TERMS.has(k))));
      } else {
        merged.vcEnabled = [...VC_DEFAULT_ENABLED];
      }
      merged.vcColors = { ...VC_DEFAULT_COLORS, ...(parsed.vcColors && typeof parsed.vcColors === 'object' ? parsed.vcColors : {}) };
      if (Array.isArray(parsed.vcComparisons)) {
        merged.vcComparisons = parsed.vcComparisons
          .filter(c => c && c.symbol && c.key && VC_VALID_TERMS.has(c.key))
          .slice(0, 12);
      } else {
        merged.vcComparisons = [];
      }
      if (Array.isArray(parsed.customScans)) {
        merged.customScans = parsed.customScans.filter(s => s && s.id && s.name && Array.isArray(s.fields));
      } else {
        merged.customScans = [];
      }
      if (!merged.activeScanId) merged.activeScanId = EXAMPLE_SCANS[0].id;
      if (Array.isArray(parsed.tsColOrder)) {
        const cleanedTs = parsed.tsColOrder.filter(k => VALID_TS_COL_KEYS.has(k));
        merged.tsColOrder = cleanedTs.length >= 1 ? cleanedTs : [...DEFAULT_TS_COL_KEYS];
      } else {
        merged.tsColOrder = [...DEFAULT_TS_COL_KEYS];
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
      name: '',
      symbols: serverConfig.portfolio || []
    }];
  }

  function getActiveWatchlist() {
    const lists = getWatchlists();
    return lists.find(w => w.id === serverConfig.activeWatchlistId) || lists[0];
  }

  function isWatchlistNamed(wl) {
    return Boolean(wl && String(wl.name || '').trim().length > 0);
  }

  function getWatchlistDisplayName(wl, idx = null) {
    if (isWatchlistNamed(wl)) return String(wl.name).trim();
    const lists = getWatchlists();
    if (lists.length > 1) {
      const pos = idx !== null ? idx : Math.max(0, lists.findIndex(w => w.id === wl?.id));
      return `Untitled Watchlist ${pos + 1}`;
    }
    return 'Watchlist';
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

    const metric = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
    const passesVolume = metric >= rule.threshold;
    if (!passesVolume && !prefs.showDimmed) {
      return { visible: false, passesVolume: false, rule };
    }
    if (prefs.rhOnly) {
      const isRh = Boolean(p.rh || rhTradeMap.has(p.id));
      if (!isRh) return { visible: false, passesVolume: false, rule };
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

  function playRhAlertSound(rhType) {
    if (!prefs.rhSoundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      if (rhType === 'ascending') {
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5
      } else if (rhType === 'descending') {
        osc.frequency.setValueAtTime(880, now); // A5
        osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.15); // D5
      } else {
        osc.frequency.setValueAtTime(659.25, now); // E5
        osc.frequency.setValueAtTime(659.25, now + 0.15);
      }
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch { /* ignore */ }
  }

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const els = {
    tabTape: $('tab-tape'),
    tabTs: $('tab-ts'),
    tabRh: $('tab-rh'),
    tabRhCount: $('tab-rh-count'),
    tabOptions: $('tab-options'),
    tabPricer: $('tab-pricer'),
    tabOpportunities: $('tab-opportunities'),
    tabOppCount: $('tab-opp-count'),
    tabVolChart: $('tab-vol-chart'),
    tabScanner: $('tab-scanner'),
    tabNews: $('tab-news'),
    tabNewsCount: $('tab-news-count'),
    tabFundamentals: $('tab-fundamentals'),

    oppMain: $('opportunities-main'),
    btnOppPause: $('btn-opp-pause'),
    btnOppScanOnce: $('btn-opp-scan-once'),
    btnOppAutoLoop: $('btn-opp-auto-loop'),
    btnOppReverifyStale: $('btn-opp-reverify-stale'),
    oppMaxExp: $('opp-max-exp'),
    oppScanStatus: $('opp-scan-status'),
    oppSymPicker: $('opp-sym-picker'),
    btnOppSymPicker: $('btn-opp-sym-picker'),
    oppSymTriggerLabel: $('opp-sym-trigger-label'),
    oppSymPopover: $('opp-sym-popover'),
    oppSymSearch: $('opp-sym-search'),
    btnOppSymAll: $('btn-opp-sym-all'),
    btnOppSymNone: $('btn-opp-sym-none'),
    btnOppSymClose: $('btn-opp-sym-close'),
    oppSymMeta: $('opp-sym-meta'),
    oppSymList: $('opp-sym-list'),
    oppActiveChips: $('opp-active-chips'),
    oppMinEdge: $('opp-min-edge'),
    oppMinDelta: $('opp-min-delta'),
    oppHideCabinet: $('opp-hide-cabinet'),
    oppHideStale: $('opp-hide-stale'),
    oppSortSelect: $('opp-sort-select'),
    oppSummaryCounts: $('opp-summary-counts'),
    oppTbody: $('opp-tbody'),

    pricerMain: $('pricer-main'),
    prSymForm: $('pr-sym-form'),
    prSymInput: $('pr-sym-input'),
    prUlSym: $('pr-ul-sym'),
    prUlChg: $('pr-ul-chg'),
    prUlQfb: $('pr-ul-qfb'),
    prUlFbid: $('pr-ul-fbid'),
    prUlValpr: $('pr-ul-valpr'),
    prUlFask: $('pr-ul-fask'),
    prUlQfa: $('pr-ul-qfa'),
    prUlFwd: $('pr-ul-fwd'),
    prUlFwdDiff: $('pr-ul-fwd-diff'),
    prUlFwdWrap: $('pr-ul-fwd-wrap'),
    prUlFwdDiffWrap: $('pr-ul-fwd-diff-wrap'),
    prUlLast: $('pr-ul-last'),
    prUlHigh: $('pr-ul-high'),
    prUlLow: $('pr-ul-low'),
    prUlVol: $('pr-ul-vol'),
    prUlPos: $('pr-ul-pos'),
    prLoadingBadge: $('pr-loading-badge'),
    prConfBadge: $('pr-conf-badge'),
    prHtbBadge: $('pr-htb-badge'),
    prTheoMode: $('pr-theo-mode'),
    prStrikesSelect: $('pr-strikes-select'),
    btnPrRec: $('btn-pr-rec'),
    btnPrSkew: $('btn-pr-skew'),
    btnPrRefresh: $('btn-pr-refresh'),
    prSkewDrawer: $('pr-skew-drawer'),
    prSkewExpSelect: $('pr-skew-exp-select'),
    prSkewPinnedBadge: $('pr-skew-pinned-badge'),
    prSkewCanvasWrap: $('pr-skew-canvas-wrap'),
    prSkewCanvas: $('pr-skew-canvas'),
    prSkewEmpty: $('pr-skew-empty'),
    prScroll: $('pr-scroll'),
    prTbody: $('pr-tbody'),
    prEmpty: $('pr-empty'),
    prRiskPanel: $('pr-risk-panel'),
    prRiskHead: $('pr-risk-head'),
    prRiskChevron: $('pr-risk-chevron'),
    prRiskSummary: $('pr-risk-summary'),
    btnPrClearPos: $('btn-pr-clear-pos'),
    btnPrClearLeans: $('btn-pr-clear-leans'),
    prRiskTbody: $('pr-risk-tbody'),
    prExpButtons: $('pr-exp-buttons'),
    btnPrRiskToggle: $('btn-pr-risk-toggle'),
    btnPrExpParams: $('btn-pr-exp-params'),
    btnPrIr: $('btn-pr-ir'),
    btnPrDiv: $('btn-pr-div'),
    prTickerStrip: $('pr-ticker-strip'),
    prExpPanel: $('pr-exp-panel'),
    prExpHead: $('pr-exp-head'),
    prExpChevron: $('pr-exp-chevron'),
    prExpSummary: $('pr-exp-summary'),
    prExpBody: $('pr-exp-body'),
    prExpParamsTbody: $('pr-exp-params-tbody'),
    btnPrExpReset: $('btn-pr-exp-reset'),
    btnPrExpApply: $('btn-pr-exp-apply'),
    modalPrIr: $('modal-pr-ir'),
    prIrMeta: $('pr-ir-meta'),
    prIrTbody: $('pr-ir-tbody'),
    btnPrIrSave: $('btn-pr-ir-save'),
    modalPrDiv: $('modal-pr-div'),
    prDivTitle: $('pr-div-title'),
    prDivTbody: $('pr-div-tbody'),
    btnPrDivAdd: $('btn-pr-div-add'),
    btnPrDivSave: $('btn-pr-div-save'),
    tabWatchlist: $('tab-watchlist'),
    tabWatchlistLabel: $('tab-watchlist-label'),
    tabWatchlistCount: $('tab-watchlist-count'),
    tapeToolbar: document.querySelector('.tape-toolbar'),

    fundMain: $('fund-main'),
    fundSymForm: $('fund-sym-form'),
    fundSymInput: $('fund-sym-input'),
    fundCompanyName: $('fund-company-name'),
    fundSectorBadge: $('fund-sector-badge'),
    fundLoadingBadge: $('fund-loading-badge'),
    btnFundRefresh: $('btn-fund-refresh'),
    fundEmpty: $('fund-empty'),
    fundContent: $('fund-content'),
    fundMetricsGrid: $('fund-metrics-grid'),
    fundLinks: $('fund-links'),
    fundRatiosGrid: $('fund-ratios-grid'),
    fundDescription: $('fund-description'),
    fundEarnNext: $('fund-earn-next'),
    fundEarnTbody: $('fund-earn-tbody'),
    fundDivSummary: $('fund-div-summary'),
    fundDivTbody: $('fund-div-tbody'),
    fundFinThead: $('fund-fin-thead'),
    fundFinTbody: $('fund-fin-tbody'),
    fundAnalystCount: $('fund-analyst-count'),
    fundAnalystTbody: $('fund-analyst-tbody'),
    fundInstCount: $('fund-inst-count'),
    fundInstTbody: $('fund-inst-tbody'),

    newsMain: $('news-main'),
    btnNewsScopePortfolio: $('btn-news-scope-portfolio'),
    btnNewsScopeSymbol: $('btn-news-scope-symbol'),
    btnNewsScopeAll: $('btn-news-scope-all'),
    newsSymbolInput: $('news-symbol-input'),
    btnNewsGo: $('btn-news-go'),
    newsSearchInput: $('news-search-input'),
    newsMajorOnly: $('news-major-only'),
    newsLivePill: $('news-live-pill'),
    newsCount: $('news-count'),
    btnNewsRefresh: $('btn-news-refresh'),
    newsTbody: $('news-tbody'),
    newsEmpty: $('news-empty'),
    newsEmptyTitle: $('news-empty-title'),
    newsEmptySub: $('news-empty-sub'),

    tsMain: $('ts-main'),
    tsSymForm: $('ts-sym-form'),
    tsSymInput: $('ts-sym-input'),
    tsContractPicker: $('ts-contract-picker'),
    btnTsContractTrigger: $('btn-ts-contract-trigger'),
    tsContractLabel: $('ts-contract-label'),
    tsContractPopover: $('ts-contract-popover'),
    tsCpExpiry: $('ts-cp-expiry'),
    tsCpStrike: $('ts-cp-strike'),
    btnTsCpRefresh: $('btn-ts-cp-refresh'),
    tsCpSelectedPreview: $('ts-cp-selected-preview'),
    btnTsCpAll: $('btn-ts-cp-all'),
    tsCpTbody: $('ts-cp-tbody'),
    tsDateInput: $('ts-date-input'),
    btnTsToday: $('btn-ts-today'),
    tsDisplaySelect: $('ts-display-select'),
    tsMinQty: $('ts-min-qty'),
    tsLoadingBadge: $('ts-loading-badge'),
    tsCountBadge: $('ts-count-badge'),
    btnTsRefresh: $('btn-ts-refresh'),
    btnTsExport: $('btn-ts-export'),
    tsScroll: $('ts-scroll'),
    tsThead: $('ts-thead'),
    tsTbody: $('ts-tbody'),
    tsEmpty: $('ts-empty'),
    btnTsPrev: $('btn-ts-prev'),
    tsTimeReadout: $('ts-time-readout'),
    tsTimeSlider: $('ts-time-slider'),
    btnTsAllDay: $('btn-ts-all-day'),
    btnTsNext: $('btn-ts-next'),

    scannerMain: $('scanner-main'),
    btnScanNew: $('btn-scan-new'),
    scanCustomList: $('scan-custom-list'),
    btnScanExToggle: $('btn-scan-ex-toggle'),
    scanExArrow: $('scan-ex-arrow'),
    scanExampleList: $('scan-example-list'),
    scanActiveTitle: $('scan-active-title'),
    scanActiveDesc: $('scan-active-desc'),
    scanLoadingBadge: $('scan-loading-badge'),
    scanTotalCount: $('scan-total-count'),
    btnScanEdit: $('btn-scan-edit'),
    btnScanClone: $('btn-scan-clone'),
    btnScanRun: $('btn-scan-run'),
    btnScanExport: $('btn-scan-export'),
    scanScroll: $('scan-scroll'),
    scanThead: $('scan-thead'),
    scanTbody: $('scan-tbody'),
    scanEmpty: $('scan-empty'),
    modalScanConstructor: $('modal-scan-constructor'),
    scName: $('sc-name'),
    scDesc: $('sc-desc'),
    scFieldSearch: $('sc-field-search'),
    scFieldTree: $('sc-field-tree'),
    scFieldsBody: $('sc-fields-body'),
    scPreviewThead: $('sc-preview-thead'),
    scPreviewTbody: $('sc-preview-tbody'),
    scPreviewEmpty: $('sc-preview-empty'),
    scPreviewCount: $('sc-preview-count'),
    btnScPreview: $('btn-sc-preview'),
    btnScSave: $('btn-sc-save'),

    volChartMain: $('vol-chart-main'),
    vcRangeSelect: $('vc-range-select'),
    btnVcStudies: $('btn-vc-studies'),
    vcSymForm: $('vc-sym-form'),
    vcSymInput: $('vc-sym-input'),
    vcLoadingBadge: $('vc-loading-badge'),
    btnVcRefresh: $('btn-vc-refresh'),
    btnVcExport: $('btn-vc-export'),
    vcStage: $('vc-stage'),
    vcCanvas: $('vc-canvas'),
    vcLegend: $('vc-legend'),
    vcHoverDate: $('vc-hover-date'),
    vcStudiesModal: $('vc-studies-modal'),
    vcStudiesClose: $('vc-studies-close'),
    vcSeriesGrid: $('vc-series-grid'),
    vcCompareForm: $('vc-compare-form'),
    vcCmpSym: $('vc-cmp-sym'),
    vcCmpColor: $('vc-cmp-color'),
    vcCmpTypeIv: $('vc-cmp-type-iv'),
    vcCmpTypeHv: $('vc-cmp-type-hv'),
    vcCmpTerm: $('vc-cmp-term'),
    vcCmpAdd: $('vc-cmp-add'),
    vcCmpList: $('vc-cmp-list'),
    vcEmpty: $('vc-empty'),

    optionsMain: $('options-main'),
    optTermRibbon: $('opt-term-ribbon'),
    btnOptColumns: $('btn-opt-columns'),
    btnOptExpand: $('btn-opt-expand'),
    btnOptCollapse: $('btn-opt-collapse'),
    optStrikesSelect: $('opt-strikes-select'),
    optExpFilter: $('opt-exp-filter'),
    optSymForm: $('opt-sym-form'),
    optSymInput: $('opt-sym-input'),
    optLoadingBadge: $('opt-loading-badge'),
    btnOptSkewToggle: $('btn-opt-skew-toggle'),
    optSkewPanel: $('opt-skew-panel'),
    optSkewExpSelect: $('opt-skew-exp-select'),
    btnOptSkewAxis: $('btn-opt-skew-axis'),
    optSkewConfBadge: $('opt-skew-conf-badge'),
    optSkewHtbBadge: $('opt-skew-htb-badge'),
    optSkewMetrics: $('opt-skew-metrics'),
    optSkewCanvasWrap: $('opt-skew-canvas-wrap'),
    optSkewCanvas: $('opt-skew-canvas'),
    optSkewTooltip: $('opt-skew-tooltip'),
    optSkewEmpty: $('opt-skew-empty'),
    btnOptRefresh: $('btn-opt-refresh'),
    btnOptExport: $('btn-opt-export'),
    optSpotSym: $('opt-spot-sym'),
    optSpotPrice: $('opt-spot-price'),
    optSpotChg: $('opt-spot-chg'),
    optExpSummary: $('opt-exp-summary'),
    optScroll: $('opt-scroll'),
    optThead: $('opt-thead'),
    optTbody: $('opt-tbody'),
    optEmpty: $('opt-empty'),
    optSplitResizer: $('opt-split-resizer'),
    optTradesDrawer: $('opt-trades-drawer'),
    optTdContract: $('opt-td-contract'),
    btnOptTdRefresh: $('btn-opt-td-refresh'),
    btnOptTdClose: $('btn-opt-td-close'),
    optTdMinQty: $('opt-td-min-qty'),
    optTdStatus: $('opt-td-status'),
    btnOptTdExport: $('btn-opt-td-export'),
    optTdTbody: $('opt-td-tbody'),
    optTdEmpty: $('opt-td-empty'),
    popOptColumns: $('popover-opt-columns'),
    optColsActiveCount: $('opt-cols-active-count'),
    btnOptColsDefault: $('btn-opt-cols-default'),
    btnOptColsAll: $('btn-opt-cols-all'),
    optColsSearch: $('opt-cols-search'),
    optColsChecklist: $('opt-cols-checklist'),
    btnBackfill: $('btn-backfill'),
    backfillWindow: $('backfill-window'),
    btnTestPrint: $('btn-test-print'),
    btnSound: $('btn-sound'),
    btnStatus: $('btn-status'),
    statusText: $('status-text'),
    statusRate: $('status-rate'),
    btnFeedPause: $('btn-feed-pause'),
    feedPauseIcon: $('feed-pause-icon'),
    feedPauseText: $('feed-pause-text'),
    btnLogout: $('btn-logout'),

    errorStrip: $('error-strip'),
    errorStripText: $('error-strip-text'),
    btnErrRest: $('btn-err-rest'),
    btnErrSettings: $('btn-err-settings'),

    btnColumns: $('btn-columns'),
    scopeSymbol: $('scope-symbol'),
    scopeWatchlist: $('scope-watchlist'),

    watchlistScopeControls: $('watchlist-scope-controls'),
    toolbarWatchlistSelect: $('toolbar-watchlist-select'),
    btnTbNameWl: $('btn-tb-name-wl'),
    btnTbNewWl: $('btn-tb-new-wl'),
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

    btnDimmed: $('btn-dimmed'),
    btnRhOnly: $('btn-rh-only'),
    btnAutoscroll: $('btn-autoscroll'),
    autoscrollTrack: $('autoscroll-track'),
    queuedCount: $('queued-count'),
    rowsSelect: $('rows-select'),
    btnClearTape: $('btn-clear-tape'),
    btnExportCsv: $('btn-export-csv'),

    btnTbSaveWl: $('btn-tb-save-wl'),
    quoteBox: $('quote-box'),
    qbForm: $('qb-form'),
    qbInput: $('qb-input'),
    qbSearchBtn: $('qb-search-btn'),
    qbIdentity: document.querySelector('#quote-box .qb-identity'),
    qbSym: $('qb-sym'),
    qbName: $('qb-name'),
    qbWatchBtn: $('qb-watch-btn'),
    qbRefreshBtn: $('qb-refresh-btn'),
    qbCollapseBtn: $('qb-collapse-btn'),
    qbBody: $('qb-body'),
    qbStatus: $('qb-status'),
    qbLast: $('qb-last'),
    qbChgWrap: $('qb-chg-wrap'),
    qbVolLbl: $('qb-vol-lbl'),
    qbVol: $('qb-vol'),
    qbBid: $('qb-bid'),
    qbAsk: $('qb-ask'),
    qbNbboSize: $('qb-nbbo-size'),
    qbIv30: $('qb-iv30'),
    qbIv30ChgWrap: $('qb-iv30-chg-wrap'),
    qbIvr: $('qb-ivr'),
    qbIv60: $('qb-iv60'),
    qbIv90: $('qb-iv90'),
    qbHv10: $('qb-hv10'),
    qbHv20: $('qb-hv20'),
    qbHv30: $('qb-hv30'),
    qbHv60: $('qb-hv60'),
    qbSector: $('qb-sector'),
    qbEarnings: $('qb-earnings'),
    qbDividend: $('qb-dividend'),

    dock: $('watchlist-dock'),
    dockWlHeading: $('dock-wl-heading'),
    dockWlSwitcherRow: $('dock-wl-switcher-row'),
    dockWatchlistSelect: $('dock-watchlist-select'),
    btnWlSave: $('btn-wl-save'),
    btnWlNew: $('btn-wl-new'),
    btnWlDelete: $('btn-wl-delete'),
    dockNameForm: $('dock-name-form'),
    dockWlNameInput: $('dock-wl-name-input'),
    btnDockSaveName: $('btn-dock-save-name'),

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

    tapeMain: $('tape-main'),
    tapeScroll: $('tape-scroll'),
    tapeThead: $('tape-thead'),
    tapeTbody: $('tape-tbody'),
    tapeEmpty: $('tape-empty'),

    rhMain: $('rh-main'),
    btnRhColumns: $('btn-rh-columns'),
    rhThresholdInput: $('rh-threshold-input'),
    btnRhSound: $('btn-rh-sound'),
    btnClearRh: $('btn-clear-rh'),
    btnExportRhCsv: $('btn-export-rh-csv'),
    rhScroll: $('rh-scroll'),
    rhThead: $('rh-thead'),
    rhTbody: $('rh-tbody'),
    rhEmpty: $('rh-empty'),
    rhPopupContainer: $('rh-popup-container'),
    popRhColumns: $('popover-rh-columns'),
    rhColsActiveCount: $('rh-cols-active-count'),
    btnRhColsAll: $('btn-rh-cols-all'),
    btnRhColsDefault: $('btn-rh-cols-default'),
    rhColsChecklist: $('rh-cols-checklist'),
    optColTabCalls: $('opt-col-tab-calls'),
    optColTabPuts: $('opt-col-tab-puts'),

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

    modalWatchlist: $('modal-watchlist'),
    wlModalTitle: $('wl-modal-title'),
    wlModalSub: $('wl-modal-sub'),
    wlModalForm: $('wl-modal-form'),
    wlModalName: $('wl-modal-name'),
    wlModalSeedRow: $('wl-modal-seed-row'),
    wlModalCopyLabel: $('wl-modal-copy-label'),
    wlModalSubmit: $('wl-modal-submit'),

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
    if (els.popRhColumns) els.popRhColumns.classList.add('hidden');
    if (els.popOptColumns) els.popOptColumns.classList.add('hidden');
    if (els.vcStudiesModal) els.vcStudiesModal.classList.add('hidden');
    els.popQty.classList.add('hidden');
  }

  function openModal(el) { closePopovers(); el.classList.remove('hidden'); }
  function closeModal(el) { el.classList.add('hidden'); }

  const dockBackdrop = $('dock-backdrop');
  if (dockBackdrop) {
    dockBackdrop.addEventListener('click', () => setDockOpen(false));
  }

  function setDockOpen(open) {
    prefs.dockOpen = open;
    savePrefs();
    els.dock.classList.toggle('hidden', !open);
    if (dockBackdrop) dockBackdrop.classList.toggle('hidden', !open);
    els.tabWatchlist.classList.toggle('active', open);
    els.tabTape.classList.toggle('active', activeView === 'tape');
    if (els.tabRh) els.tabRh.classList.toggle('active', activeView === 'rh');
    if (els.tabOptions) els.tabOptions.classList.toggle('active', activeView === 'options');
    if (els.tabPricer) els.tabPricer.classList.toggle('active', activeView === 'pricer');
    if (els.tabOpportunities) els.tabOpportunities.classList.toggle('active', activeView === 'opportunities');
    if (els.tabVolChart) els.tabVolChart.classList.toggle('active', activeView === 'vol-chart');
    if (els.tabScanner) els.tabScanner.classList.toggle('active', activeView === 'scanner');
    if (els.tabTs) els.tabTs.classList.toggle('active', activeView === 'ts');
  }

  const PORTFOLIO_STORAGE_KEY = 'options_ticker_saved_watchlists_v1';

  function backupWatchlistsToStorage() {
    try {
      const payload = {
        watchlists: serverConfig.watchlists,
        activeWatchlistId: serverConfig.activeWatchlistId,
        portfolio: serverConfig.portfolio,
        defaultVolume: serverConfig.defaultVolume,
        volumeBasis: serverConfig.volumeBasis
      };
      localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(payload));
    } catch {}
  }

  function getStorageWatchlistsBackup() {
    try {
      const raw = localStorage.getItem(PORTFOLIO_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  // Server Config Persistence
  async function persistServerConfig(partial, immediate = true) {
    serverConfig = { ...serverConfig, ...partial };
    backupWatchlistsToStorage();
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
          backupWatchlistsToStorage();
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

  function updatePauseButton() {
    const isPaused = Boolean(serverConfig.feedPaused || uwStatus.feedPaused || uwStatus.status === 'paused');
    if (els.btnFeedPause) {
      els.btnFeedPause.classList.toggle('is-paused', isPaused);
      if (isPaused) {
        if (els.feedPauseIcon) els.feedPauseIcon.textContent = '▶';
        if (els.feedPauseText) els.feedPauseText.textContent = 'Resume';
        els.btnFeedPause.title = 'Resume receiving live data from Unusual Whales API';
      } else {
        if (els.feedPauseIcon) els.feedPauseIcon.textContent = '⏸';
        if (els.feedPauseText) els.feedPauseText.textContent = 'Pause';
        els.btnFeedPause.title = 'Pause receiving live data from Unusual Whales API';
      }
    }
  }

  // Render UW Connection Status
  function renderStatus() {
    const mode = uwStatus.mode || serverConfig.mode;
    const st = uwStatus.status;
    const isPaused = Boolean(serverConfig.feedPaused || uwStatus.feedPaused || st === 'paused');
    let cls = 'sim';
    let label = 'Demo · Sim';

    if (isPaused) {
      cls = 'paused';
      label = 'Feed · Paused';
    } else if (mode === 'ws') {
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
    els.statusRate.textContent = isPaused ? 'Paused' : ((mode !== 'sim' && st === 'connected') ? `${uwStatus.msgsPerSec || 0}/s` : '');
    updatePauseButton();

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
    const wlNamed = isWatchlistNamed(activeWl);
    const wlDisplay = getWatchlistDisplayName(activeWl);
    const portfolio = serverConfig.portfolio || [];
    const activePort = portfolio.filter(p => p.enabled !== false);
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined).length;
    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);

    els.defaultVolInput.value = serverConfig.defaultVolume;
    if (els.volumeBasisSelect) els.volumeBasisSelect.value = serverConfig.volumeBasis;
    els.popDefaultVol.value = serverConfig.defaultVolume;
    els.popVolBasis.value = serverConfig.volumeBasis;
    els.rowsSelect.value = String(prefs.maxRows);
    els.tapeSearch.value = prefs.symbolSearch;
    els.btnSound.textContent = prefs.rhSoundEnabled ? '🔊' : '🔇';
    els.btnSound.title = prefs.rhSoundEnabled ? 'Repeated hits alert sounds ON (click to mute)' : 'Repeated hits alert sounds MUTED (click to enable)';
    els.btnDimmed.classList.toggle('active', prefs.showDimmed);
    els.btnColumns.textContent = `COLUMNS (${prefs.visibleCols.length})`;

    // Scope buttons: SYMBOL | <Named Watchlist or WATCHLIST>
    els.scopeSymbol.classList.toggle('active', symMode);
    els.scopeWatchlist.classList.toggle('active', !symMode);
    els.scopeWatchlist.textContent = wlNamed ? wlDisplay : 'WATCHLIST';
    els.symbolScopeControls.classList.toggle('hidden', !symMode);
    els.watchlistScopeControls.classList.toggle('hidden', symMode);

    // Watchlist dropdowns (top toolbar + left dock)
    const wlOptionsHtml = watchlists.map((w, i) => {
      const cnt = (w.symbols || []).length;
      const sel = w.id === activeWl.id ? 'selected' : '';
      return `<option value="${escHtml(w.id)}" ${sel}>${escHtml(getWatchlistDisplayName(w, i))} (${cnt})</option>`;
    }).join('');
    els.toolbarWatchlistSelect.innerHTML = wlOptionsHtml;
    els.toolbarWatchlistSelect.classList.toggle('hidden', watchlists.length <= 1 && !wlNamed);
    els.dockWatchlistSelect.innerHTML = wlOptionsHtml;
    els.dockWlSwitcherRow.classList.toggle('hidden', watchlists.length <= 1);
    els.btnWlDelete.classList.toggle('hidden', watchlists.length <= 1);

    // Dock Watchlist Name Heading & Input
    els.dockWlHeading.textContent = wlNamed ? wlDisplay : 'Current Watchlist';
    if (document.activeElement !== els.dockWlNameInput) {
      els.dockWlNameInput.value = activeWl.name || '';
    }
    els.btnDockSaveName.textContent = wlNamed ? 'Rename' : 'Save Name';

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

    // Filter chips
    let filterCount = 1; // Always scoped to either SYMBOL or WATCHLIST
    if (symMode) {
      els.chipSymbolLabel.textContent = 'SYMBOL';
      els.chipSymbolVal.textContent = focused ? `= ${focused}` : 'Type or pick...';
      els.chipSymbolClear.classList.remove('hidden');
      els.chipSymbolClear.title = 'Return to Watchlist view';
    } else if (prefs.symbolSearch) {
      els.chipSymbolLabel.textContent = 'WATCHLIST';
      els.chipSymbolVal.textContent = `${wlDisplay} (~${prefs.symbolSearch})`;
      els.chipSymbolClear.classList.remove('hidden');
      els.chipSymbolClear.title = 'Clear watchlist filter';
    } else {
      els.chipSymbolLabel.textContent = 'WATCHLIST';
      els.chipSymbolVal.textContent = `${wlDisplay} (${activePort.length})`;
      els.chipSymbolClear.classList.add('hidden');
    }

    const basisShort = serverConfig.volumeBasis === 'volume' ? 'VOL' : 'QTY';
    els.chipQtyLabel.textContent = basisShort;
    const ovrSuffix = ovrCount > 0 ? ` · ${ovrCount} ovr` : '';
    els.chipQtyVal.textContent = `≥ ${Number(serverConfig.defaultVolume || 0).toLocaleString()}${ovrSuffix}`;
    if (serverConfig.defaultVolume > 0 || ovrCount > 0) filterCount++;
    if (prefs.rhOnly) filterCount++;

    els.btnDimmed.classList.toggle('active', Boolean(prefs.showDimmed));
    if (els.btnRhOnly) {
      els.btnRhOnly.classList.toggle('active', Boolean(prefs.rhOnly));
    }
    if (els.rhThresholdInput && document.activeElement !== els.rhThresholdInput) {
      els.rhThresholdInput.value = prefs.rhThreshold || 250000;
    }
    updateRhSoundButton();
    updateRhTabBadge();

    els.filtersCount.textContent = filterCount;
    els.tabWatchlistLabel.textContent = wlNamed ? wlDisplay : 'Watchlist';
    els.tabWatchlistCount.textContent = `${portfolio.length}`;
    els.footOvr.textContent = `${ovrCount} override${ovrCount === 1 ? '' : 's'}`;
  }

  // Render Table Header (preserves custom right-click-dragged prefs.visibleCols order)
  function renderTableHeader() {
    const colMap = new Map(ALL_COLUMNS.map(c => [c.key, c]));
    const cols = prefs.visibleCols.map(k => colMap.get(k)).filter(Boolean);
    const hasQtyRule = serverConfig.defaultVolume > 0 || (serverConfig.portfolio || []).some(p => p.volumeOverride !== null);

    const funnelSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>`;

    els.tapeThead.innerHTML = `<tr>${cols.map(col => {
      const isSort = sortCol === col.key;
      const sortArrow = isSort ? (sortDir === 'desc' ? ' ▾' : ' ▴') : '';
      const isActiveFunnel = col.key === 'qty' && hasQtyRule;
      const funnel = col.filterIcon
        ? `<span class="funnel-icon ${isActiveFunnel ? 'active-box' : ''}" data-funnel="${col.key}">${funnelSvg}</span>`
        : '';

      const isRh = col.key === 'rh';
      const rhClass = isRh ? ' col-header-rh' : '';

      if (col.num) {
        return `<th class="num${rhClass}" data-sort="${col.key}" data-drag-col="${col.key}" title="UW field: ${escHtml(col.uwField)} (Right-click &amp; drag to move column)"><span class="th-inner right">${funnel}<span>${escHtml(col.label)}${sortArrow}</span></span></th>`;
      }
      return `<th class="${rhClass.trim()}" data-sort="${col.key}" data-drag-col="${col.key}" title="UW field: ${escHtml(col.uwField)} (Right-click &amp; drag to move column)"><span class="th-inner"><span>${escHtml(col.label)}${sortArrow}</span>${funnel}</span></th>`;
    }).join('')}</tr>`;
  }

  const DRAG_GRIP_SVG = `<svg width="11" height="10" viewBox="0 0 12 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="1" y1="1.5" x2="11" y2="1.5"/><line x1="1" y1="5" x2="11" y2="5"/><line x1="1" y1="8.5" x2="11" y2="8.5"/></svg>`;

  function buildDragBarRowHtml({ key, label, sub = '', checked = false, dataAttr = 'data-col-key', title = '' }) {
    return `
      <div class="col-drag-row ${checked ? 'is-checked' : 'is-unchecked'}" data-row-col="${escHtml(key)}" title="${escHtml(title || (checked ? 'Drag ≡ up/down to reorder' : 'Click to show column'))}">
        <span class="col-drag-handle" aria-hidden="true">${DRAG_GRIP_SVG}</span>
        <span class="col-drag-label">${escHtml(label)}${sub ? `<span class="col-drag-sub mono">${escHtml(sub)}</span>` : ''}</span>
        <input type="checkbox" class="col-drag-chk" ${dataAttr}="${escHtml(key)}" ${checked ? 'checked' : ''} />
      </div>
    `;
  }

  // Render LiveVol-Style Vertical Drag-Bar Trade Tape Columns Popover
  function renderColumnsChecklist() {
    const colMap = new Map(ALL_COLUMNS.map(c => [c.key, c]));
    const activeKeys = prefs.visibleCols.filter(k => colMap.has(k));
    const activeSet = new Set(activeKeys);
    const q = colSearchQuery.trim().toLowerCase();
    els.columnsActiveCount.textContent = `${activeKeys.length} / ${ALL_COLUMNS.length} active`;

    const matches = (col) => !q
      || col.label.toLowerCase().includes(q)
      || col.uwField.toLowerCase().includes(q)
      || col.key.toLowerCase().includes(q);

    const activeCols = activeKeys.map(k => colMap.get(k)).filter(c => c && matches(c));
    const inactiveCols = ALL_COLUMNS.filter(c => !activeSet.has(c.key) && matches(c));

    if (activeCols.length === 0 && inactiveCols.length === 0) {
      els.columnsChecklist.innerHTML = `<div style="padding:14px 6px; text-align:center; color:var(--text-muted);">No columns match "${escHtml(colSearchQuery)}"</div>`;
      return;
    }

    let html = '';
    if (activeCols.length > 0) {
      html += activeCols.map(col => buildDragBarRowHtml({
        key: col.key,
        label: col.label,
        sub: col.uwField,
        checked: true,
        dataAttr: 'data-col-key',
        title: `Drag ≡ to reorder · UW field: ${col.uwField}`
      })).join('');
    }
    if (inactiveCols.length > 0) {
      html += `<div class="col-drag-section-lbl">Available (${inactiveCols.length})</div>`;
      html += inactiveCols.map(col => buildDragBarRowHtml({
        key: col.key,
        label: col.label,
        sub: col.uwField,
        checked: false,
        dataAttr: 'data-col-key',
        title: `Click to add · UW field: ${col.uwField}`
      })).join('');
    }
    els.columnsChecklist.innerHTML = html;
  }

  function renderRhColumnsChecklist() {
    if (!els.rhColsChecklist) return;
    const activeKeys = (Array.isArray(prefs.rhColOrder) && prefs.rhColOrder.length > 0)
      ? prefs.rhColOrder.filter(k => RH_COL_MAP.has(k))
      : [...DEFAULT_RH_COL_KEYS];
    const activeSet = new Set(activeKeys);
    if (els.rhColsActiveCount) {
      els.rhColsActiveCount.textContent = `${activeKeys.length} / ${RH_COLUMNS.length} active`;
    }
    const activeCols = activeKeys.map(k => RH_COL_MAP.get(k)).filter(Boolean);
    const inactiveCols = RH_COLUMNS.filter(c => !activeSet.has(c.key));

    let html = activeCols.map(col => buildDragBarRowHtml({
      key: col.key,
      label: col.label,
      checked: true,
      dataAttr: 'data-rh-col-key',
      title: `Drag ≡ to reorder ${col.label}`
    })).join('');

    if (inactiveCols.length > 0) {
      html += `<div class="col-drag-section-lbl">Available (${inactiveCols.length})</div>`;
      html += inactiveCols.map(col => buildDragBarRowHtml({
        key: col.key,
        label: col.label,
        checked: false,
        dataAttr: 'data-rh-col-key',
        title: `Click to show ${col.label}`
      })).join('');
    }
    els.rhColsChecklist.innerHTML = html;
  }

  // LiveVol Watchlist Symbol Stats Calculation
  let serverSymbolStats = {};

  function computeSymbolStats() {
    const symContracts = {};
    const symEarliest = {};
    const symLatest = {};
    const symPrintVol = {};

    // rawPrints is sorted newest -> oldest (descending)
    for (let i = rawPrints.length - 1; i >= 0; i--) {
      const p = rawPrints[i];
      if (!p || !p.symbol) continue;
      const s = p.symbol;

      if (p.optionChain) {
        if (!symContracts[s]) symContracts[s] = {};
        const dv = Number(p.dailyVol || 0);
        const sz = Number(p.size || 0);
        if (dv > 0) {
          if (dv > (symContracts[s][p.optionChain] || 0)) {
            symContracts[s][p.optionChain] = dv;
          }
        } else {
          symContracts[s][p.optionChain] = (symContracts[s][p.optionChain] || 0) + sz;
        }
      }
      symPrintVol[s] = (symPrintVol[s] || 0) + (p.size || 0);

      if (p.spot !== null && p.spot !== undefined) {
        const spotNum = Number(p.spot);
        if (Number.isFinite(spotNum)) {
          if (symEarliest[s] === undefined) symEarliest[s] = spotNum;
          symLatest[s] = spotNum;
        }
      }
    }

    const stats = {};
    const symbols = new Set([
      ...Object.keys(symContracts),
      ...Object.keys(symLatest),
      ...Object.keys(serverSymbolStats || {}),
      ...(serverConfig.portfolio || []).map(p => p.symbol)
    ]);

    for (const s of symbols) {
      const srv = serverSymbolStats?.[s] || null;
      let totVol = 0;
      if (symContracts[s]) {
        for (const c in symContracts[s]) totVol += symContracts[s][c];
      }
      if (!totVol && symPrintVol[s]) totVol = symPrintVol[s];
      if (srv && Number(srv.totVol) > totVol) {
        totVol = Number(srv.totVol);
      }

      let last = null;
      if (livePrices[s] !== undefined) {
        last = typeof livePrices[s] === 'object' ? Number(livePrices[s].price) : Number(livePrices[s]);
      } else if (symLatest[s] !== undefined) {
        last = symLatest[s];
      } else if (srv && srv.last !== null && srv.last !== undefined) {
        last = Number(srv.last);
      }

      let chg = null;
      if (livePrices[s] && typeof livePrices[s] === 'object' && livePrices[s].change !== undefined) {
        chg = Number(livePrices[s].change);
      } else if (last !== null && Number.isFinite(Number(prevCloses[s]))) {
        chg = Number((last - Number(prevCloses[s])).toFixed(2));
      } else if (last !== null && symEarliest[s] !== undefined) {
        chg = Number((last - symEarliest[s]).toFixed(2));
      } else if (srv && srv.chg !== null && srv.chg !== undefined) {
        chg = Number(srv.chg);
      }

      let chgPct = null;
      if (chg !== null && Number.isFinite(chg)) {
        const prev = Number(prevCloses[s]);
        const base = (Number.isFinite(prev) && prev > 0) ? prev : (last !== null ? last - chg : null);
        if (base !== null && Number.isFinite(base) && base > 0) {
          chgPct = Number(((chg / base) * 100).toFixed(2));
        }
      } else if (srv && srv.chgPct !== null && srv.chgPct !== undefined) {
        chgPct = Number(srv.chgPct);
      }

      stats[s] = { last, chg, chgPct, totVol };
    }

    symbolStatsCache.stats = stats;
    symbolStatsCache.valid = true;
    return stats;
  }

  function getSymbolStats(sym) {
    if (!symbolStatsCache.valid) computeSymbolStats();
    return symbolStatsCache.stats[sym] || { last: null, chg: null, chgPct: null, totVol: 0 };
  }

  function updateDockSortArrows() {
    const arrows = document.querySelectorAll('.dock-sort-arrow');
    arrows.forEach(el => {
      const col = el.getAttribute('data-sort-arrow');
      if (col === dockSortCol) {
        if (dockSortDir === 'absDesc') {
          el.textContent = '±▾';
        } else {
          el.textContent = dockSortDir === 'desc' ? '▾' : '▴';
        }
      } else {
        el.textContent = '';
      }
    });
  }

  function getSortedPortfolio(portfolio) {
    const list = [...portfolio];
    const cmpNumNullLast = (vA, vB, dir = dockSortDir) => {
      const okA = vA !== null && vA !== undefined && Number.isFinite(vA);
      const okB = vB !== null && vB !== undefined && Number.isFinite(vB);
      if (!okA && !okB) return 0;
      if (!okA) return 1;
      if (!okB) return -1;
      return dir === 'asc' ? (vA - vB) : (vB - vA);
    };
    list.sort((a, b) => {
      const alertA = activeMoveAlerts[a.symbol];
      const alertB = activeMoveAlerts[b.symbol];
      if (alertA && !alertB) return -1;
      if (!alertA && alertB) return 1;
      if (alertA && alertB) return (alertB.triggeredAt || 0) - (alertA.triggeredAt || 0);

      const statsA = getSymbolStats(a.symbol);
      const statsB = getSymbolStats(b.symbol);
      if (dockSortCol === 'symbol') {
        const res = a.symbol.localeCompare(b.symbol);
        return dockSortDir === 'asc' ? res : -res;
      }
      if (dockSortCol === 'last') {
        return cmpNumNullLast(statsA.last, statsB.last);
      }
      if (dockSortCol === 'change') {
        if (dockSortDir === 'absDesc') {
          const vA = (statsA.chg !== null && Number.isFinite(statsA.chg)) ? Math.abs(statsA.chg) : null;
          const vB = (statsB.chg !== null && Number.isFinite(statsB.chg)) ? Math.abs(statsB.chg) : null;
          return cmpNumNullLast(vA, vB, 'desc');
        }
        return cmpNumNullLast(statsA.chg, statsB.chg, dockSortDir);
      }
      if (dockSortCol === 'pctChange') {
        if (dockSortDir === 'absDesc') {
          const vA = (statsA.chgPct !== null && Number.isFinite(statsA.chgPct)) ? Math.abs(statsA.chgPct) : null;
          const vB = (statsB.chgPct !== null && Number.isFinite(statsB.chgPct)) ? Math.abs(statsB.chgPct) : null;
          return cmpNumNullLast(vA, vB, 'desc');
        }
        return cmpNumNullLast(statsA.chgPct, statsB.chgPct, dockSortDir);
      }
      if (dockSortCol === 'totVol') {
        const vA = statsA.totVol || 0;
        const vB = statsB.totVol || 0;
        return dockSortDir === 'asc' ? (vA - vB) : (vB - vA);
      }
      if (dockSortCol === 'qty') {
        const vA = (a.volumeOverride !== null && a.volumeOverride !== undefined && a.volumeOverride !== '') ? Number(a.volumeOverride) : Number(serverConfig.defaultVolume || 0);
        const vB = (b.volumeOverride !== null && b.volumeOverride !== undefined && b.volumeOverride !== '') ? Number(b.volumeOverride) : Number(serverConfig.defaultVolume || 0);
        return dockSortDir === 'asc' ? (vA - vB) : (vB - vA);
      }
      return 0;
    });
    return list;
  }

  // Render Left Watchlist & Symbols Dock in LiveVol Format
  function renderDock() {
    const portfolio = serverConfig.portfolio || [];
    const ovrCount = portfolio.filter(p => p.volumeOverride !== null && p.volumeOverride !== undefined && p.volumeOverride !== '').length;
    els.btnResetOverrides.classList.toggle('hidden', ovrCount === 0);

    els.dockStatus.textContent = `${portfolio.length} symbol${portfolio.length === 1 ? '' : 's'}`;

    if (portfolio.length === 0) {
      els.dockList.innerHTML = `<div style="padding:20px 10px; text-align:center; color:var(--text-muted);">No symbols in <strong>${escHtml(getWatchlistDisplayName(getActiveWatchlist()))}</strong> yet.<br/>Add tickers above or use Bulk Edit.</div>`;
      return;
    }

    updateDockSortArrows();
    const sorted = getSortedPortfolio(portfolio);
    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);
    const defVol = serverConfig.defaultVolume || 0;

    els.dockList.innerHTML = sorted.map(item => {
      const isSelected = symMode && focused === item.symbol;
      const stats = getSymbolStats(item.symbol);
      const lastStr = stats.last !== null && Number.isFinite(stats.last) ? stats.last.toFixed(2) : '—';
      let chgStr = '—';
      let chgClass = 'zero';
      if (stats.chg !== null && Number.isFinite(stats.chg)) {
        chgStr = (stats.chg > 0 ? '' : '') + stats.chg.toFixed(2);
        chgClass = stats.chg > 0 ? 'pos' : stats.chg < 0 ? 'neg' : 'zero';
      }
      const chgPctStr = (stats.chgPct !== null && Number.isFinite(stats.chgPct))
        ? `${stats.chgPct.toFixed(1)}%`
        : '—';
      const chgPctClass = (stats.chgPct !== null && Number.isFinite(stats.chgPct))
        ? (stats.chgPct > 0 ? 'pos' : stats.chgPct < 0 ? 'neg' : 'zero')
        : 'zero';
      const totVolStr = stats.totVol ? stats.totVol.toLocaleString() : '—';
      const hasOvr = item.volumeOverride !== null && item.volumeOverride !== undefined && item.volumeOverride !== '';

      const isQtyOpen = openDockQtySymbol === item.symbol;
      const isAlertOpen = openDockAlertSymbol === item.symbol;
      const activeAlert = activeMoveAlerts[item.symbol];
      const flashCls = activeAlert ? (activeAlert.direction === 'down' ? 'alert-flash-down' : 'alert-flash-up') : '';
      const maCfg = getMoveAlertsConfig();
      const maRule = (maCfg.items || [])[0] || { pctThreshold: 3, dollarThreshold: 0.5, minVolume: 5000 };
      const maOvr = maCfg.overrides?.[item.symbol] || null;
      const maSymEnabled = (maOvr && typeof maOvr.enabled === 'boolean')
        ? maOvr.enabled
        : (maCfg.enabled === true && maRule.enabled !== false);
      const hasMaOvr = Boolean(maOvr && (
        typeof maOvr.enabled === 'boolean' ||
        (maOvr.pctThreshold !== null && maOvr.pctThreshold !== undefined) ||
        (maOvr.dollarThreshold !== null && maOvr.dollarThreshold !== undefined) ||
        (maOvr.minVolume !== null && maOvr.minVolume !== undefined)
      ));
      const symBellCls = activeAlert ? 'alerting' : (!maSymEnabled ? 'muted' : (hasMaOvr ? 'overridden' : ''));
      const symBellTitle = !maSymEnabled
        ? `${item.symbol} alert OFF — click to enable or customize`
        : hasMaOvr
          ? `${item.symbol} alert ON (custom: ±${maOvr.pctThreshold ?? maRule.pctThreshold}% & ±$${maOvr.dollarThreshold ?? maRule.dollarThreshold}, vol ≥ ${(maOvr.minVolume ?? maRule.minVolume ?? 5000).toLocaleString()}) — click to edit`
          : `${item.symbol} alert ON (default: ±${maRule.pctThreshold}% & ±$${maRule.dollarThreshold}, vol ≥ ${(maRule.minVolume ?? 5000).toLocaleString()}) — click to customize`;

      return `
        <div class="dock-row ${isSelected ? 'selected' : ''} ${flashCls}" data-dock-row="${item.symbol}">
          <button type="button" class="dock-del-btn" data-del-sym="${item.symbol}" title="Delete ${item.symbol} from watchlist" aria-label="Delete ${item.symbol}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              <line x1="10" y1="11" x2="10" y2="17"></line>
              <line x1="14" y1="11" x2="14" y2="17"></line>
            </svg>
          </button>
          <button type="button" class="dock-sym-btn" data-select-sym="${item.symbol}" title="Click to filter tape & edit min qty for ${item.symbol} (${hasOvr ? `custom: ≥ ${item.volumeOverride}` : `default: ${defVol}`})">
            <span>${item.symbol}</span>
            ${hasOvr ? `<span class="dock-ovr-badge" title="Custom min qty: ≥ ${item.volumeOverride}"></span>` : ''}
          </button>
          <span class="dock-last mono num-font" data-dock-last="${item.symbol}">${lastStr}</span>
          <span class="dock-chg mono num-font ${chgClass}" data-dock-chg="${item.symbol}">${chgStr}</span>
          <span class="dock-chg mono num-font ${chgPctClass}" data-dock-chg-pct="${item.symbol}">${chgPctStr}</span>
          <span class="dock-tot-vol mono num-font" data-dock-tot-vol="${item.symbol}">${totVolStr}</span>
          <button type="button" class="dock-sym-bell-btn ${symBellCls}" data-sym-bell="${item.symbol}" title="${escHtml(symBellTitle)}" aria-label="Alert settings for ${item.symbol}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
              ${!maSymEnabled ? '<line x1="2" y1="2" x2="22" y2="22"></line>' : ''}
            </svg>
          </button>
        </div>
        ${isQtyOpen ? `
          <div class="dock-qty-editor" data-qty-editor="${item.symbol}">
            <span class="dock-qty-label">Min Qty <span class="dock-qty-def">(def ${defVol})</span></span>
            <input
              type="number"
              min="0"
              step="10"
              data-ovr-input="${item.symbol}"
              value="${hasOvr ? item.volumeOverride : ''}"
              placeholder="${defVol}"
              title="${hasOvr ? `${item.symbol} override: ≥ ${item.volumeOverride}` : `Default volume: ${defVol}. Type a number to override for ${item.symbol}.`}"
              class="dock-ovr-input ${hasOvr ? 'overridden' : ''}"
            />
            ${hasOvr ? `<button type="button" class="btn-xs" data-clear-ovr="${item.symbol}" title="Revert to default (${defVol})">Reset</button>` : ''}
            <button type="button" class="dock-qty-close" data-close-qty-editor="${item.symbol}" title="Close">&times;</button>
          </div>
        ` : ''}
        ${isAlertOpen ? `
          <div class="dock-alert-editor" data-alert-editor="${item.symbol}">
            <label><input type="checkbox" data-sym-alert-enabled="${item.symbol}" ${maSymEnabled ? 'checked' : ''} /> On</label>
            <label>±% <input type="number" class="dock-alert-num" data-sym-alert-pct="${item.symbol}" min="0.1" max="100" step="0.1" value="${maOvr && maOvr.pctThreshold !== null && maOvr.pctThreshold !== undefined ? maOvr.pctThreshold : ''}" placeholder="${maRule.pctThreshold}" /></label>
            <label>±$ <input type="number" class="dock-alert-num" data-sym-alert-dollar="${item.symbol}" min="0" max="1000" step="0.05" value="${maOvr && maOvr.dollarThreshold !== null && maOvr.dollarThreshold !== undefined ? maOvr.dollarThreshold : ''}" placeholder="${maRule.dollarThreshold}" /></label>
            <label>Vol <input type="number" class="dock-alert-num" style="width:58px;" data-sym-alert-vol="${item.symbol}" min="0" max="100000000" step="500" value="${maOvr && maOvr.minVolume !== null && maOvr.minVolume !== undefined ? maOvr.minVolume : ''}" placeholder="${maRule.minVolume ?? 5000}" /></label>
            ${hasMaOvr ? `<button type="button" class="btn-xs" data-sym-alert-reset="${item.symbol}" title="Revert to global alert defaults">Reset</button>` : ''}
            <button type="button" class="dock-qty-close" data-close-alert-editor="${item.symbol}" title="Close">&times;</button>
          </div>
        ` : ''}
      `;
    }).join('');
    updateQuoteBoxWatchBtn();
  }

  function updateDockLiveNumbers() {
    symbolStatsCache.valid = false;
    computeSymbolStats();
    for (const item of serverConfig.portfolio || []) {
      const s = item.symbol;
      const stats = getSymbolStats(s);

      const lastEl = els.dockList.querySelector(`[data-dock-last="${s}"]`);
      if (lastEl) {
        lastEl.textContent = stats.last !== null && Number.isFinite(stats.last) ? stats.last.toFixed(2) : '—';
      }

      const chgEl = els.dockList.querySelector(`[data-dock-chg="${s}"]`);
      if (chgEl) {
        if (stats.chg !== null && Number.isFinite(stats.chg)) {
          chgEl.textContent = (stats.chg > 0 ? '' : '') + stats.chg.toFixed(2);
          chgEl.className = `dock-chg mono num-font ${stats.chg > 0 ? 'pos' : stats.chg < 0 ? 'neg' : 'zero'}`;
        } else {
          chgEl.textContent = '—';
          chgEl.className = 'dock-chg mono num-font zero';
        }
      }

      const chgPctEl = els.dockList.querySelector(`[data-dock-chg-pct="${s}"]`);
      if (chgPctEl) {
        if (stats.chgPct !== null && Number.isFinite(stats.chgPct)) {
          chgPctEl.textContent = `${stats.chgPct.toFixed(1)}%`;
          chgPctEl.className = `dock-chg mono num-font ${stats.chgPct > 0 ? 'pos' : stats.chgPct < 0 ? 'neg' : 'zero'}`;
        } else {
          chgPctEl.textContent = '—';
          chgPctEl.className = 'dock-chg mono num-font zero';
        }
      }

      const totVolEl = els.dockList.querySelector(`[data-dock-tot-vol="${s}"]`);
      if (totVolEl) {
        totVolEl.textContent = stats.totVol ? stats.totVol.toLocaleString() : '—';
      }
    }
    updateQuoteBoxLivePrice();
  }

  let dockLiveTimer = null;
  function scheduleDockLiveUpdate() {
    updateQuoteBoxLivePrice();
    if (!prefs.dockOpen) return;
    if (dockLiveTimer) return;
    dockLiveTimer = setTimeout(() => {
      dockLiveTimer = null;
      if (prefs.dockOpen) updateDockLiveNumbers();
    }, 800);
  }

  // LiveVol-Style Top-Left Quote, IV/HV & Events Box
  let quoteBoxSymbol = '';
  let quoteBoxData = null;
  let quoteBoxReqSeq = 0;

  function setQuoteBoxCollapsed(collapsed) {
    prefs.quoteBoxCollapsed = Boolean(collapsed);
    savePrefs();
    if (els.qbBody) els.qbBody.classList.toggle('collapsed', prefs.quoteBoxCollapsed);
    if (els.qbCollapseBtn) els.qbCollapseBtn.textContent = prefs.quoteBoxCollapsed ? '▸' : '▾';
  }

  function fmtCompactVol(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
    return Math.round(n).toLocaleString();
  }

  function fmtChangeStackHtml(chg, pct) {
    if (chg === null || chg === undefined || !Number.isFinite(Number(chg))) {
      return { cls: 'zero', html: '' };
    }
    const c = Number(chg);
    const p = (pct !== null && pct !== undefined && Number.isFinite(Number(pct))) ? Number(pct) : null;
    const cls = c > 0 ? 'pos' : c < 0 ? 'neg' : 'zero';
    const arrow = c > 0 ? '↑' : c < 0 ? '↓' : '•';
    const chgTxt = `${arrow} ${Math.abs(c).toFixed(2)}`;
    const pctTxt = p !== null ? `(${p > 0 ? '+' : ''}${p.toFixed(2)}%)` : '';
    return {
      cls,
      html: `<span>${chgTxt}</span>${pctTxt ? `<span>${pctTxt}</span>` : ''}`
    };
  }

  function updateQuoteBoxWatchBtn() {
    if (!els.qbWatchBtn) return;
    if (!quoteBoxData || !quoteBoxData.symbol) {
      els.qbWatchBtn.classList.add('hidden');
      return;
    }
    const sym = quoteBoxData.symbol;
    const inWatch = (serverConfig.portfolio || []).some(p => p.symbol === sym);
    els.qbWatchBtn.classList.remove('hidden');
    els.qbWatchBtn.classList.toggle('in-watch', inWatch);
    els.qbWatchBtn.textContent = inWatch ? '✓ WATCH' : '+ WATCH';
    els.qbWatchBtn.title = inWatch ? `${sym} is in your active watchlist` : `Add ${sym} to active watchlist`;
  }

  function renderQuoteBox(data) {
    if (!els.quoteBox || !data) return;
    quoteBoxData = data;
    quoteBoxSymbol = data.symbol;

    if (els.qbStatus) {
      els.qbStatus.classList.add('hidden');
      els.qbStatus.classList.remove('error');
    }
    if (els.qbSym) els.qbSym.textContent = data.symbol || '—';
    if (els.qbName) {
      els.qbName.textContent = data.fullName || data.symbol || '';
      els.qbName.title = data.fullName || data.symbol || '';
    }

    // Price & Change
    if (els.qbLast) els.qbLast.textContent = fmtOptNum(data.last, 2);
    if (els.qbChgWrap) {
      const st = fmtChangeStackHtml(data.change, data.changePct);
      els.qbChgWrap.className = `qb-chg-stack mono num-font ${st.cls}`;
      els.qbChgWrap.innerHTML = st.html;
    }

    if (els.qbVolLbl && els.qbVol) {
      if (data.lastSize !== null && data.lastSize !== undefined && Number.isFinite(Number(data.lastSize))) {
        els.qbVolLbl.textContent = 'SIZE';
        els.qbVol.textContent = Number(data.lastSize).toLocaleString();
      } else {
        els.qbVolLbl.textContent = 'VOL';
        els.qbVol.textContent = fmtCompactVol(data.dayVol);
        els.qbVol.title = data.dayVol ? `Stock Day Volume: ${Number(data.dayVol).toLocaleString()}` : '';
      }
    }

    // Bid / Ask / Size
    if (els.qbBid) els.qbBid.textContent = fmtOptNum(data.bid, 2);
    if (els.qbAsk) els.qbAsk.textContent = fmtOptNum(data.ask, 2);
    if (els.qbNbboSize) {
      const bs = data.bidSize !== null && data.bidSize !== undefined ? Number(data.bidSize).toLocaleString() : '—';
      const as = data.askSize !== null && data.askSize !== undefined ? Number(data.askSize).toLocaleString() : '—';
      els.qbNbboSize.textContent = `${bs} x ${as}`;
    }

    // IV30 & Change + IVR
    if (els.qbIv30) els.qbIv30.textContent = fmtOptNum(data.iv30, 2);
    if (els.qbIv30ChgWrap) {
      const ivSt = fmtChangeStackHtml(data.iv30Change, data.iv30ChangePct);
      els.qbIv30ChgWrap.className = `qb-chg-stack mono num-font ${ivSt.cls}`;
      els.qbIv30ChgWrap.innerHTML = ivSt.html;
    }
    if (els.qbIvr) {
      els.qbIvr.textContent = (data.ivRank !== null && data.ivRank !== undefined) ? `${Number(data.ivRank).toFixed(1)}%` : '—';
    }

    // IV60 / IV90 / HV10 / HV20 / HV30 / HV60
    if (els.qbIv60) els.qbIv60.textContent = fmtOptNum(data.iv60, 2);
    if (els.qbIv90) els.qbIv90.textContent = fmtOptNum(data.iv90, 2);
    if (els.qbHv10) els.qbHv10.textContent = fmtOptNum(data.hv10, 2);
    if (els.qbHv20) els.qbHv20.textContent = fmtOptNum(data.hv20, 2);
    if (els.qbHv30) els.qbHv30.textContent = fmtOptNum(data.hv30, 2);
    if (els.qbHv60) els.qbHv60.textContent = fmtOptNum(data.hv60, 2);

    // Sector
    if (els.qbSector) {
      els.qbSector.textContent = data.sector || '—';
      els.qbSector.title = data.sector || '';
    }

    // Earnings
    if (els.qbEarnings) {
      if (data.earningsDate) {
        const parts = [data.earningsDate];
        if (data.earningsTime) parts.push(data.earningsTime);
        if (data.earningsConfirmed === false) parts.push('(NOT CONFIRMED)');
        const txt = parts.join(' ');
        els.qbEarnings.textContent = txt;
        els.qbEarnings.title = txt;
      } else {
        els.qbEarnings.textContent = '—';
        els.qbEarnings.title = '';
      }
    }

    // Dividend
    if (els.qbDividend) {
      if (data.dividendDate) {
        const amtStr = (data.dividendAmount !== null && data.dividendAmount !== undefined) ? ` $${Number(data.dividendAmount).toFixed(2)}` : '';
        const suffix = data.dividendUpcoming ? '' : ' (last)';
        els.qbDividend.className = `qb-ev-val mono ${data.dividendUpcoming ? 'upcoming' : ''}`;
        els.qbDividend.innerHTML = `${escHtml(data.dividendDate)}${escHtml(amtStr)}${suffix ? `<span class="qb-ev-muted">${suffix}</span>` : ''}`;
        els.qbDividend.title = `${data.dividendUpcoming ? 'Upcoming Ex-Div' : 'Last Ex-Div'}: ${data.dividendDate}${amtStr}`;
      } else {
        els.qbDividend.className = 'qb-ev-val mono';
        els.qbDividend.textContent = '—';
        els.qbDividend.title = '';
      }
    }

    updateQuoteBoxWatchBtn();
    if (optChainSymbol === data.symbol) updateOptSpotBar();
  }

  function updateQuoteBoxLivePrice() {
    if (activeView === 'options' && optChainSymbol) {
      updateOptSpotBar();
    }
    if (!quoteBoxData || !quoteBoxData.symbol) return;
    const lp = livePrices[quoteBoxData.symbol];
    if (lp === undefined || !Number.isFinite(Number(lp))) return;
    const price = Number(lp);
    if (els.qbLast) els.qbLast.textContent = price.toFixed(2);
    if (quoteBoxData.prevClose !== null && quoteBoxData.prevClose !== undefined && Number.isFinite(Number(quoteBoxData.prevClose))) {
      const prev = Number(quoteBoxData.prevClose);
      const chg = price - prev;
      const pct = prev > 0 ? (chg / prev) * 100 : null;
      if (els.qbChgWrap) {
        const st = fmtChangeStackHtml(chg, pct);
        els.qbChgWrap.className = `qb-chg-stack mono num-font ${st.cls}`;
        els.qbChgWrap.innerHTML = st.html;
      }
    }
  }

  async function loadQuoteBox(rawSymbol, { forceRefresh = false, silent = false } = {}) {
    const sym = sanitizeSymbol(rawSymbol);
    if (!sym) return;
    const seq = ++quoteBoxReqSeq;
    quoteBoxSymbol = sym;
    prefs.quoteBoxSymbol = sym;
    savePrefs();

    if (els.qbRefreshBtn) els.qbRefreshBtn.classList.add('spinning');
    if (els.qbStatus && !silent) {
      els.qbStatus.textContent = `Loading ${sym}...`;
      els.qbStatus.classList.remove('hidden', 'error');
    }

    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const res = await fetch(`/api/quote/${encodeURIComponent(sym)}${qs}`);
      const json = await res.json();
      if (seq !== quoteBoxReqSeq) return; // superseded by newer lookup
      if (!res.ok || !json.quote) {
        throw new Error(json.error || `Quote unavailable for ${sym}`);
      }
      renderQuoteBox(json.quote);
    } catch (err) {
      if (seq !== quoteBoxReqSeq) return;
      if (els.qbStatus) {
        els.qbStatus.textContent = err.message || `Could not load ${sym}`;
        els.qbStatus.classList.remove('hidden');
        els.qbStatus.classList.add('error');
      }
    } finally {
      if (seq === quoteBoxReqSeq && els.qbRefreshBtn) {
        els.qbRefreshBtn.classList.remove('spinning');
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
      case 'rh': {
        const rh = p.rh || rhTradeMap.get(p.id);
        if (!rh) {
          return `<td class="mono col-rh" style="text-align:center; color:var(--text-dim); opacity:0.35;">—</td>`;
        }
        let label = 'RH';
        let rhClass = 'rh-neutral';
        let title = 'RepeatedHits';
        if (rh.rhType === 'ascending') {
          label = 'RHA ↑';
          rhClass = 'rh-ascending';
          title = 'RepeatedHitsAscendingFill (paying up)';
        } else if (rh.rhType === 'descending') {
          label = 'RHD ↓';
          rhClass = 'rh-descending';
          title = 'RepeatedHitsDescendingFill (stepping down)';
        }
        return `<td class="mono col-rh" style="text-align:center;"><span class="rh-col-badge ${rhClass}" title="${title}">${label}</span></td>`;
      }
      case 'date':
        return `<td class="mono">${escHtml(p.dateStr || '—')}</td>`;
      case 'symbol':
        return `<td class="col-side mono" style="font-weight:700;">${escHtml(p.symbol)}</td>`;
      case 'option':
        return `<td class="col-side">${escHtml(p.optionLabel || `${p.symbol} ${p.expiry} ${Number(p.strike).toFixed(2)} ${p.type[0]}`)}</td>`;
      case 'optionChain':
        return `<td class="mono col-chain" style="color:var(--text-muted);">${escHtml(p.optionChain || '—')}</td>`;
      case 'optionType': {
        const isCall = p.type === 'CALL';
        return `<td class="mono ${isCall ? 'type-call' : 'type-put'}" style="color:${isCall ? 'var(--green-tape)' : 'var(--red-tape)'}; font-weight:700;">${escHtml(p.type)}</td>`;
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
        return `<td class="mono col-cell-side ${sc}" style="color:${col}; font-weight:600;">${escHtml(p.side || 'MID')}</td>`;
      }
      case 'exec':
        return `<td class="mono" style="color:${p.exec === 'SWEEP' ? 'var(--amber-bright)' : 'var(--text)'};">${escHtml(p.exec || '—')}</td>`;
      case 'theo': {
        const theoVal = p.theo ?? p.greeks?.theo;
        const edge = (theoVal !== null && theoVal !== undefined && p.price !== null && p.price !== undefined)
          ? Number((theoVal - p.price).toFixed(2))
          : null;
        const titleAttr = (theoVal !== null && edge !== null)
          ? `title="UW Theo: $${Number(theoVal).toFixed(2)} | Fill: $${Number(p.price).toFixed(2)} | Edge: ${edge >= 0 ? '+' : ''}${edge.toFixed(2)}"`
          : (theoVal !== null ? `title="UW Theo: $${Number(theoVal).toFixed(2)}"` : '');
        return `<td class="num num-font" ${titleAttr}>${fmtOptNum(theoVal, 2)}</td>`;
      }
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
      case 'nbboBidSize':
        return `<td class="num num-font">${fmtOptInt(p.nbboBidSize)}</td>`;
      case 'nbboAskSize':
        return `<td class="num num-font">${fmtOptInt(p.nbboAskSize)}</td>`;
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
      case 'fullName':
        return `<td>${escHtml(p.fullName || '—')}</td>`;
      case 'sector':
        return `<td>${escHtml(p.sector || '—')}</td>`;
      case 'industry':
        return `<td>${escHtml(p.industry || '—')}</td>`;
      case 'marketcap':
        return `<td class="num num-font">${p.marketcap ? fmtPremium(p.marketcap) : '—'}</td>`;
      case 'earningsDate':
        return `<td class="mono">${escHtml(p.nextEarningsDate ? `${p.nextEarningsDate}${p.erTime && p.erTime !== 'unknown' ? ` (${p.erTime})` : ''}` : '—')}</td>`;
      case 'issueType':
        return `<td>${escHtml(p.issueType || '—')}</td>`;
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
    const rh = p.rh || rhTradeMap.get(p.id);
    let rhRowCls = '';
    if (rh) {
      rhRowCls = 'rh-row ' + (rh.rhType === 'ascending' ? 'rh-row-ascending' : rh.rhType === 'descending' ? 'rh-row-descending' : 'rh-row-neutral');
    }
    const visCols = prefs.visibleCols;
    const tds = visCols.map(k => buildCell(k, p, ev)).join('');
    return `<tr data-print-id="${escHtml(p.id)}" class="${sCls} ${flash} ${ev.passesVolume ? '' : 'dimmed'} ${rhRowCls}">${tds}</tr>`;
  }

  function sortValue(p, key) {
    switch (key) {
      case 'time':
      case 'date': return p.timestamp || 0;
      case 'rh': {
        const rh = p.rh || rhTradeMap.get(p.id);
        if (!rh) return 0;
        if (rh.rhType === 'ascending') return 3;
        if (rh.rhType === 'descending') return 2;
        return 1;
      }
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
      case 'theo': return (p.theo ?? p.greeks?.theo) ?? -1;
      case 'bid': return p.bid ?? -1;
      case 'ask': return p.ask ?? -1;
      case 'nbboBidSize': return p.nbboBidSize ?? -1;
      case 'nbboAskSize': return p.nbboAskSize ?? -1;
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
      case 'fullName': return p.fullName || '';
      case 'sector': return p.sector || '';
      case 'industry': return p.industry || '';
      case 'marketcap': return p.marketcap ?? -1;
      case 'earningsDate': return p.nextEarningsDate || '';
      case 'issueType': return p.issueType || '';
      case 'source': return p.source || '';
      case 'tradeId': return p.id || '';
      case 'rule': return getEffectiveRule(p.symbol).threshold;
      default: return p.timestamp || 0;
    }
  }

  // Binary-search insert into rawPrints so rawPrints is strictly ordered newest -> oldest (timestamp desc)
  function insertRawPrintSorted(p) {
    if (!p || !p.id || seenClientIds.has(p.id)) return false;
    if (rawPrints.length > 0 && rawPrints[0].dateStr && p.dateStr && p.dateStr < rawPrints[0].dateStr) {
      return false;
    }
    seenClientIds.add(p.id);

    if (rawPrints.length === 0 || p.timestamp >= rawPrints[0].timestamp) {
      rawPrints.unshift(p);
    } else if (p.timestamp <= rawPrints[rawPrints.length - 1].timestamp) {
      rawPrints.push(p);
    } else {
      let lo = 0;
      let hi = rawPrints.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (rawPrints[mid].timestamp >= p.timestamp) lo = mid + 1;
        else hi = mid - 1;
      }
      rawPrints.splice(lo, 0, p);
    }

    // Prune older trading session days from tail and enforce MAX_BUFFER
    const activeDay = rawPrints[0]?.dateStr;
    if (activeDay) {
      while (rawPrints.length > 0 && rawPrints[rawPrints.length - 1].dateStr && rawPrints[rawPrints.length - 1].dateStr < activeDay) {
        const removed = rawPrints.pop();
        seenClientIds.delete(removed.id);
      }
    }
    enforceClientBufferCap();
    return true;
  }

  // When over MAX_BUFFER: drop prints below their symbol's volume threshold first, then oldest
  function enforceClientBufferCap() {
    if (rawPrints.length <= MAX_BUFFER) return;
    const kept = [];
    for (const p of rawPrints) {
      const metric = serverConfig.volumeBasis === 'volume' ? p.dailyVol : p.size;
      if (Number(metric || 0) >= getEffectiveRule(p.symbol).threshold) kept.push(p);
      else seenClientIds.delete(p.id);
    }
    rawPrints = kept;
    const target = Math.floor(MAX_BUFFER * 0.95);
    while (rawPrints.length > target) {
      const removed = rawPrints.pop();
      seenClientIds.delete(removed.id);
    }
  }

  function mergePrintsFromBatch(list) {
    if (!Array.isArray(list) || list.length === 0) return 0;
    const activeDay = rawPrints[0]?.dateStr || list[0]?.dateStr || null;
    const candidates = [];
    for (const p of list) {
      if (!p || !p.id || seenClientIds.has(p.id)) continue;
      if (activeDay && p.dateStr && p.dateStr < activeDay) continue;
      seenClientIds.add(p.id);
      candidates.push(p);
    }
    if (candidates.length === 0) return 0;

    if (rawPrints.length === 0) {
      candidates.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      rawPrints = candidates;
      enforceClientBufferCap();
      return candidates.length;
    }

    let added = 0;
    for (const p of candidates) {
      if (p.timestamp >= rawPrints[0].timestamp) {
        rawPrints.unshift(p);
      } else if (p.timestamp <= rawPrints[rawPrints.length - 1].timestamp) {
        rawPrints.push(p);
      } else {
        let lo = 0;
        let hi = rawPrints.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          if (rawPrints[mid].timestamp >= p.timestamp) lo = mid + 1;
          else hi = mid - 1;
        }
        rawPrints.splice(lo, 0, p);
      }
      added++;
    }
    enforceClientBufferCap();
    return added;
  }

  function resetRawPrintsFromInit(list) {
    if (!Array.isArray(list) || list.length === 0) return;
    mergePrintsFromBatch(list);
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

    if (sortCol === 'time' && sortDir === 'desc') {
      // rawPrints is already sorted newest -> oldest; guarantee exact descending timestamp order
      for (let i = 1; i < matched.length; i++) {
        if ((matched[i].p.timestamp || 0) > (matched[i - 1].p.timestamp || 0)) {
          matched.sort((a, b) => (b.p.timestamp || 0) - (a.p.timestamp || 0));
          break;
        }
      }
    } else {
      matched.sort((a, b) => {
        const va = sortValue(a.p, sortCol);
        const vb = sortValue(b.p, sortCol);
        const cmp = typeof va === 'string' ? va.localeCompare(vb) : (va - vb);
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }

    return { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem };
  }

  function updateFooterStats(matched, sliceLen, filteredOut, askCnt, bidCnt, midCnt, totalPrem) {
    if (matched.length > 0 && sortCol === 'time' && sortDir === 'desc') {
      const newestTime = (matched[0].p.timeStr || '').slice(0, 8);
      const oldestTime = (matched[matched.length - 1].p.timeStr || '').slice(0, 8);
      const countText = prefs.maxRows > 0 && matched.length > prefs.maxRows
        ? `${sliceLen.toLocaleString()} / ${matched.length.toLocaleString()} trades`
        : `${matched.length.toLocaleString()} trades`;
      els.footShown.textContent = `${countText} (${newestTime} → ${oldestTime} ET)`;
    } else {
      els.footShown.textContent = `${sliceLen.toLocaleString()} / ${matched.length.toLocaleString()} rows`;
    }
    els.footFiltered.textContent = `${filteredOut.toLocaleString()} filtered`;
    els.footAskCnt.textContent = `${askCnt.toLocaleString()} Ask`;
    els.footBidCnt.textContent = `${bidCnt.toLocaleString()} Bid`;
    els.footMidCnt.textContent = `${midCnt.toLocaleString()} Mid`;
    els.footPrem.textContent = `Prem: ${fmtPremium(totalPrem)}`;
  }

  function getEffectiveDomLimit(totalMatched) {
    const cap = Number(prefs.maxRows) > 0 ? Number(prefs.maxRows) : totalMatched;
    return Math.min(cap, Math.max(RENDER_CHUNK, renderedRowCount));
  }

  function renderTapeFull(resetScrollChunk = false) {
    if (resetScrollChunk) renderedRowCount = RENDER_CHUNK;
    const { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem } = getFilteredRows();
    lastMatchedCache = matched;
    const domLimit = getEffectiveDomLimit(matched.length);
    const slice = matched.slice(0, domLimit);

    els.tapeTbody.innerHTML = slice.map(({ p, ev }) => buildRowHTML(p, ev, false)).join('');
    els.tapeEmpty.classList.toggle('hidden', slice.length > 0);

    const effectiveTotalShown = Number(prefs.maxRows) > 0 ? Math.min(matched.length, Number(prefs.maxRows)) : matched.length;
    updateFooterStats(matched, effectiveTotalShown, filteredOut, askCnt, bidCnt, midCnt, totalPrem);
    updateDockLiveNumbers();
  }

  function appendMoreRowsOnScroll() {
    const maxCap = Number(prefs.maxRows) > 0 ? Math.min(lastMatchedCache.length, Number(prefs.maxRows)) : lastMatchedCache.length;
    const currentDomLen = els.tapeTbody.children.length;
    if (currentDomLen >= maxCap) return;

    const nextEnd = Math.min(maxCap, currentDomLen + RENDER_CHUNK);
    renderedRowCount = Math.max(renderedRowCount, nextEnd);
    const chunk = lastMatchedCache.slice(currentDomLen, nextEnd);
    if (chunk.length > 0) {
      els.tapeTbody.insertAdjacentHTML('beforeend', chunk.map(({ p, ev }) => buildRowHTML(p, ev, false)).join(''));
    }
  }

  function ingestBatch(batch) {
    if (!Array.isArray(batch) || batch.length === 0) return;

    if (!autoScroll) {
      for (const p of batch) {
        if (p && p.id && !seenClientIds.has(p.id)) {
          pausedQueue.push(p);
          if (pausedQueue.length > 5000) pausedQueue.shift();
        }
      }
      els.queuedCount.textContent = `(+${pausedQueue.length})`;
      els.queuedCount.classList.remove('hidden');
      return;
    }

    const prevNewestTs = rawPrints[0]?.timestamp || 0;
    const newlyInserted = [];
    let hasHistoricalInsert = false;

    for (const p of batch) {
      if (!p) continue;
      if (p.spot !== null && p.spot !== undefined) {
        if (livePrices[p.symbol] === undefined || p.timestamp >= prevNewestTs - 60000) {
          livePrices[p.symbol] = p.spot;
        }
      }
      if (insertRawPrintSorted(p)) {
        newlyInserted.push(p);
        if (p.timestamp < prevNewestTs) {
          hasHistoricalInsert = true;
        }
      }
    }

    if (newlyInserted.length === 0) return;

    if (activeView === 'options' && optTradesContract) {
      const matchedContractPrints = newlyInserted.filter(p => p.optionChain === optTradesContract);
      if (matchedContractPrints.length > 0) {
        const seenIds = new Set(optTradesRows.map(t => t.id).filter(Boolean));
        const fresh = matchedContractPrints.filter(p => !p.id || !seenIds.has(p.id));
        if (fresh.length > 0) {
          optTradesRows = [...fresh, ...optTradesRows].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          renderOptTradesDrawer();
        }
      }
    }

    if (activeView === 'ts' && tsSymbol && tsDate === getTodayEtDateStr()) {
      const matchedTs = newlyInserted.filter(p => p.symbol === tsSymbol && (!tsContract || p.optionChain === tsContract));
      if (matchedTs.length > 0) {
        const seenIds = new Set(tsRawRows.map(t => t.id).filter(Boolean));
        const fresh = matchedTs.filter(p => !p.id || !seenIds.has(p.id));
        if (fresh.length > 0) {
          tsRawRows = [...fresh, ...tsRawRows].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          populateTsContracts();
          renderTsTable();
        }
      }
    }

    if (activeView !== 'tape') {
      tapeDirty = true;
      scheduleDockLiveUpdate();
      return;
    }

    const isDefaultTimeDesc = sortCol === 'time' && sortDir === 'desc';
    let lastSide = null;
    const visibleNew = [];
    let inScopeCount = 0;
    const symMode = isSymbolScope();
    const focused = sanitizeSymbol(serverConfig.focusedSymbol);

    for (const p of newlyInserted) {
      const rule = getEffectiveRule(p.symbol);
      const inScope = symMode
        ? (Boolean(focused) && p.symbol === focused)
        : (rule.inPortfolio && rule.enabled);
      if (inScope) inScopeCount++;
      const ev = evaluatePrint(p);
      if (ev.visible) {
        visibleNew.push({ p, ev });
        if (ev.passesVolume && p.timestamp >= prevNewestTs) lastSide = p.side;
      }
    }

    // Fast top-prepend ONLY when all new visible prints are strictly newer than existing top row
    if (isDefaultTimeDesc && !hasHistoricalInsert && visibleNew.length > 0 && visibleNew.length <= 80) {
      visibleNew.sort((a, b) => (b.p.timestamp || 0) - (a.p.timestamp || 0));
      const html = visibleNew.map(({ p, ev }) => buildRowHTML(p, ev, true)).join('');
      els.tapeEmpty.classList.add('hidden');
      els.tapeTbody.insertAdjacentHTML('afterbegin', html);

      if (Number(prefs.maxRows) > 0) {
        const cap = Number(prefs.maxRows);
        while (els.tapeTbody.children.length > cap) {
          els.tapeTbody.removeChild(els.tapeTbody.lastElementChild);
        }
      }

      const { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem } = getFilteredRows();
      lastMatchedCache = matched;
      const effectiveTotalShown = Number(prefs.maxRows) > 0 ? Math.min(matched.length, Number(prefs.maxRows)) : matched.length;
      updateFooterStats(matched, effectiveTotalShown, filteredOut, askCnt, bidCnt, midCnt, totalPrem);
      scheduleDockLiveUpdate();
    } else if (visibleNew.length > 0 || (hasHistoricalInsert && inScopeCount > 0)) {
      renderTapeFull(false);
    } else if (inScopeCount > 0) {
      // Trades occurred for watchlist tickers but were filtered out by volume or other filters
      const { matched, filteredOut, askCnt, bidCnt, midCnt, totalPrem } = getFilteredRows();
      lastMatchedCache = matched;
      const effectiveTotalShown = Number(prefs.maxRows) > 0 ? Math.min(matched.length, Number(prefs.maxRows)) : matched.length;
      updateFooterStats(matched, effectiveTotalShown, filteredOut, askCnt, bidCnt, midCnt, totalPrem);
      scheduleDockLiveUpdate();
    } else {
      scheduleDockLiveUpdate();
    }
  }

  // Repeated Hits (Flow Alerts) UI Handlers
  function updateRhTabBadge() {
    if (els.tabRhCount) {
      els.tabRhCount.textContent = String(rawAlerts.length);
    }
  }

  function updateRhSoundButton() {
    if (!els.btnRhSound) return;
    if (prefs.rhSoundEnabled) {
      els.btnRhSound.textContent = '🔔 Sound On';
      els.btnRhSound.classList.remove('dimmed');
    } else {
      els.btnRhSound.textContent = '🔇 Sound Off';
      els.btnRhSound.classList.add('dimmed');
    }
  }

  let tapeDirty = false;

  function switchView(view) {
    activeView = view;
    closePopovers();
    els.tabTape.classList.toggle('active', view === 'tape');
    els.tabRh.classList.toggle('active', view === 'rh');
    if (els.tabOptions) els.tabOptions.classList.toggle('active', view === 'options');
    if (els.tabPricer) els.tabPricer.classList.toggle('active', view === 'pricer');
    if (els.tabOpportunities) els.tabOpportunities.classList.toggle('active', view === 'opportunities');
    if (els.tabVolChart) els.tabVolChart.classList.toggle('active', view === 'vol-chart');
    if (els.tabScanner) els.tabScanner.classList.toggle('active', view === 'scanner');
    if (els.tabNews) els.tabNews.classList.toggle('active', view === 'news');
    if (els.tabFundamentals) els.tabFundamentals.classList.toggle('active', view === 'fundamentals');
    if (els.tabTs) els.tabTs.classList.toggle('active', view === 'ts');

    els.tapeMain.classList.toggle('hidden', view !== 'tape');
    els.rhMain.classList.toggle('hidden', view !== 'rh');
    if (els.optionsMain) els.optionsMain.classList.toggle('hidden', view !== 'options');
    if (els.pricerMain) els.pricerMain.classList.toggle('hidden', view !== 'pricer');
    if (els.oppMain) els.oppMain.classList.toggle('hidden', view !== 'opportunities');
    if (els.volChartMain) els.volChartMain.classList.toggle('hidden', view !== 'vol-chart');
    if (els.scannerMain) els.scannerMain.classList.toggle('hidden', view !== 'scanner');
    if (els.newsMain) els.newsMain.classList.toggle('hidden', view !== 'news');
    if (els.fundMain) els.fundMain.classList.toggle('hidden', view !== 'fundamentals');
    if (els.tsMain) els.tsMain.classList.toggle('hidden', view !== 'ts');
    if (els.tapeToolbar) els.tapeToolbar.classList.toggle('hidden', view === 'options' || view === 'pricer' || view === 'opportunities' || view === 'vol-chart' || view === 'scanner' || view === 'ts' || view === 'news' || view === 'fundamentals');

    if (view === 'tape') {
      if (tapeDirty) {
        tapeDirty = false;
        renderTapeFull(true);
      }
    } else if (view === 'rh') {
      renderRhTable();
    } else if (view === 'options') {
      const targetSym = optChainSymbol
        || quoteBoxSymbol
        || sanitizeSymbol(prefs.quoteBoxSymbol)
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || '';
      renderOptTableHeader();
      if (targetSym && targetSym !== optChainSymbol) {
        loadOptionsSymbol(targetSym);
      } else if (targetSym && optExpiries.length === 0) {
        loadOptionsSymbol(targetSym);
      } else {
        updateOptSpotBar();
        renderOptTableBody();
      }
    } else if (view === 'pricer') {
      const targetSym = prSymbol
        || optChainSymbol
        || quoteBoxSymbol
        || sanitizeSymbol(prefs.quoteBoxSymbol)
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || '';
      renderPricerTickerStrip();
      if (targetSym && (targetSym !== prSymbol || prExpiries.length === 0)) {
        loadPricerSymbol(targetSym);
      } else {
        renderPricerAll();
      }
    } else if (view === 'opportunities') {
      fetchOpportunitiesSnapshot();
      renderOpportunitiesView();
    } else if (view === 'vol-chart') {
      if (els.vcRangeSelect) els.vcRangeSelect.value = prefs.vcRange || '2Y';
      renderVcStudiesModal();
      const targetSym = vcSymbol
        || optChainSymbol
        || quoteBoxSymbol
        || sanitizeSymbol(prefs.quoteBoxSymbol)
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || '';
      if (targetSym && (!vcData || vcData.symbol !== targetSym || vcData.range !== (prefs.vcRange || '2Y'))) {
        loadVolChart(targetSym);
      } else {
        requestAnimationFrame(() => {
          renderVcLegend(vcHoverIdx);
          drawVolChart();
        });
      }
    } else if (view === 'scanner') {
      renderScanSidebar();
      if (!scanUniverseRows.length) {
        loadScannerUniverse(false);
      } else {
        runActiveScan();
      }
    } else if (view === 'ts') {
      if (els.tsDateInput && !els.tsDateInput.value) {
        els.tsDateInput.value = getTodayEtDateStr();
      }
      renderTsHeader();
      const targetSym = tsSymbol
        || optChainSymbol
        || quoteBoxSymbol
        || sanitizeSymbol(prefs.quoteBoxSymbol)
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || '';
      if (targetSym && targetSym !== tsSymbol) {
        loadTimeAndSales(targetSym);
      } else {
        renderTsTable();
      }
    } else if (view === 'news') {
      newsUnreadCount = 0;
      updateNewsTabCount();
      updateNewsLivePill();
      if (!newsHasLoadedOnce) {
        loadNewsFeed(false);
      } else {
        renderNewsTable();
      }
    } else if (view === 'fundamentals') {
      const targetSym = fundSymbol
        || quoteBoxSymbol
        || optChainSymbol
        || sanitizeSymbol(prefs.quoteBoxSymbol)
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || '';
      if (targetSym && (!fundData || fundData.symbol !== targetSym)) {
        loadFundamentals(targetSym);
      }
    }
  }

  function rhSortValue(alert, key) {
    switch (key) {
      case 'time':       return Number(alert.timestamp) || 0;
      case 'symbol':     return String(alert.symbol || '');
      case 'contract':   return String(alert.optionLabel || alert.optionChain || '');
      case 'rule':       return String(alert.rhType || alert.ruleName || '');
      case 'trades':     return Number(alert.tradeCount || 0);
      case 'qty':        return Number(alert.size || 0);
      case 'premium':    return Number(alert.premium || 0);
      case 'askBidPrem': return Number(alert.askPrem || 0);
      case 'volOi':      return Number(alert.volOiRatio || 0);
      case 'flags':      return (alert.hasSweep ? 4 : 0) + (alert.isOpening ? 2 : 0) + (alert.hasFloor ? 1 : 0);
      case 'iv':         return alert.ivPct !== null && alert.ivPct !== undefined ? Number(alert.ivPct) : -Infinity;
      case 'theo':       return alert.theo !== null && alert.theo !== undefined ? Number(alert.theo) : -Infinity;
      default:           return Number(alert.timestamp) || 0;
    }
  }

  function getSortedRhAlerts() {
    if (rhSortCol === 'time' && rhSortDir === 'desc') {
      return rawAlerts;
    }
    const dir = rhSortDir === 'asc' ? 1 : -1;
    return [...rawAlerts].sort((a, b) => {
      const va = rhSortValue(a, rhSortCol);
      const vb = rhSortValue(b, rhSortCol);
      let cmp = 0;
      if (typeof va === 'string' || typeof vb === 'string') {
        cmp = String(va).localeCompare(String(vb));
      } else {
        cmp = va - vb;
      }
      if (cmp !== 0) return cmp * dir;
      return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
    });
  }

  function renderRhHeader() {
    if (!els.rhThead) return;
    const order = (prefs.rhColOrder && prefs.rhColOrder.length > 0) ? prefs.rhColOrder : DEFAULT_RH_COL_KEYS;
    els.rhThead.innerHTML = `<tr>${order.map(k => {
      const col = RH_COL_MAP.get(k);
      if (!col) return '';
      const isSort = rhSortCol === col.key;
      const sortArrow = isSort ? (rhSortDir === 'desc' ? ' ▾' : ' ▴') : '';
      return `<th class="${col.num ? 'num' : ''}" style="${col.style || ''}" data-sort="${escHtml(col.key)}" data-drag-col="${escHtml(col.key)}" title="${escHtml(col.label)} (Click to sort, Right-click &amp; drag to move column)">${escHtml(col.label)}${sortArrow}</th>`;
    }).join('')}</tr>`;
  }

  function buildRhCell(colKey, alert, ctx) {
    switch (colKey) {
      case 'time':
        return `<td class="mono" style="color:${ctx.sideColor};">${escHtml(alert.timeStr || '—')}</td>`;
      case 'symbol':
        return `<td class="mono" style="color:${ctx.sideColor}; font-weight:700;">${escHtml(alert.symbol)}</td>`;
      case 'contract':
        return `<td class="mono" style="color:${ctx.sideColor};">${escHtml(alert.optionLabel || alert.optionChain || '—')}</td>`;
      case 'rule':
        return `<td><span class="rh-badge ${ctx.rhClass}">RH${ctx.arrow ? ` ${ctx.arrow}` : ''}</span><span class="mono" style="font-size:11px;">${escHtml(ctx.ruleLabel)}</span></td>`;
      case 'trades':
        return `<td class="num num-font">${alert.tradeCount || 1}</td>`;
      case 'qty':
        return `<td class="num num-font">${Number(alert.size || 0).toLocaleString()}</td>`;
      case 'premium':
        return `<td class="num num-font" style="font-weight:700; color:var(--amber-bright);">${fmtPremium(alert.premium)}</td>`;
      case 'askBidPrem':
        return `<td class="num num-font" style="font-size:11px;"><span style="color:var(--green-tape);">${fmtPremium(alert.askPrem)}</span> / <span style="color:var(--red-tape);">${fmtPremium(alert.bidPrem)}</span></td>`;
      case 'volOi':
        return `<td class="num num-font">${alert.volOiRatio ? `${Number(alert.volOiRatio).toFixed(2)}x` : '—'}</td>`;
      case 'flags':
        return `<td>${ctx.flags.join(' ') || '—'}</td>`;
      case 'iv':
        return `<td class="num num-font">${alert.ivPct !== null && alert.ivPct !== undefined ? `${Number(alert.ivPct).toFixed(2)}%` : '—'}</td>`;
      case 'theo':
        return `<td class="num num-font">${alert.theo !== null && alert.theo !== undefined ? `$${Number(alert.theo).toFixed(2)}` : '—'}</td>`;
      default:
        return '<td>—</td>';
    }
  }

  function buildRhRowHTML(alert) {
    const arrow = alert.rhType === 'ascending' ? '↑' : alert.rhType === 'descending' ? '↓' : '';
    const rhClass = alert.rhType === 'ascending' ? 'rh-ascending' : alert.rhType === 'descending' ? 'rh-descending' : 'rh-neutral';
    const rowClass = alert.rhType === 'ascending' ? 'rh-row-ascending' : alert.rhType === 'descending' ? 'rh-row-descending' : 'rh-row-neutral';
    const ruleLabel = alert.rhType === 'ascending'
      ? 'RepeatedHitsAscendingFill (paying up)'
      : alert.rhType === 'descending'
      ? 'RepeatedHitsDescendingFill (stepping down)'
      : 'RepeatedHits';

    const flags = [];
    if (alert.hasSweep) flags.push('<span class="flag-badge" style="color:var(--amber-bright);">SWEEP</span>');
    if (alert.isOpening) flags.push('<span class="flag-badge" style="color:var(--green-tape);">OPEN</span>');
    if (alert.hasFloor) flags.push('<span class="flag-badge">FLOOR</span>');

    const sc = sideClass(alert.side);
    const sideColor = sc === 'side-ask' ? 'var(--green-tape)' : sc === 'side-bid' ? 'var(--red-tape)' : 'var(--text-bright)';
    const ctx = { arrow, rhClass, ruleLabel, flags, sideColor };
    const order = (prefs.rhColOrder && prefs.rhColOrder.length > 0) ? prefs.rhColOrder : DEFAULT_RH_COL_KEYS;
    const tds = order.map(k => buildRhCell(k, alert, ctx)).join('');

    return `<tr class="${rowClass}" data-alert-id="${escHtml(alert.id)}" data-symbol="${escHtml(alert.symbol)}" title="Click to view ${escHtml(alert.symbol)} on Trades Tape">${tds}</tr>`;
  }

  function renderRhTable() {
    renderRhHeader();
    if (!els.rhTbody) return;
    if (rawAlerts.length === 0) {
      els.rhTbody.innerHTML = '';
      if (els.rhEmpty) els.rhEmpty.classList.remove('hidden');
      return;
    }
    if (els.rhEmpty) els.rhEmpty.classList.add('hidden');
    const sorted = getSortedRhAlerts();
    els.rhTbody.innerHTML = sorted.map(a => buildRhRowHTML(a)).join('');
  }

  function showRhPopup(alert) {
    if (!els.rhPopupContainer) return;
    const arrow = alert.rhType === 'ascending' ? '↑' : alert.rhType === 'descending' ? '↓' : '';
    const rhClass = alert.rhType === 'ascending' ? 'rh-ascending' : alert.rhType === 'descending' ? 'rh-descending' : 'rh-neutral';
    const ruleLabel = alert.rhType === 'ascending'
      ? 'RepeatedHitsAscendingFill (paying up)'
      : alert.rhType === 'descending'
      ? 'RepeatedHitsDescendingFill (stepping down)'
      : 'RepeatedHits';

    const card = document.createElement('div');
    card.className = `rh-popup-card ${rhClass}`;
    card.innerHTML = `
      <div class="rh-popup-head">
        <span class="rh-badge ${rhClass}">RH${arrow ? ` ${arrow}` : ''}</span>
        <span class="rh-popup-title">${escHtml(ruleLabel)}</span>
        <button type="button" class="rh-popup-close" aria-label="Dismiss">✕</button>
      </div>
      <div class="rh-popup-body">
        <div class="rh-popup-contract">${escHtml(alert.symbol)} ${escHtml(alert.optionLabel || alert.optionChain || '')}</div>
        <div class="rh-popup-metrics">
          <span>${Number(alert.size || 0).toLocaleString()} contracts</span> · 
          <strong style="color:var(--amber-bright);">${fmtPremium(alert.premium)}</strong> · 
          <span>${alert.tradeCount || 1} fills</span>
        </div>
      </div>
    `;

    card.querySelector('.rh-popup-close').addEventListener('click', (e) => {
      e.stopPropagation();
      card.remove();
    });

    card.addEventListener('click', () => {
      switchView('rh');
      card.remove();
    });

    els.rhPopupContainer.appendChild(card);

    while (els.rhPopupContainer.children.length > 4) {
      els.rhPopupContainer.removeChild(els.rhPopupContainer.firstChild);
    }

    setTimeout(() => {
      if (card.parentNode) {
        card.style.opacity = '0';
        card.style.transform = 'translateX(20px)';
        setTimeout(() => card.remove(), 200);
      }
    }, 7000);
  }

  function ingestAlert(alert, matchedTradeIds, { batchMode = false } = {}) {
    if (!alert || !alert.symbol) return;
    if (seenAlertIds.has(alert.id)) return;
    seenAlertIds.add(alert.id);

    const ts = Number(alert.timestamp) || 0;
    const isNewTop = rawAlerts.length === 0 || ts >= (Number(rawAlerts[0].timestamp) || 0);
    if (isNewTop) {
      rawAlerts.unshift(alert);
    } else {
      rawAlerts.push(alert);
      if (!batchMode) rawAlerts.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
    }
    if (!batchMode && rawAlerts.length > 1000) {
      const removed = rawAlerts.pop();
      seenAlertIds.delete(removed.id);
    }
    updateRhTabBadge();

    const tids = Array.isArray(matchedTradeIds) && matchedTradeIds.length > 0
      ? matchedTradeIds
      : (Array.isArray(alert.tradeIds) ? alert.tradeIds : []);

    const rhInfo = {
      alertId: alert.id,
      symbol: alert.symbol,
      ruleName: alert.ruleName,
      rhType: alert.rhType || 'neutral',
      totalPremium: alert.premium,
      tradeCount: alert.tradeCount,
      timestamp: alert.timestamp
    };

    const tagDomRow = (strId) => {
      const tr = document.querySelector(`tr[data-print-id="${CSS.escape(strId)}"]`);
      if (!tr) return false;
      tr.classList.remove('rh-row', 'rh-row-ascending', 'rh-row-descending', 'rh-row-neutral');
      const rhRowCls = rhInfo.rhType === 'ascending' ? 'rh-row-ascending' : rhInfo.rhType === 'descending' ? 'rh-row-descending' : 'rh-row-neutral';
      tr.classList.add('rh-row', rhRowCls);

      const rhCell = tr.querySelector('td.col-rh');
      if (rhCell) {
        let label = 'RH';
        let rhClass = 'rh-neutral';
        let title = 'RepeatedHits';
        if (rhInfo.rhType === 'ascending') {
          label = 'RHA ↑';
          rhClass = 'rh-ascending';
          title = 'RepeatedHitsAscendingFill (paying up)';
        } else if (rhInfo.rhType === 'descending') {
          label = 'RHD ↓';
          rhClass = 'rh-descending';
          title = 'RepeatedHitsDescendingFill (stepping down)';
        }
        rhCell.innerHTML = `<span class="rh-col-badge ${rhClass}" title="${title}">${label}</span>`;
      }
      return true;
    };

    let matchedAnyPrint = false;
    let matchedAnyDomRow = false;
    for (const tid of tids) {
      const strId = String(tid);
      rhTradeMap.set(strId, rhInfo);
      if (rhTradeMap.size > 20000) {
        const firstKey = rhTradeMap.keys().next().value;
        rhTradeMap.delete(firstKey);
      }

      const print = rawPrints.find(p => String(p.id) === strId);
      if (print) {
        print.rh = rhInfo;
        matchedAnyPrint = true;
      }
      if (tagDomRow(strId)) matchedAnyDomRow = true;
    }

    // Fallback match by contract + timestamp when REST flow-alerts omit tradeIds
    if (!matchedAnyPrint && alert.optionChain && alert.timestamp) {
      for (const p of rawPrints) {
        if (p.optionChain === alert.optionChain && Math.abs((p.timestamp || 0) - alert.timestamp) <= 3000) {
          p.rh = rhInfo;
          rhTradeMap.set(String(p.id), rhInfo);
          matchedAnyPrint = true;
          if (tagDomRow(String(p.id))) matchedAnyDomRow = true;
        }
      }
    }

    // If none of the constituent prints are in the tape buffer, insert the Repeated Hit itself into the tape
    let insertedToTape = false;
    if (!matchedAnyPrint && !seenClientIds.has(alert.id)) {
      rhTradeMap.set(String(alert.id), rhInfo);
      mergePrintsFromBatch([{ ...alert, rh: rhInfo }]);
      insertedToTape = true;
    }

    if (!batchMode) {
      const threshold = Number(prefs.rhThreshold) || 250000;
      if ((alert.premium || 0) >= threshold) {
        playRhAlertSound(alert.rhType);
        showRhPopup(alert);
      }
    }

    if (activeView === 'rh') {
      if (els.rhEmpty) els.rhEmpty.classList.add('hidden');
      if (els.rhTbody && !batchMode) {
        if (rhSortCol === 'time' && rhSortDir === 'desc' && isNewTop) {
          const rowHtml = buildRhRowHTML(alert);
          els.rhTbody.insertAdjacentHTML('afterbegin', rowHtml);
        } else {
          renderRhTable();
        }
      }
    } else if (!batchMode && (insertedToTape || (matchedAnyDomRow && prefs.rhOnly))) {
      renderTapeFull(false);
    }
  }

  function ingestAlerts(alerts) {
    if (!Array.isArray(alerts) || alerts.length === 0) return;
    for (const a of alerts) {
      ingestAlert(a, a.tradeIds, { batchMode: true });
    }
    rawAlerts.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
    if (rawAlerts.length > 1000) {
      const removed = rawAlerts.splice(1000);
      for (const r of removed) seenAlertIds.delete(r.id);
    }
  }

  function exportRhToCsv() {
    if (rawAlerts.length === 0) {
      showToast('No repeated hits alerts to export');
      return;
    }
    const headers = ['TIME', 'SYMBOL', 'CONTRACT', 'RULE', 'TRADES', 'TOTAL_QTY', 'TOTAL_PREM', 'ASK_PREM', 'BID_PREM', 'VOL_OI', 'FLAGS', 'IV', 'THEO'];
    const lines = [headers.map(h => `"${h}"`).join(',')];
    for (const a of rawAlerts) {
      const row = [
        a.timeStr || '',
        a.symbol || '',
        a.optionLabel || a.optionChain || '',
        a.ruleName || '',
        a.tradeCount || 1,
        a.size || 0,
        a.premium || 0,
        a.askPrem || 0,
        a.bidPrem || 0,
        a.volOiRatio || 0,
        [a.hasSweep ? 'SWEEP' : '', a.isOpening ? 'OPENING' : '', a.hasFloor ? 'FLOOR' : ''].filter(Boolean).join(' '),
        a.ivPct ?? '',
        a.theo ?? ''
      ].map(v => {
        const s = String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      });
      lines.push(row.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `repeated_hits_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${rawAlerts.length} repeated hits alerts to CSV`);
  }

  // =========================================================================
  // LiveVol-Style Options Chain Tab (Calls | STRIKE | Puts by Expiration)
  // =========================================================================
  const OPT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let optChainSymbol = '';
  let optExpiries = [];
  let optExpandedExpiries = new Set();
  let optLoadedChains = new Map(); // expiry -> { strikes, callOi, putOi, callVolume, putVolume, ... }
  let optLoadingExpiries = new Set();
  let optReqSeq = 0;

  function fmtOptExpLabel(iso, { uppercase = false, alwaysYear = false } = {}) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    const curYear = String(new Date().getFullYear());
    const mon = OPT_MONTHS[Number(m) - 1] || m;
    const yrPart = (alwaysYear || y !== curYear) ? `'${y.slice(2)}` : '';
    const label = `${mon}${Number(d)}${yrPart}`;
    return uppercase ? label.toUpperCase() : label;
  }

  function getOptCallCols() {
    const keys = (Array.isArray(prefs.optCallCols) && prefs.optCallCols.length > 0) ? prefs.optCallCols : DEFAULT_OPT_CALL_COLS;
    const cols = keys.map(k => OPT_COL_MAP.get(k)).filter(Boolean);
    return cols.length > 0 ? cols : DEFAULT_OPT_CALL_COLS.map(k => OPT_COL_MAP.get(k));
  }

  function getOptPutCols() {
    const keys = (Array.isArray(prefs.optPutCols) && prefs.optPutCols.length > 0) ? prefs.optPutCols : DEFAULT_OPT_PUT_COLS;
    const cols = keys.map(k => OPT_COL_MAP.get(k)).filter(Boolean);
    return cols.length > 0 ? cols : DEFAULT_OPT_PUT_COLS.map(k => OPT_COL_MAP.get(k));
  }

  function getOptSpotPrice() {
    if (!optChainSymbol) return null;
    if (Number.isFinite(Number(livePrices[optChainSymbol]))) return Number(livePrices[optChainSymbol]);
    if (quoteBoxData && quoteBoxData.symbol === optChainSymbol && Number.isFinite(Number(quoteBoxData.last))) {
      return Number(quoteBoxData.last);
    }
    return null;
  }

  function updateOptSpotBar() {
    if (!els.optSpotSym) return;
    if (!optChainSymbol) {
      els.optSpotSym.textContent = '—';
      els.optSpotPrice.textContent = '—';
      els.optSpotChg.textContent = '';
      return;
    }
    els.optSpotSym.textContent = optChainSymbol;
    const spot = getOptSpotPrice();
    els.optSpotPrice.textContent = spot !== null ? spot.toFixed(2) : '—';

    let chg = null;
    let pct = null;
    if (quoteBoxData && quoteBoxData.symbol === optChainSymbol) {
      if (spot !== null && Number.isFinite(Number(quoteBoxData.prevClose)) && Number(quoteBoxData.prevClose) > 0) {
        chg = spot - Number(quoteBoxData.prevClose);
        pct = (chg / Number(quoteBoxData.prevClose)) * 100;
      } else if (Number.isFinite(Number(quoteBoxData.change))) {
        chg = Number(quoteBoxData.change);
        pct = Number.isFinite(Number(quoteBoxData.changePct)) ? Number(quoteBoxData.changePct) : null;
      }
    }
    if (chg !== null) {
      const cls = chg > 0 ? 'pos' : chg < 0 ? 'neg' : 'zero';
      const arrow = chg > 0 ? '↑' : chg < 0 ? '↓' : '•';
      const pctStr = pct !== null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(2)}%)` : '';
      els.optSpotChg.className = `opt-spot-chg num-font ${cls}`;
      els.optSpotChg.textContent = `${arrow} ${Math.abs(chg).toFixed(2)}${pctStr}`;
    } else {
      els.optSpotChg.className = 'opt-spot-chg num-font zero';
      els.optSpotChg.textContent = '';
    }

    if (els.optExpSummary) {
      const filteredExps = getFilteredOptExpiries();
      const openCnt = filteredExps.filter(e => optExpandedExpiries.has(e.expiry)).length;
      els.optExpSummary.textContent = `${filteredExps.length} expiration${filteredExps.length === 1 ? '' : 's'} · ${openCnt} expanded`;
    }
  }

  function getFilteredOptExpiries() {
    const f = els.optExpFilter?.value || 'all';
    return optExpiries.filter(e => {
      if (f === 'monthly') return e.isMonthly;
      if (f === '60') return e.dte <= 60;
      if (f === '180') return e.dte <= 180;
      return true;
    });
  }

  function renderOptTermRibbon() {
    if (!els.optTermRibbon) return;
    const list = getFilteredOptExpiries();
    if (!optChainSymbol || list.length === 0) {
      els.optTermRibbon.innerHTML = '';
      return;
    }
    els.optTermRibbon.innerHTML = list.map(e => {
      const isOpen = optExpandedExpiries.has(e.expiry);
      const expLbl = fmtOptExpLabel(e.expiry, { uppercase: false, alwaysYear: false });
      const ivStr = e.atmIv !== null && e.atmIv !== undefined ? Number(e.atmIv).toFixed(2) : '—';
      const hasChg = e.atmIvChg !== null && e.atmIvChg !== undefined && Number.isFinite(Number(e.atmIvChg));
      const chgNum = hasChg ? Number(e.atmIvChg) : null;
      const chgStr = hasChg ? `${chgNum > 0 ? '+' : ''}${chgNum.toFixed(2)}` : '—';
      const chgCls = !hasChg || Math.abs(chgNum) < 0.005 ? 'flat' : (chgNum > 0 ? 'pos' : 'neg');
      const prevStr = e.prevAtmIv !== null && e.prevAtmIv !== undefined ? ` (Prev: ${Number(e.prevAtmIv).toFixed(2)}%)` : '';
      return `
        <button type="button" class="opt-term-chip ${isOpen ? 'open' : ''}" data-opt-chip="${escHtml(e.expiry)}" title="${escHtml(e.expiry)} (${e.dte}d) · ATM IV ${ivStr}% · Chg ${chgStr}${prevStr}">
          <span class="opt-term-exp">${escHtml(expLbl)}</span>
          <span class="opt-term-iv">${escHtml(ivStr)}</span>
          <span class="opt-term-move ${chgCls}">${escHtml(chgStr)}</span>
        </button>
      `;
    }).join('');
  }

  function renderOptTableHeader() {
    if (!els.optThead) return;
    const callCols = getOptCallCols();
    const putCols = getOptPutCols();

    if (els.btnOptColumns) {
      els.btnOptColumns.textContent = `COLUMNS (${Math.max(callCols.length, putCols.length)})`;
    }

    const ths = [
      ...callCols.map(c => `<th data-opt-col="c_${c.key}" data-drag-col="${escHtml(c.key)}" data-drag-group="call" title="Call ${escHtml(c.label)} (Right-click &amp; drag to move column)">c${escHtml(c.label)}</th>`),
      `<th class="opt-th-strike">STRIKE</th>`,
      ...putCols.map(c => `<th data-opt-col="p_${c.key}" data-drag-col="${escHtml(c.key)}" data-drag-group="put" title="Put ${escHtml(c.label)} (Right-click &amp; drag to move column)">p${escHtml(c.label)}</th>`)
    ];
    els.optThead.innerHTML = `<tr>${ths.join('')}</tr>`;
  }

  function buildOsiFallback(sym, expiry, sideChar, strike) {
    const cleanSym = String(sym || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const parts = String(expiry || '').split('-');
    if (!cleanSym || parts.length !== 3) return '';
    const yymmdd = `${parts[0].slice(2)}${parts[1]}${parts[2]}`;
    const strikeInt = Math.round(Number(strike) * 1000);
    return `${cleanSym}${yymmdd}${sideChar}${String(strikeInt).padStart(8, '0')}`;
  }

  function formatOptCell(colKey, sideData, { isItm = false, hotThreshold = 250, optionSymbol = '', contractLabel = '' } = {}) {
    const itmCls = isItm ? ' opt-itm' : '';
    if (!sideData) {
      return `<td class="opt-muted${itmCls}"></td>`;
    }
    const v = sideData[colKey];
    switch (colKey) {
      case 'oi':
        return `<td class="${itmCls.trim()}">${v > 0 ? Number(v).toLocaleString() : ''}</td>`;
      case 'oiChg': {
        if (v === null || v === undefined || v === 0) return `<td class="opt-muted${itmCls}"></td>`;
        const cCls = v > 0 ? ' opt-pos' : ' opt-neg';
        return `<td class="${(itmCls + cCls).trim()}">${v > 0 ? '+' : ''}${Number(v).toLocaleString()}</td>`;
      }
      case 'volume': {
        if (!v || v <= 0) return `<td class="${itmCls.trim()}"></td>`;
        const osi = sideData.optionSymbol || optionSymbol || '';
        const volCls = v >= hotThreshold ? ' opt-vol-hot' : ' opt-vol-active';
        const selCls = (osi && osi === optTradesContract) ? ' opt-vol-selected' : '';
        const clickCls = osi ? ' opt-vol-clickable' : '';
        const attrs = osi ? ` data-opt-vol-sym="${escHtml(osi)}" data-opt-vol-label="${escHtml(contractLabel)}" title="Click to view individual trades for ${escHtml(contractLabel || osi)}"` : '';
        return `<td class="${(itmCls + volCls + clickCls + selCls).trim()}"${attrs}>${Number(v).toLocaleString()}</td>`;
      }
      case 'askVol':
      case 'bidVol':
      case 'sweepVol':
      case 'multiVol':
        return `<td class="${itmCls.trim()}">${v > 0 ? Number(v).toLocaleString() : ''}</td>`;
      case 'volOi':
        return `<td class="${itmCls.trim()}">${v !== null && v !== undefined && v > 0 ? `${Number(v).toFixed(2)}x` : ''}</td>`;
      case 'premium':
        return `<td class="${itmCls.trim()}">${v > 0 ? fmtPremium(v) : ''}</td>`;
      case 'bid':
      case 'mid':
      case 'ask':
      case 'last':
      case 'highPrice':
      case 'lowPrice':
      case 'avgPrice':
      case 'spread':
      case 'theo':
        return `<td class="${itmCls.trim()}">${v !== null && v !== undefined && Number.isFinite(Number(v)) && (colKey === 'mid' || colKey === 'theo' || Number(v) > 0) ? Number(v).toFixed(2) : ''}</td>`;
      case 'iv':
      case 'theoIv':
        return `<td class="${itmCls.trim()}">${v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v).toFixed(2) : ''}</td>`;
      case 'delta':
        return `<td class="${itmCls.trim()}">${v !== null && v !== undefined && Number.isFinite(Number(v)) ? Math.abs(Number(v)).toFixed(2) : ''}</td>`;
      case 'gamma':
      case 'theta':
      case 'vega':
      case 'rho':
      case 'charm':
      case 'vanna':
        return `<td class="${itmCls.trim()}">${v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v).toFixed(3) : ''}</td>`;
      default:
        return `<td class="${itmCls.trim()}"></td>`;
    }
  }

  function filterStrikesAroundSpot(strikes, spot) {
    const mode = els.optStrikesSelect?.value || 'all';
    if (mode === 'all' || !Array.isArray(strikes) || strikes.length === 0) return strikes;
    const half = Math.max(5, Number(mode) || 15);
    if (spot === null || !Number.isFinite(spot)) {
      const midIdx = Math.floor(strikes.length / 2);
      return strikes.slice(Math.max(0, midIdx - half), midIdx + half + 1);
    }
    let closestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < strikes.length; i++) {
      const d = Math.abs(strikes[i].strike - spot);
      if (d < bestDiff) {
        bestDiff = d;
        closestIdx = i;
      }
    }
    const start = Math.max(0, closestIdx - half);
    const end = Math.min(strikes.length, closestIdx + half + 1);
    return strikes.slice(start, end);
  }

  function renderOptTableBody() {
    if (!els.optTbody) return;
    const list = getFilteredOptExpiries();
    if (!optChainSymbol || list.length === 0) {
      els.optTbody.innerHTML = '';
      if (els.optEmpty) els.optEmpty.classList.remove('hidden');
      updateOptSpotBar();
      return;
    }
    if (els.optEmpty) els.optEmpty.classList.add('hidden');

    const callCols = getOptCallCols();
    const putCols = getOptPutCols();
    const totalCols = callCols.length + 1 + putCols.length;
    const spot = getOptSpotPrice();

    const rowsHtml = [];
    for (const expObj of list) {
      const exp = expObj.expiry;
      const isOpen = optExpandedExpiries.has(exp);
      const isLoading = optLoadingExpiries.has(exp);
      const chain = optLoadedChains.get(exp);

      const cOi = chain ? chain.callOi : expObj.callOi;
      const pOi = chain ? chain.putOi : expObj.putOi;
      const cVol = chain ? chain.callVolume : expObj.callVolume;
      const pVol = chain ? chain.putVolume : expObj.putVolume;
      const expTitle = `${fmtOptExpLabel(exp, { uppercase: true, alwaysYear: true })} - ${expObj.dte} DAYS`;
      const weeklyBadge = expObj.isMonthly ? '' : '<span class="opt-exp-weekly-tag" title="Weekly / Non-Monthly Expiration">W</span>';
      const hasExpChg = expObj.atmIvChg !== null && expObj.atmIvChg !== undefined && Number.isFinite(Number(expObj.atmIvChg));
      const expChgNum = hasExpChg ? Number(expObj.atmIvChg) : null;
      const expChgHtml = hasExpChg
        ? ` (<span style="color:${Math.abs(expChgNum) < 0.005 ? 'var(--text-dim)' : (expChgNum > 0 ? 'var(--green-tape)' : 'var(--red-tape)')};">${expChgNum > 0 ? '+' : ''}${expChgNum.toFixed(2)}</span>)`
        : '';
      const ivChip = expObj.atmIv !== null && expObj.atmIv !== undefined
        ? `<span><span class="opt-exp-stat-lbl">IV:</span><span class="opt-exp-stat-val iv">${Number(expObj.atmIv).toFixed(2)}%${expChgHtml}</span></span>`
        : '';

      rowsHtml.push(`
        <tr class="opt-exp-row ${isOpen ? 'is-open' : ''}" data-opt-exp="${escHtml(exp)}">
          <td colspan="${totalCols}">
            <div class="opt-exp-bar">
              <span class="opt-exp-left">
                <span class="opt-exp-arrow">${isOpen ? '▼' : '▶'}</span>
                <span>${escHtml(expTitle)}</span>
                ${weeklyBadge}
              </span>
              <span class="opt-exp-stats">
                <span><span class="opt-exp-stat-lbl">CALL OI:</span><span class="opt-exp-stat-val">${Number(cOi || 0).toLocaleString()}</span></span>
                <span><span class="opt-exp-stat-lbl">CALL VOL:</span><span class="opt-exp-stat-val vol">${Number(cVol || 0).toLocaleString()}</span></span>
                <span><span class="opt-exp-stat-lbl">PUT VOL:</span><span class="opt-exp-stat-val vol">${Number(pVol || 0).toLocaleString()}</span></span>
                <span><span class="opt-exp-stat-lbl">PUT OI:</span><span class="opt-exp-stat-val">${Number(pOi || 0).toLocaleString()}</span></span>
                ${ivChip}
              </span>
            </div>
          </td>
        </tr>
      `);

      if (!isOpen) continue;

      if (isLoading && !chain) {
        rowsHtml.push(`<tr class="opt-loading-row"><td colspan="${totalCols}" class="mono">Loading ${escHtml(optChainSymbol)} ${escHtml(exp)} strikes &amp; greeks...</td></tr>`);
        continue;
      }

      const rawStrikes = chain?.strikes || [];
      const visibleStrikes = filterStrikesAroundSpot(rawStrikes, spot);
      if (visibleStrikes.length === 0) {
        rowsHtml.push(`<tr class="opt-loading-row"><td colspan="${totalCols}" class="mono">No strikes available for ${escHtml(exp)}</td></tr>`);
        continue;
      }

      // Compute dynamic volume heat threshold for this expiry
      let maxVol = 0;
      for (const s of visibleStrikes) {
        if ((s.call?.volume || 0) > maxVol) maxVol = s.call.volume;
        if ((s.put?.volume || 0) > maxVol) maxVol = s.put.volume;
      }
      const hotThreshold = Math.max(50, Math.round(maxVol * 0.45));
      const shortExp = fmtOptExpLabel(exp, { uppercase: false, alwaysYear: false });

      // Find index of ATM spot divider (last strike <= spot)
      let atmAfterIdx = -1;
      if (spot !== null && Number.isFinite(spot)) {
        for (let i = 0; i < visibleStrikes.length - 1; i++) {
          if (visibleStrikes[i].strike <= spot && visibleStrikes[i + 1].strike > spot) {
            atmAfterIdx = i;
            break;
          }
        }
      }

      for (let i = 0; i < visibleStrikes.length; i++) {
        const s = visibleStrikes[i];
        const callItm = spot !== null && s.strike < spot;
        const putItm = spot !== null && s.strike > spot;
        const isAtmClose = spot !== null && Math.abs(s.strike - spot) <= (spot * 0.015);
        const strikeTxt = `${optChainSymbol} ${shortExp} ${Number(s.strike).toFixed(2)}`;
        const rowCls = [
          'opt-strike-row',
          isAtmClose ? 'opt-atm-row' : '',
          i === atmAfterIdx ? 'opt-atm-after' : ''
        ].filter(Boolean).join(' ');

        const callOsi = s.call?.optionSymbol || buildOsiFallback(optChainSymbol, exp, 'C', s.strike);
        const putOsi = s.put?.optionSymbol || buildOsiFallback(optChainSymbol, exp, 'P', s.strike);
        const cCells = callCols.map(c => formatOptCell(c.key, s.call, {
          isItm: callItm,
          hotThreshold,
          optionSymbol: callOsi,
          contractLabel: `${strikeTxt} C`
        })).join('');
        const pCells = putCols.map(c => formatOptCell(c.key, s.put, {
          isItm: putItm,
          hotThreshold,
          optionSymbol: putOsi,
          contractLabel: `${strikeTxt} P`
        })).join('');
        rowsHtml.push(`<tr class="${rowCls}">${cCells}<td class="opt-strike-cell">${escHtml(strikeTxt)}</td>${pCells}</tr>`);
      }
    }

    els.optTbody.innerHTML = rowsHtml.join('');
    renderOptTermRibbon();
    updateOptSpotBar();
  }

  // --- Real-Time Skew Curve & Blended Theo Visualizer State ---
  let optTheoSurfaces = new Map(); // expiry -> visualizer payload from server
  let optSkewSelectedExpiry = '';
  let optSkewAxisMode = 'strike';  // 'strike' | 'sigma'
  let optSkewVisible = true;
  let optSkewHoverClientX = null;
  let optSkewRafPending = false;
  let optSkewChartGeom = null;

  function scheduleOptSkewRender() {
    if (optSkewRafPending) return;
    optSkewRafPending = true;
    requestAnimationFrame(() => {
      optSkewRafPending = false;
      renderOptSkewVisualizer();
    });
  }

  function syncOptSkewExpSelect() {
    if (!els.optSkewExpSelect) return;
    const loadedExps = Array.from(optTheoSurfaces.keys()).sort();
    const allChoices = loadedExps.length > 0
      ? loadedExps
      : Array.from(optExpandedExpiries).sort();

    if (allChoices.length === 0) {
      optSkewSelectedExpiry = '';
      els.optSkewExpSelect.innerHTML = '<option value="">No expiry</option>';
      return;
    }
    if (!optSkewSelectedExpiry || !allChoices.includes(optSkewSelectedExpiry)) {
      optSkewSelectedExpiry = allChoices[0];
    }
    els.optSkewExpSelect.innerHTML = allChoices.map(exp => {
      const expObj = optExpiries.find(e => e.expiry === exp);
      const dteTxt = expObj ? ` (${expObj.dte}d)` : '';
      const lbl = `${fmtOptExpLabel(exp, { uppercase: true, alwaysYear: true })}${dteTxt}`;
      const sel = exp === optSkewSelectedExpiry ? ' selected' : '';
      return `<option value="${escHtml(exp)}"${sel}>${escHtml(lbl)}</option>`;
    }).join('');
  }

  function updateOptSkewBadgesAndMetrics(surf) {
    if (els.optSkewConfBadge) {
      if (!surf) {
        els.optSkewConfBadge.textContent = 'Fits —';
        els.optSkewConfBadge.className = 'opt-skew-badge opt-skew-conf';
        els.optSkewConfBadge.title = '10-Snapshot Rolling Market Fit: waiting for chain snapshot';
      } else if (surf.manualPinned) {
        els.optSkewConfBadge.textContent = 'MANUAL';
        els.optSkewConfBadge.className = 'opt-skew-badge opt-skew-conf conf-med';
        els.optSkewConfBadge.title = 'Manual parameters pinned from Exp panel (Reset to Live to resume 10-snapshot market fit)';
      } else {
        const fc = Number(surf.fitCount || 0);
        const mh = Number(surf.maxHistory || 10);
        els.optSkewConfBadge.textContent = `10-Fit ${fc}/${mh}`;
        els.optSkewConfBadge.className = 'opt-skew-badge opt-skew-conf';
        els.optSkewConfBadge.title = [
          `Pure 10-Snapshot Rolling Market Fit (${fc}/${mh} snapshots)`,
          `• Book Stability: ${Math.round((surf.bookStability || 0) * 100)}%`,
          surf.fitR2 !== null && surf.fitR2 !== undefined ? `• Latest Fit R²: ${Number(surf.fitR2).toFixed(3)}` : ''
        ].filter(Boolean).join('\n');
      }
    }

    if (els.optSkewHtbBadge) {
      if (surf && surf.isHtb) {
        els.optSkewHtbBadge.classList.remove('hidden');
        els.optSkewHtbBadge.textContent = `HTB · ${Number(surf.borrowRatePct || 0).toFixed(1)}%`;
        els.optSkewHtbBadge.title = `Hard-To-Borrow detected across ${surf.htbPairsUsed || 0} tight parity pairs (F_struct ${surf.fStruct?.toFixed(2)} vs F_imp ${surf.fImplied?.toFixed(2)} · Borrow ${Number(surf.borrowRatePct || 0).toFixed(2)}%/yr)`;
      } else {
        els.optSkewHtbBadge.classList.add('hidden');
      }
    }

    if (els.optSkewMetrics) {
      if (!surf) {
        els.optSkewMetrics.innerHTML = '';
      } else {
        const atmMod = surf.modelParams ? (surf.modelParams.atmVol * 100).toFixed(2) : '—';
        const dnS = surf.modelParams ? (surf.modelParams.dnSkew * 100).toFixed(1) : '—';
        const upS = surf.modelParams ? (surf.modelParams.upSkew * 100).toFixed(1) : '—';
        const fwdStr = surf.effectiveForward ? surf.effectiveForward.toFixed(2) : '—';
        const tStr = Number.isFinite(surf.effDays) ? `${surf.effDays.toFixed(1)}d` : '—';
        const rStr = Number.isFinite(surf.ratePct) ? `${surf.ratePct.toFixed(2)}%` : '—';
        const r2Str = surf.fitR2 !== null && surf.fitR2 !== undefined ? `R² ${Number(surf.fitR2).toFixed(2)}` : '';
        const divTag = surf.pvDividends > 0 ? `<span>DIV <b>$${Number(surf.pvDividends).toFixed(2)}</b></span>` : '';
        els.optSkewMetrics.innerHTML = `
          <span>ATM <b>${atmMod}%</b></span>
          <span>F <b>${fwdStr}</b></span>
          <span>T<sub>eff</sub> <b>${tStr}</b></span>
          <span>r <b>${rStr}</b></span>
          ${divTag}
          <span>Skew <b>${dnS} / ${upS}</b></span>
          <span>Fits <b>${surf.fitCount || 0}</b>${r2Str ? ` (${r2Str})` : ''}</span>
        `;
      }
    }
  }

  function renderOptSkewVisualizer() {
    if (!els.optSkewPanel || !optSkewVisible) return;
    syncOptSkewExpSelect();

    const surf = optSkewSelectedExpiry ? optTheoSurfaces.get(optSkewSelectedExpiry) : null;
    updateOptSkewBadgesAndMetrics(surf);

    const canvas = els.optSkewCanvas;
    const wrap = els.optSkewCanvasWrap;
    if (!canvas || !wrap) return;

    if (!surf || !Array.isArray(surf.curve) || surf.curve.length < 2) {
      if (els.optSkewEmpty) els.optSkewEmpty.classList.remove('hidden');
      if (els.optSkewTooltip) els.optSkewTooltip.classList.add('hidden');
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      optSkewChartGeom = null;
      return;
    }
    if (els.optSkewEmpty) els.optSkewEmpty.classList.add('hidden');

    const rect = wrap.getBoundingClientRect();
    const cssW = Math.max(240, Math.floor(rect.width));
    const cssH = Math.max(150, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { top: 14, right: 16, bottom: 26, left: 46 };
    const plotW = Math.max(40, cssW - pad.left - pad.right);
    const plotH = Math.max(40, cssH - pad.top - pad.bottom);

    const curve = surf.curve;
    const isSigma = optSkewAxisMode === 'sigma';
    const xValOf = (pt) => (isSigma ? pt.x : pt.strike);

    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const pt of curve) {
      const xv = xValOf(pt);
      if (xv < xMin) xMin = xv;
      if (xv > xMax) xMax = xv;
      for (const yv of [pt.marketIv, pt.modelIv, pt.blendedIv]) {
        if (Number.isFinite(yv)) {
          if (yv < yMin) yMin = yv;
          if (yv > yMax) yMax = yv;
        }
      }
    }
    for (const mp of (surf.marketPoints || [])) {
      const xv = isSigma ? mp.x : mp.strike;
      if (xv >= xMin && xv <= xMax) {
        if (Number.isFinite(mp.iv)) {
          if (mp.iv < yMin) yMin = mp.iv;
          if (mp.iv > yMax) yMax = mp.iv;
        }
      }
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) {
      yMin = 10;
      yMax = 50;
    }
    const ySpan = Math.max(3, yMax - yMin);
    yMin = Math.max(0, yMin - ySpan * 0.14);
    yMax = yMax + ySpan * 0.16;
    if (xMax <= xMin) { xMin -= 1; xMax += 1; }

    const toPxX = (xv) => pad.left + ((xv - xMin) / (xMax - xMin)) * plotW;
    const toPxY = (yv) => pad.top + (1 - (yv - yMin) / (yMax - yMin)) * plotH;

    optSkewChartGeom = { pad, plotW, plotH, xMin, xMax, yMin, yMax, isSigma, surf, toPxX, toPxY };

    // 1. Subtle horizontal & vertical gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#7c8899';

    const yTicks = 4;
    for (let i = 0; i <= yTicks; i++) {
      const frac = i / yTicks;
      const yv = yMin + (yMax - yMin) * (1 - frac);
      const py = pad.top + plotH * frac;
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${yv.toFixed(1)}%`, pad.left - 6, py);
    }

    const xTicks = Math.min(8, Math.max(4, Math.floor(plotW / 85)));
    for (let i = 0; i <= xTicks; i++) {
      const frac = i / xTicks;
      const xv = xMin + (xMax - xMin) * frac;
      const px = pad.left + plotW * frac;
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const lbl = isSigma ? `${xv >= 0 ? '+' : ''}${xv.toFixed(1)}σ` : (xv >= 100 ? xv.toFixed(0) : xv.toFixed(1));
      ctx.fillText(lbl, px, pad.top + plotH + 6);
    }

    // 2. Vertical ATM / Forward reference line
    const fwdX = isSigma ? 0 : (surf.effectiveForward || surf.spot);
    if (Number.isFinite(fwdX) && fwdX >= xMin && fwdX <= xMax) {
      const fx = toPxX(fwdX);
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(fx, pad.top);
      ctx.lineTo(fx, pad.top + plotH);
      ctx.stroke();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(isSigma ? 'ATM (0σ)' : `F ${Number(surf.effectiveForward || surf.spot).toFixed(2)}`, Math.min(fx + 4, pad.left + plotW - 64), pad.top + 2);
      ctx.restore();
    }

    // 3. Market quote Bid/Ask IV vertical whiskers & Mid IV dots
    for (const mp of (surf.marketPoints || [])) {
      const xv = isSigma ? mp.x : mp.strike;
      if (xv < xMin || xv > xMax) continue;
      const px = toPxX(xv);
      if (Number.isFinite(mp.bidIv) && Number.isFinite(mp.askIv)) {
        const yBid = toPxY(Math.max(yMin, Math.min(yMax, mp.bidIv)));
        const yAsk = toPxY(Math.max(yMin, Math.min(yMax, mp.askIv)));
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px, yBid);
        ctx.lineTo(px, yAsk);
        ctx.stroke();
      }
      if (Number.isFinite(mp.iv)) {
        const py = toPxY(mp.iv);
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.beginPath();
        ctx.arc(px, py, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const strokeSeries = (key, color, dash, width) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false;
      for (const pt of curve) {
        const yv = pt[key];
        if (!Number.isFinite(yv)) continue;
        const px = toPxX(xValOf(pt));
        const py = toPxY(yv);
        if (!started) { ctx.moveTo(px, py); started = true; }
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    };

    // 4. Skew Curves:
    //    - 10-Fit Market Anchor (dotted cyan)
    //    - Live Theo (solid bright emerald — matches 10-Fit unless spot-slid or manually pinned)
    strokeSeries('marketIv', '#38bdf8', [2, 4], 1.8);
    strokeSeries('blendedIv', '#10b981', [], 2.4);

    // 6. Interactive hover crosshair & tooltip
    if (optSkewHoverClientX !== null) {
      const relX = optSkewHoverClientX - rect.left;
      if (relX >= pad.left && relX <= pad.left + plotW) {
        let bestPt = curve[0];
        let bestDist = Infinity;
        for (const pt of curve) {
          const d = Math.abs(toPxX(xValOf(pt)) - relX);
          if (d < bestDist) {
            bestDist = d;
            bestPt = pt;
          }
        }
        if (bestPt) {
          const hx = toPxX(xValOf(bestPt));
          ctx.save();
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
          ctx.setLineDash([2, 2]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, pad.top);
          ctx.lineTo(hx, pad.top + plotH);
          ctx.stroke();
          ctx.restore();

          // Highlight points on each curve
          const drawDot = (yv, color) => {
            if (!Number.isFinite(yv)) return;
            ctx.fillStyle = color;
            ctx.strokeStyle = '#0b0e13';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(hx, toPxY(yv), 3.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          };
          drawDot(bestPt.marketIv, '#38bdf8');
          drawDot(bestPt.modelIv, '#f59e0b');
          drawDot(bestPt.blendedIv, '#10b981');

          // Nearest market quote mid
          let nearestMp = null;
          let mpDist = Infinity;
          for (const mp of (surf.marketPoints || [])) {
            const d = Math.abs(mp.strike - bestPt.strike);
            if (d < mpDist) { mpDist = d; nearestMp = mp; }
          }
          const showMp = nearestMp && mpDist <= Math.max(1.5, (surf.spot || 100) * 0.015);

          if (els.optSkewTooltip) {
            els.optSkewTooltip.classList.remove('hidden');
            els.optSkewTooltip.innerHTML = `
              <div class="opt-skew-tt-head">
                <span>K ${bestPt.strike.toFixed(2)} (${bestPt.otmSide})</span>
                <span>${bestPt.x >= 0 ? '+' : ''}${bestPt.x.toFixed(2)}σ</span>
              </div>
              <div class="opt-skew-tt-row"><span class="k">Blended Live IV</span><span class="v-blend">${bestPt.blendedIv.toFixed(2)}%</span></div>
              <div class="opt-skew-tt-row"><span class="k">Our Model IV</span><span class="v-mod">${bestPt.modelIv.toFixed(2)}%</span></div>
              <div class="opt-skew-tt-row"><span class="k">Market Fit IV</span><span class="v-mkt">${bestPt.marketIv.toFixed(2)}%</span></div>
              <div class="opt-skew-tt-row"><span class="k">Blended Theo (${bestPt.otmSide})</span><span class="v-theo">$${bestPt.theoPrice.toFixed(2)}</span></div>
              ${showMp ? `<div class="opt-skew-tt-row"><span class="k">Mkt Mid (${nearestMp.strike})</span><span>${nearestMp.iv.toFixed(2)}% · $${nearestMp.mid.toFixed(2)}</span></div>` : ''}
            `;
            const flipLeft = hx > cssW * 0.62;
            els.optSkewTooltip.style.left = flipLeft ? `${Math.max(8, hx - 196)}px` : `${Math.min(cssW - 190, hx + 12)}px`;
          }
        }
      } else if (els.optSkewTooltip) {
        els.optSkewTooltip.classList.add('hidden');
      }
    } else if (els.optSkewTooltip) {
      els.optSkewTooltip.classList.add('hidden');
    }
  }

  async function loadExpiryChain(expiry, { forceRefresh = false } = {}) {
    if (!optChainSymbol || !expiry) return;
    const targetSym = optChainSymbol;
    if (!forceRefresh && optLoadedChains.has(expiry)) {
      if (optTheoSurfaces.has(expiry)) {
        optSkewSelectedExpiry = expiry;
      }
      renderOptTableBody();
      scheduleOptSkewRender();
      return;
    }
    optLoadingExpiries.add(expiry);
    renderOptTableBody();

    try {
      const qs = `expiry=${encodeURIComponent(expiry)}${forceRefresh ? '&refresh=1' : ''}`;
      const res = await fetch(`/api/options/chain/${encodeURIComponent(targetSym)}?${qs}`);
      const json = await res.json();
      if (targetSym !== optChainSymbol) return;
      if (res.ok && json.ok) {
        optLoadedChains.set(expiry, json);
        if (json.theoSurface) {
          optTheoSurfaces.set(expiry, json.theoSurface);
          if (!optSkewSelectedExpiry || optSkewSelectedExpiry === expiry || !optTheoSurfaces.has(optSkewSelectedExpiry)) {
            optSkewSelectedExpiry = expiry;
          }
        }
        if (Number.isFinite(Number(json.spot))) {
          livePrices[targetSym] = Number(json.spot);
        }
      }
    } catch (err) {
      console.warn(`Chain load failed for ${targetSym} ${expiry}:`, err.message);
    } finally {
      optLoadingExpiries.delete(expiry);
      if (targetSym === optChainSymbol) {
        renderOptTableBody();
        scheduleOptSkewRender();
      }
    }
  }

  async function toggleOptExpiry(expiry, { scrollIntoView = false } = {}) {
    if (!expiry) return;
    if (optExpandedExpiries.has(expiry)) {
      optExpandedExpiries.delete(expiry);
      renderOptTableBody();
      scheduleOptSkewRender();
      return;
    }
    optExpandedExpiries.add(expiry);
    optSkewSelectedExpiry = expiry;
    await loadExpiryChain(expiry);
    if (scrollIntoView) {
      const row = els.optTbody?.querySelector(`tr.opt-exp-row[data-opt-exp="${CSS.escape(expiry)}"]`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function loadOptionsSymbol(rawSymbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(rawSymbol);
    if (!sym) return;
    const seq = ++optReqSeq;
    const symChanged = sym !== optChainSymbol;
    optChainSymbol = sym;
    if (symChanged) {
      optExpiries = [];
      optExpandedExpiries.clear();
      optLoadedChains.clear();
      optLoadingExpiries.clear();
      optTheoSurfaces.clear();
      optSkewSelectedExpiry = '';
      scheduleOptSkewRender();
    }
    if (els.optLoadingBadge) els.optLoadingBadge.classList.remove('hidden');
    renderOptTableHeader();
    updateOptSpotBar();

    // Ensure Quote Box is synced with the symbol too
    if (quoteBoxSymbol !== sym) {
      loadQuoteBox(sym, { silent: true });
    }

    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const res = await fetch(`/api/options/expiries/${encodeURIComponent(sym)}${qs}`);
      const json = await res.json();
      if (seq !== optReqSeq) return;
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `No options chains found for ${sym}`);
      }
      optExpiries = Array.isArray(json.expiries) ? json.expiries : [];
      if (Number.isFinite(Number(json.spot))) {
        livePrices[sym] = Number(json.spot);
      }

      if (optExpiries.length > 0 && optExpandedExpiries.size === 0) {
        // Automatically open the nearest expiration like LiveVol
        const firstExp = optExpiries[0].expiry;
        optExpandedExpiries.add(firstExp);
        optSkewSelectedExpiry = firstExp;
        renderOptTableBody();
        await loadExpiryChain(firstExp, { forceRefresh });
      } else if (forceRefresh && optExpandedExpiries.size > 0) {
        renderOptTableBody();
        for (const exp of Array.from(optExpandedExpiries)) {
          if (seq !== optReqSeq) return;
          await loadExpiryChain(exp, { forceRefresh: true });
        }
      } else {
        renderOptTableBody();
        scheduleOptSkewRender();
      }
    } catch (err) {
      if (seq !== optReqSeq) return;
      showToast(err.message || `Could not load options for ${sym}`);
      renderOptTableBody();
    } finally {
      if (seq === optReqSeq && els.optLoadingBadge) {
        els.optLoadingBadge.classList.add('hidden');
      }
    }
  }

  let optColEditSide = 'call'; // 'call' | 'put'

  function renderOptColumnsChecklist() {
    if (!els.optColsChecklist) return;
    const isCall = optColEditSide !== 'put';
    const pfx = isCall ? 'c' : 'p';
    const sideKeys = isCall
      ? ((Array.isArray(prefs.optCallCols) && prefs.optCallCols.length > 0) ? prefs.optCallCols : DEFAULT_OPT_CALL_COLS)
      : ((Array.isArray(prefs.optPutCols) && prefs.optPutCols.length > 0) ? prefs.optPutCols : DEFAULT_OPT_PUT_COLS);
    const activeKeys = sideKeys.filter(k => OPT_COL_MAP.has(k));
    const activeSet = new Set(activeKeys);
    const q = optColSearchQuery.trim().toLowerCase();

    if (els.optColTabCalls) els.optColTabCalls.classList.toggle('active', isCall);
    if (els.optColTabPuts) els.optColTabPuts.classList.toggle('active', !isCall);
    if (els.optColsActiveCount) {
      els.optColsActiveCount.textContent = `${activeKeys.length} / ${OPT_CHAIN_COLUMNS.length} ${isCall ? 'Call' : 'Put'} cols active`;
    }

    const matches = (col) => !q
      || `${pfx}${col.label}`.toLowerCase().includes(q)
      || col.label.toLowerCase().includes(q)
      || col.key.toLowerCase().includes(q)
      || col.group.toLowerCase().includes(q);

    const activeCols = activeKeys.map(k => OPT_COL_MAP.get(k)).filter(c => c && matches(c));
    const inactiveCols = OPT_CHAIN_COLUMNS.filter(c => !activeSet.has(c.key) && matches(c));

    if (activeCols.length === 0 && inactiveCols.length === 0) {
      els.optColsChecklist.innerHTML = `<div style="padding:14px 6px; text-align:center; color:var(--text-muted);">No matching columns</div>`;
      return;
    }

    let html = '';
    if (activeCols.length > 0) {
      html += activeCols.map(col => buildDragBarRowHtml({
        key: col.key,
        label: `${pfx}${col.label}`,
        checked: true,
        dataAttr: 'data-opt-col-key',
        title: `Drag ≡ up/down to reorder ${pfx}${col.label}`
      })).join('');
    }
    if (inactiveCols.length > 0) {
      html += `<div class="col-drag-section-lbl">Available (${inactiveCols.length})</div>`;
      html += inactiveCols.map(col => buildDragBarRowHtml({
        key: col.key,
        label: `${pfx}${col.label}`,
        checked: false,
        dataAttr: 'data-opt-col-key',
        title: `Click to show ${pfx}${col.label}`
      })).join('');
    }
    els.optColsChecklist.innerHTML = html;
  }

  function exportOptionsCsv() {
    const openExps = getFilteredOptExpiries().filter(e => optExpandedExpiries.has(e.expiry) && optLoadedChains.has(e.expiry));
    if (openExps.length === 0) {
      showToast('Expand at least one expiration series before exporting');
      return;
    }
    const callCols = getOptCallCols();
    const putCols = getOptPutCols();
    const headers = ['SYMBOL', 'EXPIRY', 'DTE', ...callCols.map(c => `c${c.label}`), 'STRIKE', ...putCols.map(c => `p${c.label}`)];
    const lines = [headers.map(h => `"${h}"`).join(',')];
    for (const e of openExps) {
      const chain = optLoadedChains.get(e.expiry);
      for (const s of (chain?.strikes || [])) {
        const vals = [
          optChainSymbol,
          e.expiry,
          e.dte,
          ...callCols.map(c => s.call?.[c.key] ?? ''),
          s.strike,
          ...putCols.map(c => s.put?.[c.key] ?? '')
        ];
        lines.push(vals.map(v => {
          const str = String(v);
          return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        }).join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${optChainSymbol}_options_chain_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${openExps.length} expiration${openExps.length === 1 ? '' : 's'} for ${optChainSymbol}`);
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
    const theoVal = p.theo ?? g.theo;
    const edge = (theoVal !== null && theoVal !== undefined && p.price !== null && p.price !== undefined)
      ? Number((theoVal - p.price).toFixed(2))
      : null;
    const edgeStr = edge !== null ? ` (Edge: ${edge >= 0 ? '+' : ''}${edge.toFixed(2)})` : '';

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
        <div class="stat-cell"><div class="stat-cell-label">Price / Theo (UW Model)</div><div class="stat-cell-val mono">$${Number(p.price).toFixed(2)} / ${theoVal !== null && theoVal !== undefined ? `$${Number(theoVal).toFixed(2)}${edgeStr}` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">NBBO / EWMA</div><div class="stat-cell-val mono">${p.bid !== null && p.ask !== null ? `${Number(p.bid).toFixed(2)} x ${Number(p.ask).toFixed(2)}` : '—'}${p.ewmaBid !== null && p.ewmaBid !== undefined ? ` (EWMA ${Number(p.ewmaBid).toFixed(2)}×${Number(p.ewmaAsk).toFixed(2)})` : ''}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Underlying / % OTM / IV</div><div class="stat-cell-val mono">${p.spot !== null ? Number(p.spot).toFixed(2) : '—'} · ${p.otmPct !== null && p.otmPct !== undefined ? `${p.otmPct}%` : '—'} · ${p.ivPct !== null ? `${Number(p.ivPct).toFixed(2)}%` : '—'}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Vol / OI · Trades</div><div class="stat-cell-val mono">${p.dailyVol.toLocaleString()} / ${p.oi.toLocaleString()} (${p.volOiRatio ?? 0}x) · ${p.tradeCount ?? 1}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Greeks (Δ / Γ / Θ / ν / ρ)</div><div class="stat-cell-val mono">${fmtG(g.delta, 2)} / ${fmtG(g.gamma, 3)} / ${fmtG(g.theta, 3)} / ${fmtG(g.vega, 3)} / ${fmtG(g.rho, 3)}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">Side Vols (Ask/Bid/Mid/Multi)</div><div class="stat-cell-val mono">${fmtOptInt(p.sideVols?.ask)} / ${fmtOptInt(p.sideVols?.bid)} / ${fmtOptInt(p.sideVols?.mid)} / ${fmtOptInt(p.sideVols?.multi)}</div></div>
        <div class="stat-cell"><div class="stat-cell-label">UW Tags &amp; Trade Code</div><div class="stat-cell-val mono">${escHtml((p.tags || []).join(', ') || '—')} ${p.tradeCode ? `[${escHtml(p.tradeCode)}]` : ''}</div></div>
      </div>

      <div class="info-box" style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span style="color:var(--text);">Quick override <strong class="mono">${escHtml(p.symbol)}</strong> Min Qty in <strong>${escHtml(getWatchlistDisplayName(getActiveWatchlist()))}</strong>:</span>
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
      case 'rh': {
        const rh = p.rh || rhTradeMap.get(p.id);
        if (!rh) return '';
        return rh.rhType === 'ascending' ? 'RHA' : rh.rhType === 'descending' ? 'RHD' : 'RH';
      }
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
      case 'theo': return (p.theo ?? p.greeks?.theo) ?? '';
      case 'market': return (p.bid !== null && p.ask !== null) ? `${p.bid} x ${p.ask}` : '';
      case 'bid': return p.bid ?? '';
      case 'ask': return p.ask ?? '';
      case 'nbboBidSize': return p.nbboBidSize ?? '';
      case 'nbboAskSize': return p.nbboAskSize ?? '';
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
      case 'fullName': return p.fullName ?? '';
      case 'sector': return p.sector ?? '';
      case 'industry': return p.industry ?? '';
      case 'marketcap': return p.marketcap ?? '';
      case 'earningsDate': return p.nextEarningsDate ?? '';
      case 'issueType': return p.issueType ?? '';
      case 'source': return p.source ?? '';
      case 'tradeId': return p.id ?? '';
      case 'rule': return ev.rule.threshold;
      default: return '';
    }
  }

  function exportVisibleCsv() {
    const { matched } = getFilteredRows();
    const rows = Number(prefs.maxRows) > 0 ? matched.slice(0, Number(prefs.maxRows)) : matched;
    const colMap = new Map(ALL_COLUMNS.map(c => [c.key, c]));
    const visCols = prefs.visibleCols.map(k => colMap.get(k)).filter(Boolean);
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
    onOppWatchlistChanged();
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
    onOppWatchlistChanged();
    if (focusBox) {
      setTimeout(() => {
        els.symbolFocusInput.focus();
        els.symbolFocusInput.select();
      }, 20);
    }
  }

  // Name Current Watchlist & Create New Watchlist Helpers
  function saveCurrentWatchlistName(rawName) {
    const cleanName = String(rawName || '').trim().slice(0, 40);
    if (!cleanName) {
      showToast('Enter a name for the watchlist');
      return false;
    }
    const active = getActiveWatchlist();
    const nextLists = getWatchlists().map(w => w.id === active.id ? { ...w, name: cleanName } : w);
    serverConfig.watchlists = nextLists;
    serverConfig.scope = 'watchlist';
    persistServerConfig({ watchlists: nextLists, activeWatchlistId: active.id, scope: 'watchlist' }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Active watchlist named "${cleanName}"`);
    return true;
  }

  function openWatchlistModal(mode) {
    wlModalMode = mode; // 'rename' | 'new'
    const active = getActiveWatchlist();
    const curCount = (serverConfig.portfolio || []).length;
    if (mode === 'rename') {
      els.wlModalTitle.textContent = isWatchlistNamed(active) ? 'Rename Current Watchlist' : 'Name Current Watchlist';
      els.wlModalSub.textContent = `Name this watchlist (${curCount} symbol${curCount === 1 ? '' : 's'}) — its name will be displayed across the bar`;
      els.wlModalName.value = active.name || '';
      els.wlModalSeedRow.classList.add('hidden');
      els.wlModalSubmit.textContent = 'Save Watchlist Name';
    } else {
      els.wlModalTitle.textContent = 'Create New Watchlist';
      els.wlModalSub.textContent = 'Create another watchlist and switch to it';
      els.wlModalName.value = '';
      els.wlModalSeedRow.classList.remove('hidden');
      els.wlModalCopyLabel.textContent = `Copy symbols from ${getWatchlistDisplayName(active)} (${curCount})`;
      const emptyRadio = els.wlModalForm.querySelector('input[name="wl-seed"][value="empty"]');
      if (emptyRadio) emptyRadio.checked = true;
      els.wlModalSubmit.textContent = 'Create Watchlist';
    }
    openModal(els.modalWatchlist);
    setTimeout(() => {
      els.wlModalName.focus();
      els.wlModalName.select();
    }, 30);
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
      showToast(added.length > 0 ? `Added ${added.join(', ')} to ${getWatchlistDisplayName(getActiveWatchlist())}` : `Updated ${updated.join(', ')}`);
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
    if (isSymbolScope() && sanitizeSymbol(serverConfig.focusedSymbol) === sym) {
      serverConfig.scope = 'watchlist';
      const active = getActiveWatchlist();
      const nextLists = getWatchlists().map(w => w.id === active.id ? { ...w, symbols: list } : w);
      serverConfig.watchlists = nextLists;
      serverConfig.portfolio = list;
      persistServerConfig({ scope: 'watchlist', watchlists: nextLists, activeWatchlistId: active.id, portfolio: list }, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
    } else {
      updateActiveWatchlistSymbols(list, true);
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull();
    }
    showToast(`Deleted ${sym} from ${getWatchlistDisplayName(getActiveWatchlist())}`, true);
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
      const flush = pausedQueue;
      pausedQueue = [];
      els.queuedCount.classList.add('hidden');
      ingestBatch(flush);
    }
  }

  async function triggerBackfill() {
    if (!uwStatus.hasApiKey) {
      openUwModal();
      showToast('Enter your Unusual Whales API token to backfill trades');
      return;
    }
    const mins = Math.max(1, Number(els.backfillWindow?.value || 30));
    const label = mins >= 390 ? 'Day' : (mins >= 60 ? `${mins / 60}h` : `${mins}m`);
    const emptyBtn = document.getElementById('btn-empty-backfill');
    els.btnBackfill.disabled = true;
    els.btnBackfill.textContent = `↻ Loading ${label}...`;
    if (emptyBtn) {
      emptyBtn.disabled = true;
      emptyBtn.textContent = `↻ Loading ${label}...`;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    try {
      const symbols = isSymbolScope() && serverConfig.focusedSymbol ? [serverConfig.focusedSymbol] : undefined;
      const res = await fetch('/api/backfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'day-trades', symbols, lookbackMinutes: mins }),
        signal: controller.signal
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backfill failed');
      await loadInitialStateFromHttp();
      showToast(`Backfilled ${data.added.toLocaleString()} new prints (${data.fetched.toLocaleString()} scanned from ${label})`);
    } catch (err) {
      showToast(err.name === 'AbortError' ? 'Backfill request timed out — please try again.' : err.message);
    } finally {
      clearTimeout(timeoutId);
      els.btnBackfill.disabled = false;
      els.btnBackfill.textContent = '↻ Backfill';
      if (emptyBtn) {
        emptyBtn.disabled = false;
        emptyBtn.textContent = '↻ Backfill REST';
      }
    }
  }

  let isFetchingHttpState = false;
  async function loadInitialStateFromHttp() {
    if (isFetchingHttpState) return;
    isFetchingHttpState = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const res = await fetch('/api/state', { cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.config) {
        serverConfig = data.config;
        backupWatchlistsToStorage();
        syncCustomScansFromServer(data.config);
      } else {
        const backup = getStorageWatchlistsBackup();
        if (backup && Array.isArray(backup.portfolio) && backup.portfolio.length > 0) {
          serverConfig = { ...serverConfig, ...backup };
          persistServerConfig(backup, true);
        }
      }
      if (data.status) uwStatus = data.status;
      if (data.prices) Object.assign(livePrices, data.prices);
      if (data.prevCloses) Object.assign(prevCloses, data.prevCloses);
      if (data.symbolStats) {
        serverSymbolStats = data.symbolStats;
        symbolStatsCache.valid = false;
      }
      if (Array.isArray(data.prints) && data.prints.length > 0) {
        mergePrintsFromBatch(data.prints);
      }
      if (Array.isArray(data.alerts) && data.alerts.length > 0) {
        ingestAlerts(data.alerts);
      }
      if (Array.isArray(data.activeMoveAlerts)) {
        syncActiveMoveAlerts(data.activeMoveAlerts);
      }
      renderStatus();
      renderToolbar();
      renderTableHeader();
      renderDock();
      renderTapeFull(true);
      renderRhTable();
      ensureInitialQuoteBox();
    } catch (err) {
      console.warn('HTTP state fetch failed:', err.message);
    } finally {
      clearTimeout(timeoutId);
      isFetchingHttpState = false;
    }
  }

  function syncCustomScansFromServer(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (Array.isArray(cfg.customScans) && cfg.customScans.length > 0) {
      prefs.customScans = cfg.customScans;
      savePrefs();
      renderScanSidebar();
      if (activeView === 'scanner') runActiveScan();
    } else if (Array.isArray(prefs.customScans) && prefs.customScans.length > 0) {
      persistServerConfig({ customScans: prefs.customScans }, true);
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

  // Live Feed Stream Connection (WebSocket with automatic HTTP Delta Fallback)
  let lastLiveMsgTs = Date.now();
  let isPollingDelta = false;
  let wsConnected = false;
  let wsInitReceived = false;

  async function pollDelta() {
    if (isPollingDelta || serverConfig.feedPaused) return;
    if (wsConnected && (Date.now() - lastLiveMsgTs < 25000)) return;
    isPollingDelta = true;
    try {
      const newestTs = rawPrints[0]?.timestamp || 0;
      const res = await fetch(`/api/poll?since=${newestTs}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.status) { uwStatus = data.status; renderStatus(); }
      if (data.prevCloses) Object.assign(prevCloses, data.prevCloses);
      if (data.prices) { Object.assign(livePrices, data.prices); updateDockLiveNumbers(); }
      if (Array.isArray(data.alerts) && data.alerts.length > 0) {
        ingestAlerts(data.alerts);
      }
      if (Array.isArray(data.prints) && data.prints.length > 0) {
        ingestBatch(data.prints);
      }
      lastLiveMsgTs = Date.now();
    } catch {
      // Quiet fallback
    } finally {
      isPollingDelta = false;
    }
  }

  // Fallback delta poller: polls delta every 30 seconds only if WebSocket is disconnected or quiet
  setInterval(pollDelta, 30000);

  function connectStream() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${location.host}/stream`);

    sock.onopen = () => {
      wsConnected = true;
      lastLiveMsgTs = Date.now();
    };

    sock.onmessage = (ev) => {
      lastLiveMsgTs = Date.now();
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      try {
        if (msg.type === 'init') {
          wsInitReceived = true;
          serverConfig = msg.config;
          syncCustomScansFromServer(msg.config);
          uwStatus = msg.status;
          livePrices = { ...livePrices, ...(msg.prices || {}) };
          if (msg.prevCloses) prevCloses = { ...prevCloses, ...msg.prevCloses };
          if (msg.symbolStats) {
            serverSymbolStats = msg.symbolStats;
            symbolStatsCache.valid = false;
          }
          if (Array.isArray(msg.news)) {
            seedLiveNews(msg.news);
          }
          resetRawPrintsFromInit(msg.prints);
          if (Array.isArray(msg.alerts)) {
            ingestAlerts(msg.alerts);
          }
          if (Array.isArray(msg.activeMoveAlerts)) {
            syncActiveMoveAlerts(msg.activeMoveAlerts);
          }
          renderStatus();
          renderToolbar();
          renderTableHeader();
          renderDock();
          renderTapeFull(true);
          renderRhTable();
          updateNewsLivePill();
          ensureInitialQuoteBox();
          updateDockBellState();
        } else if (msg.type === 'alert') {
          ingestAlert(msg.alert, msg.matchedTradeIds);
        } else if (msg.type === 'move-alert') {
          if (msg.alert && msg.alert.symbol) {
            const isNew = !activeMoveAlerts[msg.alert.symbol] || activeMoveAlerts[msg.alert.symbol].id !== msg.alert.id;
            activeMoveAlerts[msg.alert.symbol] = msg.alert;
            renderDock();
            updateDockBellState();
            renderMoveAlertPopup();
            if (isNew) playOldPhoneRing();
          }
        } else if (msg.type === 'move-alert-ack') {
          const syms = Array.isArray(msg.symbols) ? msg.symbols : [];
          for (const s of syms) delete activeMoveAlerts[s];
          renderDock();
          updateDockBellState();
          renderMoveAlertPopup();
        } else if (msg.type === 'news') {
          ingestNewsItem(msg.item);
        } else if (msg.type === 'config') {
          serverConfig = msg.config;
          syncCustomScansFromServer(msg.config);
          if (msg.status) uwStatus = msg.status;
          renderStatus();
          renderToolbar();
          renderTableHeader();
          renderDock();
          renderTapeFull(true);
          updateDockBellState();
          onOppWatchlistChanged({ skipFetch: true });
          if (activeView === 'news' && newsScope === 'portfolio') {
            loadNewsFeed(false);
          }
        } else if (msg.type === 'feed_paused') {
          serverConfig.feedPaused = msg.paused;
          if (msg.status) uwStatus = msg.status;
          renderStatus();
          updateNewsLivePill();
          showToast(msg.paused ? 'API Data Feed PAUSED' : 'API Data Feed RESUMED');
        } else if (msg.type === 'status') {
          uwStatus = msg.status;
          renderStatus();
          updateNewsLivePill();
        } else if (msg.type === 'prints') {
          ingestBatch(msg.prints);
        } else if (msg.type === 'prices') {
          if (msg.prevCloses) Object.assign(prevCloses, msg.prevCloses);
          Object.assign(livePrices, msg.prices || {});
          scheduleDockLiveUpdate();
          if (activeView === 'pricer' && prSymbol && msg.prices && msg.prices[prSymbol] !== undefined) {
            renderPricerUnderlyingBar();
            renderPricerRiskMatrix();
          }
        } else if (msg.type === 'theo-update') {
          if (msg.symbol && msg.surfaces && typeof msg.surfaces === 'object') {
            if (msg.symbol === optChainSymbol) {
              for (const [exp, surf] of Object.entries(msg.surfaces)) {
                if (surf) optTheoSurfaces.set(exp, surf);
              }
              if (activeView === 'options' && optSkewVisible) {
                scheduleOptSkewRender();
              }
            }
            if (msg.symbol === prSymbol) {
              for (const [exp, surf] of Object.entries(msg.surfaces)) {
                if (surf) prSurfaces.set(exp, surf);
              }
              if (activeView === 'pricer') {
                schedulePricerLiveReprice();
              }
            }
          }
        } else if (msg.type === 'opportunities-update') {
          applyOpportunitiesPayload(msg);
        } else if (msg.type === 'clear') {
          rawPrints = [];
          seenClientIds.clear();
          pausedQueue = [];
          activeMoveAlerts = {};
          els.queuedCount.classList.add('hidden');
          renderDock();
          updateDockBellState();
          renderMoveAlertPopup();
          renderTapeFull(true);
        }
      } catch (err) {
        console.error('Error handling WebSocket message:', err);
      }
    };

    sock.onerror = () => {
      pollDelta();
    };

    sock.onclose = () => {
      wsConnected = false;
      pollDelta();
      setTimeout(connectStream, 2000);
    };
  }

  // Event Listeners
  els.tabTape.addEventListener('click', () => switchView('tape'));
  if (els.tabTs) els.tabTs.addEventListener('click', () => switchView('ts'));
  els.tabRh.addEventListener('click', () => switchView('rh'));
  if (els.tabOptions) els.tabOptions.addEventListener('click', () => switchView('options'));
  if (els.tabPricer) els.tabPricer.addEventListener('click', () => switchView('pricer'));
  if (els.tabOpportunities) els.tabOpportunities.addEventListener('click', () => switchView('opportunities'));
  if (els.tabVolChart) els.tabVolChart.addEventListener('click', () => switchView('vol-chart'));
  if (els.tabScanner) els.tabScanner.addEventListener('click', () => switchView('scanner'));
  if (els.tabNews) els.tabNews.addEventListener('click', () => switchView('news'));
  if (els.tabFundamentals) els.tabFundamentals.addEventListener('click', () => switchView('fundamentals'));
  els.tabWatchlist.addEventListener('click', () => setDockOpen(!prefs.dockOpen));
  els.btnHideDock.addEventListener('click', () => setDockOpen(false));

  els.btnBackfill.addEventListener('click', triggerBackfill);
  $('btn-empty-backfill').addEventListener('click', triggerBackfill);
  els.btnStatus.addEventListener('click', openUwModal);

  els.btnFeedPause.addEventListener('click', async () => {
    const isCurrentlyPaused = Boolean(serverConfig.feedPaused || uwStatus.status === 'paused');
    const nextPaused = !isCurrentlyPaused;
    serverConfig.feedPaused = nextPaused;
    updatePauseButton();
    renderStatus();
    try {
      const endpoint = nextPaused ? '/api/feed/pause' : '/api/feed/resume';
      const res = await fetch(endpoint, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.status) uwStatus = data.status;
        serverConfig.feedPaused = data.paused;
        updatePauseButton();
        renderStatus();
        showToast(nextPaused ? 'API Data Feed PAUSED — stopped receiving data' : 'API Data Feed RESUMED — streaming live data');
      }
    } catch (err) {
      showToast(`Feed error: ${err.message}`);
    }
  });
  els.btnErrSettings.addEventListener('click', openUwModal);
  els.btnErrRest.addEventListener('click', () => {
    persistServerConfig({ mode: 'rest' }, true);
    showToast('Switched to Unusual Whales REST Live Polling');
  });

  els.btnSound.addEventListener('click', () => {
    prefs.rhSoundEnabled = !prefs.rhSoundEnabled;
    prefs.soundEnabled = false;
    savePrefs();
    renderToolbar();
    updateRhSoundButton();
    if (prefs.rhSoundEnabled) playRhAlertSound('ascending');
    showToast(prefs.rhSoundEnabled ? 'Repeated hits alert sound: ON' : 'Repeated hits alert sound: MUTED');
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
      els.popColumns.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 284))}px`;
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
    const cur = [...prefs.visibleCols];
    if (chk.checked) {
      if (!cur.includes(key)) cur.push(key);
    } else if (cur.length > 3) {
      const idx = cur.indexOf(key);
      if (idx !== -1) cur.splice(idx, 1);
    } else {
      chk.checked = true;
      return;
    }
    prefs.visibleCols = cur;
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
    switchToWatchlistScope(e.target.value);
    showToast(`Displaying watchlist: ${getWatchlistDisplayName(getActiveWatchlist())}`);
  });

  els.dockWatchlistSelect.addEventListener('change', (e) => {
    const targetWl = getWatchlists().find(w => w.id === e.target.value);
    if (!targetWl) return;
    serverConfig.activeWatchlistId = targetWl.id;
    serverConfig.portfolio = targetWl.symbols || [];
    serverConfig.scope = 'watchlist';
    persistServerConfig({ activeWatchlistId: targetWl.id, scope: 'watchlist' }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    onOppWatchlistChanged();
    showToast(`Displaying watchlist: ${getWatchlistDisplayName(targetWl)}`);
  });

  // Name Current Watchlist & Create New Watchlist Controls (Left Dock + Modal)
  els.btnWlNew.addEventListener('click', () => openWatchlistModal('new'));

  els.dockNameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (saveCurrentWatchlistName(els.dockWlNameInput.value)) {
      els.dockWlNameInput.blur();
    }
  });

  els.wlModalForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const cleanName = els.wlModalName.value.trim().slice(0, 40);

    if (wlModalMode === 'rename') {
      if (!saveCurrentWatchlistName(cleanName)) return;
      closeModal(els.modalWatchlist);
      return;
    }

    // Create New Watchlist
    const seedChoice = els.wlModalForm.querySelector('input[name="wl-seed"]:checked')?.value || 'empty';
    const symbols = seedChoice === 'copy' ? structuredClone(serverConfig.portfolio || []) : [];
    const newId = `wl_${Date.now().toString(36)}`;
    const newWl = { id: newId, name: cleanName, symbols };
    const nextLists = [...getWatchlists(), newWl];

    serverConfig.watchlists = nextLists;
    serverConfig.activeWatchlistId = newId;
    serverConfig.portfolio = symbols;
    serverConfig.scope = 'watchlist';
    persistServerConfig({ watchlists: nextLists, activeWatchlistId: newId, scope: 'watchlist' }, true);

    closeModal(els.modalWatchlist);
    if (symbols.length === 0) {
      setDockOpen(true);
      setTimeout(() => els.addSymInput.focus(), 30);
    }
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Created watchlist "${getWatchlistDisplayName(newWl, nextLists.length - 1)}"`);
  });

  els.btnWlDelete.addEventListener('click', () => {
    const lists = getWatchlists();
    if (lists.length <= 1) return;
    const active = getActiveWatchlist();
    const deletedLabel = getWatchlistDisplayName(active);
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
    persistServerConfig({ watchlists: nextLists, activeWatchlistId: nextActive.id }, true);
    renderToolbar();
    renderTableHeader();
    renderDock();
    renderTapeFull();
    showToast(`Deleted "${deletedLabel}"`, true);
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

  els.volumeBasisSelect?.addEventListener('change', (e) => {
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



  els.btnDimmed.addEventListener('click', () => {
    prefs.showDimmed = !prefs.showDimmed;
    savePrefs();
    renderToolbar();
    renderTapeFull();
  });

  els.btnRhOnly.addEventListener('click', () => {
    prefs.rhOnly = !prefs.rhOnly;
    savePrefs();
    renderToolbar();
    renderTapeFull(true);
    showToast(prefs.rhOnly ? 'Filtering tape to Repeated Hits trades only' : 'Showing all trades');
  });

  function handleExplicitSaveWatchlist() {
    backupWatchlistsToStorage();
    persistServerConfig({
      watchlists: serverConfig.watchlists,
      activeWatchlistId: serverConfig.activeWatchlistId,
      portfolio: serverConfig.portfolio,
      defaultVolume: serverConfig.defaultVolume,
      volumeBasis: serverConfig.volumeBasis
    }, true);
    const count = (serverConfig.portfolio || []).length;
    showToast(`✓ Watchlist (${count} symbols) permanently saved to disk and browser!`);
  }
  els.btnWlSave?.addEventListener('click', handleExplicitSaveWatchlist);

  function resetTapeFilters() {
    prefs.symbolSearch = '';
    prefs.type = 'ALL';
    prefs.sweepsOnly = false;
    prefs.showDimmed = false;
    prefs.rhOnly = false;
    savePrefs();
    switchToWatchlistScope();
  }
  els.btnResetFilters.addEventListener('click', resetTapeFilters);
  $('btn-empty-reset').addEventListener('click', resetTapeFilters);

  els.btnAutoscroll.addEventListener('click', toggleAutoScroll);
  els.rowsSelect.addEventListener('change', (e) => {
    const v = Number(e.target.value);
    prefs.maxRows = Number.isFinite(v) && v >= 0 ? v : 0;
    savePrefs();
    renderTapeFull(true);
  });

  els.tapeScroll.addEventListener('scroll', () => {
    const { scrollTop, scrollHeight, clientHeight } = els.tapeScroll;
    if (scrollHeight - scrollTop - clientHeight < 650) {
      appendMoreRowsOnScroll();
    }
  });

  els.btnClearTape.addEventListener('click', async () => {
    await fetch('/api/clear', { method: 'POST' });
    rawPrints = [];
    seenClientIds.clear();
    renderTapeFull(true);
  });
  els.btnExportCsv.addEventListener('click', exportVisibleCsv);

  // Repeated Hits Pane Controls
  els.btnRhSound?.addEventListener('click', () => {
    prefs.rhSoundEnabled = !prefs.rhSoundEnabled;
    savePrefs();
    updateRhSoundButton();
    if (prefs.rhSoundEnabled) playRhAlertSound('ascending');
  });

  els.rhThresholdInput?.addEventListener('input', (e) => {
    const val = Math.max(0, Number(e.target.value) || 0);
    prefs.rhThreshold = val;
    savePrefs();
  });

  els.btnClearRh?.addEventListener('click', () => {
    rawAlerts = [];
    rhTradeMap.clear();
    updateRhTabBadge();
    renderRhTable();
    renderTapeFull(false);
    showToast('Cleared Repeated Hits alerts');
  });

  els.btnExportRhCsv?.addEventListener('click', exportRhToCsv);

  els.rhThead?.addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    const key = th.dataset.sort;
    if (rhSortCol === key) rhSortDir = rhSortDir === 'desc' ? 'asc' : 'desc';
    else { rhSortCol = key; rhSortDir = 'desc'; }
    renderRhTable();
  });

  els.rhTbody?.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-symbol]');
    if (!tr) return;
    const sym = tr.getAttribute('data-symbol');
    if (!sym) return;
    switchView('tape');
    if (isSymbolScope()) {
      serverConfig.focusedSymbol = sym;
      els.symbolFocusInput.value = sym;
      renderToolbar();
      renderTapeFull(true);
    } else {
      prefs.symbolSearch = sym;
      els.tapeSearch.value = sym;
      renderToolbar();
      renderTapeFull(true);
    }
    showToast(`Filtering tape for ${sym} repeated hits`);
  });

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
    renderTapeFull(true);
  });

  els.tapeTbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-print-id]');
    if (tr) openDetail(tr.dataset.printId);
  });

  // Left Dock Header Sorting (Click or Double-Click to Sort High-to-Low / Low-to-High or Alphabetical)
  const dockHeadEl = document.querySelector('.dock-col-head');
  if (dockHeadEl) {
    const handleDockSort = (e) => {
      const th = e.target.closest('[data-dock-sort]');
      if (!th) return;
      e.preventDefault();
      const col = th.dataset.dockSort;
      const isMoveCol = col === 'change' || col === 'pctChange';
      if (dockSortCol === col) {
        if (isMoveCol) {
          dockSortDir = dockSortDir === 'absDesc' ? 'desc' : (dockSortDir === 'desc' ? 'asc' : 'absDesc');
        } else {
          dockSortDir = dockSortDir === 'desc' ? 'asc' : 'desc';
        }
      } else {
        dockSortCol = col;
        dockSortDir = isMoveCol ? 'absDesc' : (col === 'symbol' ? 'asc' : 'desc');
      }
      renderDock();
    };
    dockHeadEl.addEventListener('click', handleDockSort);
  }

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
    if (del) {
      if (openDockQtySymbol === del.dataset.delSym) openDockQtySymbol = null;
      if (openDockAlertSymbol === del.dataset.delSym) openDockAlertSymbol = null;
      deleteSymbol(del.dataset.delSym);
      return;
    }

    const symBell = e.target.closest('[data-sym-bell]');
    if (symBell) {
      const sym = symBell.dataset.symBell;
      openDockAlertSymbol = (openDockAlertSymbol === sym) ? null : sym;
      renderDock();
      return;
    }

    const closeAlert = e.target.closest('[data-close-alert-editor]');
    if (closeAlert) {
      openDockAlertSymbol = null;
      renderDock();
      return;
    }

    const resetAlert = e.target.closest('[data-sym-alert-reset]');
    if (resetAlert) {
      const sym = resetAlert.dataset.symAlertReset;
      const cfg = getMoveAlertsConfig();
      const nextOverrides = { ...(cfg.overrides || {}) };
      delete nextOverrides[sym];
      const nextMa = { ...cfg, overrides: nextOverrides };
      serverConfig.moveAlerts = nextMa;
      renderDock();
      persistServerConfig({ moveAlerts: nextMa }, true);
      showToast(`${sym} alert reset to defaults`);
      return;
    }

    const closeQty = e.target.closest('[data-close-qty-editor]');
    if (closeQty) {
      openDockQtySymbol = null;
      renderDock();
      return;
    }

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
      openDockQtySymbol = (openDockQtySymbol === sym) ? null : sym;
      loadQuoteBox(sym, { silent: true });
      if (activeView === 'options') {
        renderDock();
        loadOptionsSymbol(sym);
        return;
      }
      if (activeView === 'pricer') {
        renderDock();
        loadPricerSymbol(sym);
        return;
      }
      if (activeView === 'vol-chart') {
        renderDock();
        loadVolChart(sym);
        return;
      }
      if (activeView === 'ts') {
        renderDock();
        loadTimeAndSales(sym);
        return;
      }
      if (activeView === 'news') {
        renderDock();
        openNewsForSymbol(sym);
        return;
      }
      if (activeView === 'fundamentals') {
        renderDock();
        loadFundamentals(sym);
        return;
      }
      if (isSymbolScope() && sanitizeSymbol(serverConfig.focusedSymbol) === sym) {
        switchToWatchlistScope();
      } else {
        switchToSymbolScope(sym, false);
      }
    }
  });

  function ensureInitialQuoteBox() {
    if (quoteBoxSymbol) return;
    const target = sanitizeSymbol(prefs.quoteBoxSymbol)
      || sanitizeSymbol(serverConfig.focusedSymbol)
      || serverConfig.portfolio?.[0]?.symbol
      || '';
    if (target) {
      loadQuoteBox(target, { silent: true });
    }
  }

  // Quote Box Event Listeners
  if (els.qbForm) {
    els.qbForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.qbInput?.value || '');
      if (!sym) return;
      if (prefs.quoteBoxCollapsed) setQuoteBoxCollapsed(false);
      loadQuoteBox(sym, { forceRefresh: false });
      if (activeView === 'options') {
        loadOptionsSymbol(sym);
      } else if (activeView === 'pricer') {
        loadPricerSymbol(sym);
      } else if (activeView === 'vol-chart') {
        loadVolChart(sym);
      } else if (activeView === 'ts') {
        loadTimeAndSales(sym);
      } else if (activeView === 'news') {
        openNewsForSymbol(sym);
      } else if (activeView === 'fundamentals') {
        loadFundamentals(sym);
      }
      if (els.qbInput) {
        els.qbInput.value = '';
        els.qbInput.blur();
      }
    });
  }

  // Options Chain Event Listeners
  if (els.optSymForm) {
    els.optSymForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.optSymInput?.value || '');
      if (!sym) return;
      loadOptionsSymbol(sym);
      if (els.optSymInput) {
        els.optSymInput.value = '';
        els.optSymInput.blur();
      }
    });
  }

  if (els.btnOptRefresh) {
    els.btnOptRefresh.addEventListener('click', () => {
      if (!optChainSymbol) return;
      loadOptionsSymbol(optChainSymbol, { forceRefresh: true });
    });
  }

  if (els.btnOptExport) {
    els.btnOptExport.addEventListener('click', exportOptionsCsv);
  }

  if (els.btnOptSkewToggle) {
    els.btnOptSkewToggle.addEventListener('click', () => {
      optSkewVisible = !optSkewVisible;
      els.btnOptSkewToggle.classList.toggle('active', optSkewVisible);
      if (els.optSkewPanel) els.optSkewPanel.classList.toggle('hidden', !optSkewVisible);
      if (optSkewVisible) scheduleOptSkewRender();
    });
  }

  if (els.optSkewExpSelect) {
    els.optSkewExpSelect.addEventListener('change', () => {
      const exp = els.optSkewExpSelect.value;
      if (!exp) return;
      optSkewSelectedExpiry = exp;
      if (!optTheoSurfaces.has(exp)) {
        optExpandedExpiries.add(exp);
        loadExpiryChain(exp);
      } else {
        scheduleOptSkewRender();
      }
    });
  }

  if (els.btnOptSkewAxis) {
    els.btnOptSkewAxis.addEventListener('click', () => {
      optSkewAxisMode = optSkewAxisMode === 'strike' ? 'sigma' : 'strike';
      els.btnOptSkewAxis.textContent = optSkewAxisMode === 'strike' ? 'X: STRIKE' : 'X: σ (x)';
      scheduleOptSkewRender();
    });
  }

  if (els.optSkewCanvas) {
    els.optSkewCanvas.addEventListener('mousemove', (e) => {
      optSkewHoverClientX = e.clientX;
      scheduleOptSkewRender();
    });
    els.optSkewCanvas.addEventListener('mouseleave', () => {
      optSkewHoverClientX = null;
      scheduleOptSkewRender();
    });
  }

  if (els.optSkewCanvasWrap && typeof ResizeObserver !== 'undefined') {
    const skewRo = new ResizeObserver(() => {
      if (optSkewVisible && activeView === 'options') scheduleOptSkewRender();
    });
    skewRo.observe(els.optSkewCanvasWrap);
  }

  if (els.optStrikesSelect) {
    els.optStrikesSelect.addEventListener('change', () => renderOptTableBody());
  }

  if (els.optExpFilter) {
    els.optExpFilter.addEventListener('change', () => {
      renderOptTermRibbon();
      renderOptTableBody();
    });
  }

  if (els.btnOptExpand) {
    els.btnOptExpand.addEventListener('click', async () => {
      const list = getFilteredOptExpiries().slice(0, 3);
      for (const e of list) {
        optExpandedExpiries.add(e.expiry);
      }
      renderOptTableBody();
      for (const e of list) {
        await loadExpiryChain(e.expiry);
      }
    });
  }

  if (els.btnOptCollapse) {
    els.btnOptCollapse.addEventListener('click', () => {
      optExpandedExpiries.clear();
      renderOptTableBody();
    });
  }

  if (els.optTermRibbon) {
    els.optTermRibbon.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-opt-chip]');
      if (!chip) return;
      toggleOptExpiry(chip.dataset.optChip, { scrollIntoView: true });
    });
  }

  // Options Contract Trade Tape Drawer (right-hand side panel on volume click)
  let optTradesContract = '';
  let optTradesLabel = '';
  let optTradesRows = [];
  let optTradesSeq = 0;

  function renderOptTradesDrawer() {
    if (!els.optTradesDrawer || !els.optTdTbody) return;
    const minQty = Math.max(0, Number(els.optTdMinQty?.value || 0) || 0);
    const filtered = minQty > 0
      ? optTradesRows.filter(t => (Number(t.size) || 0) >= minQty)
      : optTradesRows;

    if (els.optTdStatus) {
      els.optTdStatus.textContent = `${filtered.length.toLocaleString()} trade${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
      els.optTdTbody.innerHTML = '';
      if (els.optTdEmpty) els.optTdEmpty.classList.remove('hidden');
      return;
    }
    if (els.optTdEmpty) els.optTdEmpty.classList.add('hidden');

    els.optTdTbody.innerHTML = filtered.map((t, idx) => {
      const pxNum = (t.price !== null && t.price !== undefined && Number.isFinite(Number(t.price))) ? Number(t.price) : null;
      const bidNum = (t.bid !== null && t.bid !== undefined && Number.isFinite(Number(t.bid))) ? Number(t.bid) : null;
      const askNum = (t.ask !== null && t.ask !== undefined && Number.isFinite(Number(t.ask))) ? Number(t.ask) : null;
      const midBbo = (bidNum !== null && askNum !== null) ? (bidNum + askNum) / 2 : null;

      let sCls = sideClass(t.side);
      if (pxNum !== null && midBbo !== null) {
        if (pxNum < midBbo - 1e-4) sCls = 'side-ask';
        else if (pxNum > midBbo + 1e-4) sCls = 'side-bid';
        else sCls = 'side-mid';
      }

      const optTxt = t.contract || t.option || optTradesLabel || t.optionChain || '—';
      const priceTxt = pxNum !== null ? pxNum.toFixed(2) : '—';
      const theoTxt = t.theo !== null && t.theo !== undefined ? Number(t.theo).toFixed(2) : '—';
      const mktTxt = (bidNum !== null && askNum !== null)
        ? `${bidNum.toFixed(2)}×${askNum.toFixed(2)}`
        : '—';
      const stkVal = t.spot ?? t.underlying;
      const stkTxt = stkVal !== null && stkVal !== undefined ? Number(stkVal).toFixed(2) : '—';
      const ivVal = t.iv ?? t.tradeIv;
      const ivTxt = ivVal !== null && ivVal !== undefined ? `${Number(ivVal).toFixed(1)}%` : '—';
      return `
        <tr class="${sCls}" data-opt-td-idx="${idx}">
          <td class="col-side mono">${escHtml(t.timeStr || '—')}</td>
          <td class="col-side mono">${escHtml(optTxt)}</td>
          <td class="num mono">${Number(t.size || 0).toLocaleString()}</td>
          <td class="num col-side mono" style="font-weight:700;">${priceTxt}</td>
          <td class="num mono">${theoTxt}</td>
          <td class="mono">${mktTxt}</td>
          <td class="num mono">${stkTxt}</td>
          <td class="num mono">${ivTxt}</td>
          <td class="mono">${escHtml(t.exchange || '—')}</td>
        </tr>
      `;
    }).join('');
  }

  async function openOptTradesDrawer(optionSymbol, label = '', { forceRefresh = false } = {}) {
    const cleanOsi = String(optionSymbol || '').trim().toUpperCase();
    if (!cleanOsi || !els.optTradesDrawer) return;
    optTradesContract = cleanOsi;
    optTradesLabel = label || cleanOsi;
    const seq = ++optTradesSeq;

    if (els.optTdContract) els.optTdContract.textContent = optTradesLabel;
    if (els.optTdStatus) els.optTdStatus.textContent = 'Loading...';
    if (els.optTdEmpty) els.optTdEmpty.classList.add('hidden');
    if (els.optTdTbody) els.optTdTbody.innerHTML = '';
    if (Number.isFinite(Number(prefs.optDrawerWidth)) && Number(prefs.optDrawerWidth) >= 220) {
      els.optTradesDrawer.style.width = `${Math.round(Number(prefs.optDrawerWidth))}px`;
    }
    if (els.optSplitResizer) els.optSplitResizer.classList.remove('hidden');
    els.optTradesDrawer.classList.remove('hidden');
    renderOptTableBody();

    try {
      const res = await fetch(`/api/options/contract-flow/${encodeURIComponent(cleanOsi)}?limit=250${forceRefresh ? '&refresh=1' : ''}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load trades for ${cleanOsi}`);
      }
      const data = await res.json();
      if (seq !== optTradesSeq) return;
      optTradesRows = Array.isArray(data.trades) ? data.trades : [];
      renderOptTradesDrawer();
    } catch (err) {
      if (seq !== optTradesSeq) return;
      if (els.optTdStatus) els.optTdStatus.textContent = 'Error';
      showToast(err.message || `Failed to load contract trades`);
    }
  }

  function closeOptTradesDrawer() {
    optTradesContract = '';
    optTradesLabel = '';
    optTradesRows = [];
    if (els.optSplitResizer) els.optSplitResizer.classList.add('hidden');
    if (els.optTradesDrawer) els.optTradesDrawer.classList.add('hidden');
    renderOptTableBody();
  }

  function exportOptTradesCsv() {
    if (!optTradesRows.length) {
      showToast('No contract trades to export');
      return;
    }
    const header = ['Time', 'Option', 'OSI', 'Qty', 'Price', 'Theo', 'Bid', 'Ask', 'StockPrice', 'IV', 'Side', 'Exchange', 'Condition'];
    const lines = [header.join(',')];
    for (const t of optTradesRows) {
      lines.push([
        t.timeStr || '',
        `"${String(t.contract || t.option || optTradesLabel || '').replace(/"/g, '""')}"`,
        t.optionChain || optTradesContract,
        t.size ?? '',
        t.price ?? '',
        t.theo ?? '',
        t.bid ?? '',
        t.ask ?? '',
        t.spot ?? t.underlying ?? '',
        t.iv ?? t.tradeIv ?? '',
        t.side || '',
        t.exchange || '',
        t.condition || ''
      ].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${optTradesContract || 'contract'}_trades.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${optTradesRows.length} trades for ${optTradesLabel}`);
  }

  if (els.btnOptTdClose) els.btnOptTdClose.addEventListener('click', closeOptTradesDrawer);
  if (els.optSplitResizer && els.optTradesDrawer) {
    els.optSplitResizer.addEventListener('contextmenu', (e) => e.preventDefault());
    els.optSplitResizer.addEventListener('mousedown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      const splitParent = els.optTradesDrawer.parentElement;
      if (!splitParent) return;
      const isRightBtn = e.button === 2;
      let latestWidth = els.optTradesDrawer.getBoundingClientRect().width;
      els.optSplitResizer.classList.add('dragging');
      document.body.classList.add('opt-resizing');

      const suppressNextCtx = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      if (isRightBtn) {
        window.addEventListener('contextmenu', suppressNextCtx, { capture: true });
      }

      const onMove = (ev) => {
        const rect = splitParent.getBoundingClientRect();
        const maxW = Math.max(260, Math.floor(rect.width * 0.75));
        const minW = 220;
        const w = Math.max(minW, Math.min(maxW, Math.round(rect.right - ev.clientX)));
        latestWidth = w;
        els.optTradesDrawer.style.width = `${w}px`;
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        els.optSplitResizer.classList.remove('dragging');
        document.body.classList.remove('opt-resizing');
        prefs.optDrawerWidth = Math.round(latestWidth);
        savePrefs();
        if (isRightBtn) {
          setTimeout(() => window.removeEventListener('contextmenu', suppressNextCtx, { capture: true }), 150);
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }
  if (els.btnOptTdRefresh) {
    els.btnOptTdRefresh.addEventListener('click', () => {
      if (optTradesContract) openOptTradesDrawer(optTradesContract, optTradesLabel, { forceRefresh: true });
    });
  }
  if (els.optTdMinQty) els.optTdMinQty.addEventListener('input', renderOptTradesDrawer);
  if (els.btnOptTdExport) els.btnOptTdExport.addEventListener('click', exportOptTradesCsv);
  if (els.optTdTbody) {
    els.optTdTbody.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-opt-td-idx]');
      if (!tr) return;
      const minQty = Math.max(0, Number(els.optTdMinQty?.value || 0) || 0);
      const filtered = minQty > 0 ? optTradesRows.filter(t => (Number(t.size) || 0) >= minQty) : optTradesRows;
      const trade = filtered[Number(tr.dataset.optTdIdx)];
      if (trade) openDetailModal(trade);
    });
  }

  if (els.optTbody) {
    els.optTbody.addEventListener('click', (e) => {
      const volCell = e.target.closest('[data-opt-vol-sym]');
      if (volCell) {
        e.stopPropagation();
        openOptTradesDrawer(volCell.dataset.optVolSym, volCell.dataset.optVolLabel || '');
        return;
      }
      const expRow = e.target.closest('tr.opt-exp-row[data-opt-exp]');
      if (!expRow) return;
      toggleOptExpiry(expRow.dataset.optExp, { scrollIntoView: false });
    });
  }

  if (els.btnOptColumns) {
    els.btnOptColumns.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = !els.popOptColumns.classList.contains('hidden');
      closePopovers();
      if (!wasOpen) {
        optColSearchQuery = '';
        if (els.optColsSearch) els.optColsSearch.value = '';
        renderOptColumnsChecklist();
        const rect = els.btnOptColumns.getBoundingClientRect();
        els.popOptColumns.style.top = `${rect.bottom + 4}px`;
        els.popOptColumns.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 284))}px`;
        els.popOptColumns.classList.remove('hidden');
      }
    });
  }

  if (els.optColTabCalls) {
    els.optColTabCalls.addEventListener('click', () => {
      optColEditSide = 'call';
      renderOptColumnsChecklist();
    });
  }

  if (els.optColTabPuts) {
    els.optColTabPuts.addEventListener('click', () => {
      optColEditSide = 'put';
      renderOptColumnsChecklist();
    });
  }

  if (els.optColsSearch) {
    els.optColsSearch.addEventListener('input', (e) => {
      optColSearchQuery = e.target.value;
      renderOptColumnsChecklist();
    });
  }

  if (els.btnOptColsDefault) {
    els.btnOptColsDefault.addEventListener('click', () => {
      prefs.optVisibleCols = [...DEFAULT_OPT_COL_KEYS];
      prefs.optCallCols = [...DEFAULT_OPT_CALL_COLS];
      prefs.optPutCols = [...DEFAULT_OPT_PUT_COLS];
      savePrefs();
      renderOptColumnsChecklist();
      renderOptTableHeader();
      renderOptTableBody();
    });
  }

  if (els.btnOptColsAll) {
    els.btnOptColsAll.addEventListener('click', () => {
      const allKeys = OPT_CHAIN_COLUMNS.map(c => c.key);
      const callAll = [...allKeys.filter(k => !['bid', 'mid', 'ask'].includes(k)).reverse(), 'bid', 'mid', 'ask'];
      if (optColEditSide === 'call') {
        prefs.optCallCols = callAll;
      } else {
        prefs.optPutCols = [...allKeys];
      }
      prefs.optVisibleCols = Array.from(new Set([...prefs.optCallCols, ...prefs.optPutCols]));
      savePrefs();
      renderOptColumnsChecklist();
      renderOptTableHeader();
      renderOptTableBody();
    });
  }

  if (els.optColsChecklist) {
    els.optColsChecklist.addEventListener('change', (e) => {
      const chk = e.target.closest('[data-opt-col-key]');
      if (!chk) return;
      const key = chk.dataset.optColKey;
      const isCall = optColEditSide !== 'put';
      const cur = isCall
        ? [...(prefs.optCallCols || DEFAULT_OPT_CALL_COLS)]
        : [...(prefs.optPutCols || DEFAULT_OPT_PUT_COLS)];

      if (chk.checked) {
        if (!cur.includes(key)) cur.push(key);
      } else if (cur.length > 1) {
        const idx = cur.indexOf(key);
        if (idx !== -1) cur.splice(idx, 1);
      } else {
        chk.checked = true;
        return;
      }

      if (isCall) prefs.optCallCols = cur;
      else prefs.optPutCols = cur;
      prefs.optVisibleCols = Array.from(new Set([...(prefs.optCallCols || []), ...(prefs.optPutCols || [])]));
      savePrefs();
      renderOptColumnsChecklist();
      renderOptTableHeader();
      renderOptTableBody();
    });
  }

  // Repeated Hits COLUMNS Popover
  if (els.btnRhColumns) {
    els.btnRhColumns.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = !els.popRhColumns.classList.contains('hidden');
      closePopovers();
      if (!wasOpen) {
        renderRhColumnsChecklist();
        const rect = els.btnRhColumns.getBoundingClientRect();
        els.popRhColumns.style.top = `${rect.bottom + 4}px`;
        els.popRhColumns.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 284))}px`;
        els.popRhColumns.classList.remove('hidden');
      }
    });
  }

  if (els.btnRhColsDefault) {
    els.btnRhColsDefault.addEventListener('click', () => {
      prefs.rhColOrder = [...DEFAULT_RH_COL_KEYS];
      savePrefs();
      renderRhColumnsChecklist();
      renderRhTable();
    });
  }

  if (els.btnRhColsAll) {
    els.btnRhColsAll.addEventListener('click', () => {
      const cur = Array.isArray(prefs.rhColOrder) ? [...prefs.rhColOrder] : [...DEFAULT_RH_COL_KEYS];
      for (const k of DEFAULT_RH_COL_KEYS) {
        if (!cur.includes(k)) cur.push(k);
      }
      prefs.rhColOrder = cur;
      savePrefs();
      renderRhColumnsChecklist();
      renderRhTable();
    });
  }

  if (els.rhColsChecklist) {
    els.rhColsChecklist.addEventListener('change', (e) => {
      const chk = e.target.closest('[data-rh-col-key]');
      if (!chk) return;
      const key = chk.dataset.rhColKey;
      const cur = (Array.isArray(prefs.rhColOrder) && prefs.rhColOrder.length > 0) ? [...prefs.rhColOrder] : [...DEFAULT_RH_COL_KEYS];
      if (chk.checked) {
        if (!cur.includes(key)) cur.push(key);
      } else if (cur.length > 1) {
        const idx = cur.indexOf(key);
        if (idx !== -1) cur.splice(idx, 1);
      } else {
        chk.checked = true;
        return;
      }
      prefs.rhColOrder = cur;
      savePrefs();
      renderRhColumnsChecklist();
      renderRhTable();
    });
  }

  document.querySelectorAll('.pop-col-done').forEach(btn => {
    btn.addEventListener('click', () => closePopovers());
  });

  // =========================================================================
  // LiveVol-Style Vertical ≡ Drag-Bar Reordering Inside COLUMNS Popovers
  // =========================================================================
  function attachVerticalColumnDrag(listEl, onReorder) {
    if (!listEl) return;

    // Clicking an unchecked row toggles its checkbox cleanly
    listEl.addEventListener('click', (e) => {
      if (e.target.matches('input[type="checkbox"]')) return;
      const row = e.target.closest('.col-drag-row.is-unchecked');
      if (!row) return;
      const chk = row.querySelector('input[type="checkbox"]');
      if (chk) {
        chk.checked = !chk.checked;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    listEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // Left-click drag
      if (e.target.matches('input[type="checkbox"]')) return;
      const srcRow = e.target.closest('.col-drag-row.is-checked');
      if (!srcRow || !listEl.contains(srcRow)) return;

      e.preventDefault();
      const srcKey = srcRow.dataset.rowCol;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let ghost = null;
      let dropRow = null;
      let dropPos = 'before';

      const clearIndicators = () => {
        listEl.querySelectorAll('.col-row-drop-above, .col-row-drop-below').forEach(el => {
          el.classList.remove('col-row-drop-above', 'col-row-drop-below');
        });
      };

      const onMove = (me) => {
        if (!dragging) {
          if (Math.hypot(me.clientX - startX, me.clientY - startY) < 4) return;
          dragging = true;
          document.body.classList.add('is-col-dragging');
          srcRow.classList.add('col-row-dragging');
          ghost = document.createElement('div');
          ghost.className = 'col-drag-ghost';
          const lbl = srcRow.querySelector('.col-drag-label')?.childNodes?.[0]?.textContent?.trim() || srcKey;
          ghost.textContent = `≡  ${lbl}`;
          document.body.appendChild(ghost);
        }

        if (ghost) {
          ghost.style.left = `${me.clientX + 14}px`;
          ghost.style.top = `${me.clientY - 12}px`;
        }

        // Gentle auto-scroll when dragging near top/bottom edge of popover list
        const listRect = listEl.getBoundingClientRect();
        if (me.clientY < listRect.top + 24) listEl.scrollTop -= 8;
        else if (me.clientY > listRect.bottom - 24) listEl.scrollTop += 8;

        const candidates = Array.from(listEl.querySelectorAll('.col-drag-row.is-checked'));
        let found = null;
        let pos = 'before';
        for (const row of candidates) {
          const r = row.getBoundingClientRect();
          if (me.clientY >= r.top && me.clientY <= r.bottom) {
            found = row;
            pos = me.clientY < (r.top + r.height / 2) ? 'before' : 'after';
            break;
          }
        }
        if (!found && candidates.length > 0) {
          const firstR = candidates[0].getBoundingClientRect();
          const lastR = candidates[candidates.length - 1].getBoundingClientRect();
          if (me.clientY < firstR.top) {
            found = candidates[0];
            pos = 'before';
          } else if (me.clientY > lastR.bottom) {
            found = candidates[candidates.length - 1];
            pos = 'after';
          }
        }

        clearIndicators();
        dropRow = found;
        dropPos = pos;
        if (dropRow && dropRow !== srcRow) {
          dropRow.classList.add(pos === 'before' ? 'col-row-drop-above' : 'col-row-drop-below');
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        clearIndicators();
        srcRow.classList.remove('col-row-dragging');
        document.body.classList.remove('is-col-dragging');
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);

        if (dragging && dropRow && dropRow !== srcRow) {
          const targetKey = dropRow.dataset.rowCol;
          if (targetKey && targetKey !== srcKey) {
            onReorder(srcKey, targetKey, dropPos);
          }
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  attachVerticalColumnDrag(els.columnsChecklist, (srcKey, targetKey, pos) => {
    prefs.visibleCols = reorderArrayItem(prefs.visibleCols, srcKey, targetKey, pos);
    savePrefs();
    renderColumnsChecklist();
    renderTableHeader();
    renderTapeFull(false);
  });

  attachVerticalColumnDrag(els.rhColsChecklist, (srcKey, targetKey, pos) => {
    const cur = (Array.isArray(prefs.rhColOrder) && prefs.rhColOrder.length > 0) ? prefs.rhColOrder : DEFAULT_RH_COL_KEYS;
    prefs.rhColOrder = reorderArrayItem(cur, srcKey, targetKey, pos);
    savePrefs();
    renderRhColumnsChecklist();
    renderRhTable();
  });

  attachVerticalColumnDrag(els.optColsChecklist, (srcKey, targetKey, pos) => {
    if (optColEditSide === 'call') {
      const cur = (Array.isArray(prefs.optCallCols) && prefs.optCallCols.length > 0) ? prefs.optCallCols : DEFAULT_OPT_CALL_COLS;
      prefs.optCallCols = reorderArrayItem(cur, srcKey, targetKey, pos);
    } else {
      const cur = (Array.isArray(prefs.optPutCols) && prefs.optPutCols.length > 0) ? prefs.optPutCols : DEFAULT_OPT_PUT_COLS;
      prefs.optPutCols = reorderArrayItem(cur, srcKey, targetKey, pos);
    }
    savePrefs();
    renderOptColumnsChecklist();
    renderOptTableHeader();
    renderOptTableBody();
  });

  // =========================================================================
  // Right-Click & Drag Column Reordering (Trade Tape, Repeated Hits, Options)
  // =========================================================================
  function reorderArrayItem(arr, srcKey, targetKey, pos) {
    if (!Array.isArray(arr) || srcKey === targetKey) return arr;
    const next = [...arr];
    const fromIdx = next.indexOf(srcKey);
    if (fromIdx === -1) return arr;
    next.splice(fromIdx, 1);
    let toIdx = next.indexOf(targetKey);
    if (toIdx === -1) return arr;
    if (pos === 'after') toIdx += 1;
    next.splice(toIdx, 0, srcKey);
    return next;
  }

  function attachRightClickColumnDrag(theadEl, onReorder) {
    if (!theadEl) return;

    // Suppress native browser context menu on draggable column headers
    theadEl.addEventListener('contextmenu', (e) => {
      if (e.target.closest('th[data-drag-col]')) {
        e.preventDefault();
      }
    });

    theadEl.addEventListener('mousedown', (e) => {
      if (e.button !== 2) return; // Right-click only
      const srcTh = e.target.closest('th[data-drag-col]');
      if (!srcTh || !theadEl.contains(srcTh)) return;

      e.preventDefault();
      const srcKey = srcTh.dataset.dragCol;
      const srcGroup = srcTh.dataset.dragGroup || '';
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let ghost = null;
      let dropTh = null;
      let dropPos = 'before';

      const clearIndicators = () => {
        theadEl.querySelectorAll('.col-drop-before, .col-drop-after').forEach(el => {
          el.classList.remove('col-drop-before', 'col-drop-after');
        });
      };

      const onMove = (me) => {
        if (!dragging) {
          if (Math.hypot(me.clientX - startX, me.clientY - startY) < 4) return;
          dragging = true;
          document.body.classList.add('is-col-dragging');
          srcTh.classList.add('col-dragging');
          ghost = document.createElement('div');
          ghost.className = 'col-drag-ghost';
          ghost.textContent = srcTh.textContent.replace(/[▾▴]/g, '').trim();
          document.body.appendChild(ghost);
        }

        if (ghost) {
          ghost.style.left = `${me.clientX + 12}px`;
          ghost.style.top = `${me.clientY - 14}px`;
        }

        const candidates = Array.from(theadEl.querySelectorAll('th[data-drag-col]')).filter(th => {
          return (th.dataset.dragGroup || '') === srcGroup;
        });

        let found = null;
        let pos = 'before';
        for (const th of candidates) {
          const rect = th.getBoundingClientRect();
          if (me.clientX >= rect.left && me.clientX <= rect.right) {
            found = th;
            pos = me.clientX < (rect.left + rect.width / 2) ? 'before' : 'after';
            break;
          }
        }
        if (!found && candidates.length > 0) {
          const firstRect = candidates[0].getBoundingClientRect();
          const lastRect = candidates[candidates.length - 1].getBoundingClientRect();
          if (me.clientX < firstRect.left) {
            found = candidates[0];
            pos = 'before';
          } else if (me.clientX > lastRect.right) {
            found = candidates[candidates.length - 1];
            pos = 'after';
          }
        }

        clearIndicators();
        dropTh = found;
        dropPos = pos;
        if (dropTh && dropTh !== srcTh) {
          dropTh.classList.add(pos === 'before' ? 'col-drop-before' : 'col-drop-after');
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        clearIndicators();
        srcTh.classList.remove('col-dragging');
        document.body.classList.remove('is-col-dragging');
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);

        const suppressNextCtx = (ce) => { ce.preventDefault(); };
        window.addEventListener('contextmenu', suppressNextCtx, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('contextmenu', suppressNextCtx, { capture: true }), 150);

        if (dragging && dropTh && dropTh !== srcTh) {
          const targetKey = dropTh.dataset.dragCol;
          if (targetKey && targetKey !== srcKey) {
            onReorder(srcKey, targetKey, dropPos, srcGroup);
          }
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  // Attach right-click column drag to Trade Tape
  attachRightClickColumnDrag(els.tapeThead, (srcKey, targetKey, pos) => {
    prefs.visibleCols = reorderArrayItem(prefs.visibleCols, srcKey, targetKey, pos);
    savePrefs();
    renderTableHeader();
    renderTapeFull(false);
  });

  // Attach right-click column drag to Repeated Hits
  attachRightClickColumnDrag(els.rhThead, (srcKey, targetKey, pos) => {
    const cur = (prefs.rhColOrder && prefs.rhColOrder.length > 0) ? prefs.rhColOrder : DEFAULT_RH_COL_KEYS;
    prefs.rhColOrder = reorderArrayItem(cur, srcKey, targetKey, pos);
    savePrefs();
    renderRhTable();
  });

  // Attach right-click column drag to Options Chain (Calls independently on left, Puts independently on right)
  attachRightClickColumnDrag(els.optThead, (srcKey, targetKey, pos, group) => {
    if (group === 'call') {
      const cur = (prefs.optCallCols && prefs.optCallCols.length > 0) ? prefs.optCallCols : DEFAULT_OPT_CALL_COLS;
      prefs.optCallCols = reorderArrayItem(cur, srcKey, targetKey, pos);
    } else if (group === 'put') {
      const cur = (prefs.optPutCols && prefs.optPutCols.length > 0) ? prefs.optPutCols : DEFAULT_OPT_PUT_COLS;
      prefs.optPutCols = reorderArrayItem(cur, srcKey, targetKey, pos);
    }
    savePrefs();
    renderOptTableHeader();
    renderOptTableBody();
  });

  if (els.qbRefreshBtn) {
    els.qbRefreshBtn.addEventListener('click', () => {
      const sym = quoteBoxSymbol || sanitizeSymbol(els.qbInput?.value || '');
      if (!sym) return;
      if (prefs.quoteBoxCollapsed) setQuoteBoxCollapsed(false);
      loadQuoteBox(sym, { forceRefresh: true });
    });
  }

  if (els.qbCollapseBtn) {
    els.qbCollapseBtn.addEventListener('click', () => {
      setQuoteBoxCollapsed(!prefs.quoteBoxCollapsed);
    });
  }

  if (els.qbWatchBtn) {
    els.qbWatchBtn.addEventListener('click', () => {
      const sym = quoteBoxData?.symbol;
      if (!sym) return;
      const exists = (serverConfig.portfolio || []).some(p => p.symbol === sym);
      if (exists) {
        showToast(`${sym} is already in ${getWatchlistDisplayName(getActiveWatchlist())}`);
        return;
      }
      addSymbols(sym);
      updateQuoteBoxWatchBtn();
    });
  }

  if (els.qbIdentity) {
    els.qbIdentity.addEventListener('click', () => {
      const sym = quoteBoxData?.symbol;
      if (!sym) return;
      switchToSymbolScope(sym, false);
    });
  }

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

  els.dockList.addEventListener('focusin', (e) => {
    if (e.target.matches('[data-ovr-input]')) {
      e.target.select();
    }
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
    showToast(`All overrides cleared in ${getWatchlistDisplayName(getActiveWatchlist())} (default: ${serverConfig.defaultVolume})`);
  });

  els.btnCopyPortfolio.addEventListener('click', () => {
    const txt = (serverConfig.portfolio || []).map(p => p.volumeOverride !== null ? `${p.symbol}:${p.volumeOverride}` : p.symbol).join('\n');
    navigator.clipboard?.writeText(txt).then(() => showToast(`Copied ${getWatchlistDisplayName(getActiveWatchlist())}`));
  });

  // Bulk Edit Modal (supports naming watchlist or saving as new watchlist)
  function updateBulkCount() {
    const syms = new Set(els.bulkTextarea.value.split(/[\s,;]+/).map(t => sanitizeSymbol(t.split(':')[0])).filter(Boolean));
    els.bulkCount.textContent = `${syms.size} symbol${syms.size === 1 ? '' : 's'}`;
  }

  els.btnBulkEdit.addEventListener('click', () => {
    const activeWl = getActiveWatchlist();
    els.bulkWlName.value = activeWl.name || '';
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
    const customName = els.bulkWlName.value.trim().slice(0, 40);
    const lists = [...getWatchlists()];

    if (els.bulkSaveNew.checked) {
      const newId = `wl_${Date.now().toString(36)}`;
      const newWl = { id: newId, name: customName, symbols: next };
      const nextLists = [...lists, newWl];
      serverConfig.watchlists = nextLists;
      serverConfig.activeWatchlistId = newId;
      serverConfig.portfolio = next;
      serverConfig.scope = 'watchlist';
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: newId, scope: 'watchlist' }, true);
      showToast(`Created watchlist "${getWatchlistDisplayName(newWl, nextLists.length - 1)}" (${next.length} symbols)`);
    } else {
      const nextLists = lists.map(w => w.id === activeWl.id ? { ...w, name: customName, symbols: next } : w);
      serverConfig.watchlists = nextLists;
      serverConfig.portfolio = next;
      persistServerConfig({ watchlists: nextLists, activeWatchlistId: activeWl.id, portfolio: next }, true);
      showToast(`Saved "${getWatchlistDisplayName(getActiveWatchlist())}" (${next.length} symbols)`);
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

  // ============================================================================
  // LiveVol-Style Volatility Chart (IV & HV Historical Curves + HV/IV Comparison)
  // ============================================================================
  let vcSymbol = '';
  let vcData = null; // { symbol, range, dates, series, fetchedAt, source }
  const vcCmpData = new Map(); // symbol -> { range, dates, series, dateIndexMap }
  let vcHoverIdx = -1;
  let vcHoverY = null;
  let vcRequestSeq = 0;
  let vcCmpType = 'iv';
  let vcLayout = null;

  function vcSetLoading(isLoading, label = 'Loading...') {
    if (!els.vcLoadingBadge) return;
    els.vcLoadingBadge.textContent = label;
    els.vcLoadingBadge.classList.toggle('hidden', !isLoading);
  }

  function vcGetColor(key) {
    return (prefs.vcColors && prefs.vcColors[key]) || VC_DEFAULT_COLORS[key] || '#ffffff';
  }

  function vcGetEnabledSet() {
    return new Set(Array.isArray(prefs.vcEnabled) ? prefs.vcEnabled : VC_DEFAULT_ENABLED);
  }

  function vcLatestNonNull(arr) {
    if (!Array.isArray(arr)) return null;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] !== null && arr[i] !== undefined && Number.isFinite(Number(arr[i]))) {
        return Number(arr[i]);
      }
    }
    return null;
  }

  function vcAlignComparisonSeries(cmp) {
    if (!vcData || !Array.isArray(vcData.dates)) return null;
    const entry = vcCmpData.get(cmp.symbol);
    if (!entry || entry.range !== vcData.range) return null;
    const rawArr = entry.series?.[cmp.key];
    if (!Array.isArray(rawArr)) return null;
    const idxMap = entry.dateIndexMap;
    return vcData.dates.map(d => {
      const idx = idxMap.get(d);
      if (idx === undefined) return null;
      const v = rawArr[idx];
      return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Number(v) : null;
    });
  }

  async function vcFetchComparisonSymbol(sym, range, terms, forceRefresh = false) {
    const cleanSym = sanitizeSymbol(sym);
    if (!cleanSym) return null;
    const reqTerms = Array.from(new Set(terms.filter(t => VC_VALID_TERMS.has(t))));
    if (reqTerms.length === 0) return null;

    const existing = vcCmpData.get(cleanSym);
    const missing = (!forceRefresh && existing && existing.range === range)
      ? reqTerms.filter(t => !existing.series?.[t])
      : reqTerms;

    if (missing.length === 0 && existing) return existing;

    const params = new URLSearchParams({
      range,
      terms: missing.join(',')
    });
    if (forceRefresh) params.set('refresh', '1');
    const res = await fetch(`/api/vol-chart/${encodeURIComponent(cleanSym)}?${params.toString()}`);
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `Failed to load ${cleanSym} volatility`);
    }
    const payload = await res.json();
    const dates = Array.isArray(payload.dates) ? payload.dates : [];
    const dateIndexMap = new Map();
    for (let i = 0; i < dates.length; i++) dateIndexMap.set(dates[i], i);

    const prevSeries = (!forceRefresh && existing && existing.range === range) ? (existing.series || {}) : {};
    const merged = {
      symbol: cleanSym,
      range: payload.range || range,
      dates,
      series: { ...prevSeries, ...(payload.series || {}) },
      dateIndexMap
    };
    vcCmpData.set(cleanSym, merged);
    return merged;
  }

  async function vcRefreshAllComparisons(range, forceRefresh = false) {
    const cmps = Array.isArray(prefs.vcComparisons) ? prefs.vcComparisons : [];
    if (cmps.length === 0) return;
    const bySym = new Map();
    for (const c of cmps) {
      if (!bySym.has(c.symbol)) bySym.set(c.symbol, []);
      bySym.get(c.symbol).push(c.key);
    }
    for (const [sym, terms] of bySym.entries()) {
      try {
        await vcFetchComparisonSymbol(sym, range, terms, forceRefresh);
      } catch (err) {
        showToast(`Comparison ${sym}: ${err.message}`);
      }
    }
  }

  async function loadVolChart(symbol, { forceRefresh = false, onlyTerms = null } = {}) {
    const cleanSym = sanitizeSymbol(symbol);
    if (!cleanSym) return;
    const range = VC_VALID_RANGES.has(prefs.vcRange) ? prefs.vcRange : '2Y';
    const enabled = Array.isArray(prefs.vcEnabled) && prefs.vcEnabled.length > 0
      ? prefs.vcEnabled
      : ['iv30'];
    const reqTerms = Array.isArray(onlyTerms) && onlyTerms.length > 0
      ? onlyTerms
      : enabled;

    const seq = ++vcRequestSeq;
    vcSymbol = cleanSym;
    if (els.vcSymInput && document.activeElement !== els.vcSymInput) {
      els.vcSymInput.value = cleanSym;
    }
    if (els.vcEmpty) els.vcEmpty.classList.add('hidden');
    vcSetLoading(true, `Loading ${cleanSym}...`);

    try {
      const params = new URLSearchParams({
        range,
        terms: reqTerms.join(',')
      });
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`/api/vol-chart/${encodeURIComponent(cleanSym)}?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load ${cleanSym} vol history`);
      }
      const payload = await res.json();
      if (seq !== vcRequestSeq) return;

      const canMerge = !forceRefresh
        && vcData
        && vcData.symbol === payload.symbol
        && vcData.range === payload.range
        && Array.isArray(vcData.dates)
        && vcData.dates.length === (payload.dates || []).length;

      vcData = {
        symbol: payload.symbol,
        range: payload.range || range,
        dates: payload.dates || [],
        series: canMerge
          ? { ...(vcData.series || {}), ...(payload.series || {}) }
          : (payload.series || {}),
        fetchedAt: payload.fetchedAt || Date.now(),
        source: payload.source || 'uw'
      };
      vcHoverIdx = -1;
      vcHoverY = null;
      if (els.vcHoverDate) els.vcHoverDate.classList.add('hidden');

      renderVcLegend(-1);
      drawVolChart();

      if (!onlyTerms && Array.isArray(prefs.vcComparisons) && prefs.vcComparisons.length > 0) {
        vcSetLoading(true, 'Loading comparisons...');
        await vcRefreshAllComparisons(vcData.range, forceRefresh);
        if (seq !== vcRequestSeq) return;
        renderVcLegend(vcHoverIdx);
        drawVolChart();
      }
    } catch (err) {
      if (seq !== vcRequestSeq) return;
      showToast(err.message || `Failed to load volatility chart for ${cleanSym}`);
      if (!vcData && els.vcEmpty) els.vcEmpty.classList.remove('hidden');
    } finally {
      if (seq === vcRequestSeq) vcSetLoading(false);
    }
  }

  function renderVcCmpTermOptions() {
    if (!els.vcCmpTerm) return;
    const prev = els.vcCmpTerm.value || '30';
    const terms = vcCmpType === 'hv'
      ? ['10', '20', '30', '60', '90', '120', '180', '360']
      : ['30', '60', '90', '120', '180', '360'];
    els.vcCmpTerm.innerHTML = terms.map(t => `<option value="${t}">${t}</option>`).join('');
    els.vcCmpTerm.value = terms.includes(prev) ? prev : '30';
  }

  function renderVcStudiesModal() {
    if (!els.vcSeriesGrid) return;
    const enabledSet = vcGetEnabledSet();

    const buildCol = (defs) => defs.map(def => {
      const checked = enabledSet.has(def.key) ? 'checked' : '';
      const color = vcGetColor(def.key);
      return `
        <div class="vc-series-row">
          <label class="vc-series-left">
            <span class="vc-switch">
              <input type="checkbox" data-vc-term-toggle="${def.key}" ${checked} />
              <span class="vc-slider"></span>
            </span>
            <span class="vc-series-lbl">${def.label}</span>
          </label>
          <input type="color" class="vc-color-input" data-vc-term-color="${def.key}" value="${escHtml(color)}" title="Change ${def.label} line color" />
        </div>`;
    }).join('');

    els.vcSeriesGrid.innerHTML = `
      <div class="vc-series-col">${buildCol(VC_IV_DEFS)}</div>
      <div class="vc-series-col">${buildCol(VC_HV_DEFS)}</div>
    `;

    if (els.vcCmpTypeIv && els.vcCmpTypeHv) {
      els.vcCmpTypeIv.classList.toggle('active', vcCmpType === 'iv');
      els.vcCmpTypeHv.classList.toggle('active', vcCmpType === 'hv');
    }
    renderVcCmpTermOptions();

    if (els.vcCmpList) {
      const cmps = Array.isArray(prefs.vcComparisons) ? prefs.vcComparisons : [];
      els.vcCmpList.innerHTML = cmps.map(c => {
        const label = `${c.symbol}_${String(c.key).toUpperCase()}`;
        return `
          <div class="vc-cmp-pill">
            <span class="vc-cmp-pill-left">
              <span class="vc-cmp-dot" style="background:${escHtml(c.color || '#ffffff')};"></span>
              <span>${escHtml(label)}</span>
            </span>
            <button type="button" class="vc-leg-rm" data-vc-rm-cmp="${escHtml(c.id)}" title="Remove ${escHtml(label)}">✕</button>
          </div>`;
      }).join('');
    }
  }

  function vcBuildActivePlotSeries() {
    if (!vcData || !Array.isArray(vcData.dates) || vcData.dates.length === 0) return [];
    const enabledSet = vcGetEnabledSet();
    const out = [];

    for (const def of VC_ALL_DEFS) {
      if (!enabledSet.has(def.key)) continue;
      const values = vcData.series?.[def.key];
      out.push({
        id: `${vcData.symbol}:${def.key}`,
        name: `${vcData.symbol}_${def.label}`,
        key: def.key,
        color: vcGetColor(def.key),
        values: Array.isArray(values) ? values : [],
        isComparison: false
      });
    }

    const cmps = Array.isArray(prefs.vcComparisons) ? prefs.vcComparisons : [];
    for (const cmp of cmps) {
      const aligned = vcAlignComparisonSeries(cmp);
      out.push({
        id: cmp.id,
        name: `${cmp.symbol}_${String(cmp.key).toUpperCase()}`,
        key: cmp.key,
        color: cmp.color || '#ffffff',
        values: aligned || [],
        isComparison: true,
        cmpId: cmp.id
      });
    }
    return out;
  }

  function renderVcLegend(hoverIdx = -1) {
    if (!els.vcLegend) return;
    if (!vcData || !Array.isArray(vcData.dates) || vcData.dates.length === 0) {
      els.vcLegend.innerHTML = '';
      return;
    }

    const plotted = vcBuildActivePlotSeries();
    if (plotted.length === 0) {
      els.vcLegend.innerHTML = `
        <div class="vc-leg-item">
          <span class="vc-leg-bar" style="background:var(--text-dim);"></span>
          <div class="vc-leg-meta">
            <span class="vc-leg-name" style="color:var(--text-muted);">${escHtml(vcData.symbol)} — Click to select IV/HV</span>
            <span class="vc-leg-val">—</span>
          </div>
        </div>`;
      return;
    }

    els.vcLegend.innerHTML = plotted.map(s => {
      let val = null;
      if (hoverIdx >= 0 && hoverIdx < s.values.length) {
        const hv = s.values[hoverIdx];
        if (hv !== null && hv !== undefined && Number.isFinite(Number(hv))) val = Number(hv);
      } else {
        val = vcLatestNonNull(s.values);
      }
      const valStr = val !== null ? val.toFixed(2) : '—';
      const rmBtn = s.isComparison
        ? `<button type="button" class="vc-leg-rm" data-vc-rm-cmp="${escHtml(s.cmpId)}" title="Remove ${escHtml(s.name)}">×</button>`
        : '';
      return `
        <div class="vc-leg-item">
          <span class="vc-leg-bar" style="background:${escHtml(s.color)};"></span>
          <div class="vc-leg-meta">
            <span class="vc-leg-name" style="color:${escHtml(s.color)};">${escHtml(s.name)}${rmBtn}</span>
            <span class="vc-leg-val">${valStr}</span>
          </div>
        </div>`;
    }).join('');
  }

  function vcFormatDateTick(dateStr, showYearOnlyOnJan = true) {
    const parts = String(dateStr || '').split('-');
    if (parts.length < 2) return dateStr;
    const yr = parts[0];
    const moIdx = Number(parts[1]) - 1;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (showYearOnlyOnJan && moIdx === 0) return yr;
    return `${months[moIdx] || parts[1]} ${yr}`;
  }

  function vcComputeDateTicks(dates, range) {
    const ticks = [];
    if (!dates || dates.length === 0) return ticks;
    let monthMod = 3; // Quarterly (Jan, Apr, Jul, Oct) for 2Y / 3Y
    if (range === '1Y') monthMod = 2;
    else if (range === '3M' || range === '6M') monthMod = 1;

    let lastYM = '';
    for (let i = 0; i < dates.length; i++) {
      const d = dates[i];
      const ym = d.slice(0, 7);
      if (ym === lastYM) continue;
      lastYM = ym;
      const mo = Number(d.slice(5, 7)); // 1..12
      if (monthMod === 1 || ((mo - 1) % monthMod === 0)) {
        ticks.push({ idx: i, label: vcFormatDateTick(d, monthMod >= 2) });
      }
    }
    return ticks;
  }

  function drawVolChart() {
    if (!els.vcCanvas || !els.vcStage) return;
    const rect = els.vcStage.getBoundingClientRect();
    const cssW = Math.floor(rect.width);
    const cssH = Math.floor(rect.height);
    if (cssW <= 0 || cssH <= 0) return;

    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const targetW = Math.floor(cssW * dpr);
    const targetH = Math.floor(cssH * dpr);
    if (els.vcCanvas.width !== targetW || els.vcCanvas.height !== targetH) {
      els.vcCanvas.width = targetW;
      els.vcCanvas.height = targetH;
    }

    const ctx = els.vcCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Dark LiveVol chart canvas backdrop
    ctx.fillStyle = '#0c0e11';
    ctx.fillRect(0, 0, cssW, cssH);

    if (!vcData || !Array.isArray(vcData.dates) || vcData.dates.length < 2) {
      vcLayout = null;
      return;
    }

    const dates = vcData.dates;
    const count = dates.length;
    const plotted = vcBuildActivePlotSeries();

    const padLeft = 10;
    const padRight = 56;
    const padTop = 24;
    const padBottom = 26;
    const plotW = Math.max(20, cssW - padLeft - padRight);
    const plotH = Math.max(20, cssH - padTop - padBottom);

    // Compute Y domain across all visible series
    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const s of plotted) {
      for (const v of s.values) {
        if (v !== null && v !== undefined && Number.isFinite(Number(v))) {
          const n = Number(v);
          if (n < rawMin) rawMin = n;
          if (n > rawMax) rawMax = n;
        }
      }
    }
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
      rawMin = 10;
      rawMax = 60;
    }
    const rawSpan = Math.max(2, rawMax - rawMin);
    const yPad = rawSpan * 0.07;
    const minY = Math.max(0, rawMin - yPad);
    const maxY = rawMax + yPad;
    const spanY = Math.max(1, maxY - minY);

    vcLayout = { padLeft, padRight, padTop, padBottom, plotW, plotH, minY, maxY, spanY, count };

    const xOf = (idx) => padLeft + (idx / Math.max(1, count - 1)) * plotW;
    const yOf = (val) => padTop + (1 - (val - minY) / spanY) * plotH;

    // Axis border strips (top, bottom, right)
    ctx.strokeStyle = '#242933';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, padTop + 0.5);
    ctx.lineTo(cssW, padTop + 0.5);
    ctx.moveTo(0, cssH - padBottom + 0.5);
    ctx.lineTo(cssW, cssH - padBottom + 0.5);
    ctx.moveTo(cssW - padRight + 0.5, padTop);
    ctx.lineTo(cssW - padRight + 0.5, cssH - padBottom);
    ctx.stroke();

    // Choose clean Y grid step targeting ~10-14 gridlines
    const niceSteps = [0.5, 1, 2, 2.5, 5, 10, 15, 20, 25, 50, 100];
    const targetTicks = Math.max(5, Math.min(16, Math.floor(plotH / 34)));
    let step = niceSteps[niceSteps.length - 1];
    for (const s of niceSteps) {
      if (spanY / s <= targetTicks) {
        step = s;
        break;
      }
    }
    const firstTickY = Math.ceil(minY / step) * step;

    ctx.font = '500 11.5px "Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
    ctx.textBaseline = 'middle';

    // Horizontal gridlines + right Y-axis labels
    for (let v = firstTickY; v <= maxY + 1e-6; v += step) {
      const y = Math.round(yOf(v)) + 0.5;
      if (y < padTop + 6 || y > cssH - padBottom - 6) continue;

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(cssW - padRight, y);
      ctx.stroke();

      // Short right axis tick mark
      ctx.strokeStyle = '#38404e';
      ctx.beginPath();
      ctx.moveTo(cssW - padRight, y);
      ctx.lineTo(cssW - padRight + 4, y);
      ctx.stroke();

      ctx.fillStyle = '#c4cbd6';
      ctx.textAlign = 'right';
      ctx.fillText(v.toFixed(2), cssW - 6, y);
    }

    // Top & Bottom X-axis date ticks + subtle vertical gridlines
    const xTicks = vcComputeDateTicks(dates, vcData.range);
    let lastTickX = -999;
    ctx.font = '500 11.5px "Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    for (const tk of xTicks) {
      const x = Math.round(xOf(tk.idx)) + 0.5;
      if (x < padLeft + 26 || x > cssW - padRight - 26) continue;
      if (x - lastTickX < 62) continue;
      lastTickX = x;

      // Subtle vertical gridline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, cssH - padBottom);
      ctx.stroke();

      // Top & bottom tick marks
      ctx.strokeStyle = '#3a4250';
      ctx.beginPath();
      ctx.moveTo(x, padTop - 4);
      ctx.lineTo(x, padTop);
      ctx.moveTo(x, cssH - padBottom);
      ctx.lineTo(x, cssH - padBottom + 4);
      ctx.stroke();

      ctx.fillStyle = '#b9c1ce';
      ctx.textBaseline = 'middle';
      ctx.fillText(tk.label, x, padTop / 2);
      ctx.fillText(tk.label, x, cssH - padBottom / 2 + 1);
    }

    // Clip to plot box for crisp lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();

    // Draw each active volatility curve
    for (const s of plotted) {
      const vals = s.values;
      if (!Array.isArray(vals) || vals.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.isComparison ? 1.55 : 1.35;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (s.isComparison) ctx.setLineDash([]);
      ctx.beginPath();
      let penDown = false;
      for (let i = 0; i < count; i++) {
        const v = vals[i];
        if (v === null || v === undefined || !Number.isFinite(Number(v))) {
          penDown = false;
          continue;
        }
        const x = xOf(i);
        const y = yOf(Number(v));
        if (!penDown) {
          ctx.moveTo(x, y);
          penDown = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // Hover crosshair + per-series point dots
    if (vcHoverIdx >= 0 && vcHoverIdx < count) {
      const hx = Math.round(xOf(vcHoverIdx)) + 0.5;
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, cssH - padBottom);
      if (vcHoverY !== null && vcHoverY >= padTop && vcHoverY <= cssH - padBottom) {
        const hy = Math.round(vcHoverY) + 0.5;
        ctx.moveTo(padLeft, hy);
        ctx.lineTo(cssW - padRight, hy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      for (const s of plotted) {
        const v = s.values[vcHoverIdx];
        if (v === null || v === undefined || !Number.isFinite(Number(v))) continue;
        const cy = yOf(Number(v));
        ctx.beginPath();
        ctx.arc(hx, cy, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#0c0e11';
        ctx.stroke();
      }
    }

    ctx.restore();

    // Right-axis cursor value readout badge when hovering
    if (vcHoverIdx >= 0 && vcHoverY !== null && vcHoverY >= padTop && vcHoverY <= cssH - padBottom) {
      const hoverVal = minY + (1 - (vcHoverY - padTop) / plotH) * spanY;
      const pillH = 18;
      const py = Math.max(padTop + 1, Math.min(cssH - padBottom - pillH - 1, vcHoverY - pillH / 2));
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(cssW - padRight + 1, py, padRight - 2, pillH);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 11.5px "Roboto", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(hoverVal.toFixed(2), cssW - 6, py + pillH / 2 + 0.5);
    }
  }

  function exportVolChartCsv() {
    if (!vcData || !Array.isArray(vcData.dates) || vcData.dates.length === 0) {
      showToast('No volatility chart data to export');
      return;
    }
    const plotted = vcBuildActivePlotSeries();
    const header = ['Date', ...plotted.map(s => s.name)];
    const lines = [header.join(',')];
    for (let i = 0; i < vcData.dates.length; i++) {
      const row = [vcData.dates[i]];
      for (const s of plotted) {
        const v = s.values[i];
        row.push(v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '');
      }
      lines.push(row.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${vcData.symbol}_vol_chart_${vcData.range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${vcData.symbol} ${vcData.range} volatility CSV`);
  }

  function toggleVcStudiesModal(forceState = null) {
    if (!els.vcStudiesModal) return;
    const isHidden = els.vcStudiesModal.classList.contains('hidden');
    const shouldShow = forceState !== null ? forceState : isHidden;
    if (shouldShow) {
      renderVcStudiesModal();
      els.vcStudiesModal.classList.remove('hidden');
    } else {
      els.vcStudiesModal.classList.add('hidden');
    }
  }

  function removeVcComparison(cmpId) {
    const prev = Array.isArray(prefs.vcComparisons) ? prefs.vcComparisons : [];
    prefs.vcComparisons = prev.filter(c => c.id !== cmpId);
    savePrefs();
    renderVcStudiesModal();
    renderVcLegend(vcHoverIdx);
    drawVolChart();
  }

  // Vol Chart Event Listeners
  if (els.btnVcStudies) {
    els.btnVcStudies.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleVcStudiesModal();
    });
  }

  if (els.vcLegend) {
    els.vcLegend.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('[data-vc-rm-cmp]');
      if (rmBtn) {
        e.stopPropagation();
        removeVcComparison(rmBtn.dataset.vcRmCmp);
        return;
      }
      e.stopPropagation();
      toggleVcStudiesModal();
    });
  }

  if (els.vcStudiesClose) {
    els.vcStudiesClose.addEventListener('click', () => toggleVcStudiesModal(false));
  }

  if (els.vcSeriesGrid) {
    els.vcSeriesGrid.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-vc-term-toggle]');
      if (!toggle) return;
      const key = toggle.dataset.vcTermToggle;
      if (!VC_VALID_TERMS.has(key)) return;
      const next = new Set(Array.isArray(prefs.vcEnabled) ? prefs.vcEnabled : VC_DEFAULT_ENABLED);
      if (toggle.checked) next.add(key);
      else next.delete(key);
      prefs.vcEnabled = Array.from(next);
      savePrefs();

      if (toggle.checked && vcSymbol && (!vcData || !vcData.series?.[key])) {
        loadVolChart(vcSymbol, { onlyTerms: [key] });
      } else {
        renderVcLegend(vcHoverIdx);
        drawVolChart();
      }
    });

    els.vcSeriesGrid.addEventListener('input', (e) => {
      const picker = e.target.closest('[data-vc-term-color]');
      if (!picker) return;
      const key = picker.dataset.vcTermColor;
      if (!VC_VALID_TERMS.has(key)) return;
      prefs.vcColors = { ...(prefs.vcColors || VC_DEFAULT_COLORS), [key]: picker.value };
      savePrefs();
      renderVcLegend(vcHoverIdx);
      drawVolChart();
    });
  }

  if (els.vcCmpTypeIv) {
    els.vcCmpTypeIv.addEventListener('click', () => {
      vcCmpType = 'iv';
      els.vcCmpTypeIv.classList.add('active');
      if (els.vcCmpTypeHv) els.vcCmpTypeHv.classList.remove('active');
      renderVcCmpTermOptions();
    });
  }
  if (els.vcCmpTypeHv) {
    els.vcCmpTypeHv.addEventListener('click', () => {
      vcCmpType = 'hv';
      els.vcCmpTypeHv.classList.add('active');
      if (els.vcCmpTypeIv) els.vcCmpTypeIv.classList.remove('active');
      renderVcCmpTermOptions();
    });
  }

  if (els.vcCompareForm) {
    els.vcCompareForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.vcCmpSym?.value || '');
      if (!sym) {
        showToast('Enter a ticker symbol to compare');
        els.vcCmpSym?.focus();
        return;
      }
      const term = String(els.vcCmpTerm?.value || '30');
      const key = `${vcCmpType}${term}`;
      if (!VC_VALID_TERMS.has(key)) return;
      const color = els.vcCmpColor?.value || '#ffffff';
      const id = `${sym}:${key}`;
      const range = VC_VALID_RANGES.has(prefs.vcRange) ? prefs.vcRange : '2Y';

      if (els.vcCmpAdd) {
        els.vcCmpAdd.disabled = true;
        els.vcCmpAdd.textContent = '...';
      }
      try {
        await vcFetchComparisonSymbol(sym, range, [key], false);
        const list = Array.isArray(prefs.vcComparisons) ? [...prefs.vcComparisons] : [];
        const existingIdx = list.findIndex(c => c.id === id);
        const item = { id, symbol: sym, type: vcCmpType, term: Number(term), key, color };
        if (existingIdx >= 0) list[existingIdx] = item;
        else list.push(item);
        prefs.vcComparisons = list.slice(0, 12);
        savePrefs();

        if (els.vcCmpSym) els.vcCmpSym.value = '';
        renderVcStudiesModal();
        renderVcLegend(vcHoverIdx);
        drawVolChart();
        showToast(`Added ${sym}_${key.toUpperCase()} comparison`);
      } catch (err) {
        showToast(err.message || `Failed to compare ${sym}`);
      } finally {
        if (els.vcCmpAdd) {
          els.vcCmpAdd.disabled = false;
          els.vcCmpAdd.textContent = 'ADD';
        }
      }
    });
  }

  if (els.vcCmpList) {
    els.vcCmpList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vc-rm-cmp]');
      if (!btn) return;
      removeVcComparison(btn.dataset.vcRmCmp);
    });
  }

  if (els.vcRangeSelect) {
    els.vcRangeSelect.value = prefs.vcRange || '2Y';
    els.vcRangeSelect.addEventListener('change', () => {
      const nextRange = els.vcRangeSelect.value;
      if (!VC_VALID_RANGES.has(nextRange)) return;
      prefs.vcRange = nextRange;
      savePrefs();
      if (vcSymbol) {
        loadVolChart(vcSymbol);
      }
    });
  }

  if (els.vcSymForm) {
    els.vcSymForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.vcSymInput?.value || '');
      if (!sym) return;
      loadVolChart(sym);
      loadQuoteBox(sym, { silent: true });
      els.vcSymInput?.blur();
    });
  }

  if (els.btnVcRefresh) {
    els.btnVcRefresh.addEventListener('click', () => {
      if (!vcSymbol) return;
      loadVolChart(vcSymbol, { forceRefresh: true });
    });
  }

  if (els.btnVcExport) {
    els.btnVcExport.addEventListener('click', exportVolChartCsv);
  }

  if (els.vcCanvas) {
    els.vcCanvas.addEventListener('mousemove', (e) => {
      if (!vcLayout || !vcData || !Array.isArray(vcData.dates) || vcData.dates.length < 2) return;
      const rect = els.vcCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const { padLeft, padTop, plotW, plotH, count } = vcLayout;
      if (mx < padLeft || mx > padLeft + plotW || my < padTop || my > padTop + plotH) {
        if (vcHoverIdx !== -1) {
          vcHoverIdx = -1;
          vcHoverY = null;
          if (els.vcHoverDate) els.vcHoverDate.classList.add('hidden');
          renderVcLegend(-1);
          drawVolChart();
        }
        return;
      }
      const ratio = (mx - padLeft) / Math.max(1, plotW);
      const nextIdx = Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))));
      vcHoverY = my;
      if (nextIdx !== vcHoverIdx) {
        vcHoverIdx = nextIdx;
        renderVcLegend(vcHoverIdx);
        if (els.vcHoverDate) {
          els.vcHoverDate.textContent = vcData.dates[vcHoverIdx] || '';
          els.vcHoverDate.classList.remove('hidden');
        }
      }
      drawVolChart();
    });

    els.vcCanvas.addEventListener('mouseleave', () => {
      if (vcHoverIdx !== -1 || vcHoverY !== null) {
        vcHoverIdx = -1;
        vcHoverY = null;
        if (els.vcHoverDate) els.vcHoverDate.classList.add('hidden');
        renderVcLegend(-1);
        drawVolChart();
      }
    });
  }

  if (els.vcStage && typeof ResizeObserver !== 'undefined') {
    const vcResizeObs = new ResizeObserver(() => {
      if (activeView === 'vol-chart') {
        drawVolChart();
      }
    });
    vcResizeObs.observe(els.vcStage);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (activeView === 'vol-chart') drawVolChart();
    });
  }

  // ============================================================================
  // LiveVol-Style Pro Scanner & Scan Constructor
  // ============================================================================
  let scanUniverseRows = [];
  let scanLastResults = [];
  let scanExampleOpen = true;
  let scanResultSort = { key: null, dir: 'desc' };
  let scEditId = null; // null = new scan
  let scDraftFields = [];
  let scCollapsedCats = new Set(['Volatility Differences', 'Options Flow & GEX', 'Underlying Volume', 'Technicals']);

  function scanGetAllScans() {
    const custom = Array.isArray(prefs.customScans) ? prefs.customScans : [];
    return { custom, examples: EXAMPLE_SCANS };
  }

  function scanFindById(id) {
    const { custom, examples } = scanGetAllScans();
    return custom.find(s => s.id === id) || examples.find(s => s.id === id) || examples[0];
  }

  function scanIsCustom(id) {
    return Array.isArray(prefs.customScans) && prefs.customScans.some(s => s.id === id);
  }

  function scanFmtCell(val, def) {
    if (val === null || val === undefined || val === '') return '—';
    const fmt = def?.fmt || 'str';
    if (fmt === 'sym' || fmt === 'str') return String(val);
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val);
    switch (fmt) {
      case 'price':
        return n.toFixed(2);
      case 'pct':
        return `${n.toFixed(2)}%`;
      case 'pctSigned':
        return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
      case 'dec1':
        return n.toFixed(1);
      case 'dec2':
        return n.toFixed(2);
      case 'dec2Signed':
        return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
      case 'ratio':
        return `${n.toFixed(2)}x`;
      case 'int':
        return Math.round(n).toLocaleString();
      case 'money': {
        const abs = Math.abs(n);
        if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
        if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
        if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
        if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
        return `$${Math.round(n).toLocaleString()}`;
      }
      case 'moneySigned': {
        const abs = Math.abs(n);
        const sign = n < 0 ? '-' : (n > 0 ? '+' : '');
        if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
        if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
        if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
        return `${sign}$${Math.round(abs).toLocaleString()}`;
      }
      case 'compact': {
        const abs = Math.abs(n);
        if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
        if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
        if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
        return Math.round(n).toLocaleString();
      }
      case 'compactSigned': {
        const abs = Math.abs(n);
        const sign = n < 0 ? '-' : (n > 0 ? '+' : '');
        if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
        if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
        if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
        return `${sign}${Math.round(abs).toLocaleString()}`;
      }
      default:
        return String(val);
    }
  }

  function scanCellClass(val, def) {
    if (!def) return '';
    if (def.fmt === 'sym') return 'scan-sym-cell';
    if (def.type !== 'num') return '';
    const classes = ['num'];
    const n = Number(val);
    if (Number.isFinite(n) && ['pctSigned', 'dec2Signed', 'moneySigned', 'compactSigned'].includes(def.fmt)) {
      if (n > 0) classes.push('scan-pos');
      else if (n < 0) classes.push('scan-neg');
    }
    return classes.join(' ');
  }

  function scanMatchesFilter(rowVal, fieldSpec, fieldDef) {
    const op = fieldSpec.op || 'none';
    if (op === 'none') return true;
    if (op === 'not_empty') return rowVal !== null && rowVal !== undefined && String(rowVal).trim() !== '';

    const isNum = fieldDef?.type === 'num';
    if (isNum) {
      const n = Number(rowVal);
      if (rowVal === null || rowVal === undefined || rowVal === '' || !Number.isFinite(n)) return false;
      const v1 = Number(fieldSpec.val);
      const v2 = Number(fieldSpec.val2);
      if (op === '=') return Number.isFinite(v1) && n === v1;
      if (op === '!=') return Number.isFinite(v1) && n !== v1;
      if (op === '>') return Number.isFinite(v1) && n > v1;
      if (op === '>=') return Number.isFinite(v1) && n >= v1;
      if (op === '<') return Number.isFinite(v1) && n < v1;
      if (op === '<=') return Number.isFinite(v1) && n <= v1;
      if (op === 'range') {
        const min = Number.isFinite(v1) ? v1 : -Infinity;
        const max = Number.isFinite(v2) ? v2 : Infinity;
        return n >= min && n <= max;
      }
      if (op === 'not_range') {
        const min = Number.isFinite(v1) ? v1 : -Infinity;
        const max = Number.isFinite(v2) ? v2 : Infinity;
        return n < min || n > max;
      }
      return true;
    }

    const s = String(rowVal ?? '').toLowerCase();
    const target = String(fieldSpec.val ?? '').trim().toLowerCase();
    if (!target) return true;
    if (op === '=') return s === target;
    if (op === '!=') return s !== target;
    if (op === 'contains') return s.includes(target);
    return true;
  }

  function evaluateScan(rows, fields, overrideSort = null) {
    const specs = Array.isArray(fields) ? fields : [];
    const filtered = rows.filter(row => {
      for (const f of specs) {
        const def = SCAN_FIELD_MAP.get(f.key);
        if (!scanMatchesFilter(row[f.key], f, def)) return false;
      }
      return true;
    });

    const sortSpec = (overrideSort && overrideSort.key)
      ? overrideSort
      : specs.find(f => f.sort === 'asc' || f.sort === 'desc');

    if (sortSpec) {
      const sortKey = sortSpec.key;
      const dir = (sortSpec.dir || sortSpec.sort) === 'asc' ? 1 : -1;
      const def = SCAN_FIELD_MAP.get(sortKey);
      const isNum = def?.type === 'num';
      filtered.sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        const aNull = va === null || va === undefined || va === '';
        const bNull = vb === null || vb === undefined || vb === '';
        if (aNull && bNull) return 0;
        if (aNull) return 1;
        if (bNull) return -1;
        if (isNum) return (Number(va) - Number(vb)) * dir;
        return String(va).localeCompare(String(vb)) * dir;
      });
    }
    return filtered;
  }

  async function loadScannerUniverse(forceRefresh = false) {
    if (els.scanLoadingBadge) els.scanLoadingBadge.classList.remove('hidden');
    try {
      const res = await fetch(`/api/scanner/stocks${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to load stock screener');
      }
      const data = await res.json();
      scanUniverseRows = Array.isArray(data.rows) ? data.rows : [];
      runActiveScan();
    } catch (err) {
      showToast(err.message || 'Failed to load scanner data');
    } finally {
      if (els.scanLoadingBadge) els.scanLoadingBadge.classList.add('hidden');
    }
  }

  function renderScanSidebar() {
    if (!els.scanCustomList || !els.scanExampleList) return;
    const { custom, examples } = scanGetAllScans();
    const activeId = prefs.activeScanId;

    if (custom.length === 0) {
      els.scanCustomList.innerHTML = `<div style="padding:7px 10px; font-size:11.5px; color:var(--text-dim);">No custom scans yet — click <strong>+</strong> above</div>`;
    } else {
      els.scanCustomList.innerHTML = custom.map(s => `
        <div class="scan-item ${s.id === activeId ? 'active' : ''}" data-scan-id="${escHtml(s.id)}">
          <span class="scan-item-name" title="${escHtml(s.description || s.name)}">${escHtml(s.name)}</span>
          <span class="scan-item-actions">
            <button type="button" class="scan-item-btn" data-scan-edit="${escHtml(s.id)}" title="Edit scan">✎</button>
            <button type="button" class="scan-item-btn del" data-scan-del="${escHtml(s.id)}" title="Delete scan">✕</button>
          </span>
        </div>
      `).join('');
    }

    els.scanExampleList.classList.toggle('hidden', !scanExampleOpen);
    if (els.scanExArrow) els.scanExArrow.textContent = scanExampleOpen ? '▾' : '▸';
    els.scanExampleList.innerHTML = examples.map(s => `
      <div class="scan-item ${s.id === activeId ? 'active' : ''}" data-scan-id="${escHtml(s.id)}">
        <span class="scan-item-name" title="${escHtml(s.description || s.name)}">${escHtml(s.name)}</span>
      </div>
    `).join('');
  }

  function runActiveScan() {
    const scan = scanFindById(prefs.activeScanId);
    if (!scan) return;
    const isCustom = scanIsCustom(scan.id);

    if (els.scanActiveTitle) els.scanActiveTitle.textContent = scan.name;
    if (els.scanActiveDesc) els.scanActiveDesc.textContent = scan.description || '';
    if (els.btnScanEdit) els.btnScanEdit.classList.toggle('hidden', !isCustom);

    const visibleCols = (scan.fields || []).filter(f => f.show !== false && SCAN_FIELD_MAP.has(f.key));
    if (visibleCols.length === 0) {
      visibleCols.push({ key: 'symbol', show: true });
    }

    scanLastResults = evaluateScan(scanUniverseRows, scan.fields, scanResultSort);
    if (els.scanTotalCount) {
      els.scanTotalCount.textContent = `Total ${scanLastResults.length.toLocaleString()} views`;
    }

    if (els.scanThead) {
      els.scanThead.innerHTML = `<tr>${visibleCols.map(c => {
        const def = SCAN_FIELD_MAP.get(c.key);
        const isSorted = scanResultSort.key === c.key;
        const arrow = isSorted ? (scanResultSort.dir === 'asc' ? ' ▲' : ' ▼') : '';
        return `<th class="${def?.type === 'num' ? 'num' : ''}" data-scan-sort="${escHtml(c.key)}" title="Click to sort by ${escHtml(def?.label || c.key)}">${escHtml((def?.label || c.key).toUpperCase())}${arrow}</th>`;
      }).join('')}</tr>`;
    }

    if (els.scanTbody) {
      const displayRows = scanLastResults.slice(0, 500);
      if (displayRows.length === 0) {
        els.scanTbody.innerHTML = '';
        if (els.scanEmpty) els.scanEmpty.classList.remove('hidden');
      } else {
        if (els.scanEmpty) els.scanEmpty.classList.add('hidden');
        els.scanTbody.innerHTML = displayRows.map(r => {
          const tds = visibleCols.map(c => {
            const def = SCAN_FIELD_MAP.get(c.key);
            const cls = scanCellClass(r[c.key], def);
            const txt = scanFmtCell(r[c.key], def);
            return `<td class="${cls}">${escHtml(txt)}</td>`;
          }).join('');
          return `<tr data-scan-sym="${escHtml(r.symbol)}">${tds}</tr>`;
        }).join('');
      }
    }
  }

  function exportScanCsv() {
    const scan = scanFindById(prefs.activeScanId);
    if (!scan || scanLastResults.length === 0) {
      showToast('No scanner results to export');
      return;
    }
    const cols = (scan.fields || []).filter(f => f.show !== false && SCAN_FIELD_MAP.has(f.key));
    const header = cols.map(c => SCAN_FIELD_MAP.get(c.key)?.label || c.key);
    const lines = [header.join(',')];
    for (const r of scanLastResults) {
      const vals = cols.map(c => {
        const raw = r[c.key];
        if (raw === null || raw === undefined) return '';
        const str = String(raw);
        return str.includes(',') ? `"${str.replace(/"/g, '""')}"` : str;
      });
      lines.push(vals.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${scan.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_scan.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${scanLastResults.length} scanner rows`);
  }

  // Scan Constructor Modal Functions
  function renderScFieldTree() {
    if (!els.scFieldTree) return;
    const q = String(els.scFieldSearch?.value || '').trim().toLowerCase();
    const addedSet = new Set(scDraftFields.map(f => f.key));

    const cats = [];
    const byCat = new Map();
    for (const f of SCAN_FIELD_CATALOG) {
      if (q && !f.label.toLowerCase().includes(q) && !f.cat.toLowerCase().includes(q) && !f.key.toLowerCase().includes(q)) {
        continue;
      }
      if (!byCat.has(f.cat)) {
        byCat.set(f.cat, []);
        cats.push(f.cat);
      }
      byCat.get(f.cat).push(f);
    }

    els.scFieldTree.innerHTML = cats.map(cat => {
      const items = byCat.get(cat);
      const isOpen = q ? true : !scCollapsedCats.has(cat);
      return `
        <div class="sc-cat-group">
          <button type="button" class="sc-cat-head" data-sc-cat="${escHtml(cat)}">
            <span>${isOpen ? '▾' : '▸'} ${escHtml(cat)}</span>
            <span class="sc-cat-count">${items.length}</span>
          </button>
          <div class="sc-cat-items ${isOpen ? '' : 'hidden'}">
            ${items.map(f => `
              <div class="sc-tree-item ${addedSet.has(f.key) ? 'is-added' : ''}" data-sc-add-field="${escHtml(f.key)}" title="Double-click or click + to add ${escHtml(f.label)}">
                <span>${escHtml(f.label)}</span>
                <button type="button" class="sc-tree-add" data-sc-add-btn="${escHtml(f.key)}">+</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderScBuilderRows() {
    if (!els.scFieldsBody) return;
    if (scDraftFields.length === 0) {
      els.scFieldsBody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:22px; color:var(--text-dim);">No fields selected — double-click any field on the left</td></tr>`;
      return;
    }

    els.scFieldsBody.innerHTML = scDraftFields.map((f, idx) => {
      const def = SCAN_FIELD_MAP.get(f.key);
      const isNum = def?.type === 'num';
      const ops = isNum
        ? [
            ['none', 'No filter'],
            ['>', '>'],
            ['>=', '>='],
            ['<', '<'],
            ['<=', '<='],
            ['=', '='],
            ['!=', '!='],
            ['range', 'In range'],
            ['not_range', 'Not in range'],
            ['not_empty', 'Not empty']
          ]
        : [
            ['none', 'No filter'],
            ['contains', 'Contains'],
            ['=', 'Equals'],
            ['!=', 'Not equal'],
            ['not_empty', 'Not empty']
          ];
      const op = f.op || 'none';
      const showVal1 = op !== 'none' && op !== 'not_empty';
      const showVal2 = op === 'range' || op === 'not_range';
      const sortLbl = f.sort === 'asc' ? 'ASC ↑' : f.sort === 'desc' ? 'DESC ↓' : '—';

      return `
        <tr data-sc-idx="${idx}">
          <td>
            <div style="font-weight:600; color:var(--text-bright);">${escHtml(def?.label || f.key)}</div>
            <div style="font-size:10.5px; color:var(--text-dim);">${escHtml(def?.cat || '')}</div>
          </td>
          <td style="text-align:center;">
            <button type="button" class="sc-sort-btn ${f.sort || ''}" data-sc-sort="${idx}" title="Cycle sort order">${sortLbl}</button>
          </td>
          <td>
            <div class="sc-filter-cell">
              <select class="sc-filter-op" data-sc-op="${idx}">
                ${ops.map(([val, lbl]) => `<option value="${val}" ${op === val ? 'selected' : ''}>${lbl}</option>`).join('')}
              </select>
              ${showVal1 ? `<input type="${isNum ? 'number' : 'text'}" step="any" class="sc-filter-val mono" data-sc-val="${idx}" value="${escHtml(f.val ?? '')}" placeholder="${showVal2 ? 'Min' : 'Value'}" />` : ''}
              ${showVal2 ? `<input type="number" step="any" class="sc-filter-val mono" data-sc-val2="${idx}" value="${escHtml(f.val2 ?? '')}" placeholder="Max" />` : ''}
            </div>
          </td>
          <td style="text-align:center;">
            <label class="vc-switch" title="Show column in results">
              <input type="checkbox" data-sc-show="${idx}" ${f.show !== false ? 'checked' : ''} />
              <span class="vc-slider"></span>
            </label>
          </td>
          <td style="text-align:right; white-space:nowrap;">
            <button type="button" class="scan-item-btn" data-sc-up="${idx}" title="Move up">↑</button>
            <button type="button" class="scan-item-btn" data-sc-down="${idx}" title="Move down">↓</button>
            <button type="button" class="scan-item-btn del" data-sc-rm="${idx}" title="Remove">✕</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function runScPreview() {
    if (!scanUniverseRows.length) {
      if (els.scPreviewCount) els.scPreviewCount.textContent = 'Loading...';
      await loadScannerUniverse(false);
    }
    const cols = scDraftFields.filter(f => f.show !== false && SCAN_FIELD_MAP.has(f.key));
    const matches = evaluateScan(scanUniverseRows, scDraftFields, null);
    if (els.scPreviewCount) els.scPreviewCount.textContent = `Total ${matches.length.toLocaleString()} views`;

    if (els.scPreviewThead) {
      els.scPreviewThead.innerHTML = `<tr>${cols.map(c => {
        const def = SCAN_FIELD_MAP.get(c.key);
        return `<th class="${def?.type === 'num' ? 'num' : ''}">${escHtml((def?.label || c.key).toUpperCase())}</th>`;
      }).join('')}</tr>`;
    }
    if (els.scPreviewTbody) {
      const slice = matches.slice(0, 100);
      if (slice.length === 0) {
        els.scPreviewTbody.innerHTML = '';
        if (els.scPreviewEmpty) {
          els.scPreviewEmpty.textContent = 'No matching symbols for current filters';
          els.scPreviewEmpty.classList.remove('hidden');
        }
      } else {
        if (els.scPreviewEmpty) els.scPreviewEmpty.classList.add('hidden');
        els.scPreviewTbody.innerHTML = slice.map(r => `<tr>${cols.map(c => {
          const def = SCAN_FIELD_MAP.get(c.key);
          return `<td class="${scanCellClass(r[c.key], def)}">${escHtml(scanFmtCell(r[c.key], def))}</td>`;
        }).join('')}</tr>`).join('');
      }
    }
  }

  function openScanConstructor(mode = 'new', sourceScan = null) {
    if (mode === 'edit' && sourceScan) {
      scEditId = sourceScan.id;
      if (els.scName) els.scName.value = sourceScan.name || '';
      if (els.scDesc) els.scDesc.value = sourceScan.description || '';
      scDraftFields = (sourceScan.fields || []).map(f => ({ ...f }));
    } else if (mode === 'clone' && sourceScan) {
      scEditId = null;
      if (els.scName) els.scName.value = `${sourceScan.name} (Custom)`;
      if (els.scDesc) els.scDesc.value = sourceScan.description || '';
      scDraftFields = (sourceScan.fields || []).map(f => ({ ...f }));
    } else {
      scEditId = null;
      if (els.scName) els.scName.value = '';
      if (els.scDesc) els.scDesc.value = '';
      scDraftFields = [
        { key: 'symbol', sort: 'none', op: 'none', val: '', val2: '', show: true },
        { key: 'close', sort: 'none', op: 'none', val: '', val2: '', show: true }
      ];
    }

    if (els.scFieldSearch) els.scFieldSearch.value = '';
    if (els.scPreviewThead) els.scPreviewThead.innerHTML = '';
    if (els.scPreviewTbody) els.scPreviewTbody.innerHTML = '';
    if (els.scPreviewEmpty) {
      els.scPreviewEmpty.innerHTML = 'Preview data not yet loaded — click <strong>PREVIEW</strong> below';
      els.scPreviewEmpty.classList.remove('hidden');
    }
    if (els.scPreviewCount) els.scPreviewCount.textContent = 'Total 0 views';

    renderScFieldTree();
    renderScBuilderRows();
    openModal(els.modalScanConstructor);
    setTimeout(() => els.scName?.focus(), 40);
  }

  function scAddField(key) {
    if (!SCAN_FIELD_MAP.has(key)) return;
    if (scDraftFields.some(f => f.key === key)) {
      showToast(`${SCAN_FIELD_MAP.get(key).label} is already in this scan`);
      return;
    }
    scDraftFields.push({ key, sort: 'none', op: 'none', val: '', val2: '', show: true });
    renderScFieldTree();
    renderScBuilderRows();
  }

  // Scanner Event Listeners
  if (els.btnScanNew) els.btnScanNew.addEventListener('click', () => openScanConstructor('new'));
  if (els.btnScanExToggle) {
    els.btnScanExToggle.addEventListener('click', () => {
      scanExampleOpen = !scanExampleOpen;
      renderScanSidebar();
    });
  }
  if (els.btnScanRun) els.btnScanRun.addEventListener('click', () => loadScannerUniverse(true));
  if (els.btnScanExport) els.btnScanExport.addEventListener('click', exportScanCsv);
  if (els.btnScanEdit) {
    els.btnScanEdit.addEventListener('click', () => {
      const scan = scanFindById(prefs.activeScanId);
      if (scan && scanIsCustom(scan.id)) openScanConstructor('edit', scan);
    });
  }
  if (els.btnScanClone) {
    els.btnScanClone.addEventListener('click', () => {
      const scan = scanFindById(prefs.activeScanId);
      if (scan) openScanConstructor('clone', scan);
    });
  }

  const handleScanSidebarClick = (e) => {
    const editBtn = e.target.closest('[data-scan-edit]');
    if (editBtn) {
      e.stopPropagation();
      const scan = scanFindById(editBtn.dataset.scanEdit);
      if (scan) openScanConstructor('edit', scan);
      return;
    }
    const delBtn = e.target.closest('[data-scan-del]');
    if (delBtn) {
      e.stopPropagation();
      const delId = delBtn.dataset.scanDel;
      prefs.customScans = (prefs.customScans || []).filter(s => s.id !== delId);
      if (prefs.activeScanId === delId) prefs.activeScanId = EXAMPLE_SCANS[0].id;
      savePrefs();
      persistServerConfig({ customScans: prefs.customScans }, true);
      renderScanSidebar();
      runActiveScan();
      showToast('Deleted custom scan');
      return;
    }
    const item = e.target.closest('[data-scan-id]');
    if (item) {
      prefs.activeScanId = item.dataset.scanId;
      scanResultSort = { key: null, dir: 'desc' };
      savePrefs();
      renderScanSidebar();
      runActiveScan();
    }
  };
  if (els.scanCustomList) els.scanCustomList.addEventListener('click', handleScanSidebarClick);
  if (els.scanExampleList) els.scanExampleList.addEventListener('click', handleScanSidebarClick);

  if (els.scanThead) {
    els.scanThead.addEventListener('click', (e) => {
      const th = e.target.closest('[data-scan-sort]');
      if (!th) return;
      const key = th.dataset.scanSort;
      if (scanResultSort.key === key) {
        scanResultSort.dir = scanResultSort.dir === 'desc' ? 'asc' : 'desc';
      } else {
        scanResultSort = { key, dir: 'desc' };
      }
      runActiveScan();
    });
  }

  if (els.scanTbody) {
    els.scanTbody.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-scan-sym]');
      if (!tr) return;
      const sym = tr.dataset.scanSym;
      if (sym) loadQuoteBox(sym, { silent: true });
    });
  }

  // Scan Constructor Modal Listeners
  if (els.scFieldSearch) {
    els.scFieldSearch.addEventListener('input', renderScFieldTree);
  }
  if (els.scFieldTree) {
    els.scFieldTree.addEventListener('click', (e) => {
      const catBtn = e.target.closest('[data-sc-cat]');
      if (catBtn) {
        const cat = catBtn.dataset.scCat;
        if (scCollapsedCats.has(cat)) scCollapsedCats.delete(cat);
        else scCollapsedCats.add(cat);
        renderScFieldTree();
        return;
      }
      const addBtn = e.target.closest('[data-sc-add-btn]');
      if (addBtn) {
        scAddField(addBtn.dataset.scAddBtn);
      }
    });
    els.scFieldTree.addEventListener('dblclick', (e) => {
      const item = e.target.closest('[data-sc-add-field]');
      if (item) scAddField(item.dataset.scAddField);
    });
  }

  if (els.scFieldsBody) {
    els.scFieldsBody.addEventListener('click', (e) => {
      const sortBtn = e.target.closest('[data-sc-sort]');
      if (sortBtn) {
        const idx = Number(sortBtn.dataset.scSort);
        const cur = scDraftFields[idx]?.sort || 'none';
        scDraftFields[idx].sort = cur === 'none' ? 'desc' : cur === 'desc' ? 'asc' : 'none';
        // Only one primary sort at a time
        if (scDraftFields[idx].sort !== 'none') {
          scDraftFields.forEach((f, i) => { if (i !== idx) f.sort = 'none'; });
        }
        renderScBuilderRows();
        return;
      }
      const upBtn = e.target.closest('[data-sc-up]');
      if (upBtn) {
        const idx = Number(upBtn.dataset.scUp);
        if (idx > 0) {
          [scDraftFields[idx - 1], scDraftFields[idx]] = [scDraftFields[idx], scDraftFields[idx - 1]];
          renderScBuilderRows();
        }
        return;
      }
      const downBtn = e.target.closest('[data-sc-down]');
      if (downBtn) {
        const idx = Number(downBtn.dataset.scDown);
        if (idx < scDraftFields.length - 1) {
          [scDraftFields[idx + 1], scDraftFields[idx]] = [scDraftFields[idx], scDraftFields[idx + 1]];
          renderScBuilderRows();
        }
        return;
      }
      const rmBtn = e.target.closest('[data-sc-rm]');
      if (rmBtn) {
        const idx = Number(rmBtn.dataset.scRm);
        scDraftFields.splice(idx, 1);
        renderScFieldTree();
        renderScBuilderRows();
      }
    });

    els.scFieldsBody.addEventListener('change', (e) => {
      const opSel = e.target.closest('[data-sc-op]');
      if (opSel) {
        const idx = Number(opSel.dataset.scOp);
        scDraftFields[idx].op = opSel.value;
        renderScBuilderRows();
        return;
      }
      const showCb = e.target.closest('[data-sc-show]');
      if (showCb) {
        const idx = Number(showCb.dataset.scShow);
        scDraftFields[idx].show = showCb.checked;
      }
    });

    els.scFieldsBody.addEventListener('input', (e) => {
      const v1 = e.target.closest('[data-sc-val]');
      if (v1) scDraftFields[Number(v1.dataset.scVal)].val = v1.value;
      const v2 = e.target.closest('[data-sc-val2]');
      if (v2) scDraftFields[Number(v2.dataset.scVal2)].val2 = v2.value;
    });
  }

  if (els.btnScPreview) els.btnScPreview.addEventListener('click', runScPreview);
  if (els.btnScSave) {
    els.btnScSave.addEventListener('click', () => {
      const name = String(els.scName?.value || '').trim();
      if (!name) {
        showToast('Please enter a scan name');
        els.scName?.focus();
        return;
      }
      if (scDraftFields.length === 0) {
        showToast('Add at least one field to your scan');
        return;
      }
      const desc = String(els.scDesc?.value || '').trim();
      const custom = Array.isArray(prefs.customScans) ? [...prefs.customScans] : [];
      const id = scEditId || `custom_${Date.now().toString(36)}`;
      const scanObj = {
        id,
        name,
        description: desc,
        fields: scDraftFields.map(f => ({ ...f }))
      };
      const existIdx = custom.findIndex(s => s.id === id);
      if (existIdx >= 0) custom[existIdx] = scanObj;
      else custom.push(scanObj);

      prefs.customScans = custom;
      prefs.activeScanId = id;
      scanResultSort = { key: null, dir: 'desc' };
      savePrefs();
      persistServerConfig({ customScans: prefs.customScans }, true);

      closeModal(els.modalScanConstructor);
      renderScanSidebar();
      if (!scanUniverseRows.length) loadScannerUniverse(false);
      else runActiveScan();
      showToast(`Saved custom scan "${name}"`);
    });
  }

  // ============================================================================
  // LiveVol-Style Time & Sales Tab (Contract Selector + Intraday Scrubber)
  // ============================================================================
  let tsSymbol = '';
  let tsContract = '';
  let tsDate = '';
  let tsRawRows = [];
  let tsFilteredRows = [];
  let tsSelectedIdx = -1;
  let tsMaxMinutes = null; // null = ALL DAY; otherwise 570..960 ET minutes
  let tsSeq = 0;

  function getTodayEtDateStr() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  }

  function tsParseEtMinutes(timeStr) {
    const m = String(timeStr || '').match(/^(\d{2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function tsFormatMinutesEt(mins) {
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
  }

  function tsColorClass(t) {
    const px = (t.price !== null && t.price !== undefined && Number.isFinite(Number(t.price))) ? Number(t.price) : null;
    const bid = (t.bid !== null && t.bid !== undefined && Number.isFinite(Number(t.bid))) ? Number(t.bid) : null;
    const ask = (t.ask !== null && t.ask !== undefined && Number.isFinite(Number(t.ask))) ? Number(t.ask) : null;
    if (px !== null && bid !== null && ask !== null) {
      const mid = (bid + ask) / 2;
      if (px < mid - 1e-4) return 'side-ask';
      if (px > mid + 1e-4) return 'side-bid';
      return 'side-mid';
    }
    return sideClass(t.side);
  }

  function renderTsHeader() {
    if (!els.tsThead) return;
    const order = (prefs.tsColOrder && prefs.tsColOrder.length > 0) ? prefs.tsColOrder : DEFAULT_TS_COL_KEYS;
    els.tsThead.innerHTML = `<tr>${order.map(k => {
      const col = TS_COL_MAP.get(k);
      if (!col) return '';
      return `<th class="${col.num ? 'num' : ''}" data-drag-col="${escHtml(col.key)}" title="${escHtml(col.label)} (Right-click &amp; drag to move column)">${escHtml(col.label)}</th>`;
    }).join('')}</tr>`;
  }

  function buildTsCell(colKey, t) {
    switch (colKey) {
      case 'time':
        return `<td class="col-side mono">${escHtml(t.timeStr || '—')}</td>`;
      case 'symbol':
        return `<td class="col-side mono" style="font-weight:700;">${escHtml(t.symbol || tsSymbol || '—')}</td>`;
      case 'option': {
        const optTxt = t.contract || t.option || t.optionChain || '—';
        return `<td class="col-side mono">${escHtml(optTxt)}</td>`;
      }
      case 'size':
        return `<td class="num mono">${Number(t.size || 0).toLocaleString()}</td>`;
      case 'price':
        return `<td class="num col-side mono" style="font-weight:700;">${t.price !== null && t.price !== undefined ? Number(t.price).toFixed(2) : '—'}</td>`;
      case 'theo':
        return `<td class="num mono">${t.theo !== null && t.theo !== undefined ? Number(t.theo).toFixed(2) : '—'}</td>`;
      case 'exchange':
        return `<td class="mono">${escHtml(t.exchange || '—')}</td>`;
      case 'condition':
        return `<td class="mono">${escHtml(t.condition || 'Regular')}</td>`;
      case 'spot': {
        const sv = t.spot ?? t.underlying;
        return `<td class="num mono">${sv !== null && sv !== undefined ? Number(sv).toFixed(2) : '—'}</td>`;
      }
      case 'market': {
        const txt = (t.bid !== null && t.bid !== undefined && t.ask !== null && t.ask !== undefined)
          ? `${Number(t.bid).toFixed(2)}×${Number(t.ask).toFixed(2)}`
          : '—';
        return `<td class="mono">${txt}</td>`;
      }
      case 'optSize': {
        const txt = (t.nbboBidSize !== null && t.nbboBidSize !== undefined && t.nbboAskSize !== null && t.nbboAskSize !== undefined)
          ? `${t.nbboBidSize}×${t.nbboAskSize}`
          : '—';
        return `<td class="mono">${txt}</td>`;
      }
      case 'iv': {
        const ivVal = t.iv ?? t.tradeIv;
        return `<td class="num mono">${ivVal !== null && ivVal !== undefined ? `${Number(ivVal).toFixed(1)}%` : '—'}</td>`;
      }
      case 'premium':
        return `<td class="num mono">${t.premium !== null && t.premium !== undefined ? fmtPremium(t.premium) : '—'}</td>`;
      case 'tradeId':
        return `<td class="mono" style="color:var(--text-dim); font-size:11px;">${escHtml(t.id || '—')}</td>`;
      default:
        return '<td></td>';
    }
  }

  let tsCpSymbol = '';
  let tsCpExpiries = [];
  const tsCpChains = new Map();
  let tsCpTypeFilter = '';
  let tsContractLabelStr = '';

  function updateTsContractTriggerLabel() {
    const lbl = tsContract
      ? (tsContractLabelStr || tsContract)
      : 'All Options';
    if (els.tsContractLabel) els.tsContractLabel.textContent = lbl;
    if (els.tsCpSelectedPreview) {
      els.tsCpSelectedPreview.textContent = tsContract
        ? `${tsSymbol} · ${lbl}`
        : `All Options (${tsSymbol || 'Full Tape'})`;
    }
  }

  async function ensureTsPickerExpiries(forceRefresh = false) {
    const sym = sanitizeSymbol(tsSymbol);
    if (!sym) return;
    if (!forceRefresh && tsCpSymbol === sym && tsCpExpiries.length > 0) return;
    if (tsCpSymbol !== sym) {
      tsCpSymbol = sym;
      tsCpExpiries = [];
      tsCpChains.clear();
      if (els.tsCpExpiry) els.tsCpExpiry.innerHTML = '<option value="">All Expirations</option>';
    }
    try {
      const res = await fetch(`/api/options/expiries/${encodeURIComponent(sym)}${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) return;
      const data = await res.json();
      if (tsSymbol !== sym) return;
      tsCpExpiries = Array.isArray(data.expiries) ? data.expiries : [];
      if (els.tsCpExpiry) {
        const prev = els.tsCpExpiry.value || '';
        const opts = tsCpExpiries.map(e => `<option value="${escHtml(e.expiry)}">${escHtml(e.expiry)} (${e.dte}d)</option>`);
        els.tsCpExpiry.innerHTML = `<option value="">All Expirations</option>${opts.join('')}`;
        if (prev && tsCpExpiries.some(e => e.expiry === prev)) {
          els.tsCpExpiry.value = prev;
        }
      }
      // Preload first expiry if user hasn't picked one yet so table has full strikes immediately
      if (tsCpExpiries.length > 0 && !tsCpChains.has(tsCpExpiries[0].expiry)) {
        await loadTsPickerChain(tsCpExpiries[0].expiry, false);
      }
      renderTsPickerTable();
    } catch { /* ignore */ }
  }

  async function loadTsPickerChain(expiry, forceRefresh = false) {
    const sym = sanitizeSymbol(tsSymbol);
    if (!sym || !expiry) return;
    if (!forceRefresh && tsCpChains.has(expiry)) return;
    try {
      const res = await fetch(`/api/options/chain/${encodeURIComponent(sym)}?expiry=${encodeURIComponent(expiry)}${forceRefresh ? '&refresh=1' : ''}`);
      if (!res.ok) return;
      const data = await res.json();
      if (tsSymbol !== sym) return;
      tsCpChains.set(expiry, Array.isArray(data.strikes) ? data.strikes : []);
    } catch { /* ignore */ }
  }

  function getTsPickerRows() {
    const sym = sanitizeSymbol(tsSymbol);
    const expFilter = els.tsCpExpiry?.value || '';
    const strikeQ = String(els.tsCpStrike?.value || '').trim();
    const typeFilter = tsCpTypeFilter || '';

    const byOsi = new Map();
    const addRow = (row) => {
      if (!row || !row.optionChain) return;
      const existing = byOsi.get(row.optionChain);
      if (!existing || ((row.volume || 0) > (existing.volume || 0))) {
        byOsi.set(row.optionChain, row);
      }
    };

    // 1. Add contracts from loaded option chains
    const expiriesToScan = expFilter ? [expFilter] : Array.from(tsCpChains.keys());
    for (const exp of expiriesToScan) {
      const strikes = tsCpChains.get(exp) || [];
      for (const sRow of strikes) {
        const strike = Number(sRow.strike);
        if (!Number.isFinite(strike)) continue;
        if (sRow.call) {
          const osi = sRow.call.optionChain || buildOsiFallback(sym, exp, 'C', strike);
          addRow({
            root: sym,
            expiry: exp,
            strike,
            type: 'C',
            volume: Number(sRow.call.volume || 0),
            optionChain: osi,
            label: `${fmtOptExpLabel(exp, { uppercase: false, alwaysYear: true })} ${strike.toFixed(2)} C`
          });
        }
        if (sRow.put) {
          const osi = sRow.put.optionChain || buildOsiFallback(sym, exp, 'P', strike);
          addRow({
            root: sym,
            expiry: exp,
            strike,
            type: 'P',
            volume: Number(sRow.put.volume || 0),
            optionChain: osi,
            label: `${fmtOptExpLabel(exp, { uppercase: false, alwaysYear: true })} ${strike.toFixed(2)} P`
          });
        }
      }
    }

    // 2. Merge contracts observed in Time & Sales raw prints
    const volCounts = new Map();
    for (const t of tsRawRows) {
      if (!t.optionChain) continue;
      volCounts.set(t.optionChain, (volCounts.get(t.optionChain) || 0) + (Number(t.size) || 0));
    }
    for (const t of tsRawRows) {
      if (!t.optionChain || byOsi.has(t.optionChain)) continue;
      const tType = String(t.type || '').toUpperCase().startsWith('P') ? 'P' : 'C';
      addRow({
        root: t.symbol || sym,
        expiry: t.expiryIso || t.expiry || '',
        strike: Number(t.strike || 0),
        type: tType,
        volume: volCounts.get(t.optionChain) || 0,
        optionChain: t.optionChain,
        label: t.contract || t.optionLabel || t.optionChain
      });
    }

    return Array.from(byOsi.values())
      .filter(r => {
        if (expFilter && r.expiry !== expFilter) return false;
        if (typeFilter && r.type !== typeFilter) return false;
        if (strikeQ) {
          const sStr = Number.isFinite(r.strike) ? r.strike.toFixed(2) : '';
          if (!sStr.includes(strikeQ) && !String(r.strike).includes(strikeQ)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const cmpExp = String(a.expiry).localeCompare(String(b.expiry));
        if (cmpExp !== 0) return cmpExp;
        if (a.strike !== b.strike) return a.strike - b.strike;
        return a.type.localeCompare(b.type);
      });
  }

  function renderTsPickerTable() {
    if (!els.tsCpTbody) return;
    const rows = getTsPickerRows();
    if (rows.length === 0) {
      els.tsCpTbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-dim); padding:14px;">No matching option series</td></tr>';
      return;
    }
    els.tsCpTbody.innerHTML = rows.slice(0, 300).map(r => {
      const selCls = tsContract && tsContract === r.optionChain ? 'selected' : '';
      return `<tr class="${selCls}" data-cp-osi="${escHtml(r.optionChain)}" data-cp-label="${escHtml(r.label)}">
        <td>${escHtml(r.root)}</td>
        <td>${escHtml(r.expiry)}</td>
        <td class="num">${Number(r.strike || 0).toFixed(2)}</td>
        <td style="color:${r.type === 'C' ? 'var(--green-tape)' : 'var(--red-tape)'}; font-weight:700;">${escHtml(r.type)}</td>
        <td class="num">${Number(r.volume || 0).toLocaleString()}</td>
      </tr>`;
    }).join('');
  }

  function populateTsContracts() {
    updateTsContractTriggerLabel();
    if (els.tsContractPopover && !els.tsContractPopover.classList.contains('hidden')) {
      renderTsPickerTable();
    }
  }

  function renderTsTable() {
    if (!els.tsTbody) return;
    const order = (prefs.tsColOrder && prefs.tsColOrder.length > 0) ? prefs.tsColOrder : DEFAULT_TS_COL_KEYS;
    const disp = els.tsDisplaySelect?.value || 'all';
    const minQty = Math.max(0, Number(els.tsMinQty?.value || 0) || 0);

    tsFilteredRows = tsRawRows.filter(t => {
      if (tsContract && t.optionChain !== tsContract) return false;
      if (minQty > 0 && (Number(t.size) || 0) < minQty) return false;
      if (disp === 'sweeps' && !t.hasSweep && !String(t.condition || '').toLowerCase().includes('sweep')) return false;
      if (disp === 'floor' && !t.hasFloor && !String(t.condition || '').toLowerCase().includes('floor')) return false;
      if (disp === 'opening' && !(Number(t.size || 0) > Number(t.oi || Infinity))) return false;
      if (tsMaxMinutes !== null) {
        const mins = tsParseEtMinutes(t.timeStr);
        if (mins !== null && mins > tsMaxMinutes) return false;
      }
      return true;
    });

    if (els.tsCountBadge) {
      els.tsCountBadge.textContent = `${tsFilteredRows.length.toLocaleString()} trade${tsFilteredRows.length === 1 ? '' : 's'}`;
    }
    if (els.tsTimeReadout) {
      els.tsTimeReadout.textContent = tsMaxMinutes === null ? 'ALL DAY' : tsFormatMinutesEt(tsMaxMinutes);
    }

    if (tsFilteredRows.length === 0) {
      els.tsTbody.innerHTML = '';
      if (els.tsEmpty) els.tsEmpty.classList.remove('hidden');
      return;
    }
    if (els.tsEmpty) els.tsEmpty.classList.add('hidden');

    const slice = tsFilteredRows.slice(0, 500);
    els.tsTbody.innerHTML = slice.map((t, idx) => {
      const sCls = tsColorClass(t);
      const focusCls = idx === tsSelectedIdx ? ' ts-row-focus' : '';
      return `<tr class="${sCls}${focusCls}" data-ts-idx="${idx}">${order.map(k => buildTsCell(k, t)).join('')}</tr>`;
    }).join('');
  }

  async function loadTimeAndSales(symbol, { forceRefresh = false } = {}) {
    const cleanSym = sanitizeSymbol(symbol);
    if (!cleanSym) return;
    tsSymbol = cleanSym;
    if (!tsDate) {
      tsDate = getTodayEtDateStr();
      if (els.tsDateInput) els.tsDateInput.value = tsDate;
    }
    if (els.tsSymInput && document.activeElement !== els.tsSymInput) {
      els.tsSymInput.value = cleanSym;
    }

    const seq = ++tsSeq;
    if (els.tsLoadingBadge) els.tsLoadingBadge.classList.remove('hidden');
    if (els.tsEmpty) els.tsEmpty.classList.add('hidden');

    try {
      const params = new URLSearchParams({
        date: tsDate,
        limit: '500'
      });
      if (tsContract) params.set('optionSymbol', tsContract);
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`/api/time-and-sales/${encodeURIComponent(cleanSym)}?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load Time & Sales for ${cleanSym}`);
      }
      const data = await res.json();
      if (seq !== tsSeq) return;
      tsRawRows = Array.isArray(data.trades) ? data.trades : [];
      tsSelectedIdx = -1;
      populateTsContracts();
      renderTsHeader();
      renderTsTable();
    } catch (err) {
      if (seq !== tsSeq) return;
      showToast(err.message || `Failed to load Time & Sales for ${cleanSym}`);
    } finally {
      if (seq === tsSeq && els.tsLoadingBadge) els.tsLoadingBadge.classList.add('hidden');
    }
  }

  function tsStepTrade(delta) {
    if (!tsFilteredRows.length) return;
    const maxIdx = Math.min(tsFilteredRows.length - 1, 499);
    if (tsSelectedIdx < 0) tsSelectedIdx = 0;
    else tsSelectedIdx = Math.max(0, Math.min(maxIdx, tsSelectedIdx + delta));
    const t = tsFilteredRows[tsSelectedIdx];
    const mins = tsParseEtMinutes(t?.timeStr);
    if (mins !== null && els.tsTimeReadout) {
      els.tsTimeReadout.textContent = tsFormatMinutesEt(mins);
      if (els.tsTimeSlider) els.tsTimeSlider.value = String(Math.max(570, Math.min(960, mins)));
    }
    renderTsTable();
    const rowEl = els.tsTbody?.querySelector(`tr[data-ts-idx="${tsSelectedIdx}"]`);
    if (rowEl) rowEl.scrollIntoView({ block: 'nearest' });
  }

  function exportTsCsv() {
    if (!tsFilteredRows.length) {
      showToast('No Time & Sales trades to export');
      return;
    }
    const order = (prefs.tsColOrder && prefs.tsColOrder.length > 0) ? prefs.tsColOrder : DEFAULT_TS_COL_KEYS;
    const header = order.map(k => TS_COL_MAP.get(k)?.label || k);
    const lines = [header.join(',')];
    for (const t of tsFilteredRows) {
      lines.push(order.map(k => {
        switch (k) {
          case 'time': return t.timeStr || '';
          case 'symbol': return t.symbol || tsSymbol;
          case 'option': return `"${String(t.contract || t.option || t.optionChain || '').replace(/"/g, '""')}"`;
          case 'size': return t.size ?? '';
          case 'price': return t.price ?? '';
          case 'theo': return t.theo ?? '';
          case 'exchange': return t.exchange || '';
          case 'condition': return t.condition || '';
          case 'spot': return t.spot ?? t.underlying ?? '';
          case 'market': return (t.bid !== null && t.ask !== null) ? `${t.bid}x${t.ask}` : '';
          case 'optSize': return (t.nbboBidSize !== null && t.nbboAskSize !== null) ? `${t.nbboBidSize}x${t.nbboAskSize}` : '';
          case 'iv': return t.iv ?? '';
          case 'premium': return t.premium ?? '';
          case 'tradeId': return t.id || '';
          default: return '';
        }
      }).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tsSymbol || 'tape'}_time_and_sales_${tsDate || getTodayEtDateStr()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${tsFilteredRows.length} Time & Sales trades`);
  }

  // Time & Sales Event Listeners
  if (els.tsDateInput) {
    tsDate = getTodayEtDateStr();
    els.tsDateInput.value = tsDate;
    els.tsDateInput.addEventListener('change', () => {
      tsDate = els.tsDateInput.value || getTodayEtDateStr();
      if (tsSymbol) loadTimeAndSales(tsSymbol, { forceRefresh: true });
    });
  }
  if (els.btnTsToday) {
    els.btnTsToday.addEventListener('click', () => {
      tsDate = getTodayEtDateStr();
      if (els.tsDateInput) els.tsDateInput.value = tsDate;
      if (tsSymbol) loadTimeAndSales(tsSymbol, { forceRefresh: true });
    });
  }
  if (els.tsSymForm) {
    els.tsSymForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.tsSymInput?.value || '');
      if (!sym) return;
      tsContract = '';
      tsContractLabelStr = '';
      updateTsContractTriggerLabel();
      loadTimeAndSales(sym);
      loadQuoteBox(sym, { silent: true });
      els.tsSymInput?.blur();
    });
  }
  if (els.btnTsContractTrigger) {
    els.btnTsContractTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!els.tsContractPopover) return;
      const willOpen = els.tsContractPopover.classList.contains('hidden');
      els.tsContractPopover.classList.toggle('hidden', !willOpen);
      if (willOpen) {
        updateTsContractTriggerLabel();
        renderTsPickerTable();
        ensureTsPickerExpiries(false);
      }
    });
  }
  if (els.tsCpExpiry) {
    els.tsCpExpiry.addEventListener('change', async () => {
      const exp = els.tsCpExpiry.value || '';
      if (exp) await loadTsPickerChain(exp, false);
      renderTsPickerTable();
    });
  }
  if (els.tsCpStrike) {
    els.tsCpStrike.addEventListener('input', renderTsPickerTable);
  }
  document.querySelectorAll('[data-ts-cp-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      tsCpTypeFilter = btn.dataset.tsCpType || '';
      document.querySelectorAll('[data-ts-cp-type]').forEach(b => b.classList.toggle('active', b === btn));
      renderTsPickerTable();
    });
  });
  if (els.btnTsCpRefresh) {
    els.btnTsCpRefresh.addEventListener('click', async () => {
      const exp = els.tsCpExpiry?.value || '';
      await ensureTsPickerExpiries(true);
      if (exp) await loadTsPickerChain(exp, true);
      renderTsPickerTable();
    });
  }
  if (els.btnTsCpAll) {
    els.btnTsCpAll.addEventListener('click', () => {
      tsContract = '';
      tsContractLabelStr = '';
      updateTsContractTriggerLabel();
      els.tsContractPopover?.classList.add('hidden');
      if (tsSymbol) loadTimeAndSales(tsSymbol);
    });
  }
  if (els.tsCpTbody) {
    els.tsCpTbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-cp-osi]');
      if (!tr) return;
      tsContract = tr.dataset.cpOsi || '';
      tsContractLabelStr = tr.dataset.cpLabel || tsContract;
      updateTsContractTriggerLabel();
      els.tsContractPopover?.classList.add('hidden');
      if (tsSymbol) loadTimeAndSales(tsSymbol);
    });
  }
  if (els.tsDisplaySelect) els.tsDisplaySelect.addEventListener('change', renderTsTable);
  if (els.tsMinQty) els.tsMinQty.addEventListener('input', renderTsTable);
  if (els.btnTsRefresh) {
    els.btnTsRefresh.addEventListener('click', () => {
      if (tsSymbol) loadTimeAndSales(tsSymbol, { forceRefresh: true });
    });
  }
  if (els.btnTsExport) els.btnTsExport.addEventListener('click', exportTsCsv);
  if (els.tsTimeSlider) {
    els.tsTimeSlider.addEventListener('input', () => {
      const val = Number(els.tsTimeSlider.value);
      tsMaxMinutes = val >= 960 ? null : val;
      tsSelectedIdx = -1;
      renderTsTable();
    });
  }
  if (els.btnTsAllDay) {
    els.btnTsAllDay.addEventListener('click', () => {
      tsMaxMinutes = null;
      tsSelectedIdx = -1;
      if (els.tsTimeSlider) els.tsTimeSlider.value = '960';
      renderTsTable();
    });
  }
  if (els.btnTsPrev) els.btnTsPrev.addEventListener('click', () => tsStepTrade(1));
  if (els.btnTsNext) els.btnTsNext.addEventListener('click', () => tsStepTrade(-1));
  if (els.tsTbody) {
    els.tsTbody.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-ts-idx]');
      if (!tr) return;
      const idx = Number(tr.dataset.tsIdx);
      tsSelectedIdx = idx;
      const trade = tsFilteredRows[idx];
      if (trade) openDetailModal(trade);
    });
  }

  // Right-click & drag column reordering on Time & Sales
  if (els.tsThead) {
    attachRightClickColumnDrag(els.tsThead, (srcKey, targetKey, pos) => {
      const cur = (prefs.tsColOrder && prefs.tsColOrder.length > 0) ? prefs.tsColOrder : DEFAULT_TS_COL_KEYS;
      prefs.tsColOrder = reorderArrayItem(cur, srcKey, targetKey, pos);
      savePrefs();
      renderTsHeader();
      renderTsTable();
    });
  }

  // --- News Tab (WebSocket + REST) ---
  let newsScope = 'portfolio'; // 'portfolio' | 'symbol' | 'all'
  let newsSymbol = '';
  let newsItems = [];
  const seenNewsClientIds = new Set();
  let newsUnreadCount = 0;
  let newsHasLoadedOnce = false;
  let newsReqSeq = 0;

  function updateNewsTabCount() {
    if (!els.tabNewsCount) return;
    if (activeView === 'news') {
      els.tabNewsCount.textContent = String(getFilteredNewsItems().length);
    } else if (newsUnreadCount > 0) {
      els.tabNewsCount.textContent = `+${newsUnreadCount}`;
    } else {
      els.tabNewsCount.textContent = String(newsItems.length);
    }
  }

  function updateNewsLivePill() {
    if (!els.newsLivePill) return;
    const isLive = !serverConfig.feedPaused && uwStatus?.mode === 'ws' && uwStatus?.status === 'connected';
    const isSim = !serverConfig.feedPaused && uwStatus?.mode === 'sim';
    if (isLive) {
      els.newsLivePill.textContent = '● LIVE WS';
      els.newsLivePill.classList.remove('offline');
    } else if (isSim) {
      els.newsLivePill.textContent = '● SIM';
      els.newsLivePill.classList.remove('offline');
    } else {
      els.newsLivePill.textContent = serverConfig.feedPaused ? '● PAUSED' : '● REST';
      els.newsLivePill.classList.add('offline');
    }
  }

  function updateNewsScopeButtons() {
    if (els.btnNewsScopePortfolio) els.btnNewsScopePortfolio.classList.toggle('active', newsScope === 'portfolio');
    if (els.btnNewsScopeSymbol) els.btnNewsScopeSymbol.classList.toggle('active', newsScope === 'symbol');
    if (els.btnNewsScopeAll) els.btnNewsScopeAll.classList.toggle('active', newsScope === 'all');
  }

  function getPortfolioTickerSet() {
    const list = (serverConfig.portfolio || [])
      .filter(p => p.enabled !== false)
      .map(p => sanitizeSymbol(p.symbol))
      .filter(Boolean);
    return new Set(list);
  }

  function matchesActiveNewsFilter(item) {
    if (!item || !item.headline) return false;
    const majorOnly = Boolean(els.newsMajorOnly?.checked);
    if (majorOnly && !item.isMajor) return false;

    if (newsScope === 'symbol') {
      const target = sanitizeSymbol(newsSymbol);
      if (!target || !Array.isArray(item.tickers) || !item.tickers.includes(target)) return false;
    } else if (newsScope === 'portfolio') {
      const portSet = getPortfolioTickerSet();
      if (!Array.isArray(item.tickers) || !item.tickers.some(t => portSet.has(t))) return false;
    }

    const q = String(els.newsSearchInput?.value || '').trim().toLowerCase();
    if (q) {
      const inHeadline = item.headline.toLowerCase().includes(q);
      const inSource = String(item.source || '').toLowerCase().includes(q);
      const inTickers = Array.isArray(item.tickers) && item.tickers.some(t => t.toLowerCase().includes(q));
      const inTags = Array.isArray(item.tags) && item.tags.some(t => String(t).toLowerCase().includes(q));
      if (!inHeadline && !inSource && !inTickers && !inTags) return false;
    }
    return true;
  }

  function getFilteredNewsItems() {
    return newsItems.filter(matchesActiveNewsFilter);
  }

  function buildNewsRowHtml(item, flash = false) {
    const tickersHtml = (item.tickers && item.tickers.length > 0)
      ? item.tickers.map(t => `<span class="news-ticker-pill" data-news-ticker="${escHtml(t)}" title="Filter News &amp; Quote Box to ${escHtml(t)}">${escHtml(t)}</span>`).join('')
      : '<span style="color:var(--text-dim);">—</span>';

    const sent = item.sentiment || 'neutral';
    const sentLabel = sent === 'positive' ? 'BULLISH' : (sent === 'negative' ? 'BEARISH' : 'NEUTRAL');

    const badges = [];
    if (item.isMajor) badges.push('<span class="news-badge major">MAJOR</span>');
    if (item.isTrumpTs) badges.push('<span class="news-badge trump">TRUMP</span>');
    else if (item.source === 'social-media') badges.push('<span class="news-badge social">SOCIAL</span>');

    const tagsHtml = (item.tags && item.tags.length > 0)
      ? item.tags.slice(0, 4).map(tag => `<span class="news-tag">${escHtml(tag)}</span>`).join('')
      : '';

    return `<tr class="${flash ? 'news-row-flash' : ''}" data-news-id="${escHtml(item.id)}">
      <td class="news-col-time mono">${escHtml(item.timeStr || '—')}</td>
      <td class="news-col-tickers">${tickersHtml}</td>
      <td class="news-col-sent"><span class="news-sent-badge ${escHtml(sent)}">${sentLabel}</span></td>
      <td class="news-col-headline">${badges.join('')}${escHtml(item.headline)}${tagsHtml}</td>
      <td class="news-col-source">${escHtml(item.source || '—')}</td>
    </tr>`;
  }

  function renderNewsTable() {
    if (!els.newsTbody) return;
    const rows = getFilteredNewsItems();
    if (els.newsCount) {
      els.newsCount.textContent = `${rows.length} headline${rows.length === 1 ? '' : 's'}`;
    }
    updateNewsTabCount();

    if (rows.length === 0) {
      els.newsTbody.innerHTML = '';
      if (els.newsEmpty) {
        els.newsEmpty.classList.remove('hidden');
        if (els.newsEmptyTitle) {
          els.newsEmptyTitle.textContent = newsScope === 'symbol' && newsSymbol
            ? `No headlines for ${newsSymbol}`
            : (newsScope === 'portfolio' ? 'No portfolio headlines yet' : 'No headlines found');
        }
      }
      return;
    }

    if (els.newsEmpty) els.newsEmpty.classList.add('hidden');
    els.newsTbody.innerHTML = rows.map(r => buildNewsRowHtml(r, false)).join('');
  }

  function seedLiveNews(items) {
    if (!Array.isArray(items)) return;
    let added = false;
    for (const item of items) {
      if (!item || !item.id || seenNewsClientIds.has(item.id)) continue;
      seenNewsClientIds.add(item.id);
      newsItems.push(item);
      added = true;
    }
    if (added) {
      newsItems.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      if (newsItems.length > 300) newsItems.length = 300;
      if (activeView === 'news') renderNewsTable();
      else updateNewsTabCount();
    }
  }

  function ingestNewsItem(item) {
    if (!item || !item.id || seenNewsClientIds.has(item.id)) return;
    seenNewsClientIds.add(item.id);
    if (seenNewsClientIds.size > 1500) {
      const firstKey = seenNewsClientIds.values().next().value;
      seenNewsClientIds.delete(firstKey);
    }

    newsItems.unshift(item);
    newsItems.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (newsItems.length > 300) newsItems.pop();

    const matches = matchesActiveNewsFilter(item);
    if (activeView === 'news') {
      if (matches && els.newsTbody) {
        if (els.newsEmpty) els.newsEmpty.classList.add('hidden');
        els.newsTbody.insertAdjacentHTML('afterbegin', buildNewsRowHtml(item, true));
        while (els.newsTbody.rows.length > 200) {
          els.newsTbody.deleteRow(els.newsTbody.rows.length - 1);
        }
        const cnt = getFilteredNewsItems().length;
        if (els.newsCount) els.newsCount.textContent = `${cnt} headline${cnt === 1 ? '' : 's'}`;
        updateNewsTabCount();
      }
    } else if (matches) {
      newsUnreadCount++;
      updateNewsTabCount();
    }
  }

  async function loadNewsFeed(forceRefresh = false) {
    newsHasLoadedOnce = true;
    const seq = ++newsReqSeq;
    updateNewsScopeButtons();

    if (newsScope === 'symbol' && !sanitizeSymbol(newsSymbol)) {
      newsSymbol = sanitizeSymbol(els.newsSymbolInput?.value || '')
        || quoteBoxSymbol
        || sanitizeSymbol(serverConfig.focusedSymbol)
        || serverConfig.portfolio?.[0]?.symbol
        || 'NVDA';
      if (els.newsSymbolInput) els.newsSymbolInput.value = newsSymbol;
    }

    if (els.btnNewsRefresh) {
      els.btnNewsRefresh.disabled = true;
      els.btnNewsRefresh.textContent = 'Loading...';
    }

    try {
      const params = new URLSearchParams();
      params.set('scope', newsScope);
      if (newsScope === 'symbol' && newsSymbol) params.set('symbol', newsSymbol);
      const q = String(els.newsSearchInput?.value || '').trim();
      if (q) params.set('search_term', q);
      if (els.newsMajorOnly?.checked) params.set('major_only', 'true');
      params.set('limit', '100');
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`/api/news?${params.toString()}`);
      const data = await res.json();
      if (seq !== newsReqSeq) return;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      for (const item of (data.items || [])) {
        if (!item || !item.id) continue;
        if (!seenNewsClientIds.has(item.id)) {
          seenNewsClientIds.add(item.id);
          newsItems.push(item);
        }
      }
      newsItems.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      if (newsItems.length > 300) newsItems.length = 300;
      renderNewsTable();
    } catch (err) {
      if (seq === newsReqSeq) {
        showToast(`News error: ${err.message}`);
        renderNewsTable();
      }
    } finally {
      if (els.btnNewsRefresh) {
        els.btnNewsRefresh.disabled = false;
        els.btnNewsRefresh.textContent = '↻ REFRESH';
      }
    }
  }

  function openNewsForSymbol(sym) {
    const clean = sanitizeSymbol(sym);
    if (!clean) return;
    newsScope = 'symbol';
    newsSymbol = clean;
    if (els.newsSymbolInput) els.newsSymbolInput.value = clean;
    updateNewsScopeButtons();
    loadNewsFeed(false);
  }

  [
    { btn: els.btnNewsScopePortfolio, scope: 'portfolio' },
    { btn: els.btnNewsScopeSymbol, scope: 'symbol' },
    { btn: els.btnNewsScopeAll, scope: 'all' }
  ].forEach(({ btn, scope }) => {
    if (!btn) return;
    btn.addEventListener('click', () => {
      newsScope = scope;
      updateNewsScopeButtons();
      loadNewsFeed(false);
    });
  });

  if (els.btnNewsGo) {
    els.btnNewsGo.addEventListener('click', () => {
      const sym = sanitizeSymbol(els.newsSymbolInput?.value || '');
      if (sym) openNewsForSymbol(sym);
    });
  }
  if (els.newsSymbolInput) {
    els.newsSymbolInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const sym = sanitizeSymbol(els.newsSymbolInput.value);
        if (sym) {
          openNewsForSymbol(sym);
          loadQuoteBox(sym, { silent: true });
        }
      }
    });
  }

  let newsSearchTimer = null;
  if (els.newsSearchInput) {
    els.newsSearchInput.addEventListener('input', () => {
      renderNewsTable();
      clearTimeout(newsSearchTimer);
      newsSearchTimer = setTimeout(() => {
        if (activeView === 'news') loadNewsFeed(false);
      }, 450);
    });
  }
  if (els.newsMajorOnly) {
    els.newsMajorOnly.addEventListener('change', () => {
      renderNewsTable();
      loadNewsFeed(false);
    });
  }
  if (els.btnNewsRefresh) {
    els.btnNewsRefresh.addEventListener('click', () => loadNewsFeed(true));
  }
  if (els.newsTbody) {
    els.newsTbody.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-news-ticker]');
      if (!pill) return;
      const sym = sanitizeSymbol(pill.dataset.newsTicker);
      if (!sym) return;
      openNewsForSymbol(sym);
      loadQuoteBox(sym, { silent: true });
    });
  }

  // --- Fundamentals Tab ---
  let fundSymbol = '';
  let fundData = null;
  let fundFinTab = 'income'; // 'income' | 'balance' | 'cashFlow'
  let fundReqSeq = 0;

  function fmtFundMoney(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    const n = Number(val);
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(2)}`;
  }

  function fmtFundShares(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    const n = Number(val);
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
    return n.toLocaleString();
  }

  function renderFundFinancials() {
    if (!els.fundFinThead || !els.fundFinTbody || !fundData?.financials) return;
    const fin = fundData.financials;
    if (fundFinTab === 'income') {
      els.fundFinThead.innerHTML = '<tr><th>PERIOD END</th><th>TYPE</th><th class="num">REVENUE</th><th class="num">GROSS PROFIT</th><th class="num">OP INCOME</th><th class="num">NET INCOME</th><th class="num">EPS</th></tr>';
      const rows = fin.income || [];
      els.fundFinTbody.innerHTML = rows.length
        ? rows.map(r => `<tr>
            <td class="mono">${escHtml(r.periodEnd || '—')}</td>
            <td class="mono">${escHtml(r.periodType || '—')}</td>
            <td class="num num-font">${fmtFundMoney(r.revenue)}</td>
            <td class="num num-font">${fmtFundMoney(r.grossProfit)}</td>
            <td class="num num-font">${fmtFundMoney(r.operatingIncome)}</td>
            <td class="num num-font" style="color:${(r.netIncome ?? 0) >= 0 ? 'var(--green-tape)' : 'var(--red-tape)'};">${fmtFundMoney(r.netIncome)}</td>
            <td class="num num-font">${r.eps !== null && r.eps !== undefined ? Number(r.eps).toFixed(2) : '—'}</td>
          </tr>`).join('')
        : '<tr><td colspan="7" style="text-align:center; color:var(--text-dim); padding:12px;">No income statement data</td></tr>';
    } else if (fundFinTab === 'balance') {
      els.fundFinThead.innerHTML = '<tr><th>PERIOD END</th><th>TYPE</th><th class="num">CASH</th><th class="num">TOTAL ASSETS</th><th class="num">TOTAL DEBT</th><th class="num">LIABILITIES</th><th class="num">EQUITY</th></tr>';
      const rows = fin.balance || [];
      els.fundFinTbody.innerHTML = rows.length
        ? rows.map(r => `<tr>
            <td class="mono">${escHtml(r.periodEnd || '—')}</td>
            <td class="mono">${escHtml(r.periodType || '—')}</td>
            <td class="num num-font">${fmtFundMoney(r.cash)}</td>
            <td class="num num-font">${fmtFundMoney(r.totalAssets)}</td>
            <td class="num num-font">${fmtFundMoney(r.totalDebt)}</td>
            <td class="num num-font">${fmtFundMoney(r.totalLiabilities)}</td>
            <td class="num num-font">${fmtFundMoney(r.equity)}</td>
          </tr>`).join('')
        : '<tr><td colspan="7" style="text-align:center; color:var(--text-dim); padding:12px;">No balance sheet data</td></tr>';
    } else {
      els.fundFinThead.innerHTML = '<tr><th>PERIOD END</th><th>TYPE</th><th class="num">OPERATING CF</th><th class="num">CAPEX</th><th class="num">FREE CASH FLOW</th></tr>';
      const rows = fin.cashFlow || [];
      els.fundFinTbody.innerHTML = rows.length
        ? rows.map(r => `<tr>
            <td class="mono">${escHtml(r.periodEnd || '—')}</td>
            <td class="mono">${escHtml(r.periodType || '—')}</td>
            <td class="num num-font">${fmtFundMoney(r.operatingCf)}</td>
            <td class="num num-font">${fmtFundMoney(r.capex)}</td>
            <td class="num num-font" style="color:${(r.freeCashFlow ?? 0) >= 0 ? 'var(--green-tape)' : 'var(--red-tape)'};">${fmtFundMoney(r.freeCashFlow)}</td>
          </tr>`).join('')
        : '<tr><td colspan="5" style="text-align:center; color:var(--text-dim); padding:12px;">No cash flow data</td></tr>';
    }
  }

  function renderFundamentals() {
    if (!fundData) return;
    const p = fundData.profile || {};
    const q = fundData.snapshot || {};
    const divs = fundData.dividends || {};
    const earn = fundData.earnings || {};
    const si = fundData.shortInterest || null;

    if (els.fundEmpty) els.fundEmpty.classList.add('hidden');
    if (els.fundContent) els.fundContent.classList.remove('hidden');

    if (els.fundCompanyName) {
      els.fundCompanyName.textContent = `${fundData.symbol} · ${p.fullName || fundData.symbol}`;
    }
    if (els.fundSectorBadge) {
      const sec = [p.sector, p.industry].filter(Boolean).join(' / ');
      els.fundSectorBadge.textContent = sec;
      els.fundSectorBadge.classList.toggle('hidden', !sec);
    }

    if (els.fundMetricsGrid) {
      const chgCls = (q.change ?? 0) > 0 ? 'pos' : ((q.change ?? 0) < 0 ? 'neg' : '');
      const chgStr = q.change !== null && q.change !== undefined
        ? `${q.change > 0 ? '+' : ''}${Number(q.change).toFixed(2)} (${q.changePct > 0 ? '+' : ''}${Number(q.changePct || 0).toFixed(2)}%)`
        : '—';
      const metrics = [
        { lbl: 'Last Price', val: q.last !== null && q.last !== undefined ? `$${Number(q.last).toFixed(2)}` : '—' },
        { lbl: 'Day Change', val: chgStr, cls: chgCls },
        { lbl: 'Market Cap', val: fmtFundMoney(p.marketcap) },
        { lbl: 'Beta', val: p.beta !== null && p.beta !== undefined ? Number(p.beta).toFixed(2) : '—' },
        { lbl: 'IV30 / IV Rank', val: `${q.iv30 !== null && q.iv30 !== undefined ? `${q.iv30}%` : '—'} / ${q.ivRank !== null && q.ivRank !== undefined ? `${q.ivRank}%` : '—'}` },
        { lbl: 'HV30 / HV60', val: `${q.hv30 !== null && q.hv30 !== undefined ? `${q.hv30}%` : '—'} / ${q.hv60 !== null && q.hv60 !== undefined ? `${q.hv60}%` : '—'}` },
        { lbl: 'Next Earnings', val: earn.nextDate ? `${earn.nextDate}${earn.nextTime ? ` (${earn.nextTime})` : ''}` : '—' },
        { lbl: 'Annual Dividend', val: divs.annualRate !== null && divs.annualRate !== undefined ? `$${Number(divs.annualRate).toFixed(2)}${divs.annualYieldPct ? ` (${divs.annualYieldPct}%)` : ''}` : 'None' },
        { lbl: 'Next / Last Ex-Div', val: divs.nextExDate ? `${divs.nextExDate}${divs.nextAmount ? ` ($${Number(divs.nextAmount).toFixed(2)})` : ''}` : '—' },
        { lbl: 'Short Interest', val: si && si.shortPct !== null ? `${Number(si.shortPct).toFixed(2)}%${si.daysToCover ? ` (${Number(si.daysToCover).toFixed(1)}d)` : ''}` : '—' }
      ];
      els.fundMetricsGrid.innerHTML = metrics.map(m => `
        <div class="fund-metric">
          <span class="fund-metric-lbl">${escHtml(m.lbl)}</span>
          <span class="fund-metric-val ${m.cls || ''}">${escHtml(m.val)}</span>
        </div>
      `).join('');
    }

    if (els.fundLinks) {
      const symEnc = encodeURIComponent(fundData.symbol || '');
      const links = [];
      if (p.website) {
        const href = /^https?:\/\//i.test(p.website) ? p.website : `https://${p.website}`;
        let host = href.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        links.push(`<a class="fund-link" href="${escHtml(href)}" target="_blank" rel="noopener noreferrer">${escHtml(host)} ↗</a>`);
      }
      links.push(`<a class="fund-link" href="https://unusualwhales.com/stock/${symEnc}/overview" target="_blank" rel="noopener noreferrer">Unusual Whales ↗</a>`);
      links.push(`<a class="fund-link" href="https://www.sec.gov/edgar/browse/?CIK=${symEnc}" target="_blank" rel="noopener noreferrer">SEC EDGAR ↗</a>`);
      links.push(`<a class="fund-link" href="https://finance.yahoo.com/quote/${symEnc}" target="_blank" rel="noopener noreferrer">Yahoo Finance ↗</a>`);
      els.fundLinks.innerHTML = links.join('');
    }

    if (els.fundDescription) {
      els.fundDescription.textContent = p.description || '';
      els.fundDescription.classList.toggle('hidden', !p.description);
    }

    if (els.fundRatiosGrid) {
      const r = fundData.ratios || {};
      const fmtRatio = (v, suffix = 'x') => (v !== null && v !== undefined && Number.isFinite(Number(v))) ? `${Number(v).toFixed(2)}${suffix}` : '—';
      const ratioItems = [
        { lbl: 'Market Cap', val: fmtFundMoney(r.marketCap ?? p.marketcap) },
        { lbl: 'Enterprise Value', val: fmtFundMoney(r.enterpriseValue) },
        { lbl: 'Total Debt', val: fmtFundMoney(r.totalDebt) },
        { lbl: 'Cash & ST Inv', val: fmtFundMoney(r.cash) },
        { lbl: 'P/E (TTM)', val: fmtRatio(r.peRatio) },
        { lbl: 'P/S (Price/Sales)', val: fmtRatio(r.psRatio) },
        { lbl: 'P/B (Price/Book)', val: fmtRatio(r.pbRatio) },
        { lbl: 'EV / Sales', val: fmtRatio(r.evToSales) },
        { lbl: 'EV / EBITDA', val: fmtRatio(r.evToEbitda) },
        { lbl: 'Debt / Equity', val: fmtRatio(r.debtToEquity) },
        { lbl: 'TTM Revenue', val: fmtFundMoney(r.ttmRevenue) },
        { lbl: 'TTM Net Income', val: fmtFundMoney(r.ttmNetIncome), cls: (r.ttmNetIncome ?? 0) > 0 ? 'pos' : ((r.ttmNetIncome ?? 0) < 0 ? 'neg' : '') },
        { lbl: 'Gross Margin', val: fmtRatio(r.grossMarginPct, '%') },
        { lbl: 'Net Margin', val: fmtRatio(r.netMarginPct, '%'), cls: (r.netMarginPct ?? 0) > 0 ? 'pos' : ((r.netMarginPct ?? 0) < 0 ? 'neg' : '') },
        { lbl: 'Shares Out', val: fmtFundShares(r.sharesOutstanding ?? p.outstanding) },
        { lbl: '30D Avg Vol', val: fmtFundShares(p.avg30Volume) }
      ];
      els.fundRatiosGrid.innerHTML = ratioItems.map(m => `
        <div class="fund-metric">
          <span class="fund-metric-lbl">${escHtml(m.lbl)}</span>
          <span class="fund-metric-val ${m.cls || ''}">${escHtml(m.val)}</span>
        </div>
      `).join('');
    }

    // Earnings
    if (els.fundEarnNext) {
      els.fundEarnNext.textContent = earn.nextDate
        ? `Next: ${earn.nextDate}${earn.nextTime ? ` (${earn.nextTime})` : ''}`
        : `${(earn.history || []).length} quarters`;
    }
    if (els.fundEarnTbody) {
      const eRows = earn.history || [];
      els.fundEarnTbody.innerHTML = eRows.length
        ? eRows.slice(0, 40).map(e => {
            const surp = e.surprise;
            const sCls = surp === null || surp === undefined ? '' : (surp > 0 ? 'color:var(--green-tape);' : (surp < 0 ? 'color:var(--red-tape);' : ''));
            return `<tr>
              <td class="mono">${escHtml(e.reportDate || '—')}</td>
              <td class="mono">${escHtml(e.fiscalEnding || '—')}</td>
              <td class="mono">${escHtml(e.reportTime || '—')}</td>
              <td class="num num-font">${e.estEps !== null && e.estEps !== undefined ? Number(e.estEps).toFixed(2) : '—'}</td>
              <td class="num num-font">${e.repEps !== null && e.repEps !== undefined ? Number(e.repEps).toFixed(2) : '—'}</td>
              <td class="num num-font" style="${sCls}">${surp !== null && surp !== undefined ? `${surp > 0 ? '+' : ''}${Number(surp).toFixed(2)}` : '—'}</td>
              <td class="num num-font" style="${sCls}">${e.surprisePct !== null && e.surprisePct !== undefined ? `${e.surprisePct > 0 ? '+' : ''}${Number(e.surprisePct).toFixed(2)}%` : '—'}</td>
            </tr>`;
          }).join('')
        : '<tr><td colspan="7" style="text-align:center; color:var(--text-dim); padding:12px;">No earnings history</td></tr>';
    }

    // Dividends
    if (els.fundDivSummary) {
      const dHist = divs.history || [];
      els.fundDivSummary.textContent = divs.annualRate
        ? `$${Number(divs.annualRate).toFixed(2)}/yr (${divs.annualYieldPct ?? '—'}%) · ${dHist.length} payouts`
        : `${dHist.length} payouts`;
    }
    if (els.fundDivTbody) {
      const dRows = divs.history || [];
      els.fundDivTbody.innerHTML = dRows.length
        ? dRows.slice(0, 50).map(d => `<tr>
            <td class="mono">${escHtml(d.exDate || '—')}</td>
            <td class="mono">${escHtml(d.declarationDate || '—')}</td>
            <td class="mono">${escHtml(d.recordDate || '—')}</td>
            <td class="mono">${escHtml(d.paymentDate || '—')}</td>
            <td class="num num-font" style="color:var(--green-tape); font-weight:700;">${d.amount !== null && d.amount !== undefined ? `$${Number(d.amount).toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}` : '—'}</td>
          </tr>`).join('')
        : '<tr><td colspan="5" style="text-align:center; color:var(--text-dim); padding:12px;">No dividend history for this ticker</td></tr>';
    }

    renderFundFinancials();

    // Analysts
    const aRows = fundData.analysts || [];
    if (els.fundAnalystCount) els.fundAnalystCount.textContent = `${aRows.length} recent`;
    if (els.fundAnalystTbody) {
      els.fundAnalystTbody.innerHTML = aRows.length
        ? aRows.map(a => {
            const rec = String(a.recommendation || '').toLowerCase();
            const rCol = rec.includes('buy') || rec.includes('outperform') || rec.includes('overweight')
              ? 'color:var(--green-tape);'
              : (rec.includes('sell') || rec.includes('underperform') || rec.includes('underweight') ? 'color:var(--red-tape);' : '');
            return `<tr>
              <td class="mono">${escHtml(a.date || '—')}</td>
              <td>${escHtml(a.firm || '—')}</td>
              <td class="mono">${escHtml(a.action || '—')}</td>
              <td style="${rCol} font-weight:700;">${escHtml(String(a.recommendation || '—').toUpperCase())}</td>
              <td class="num num-font">${a.target !== null && a.target !== undefined ? `$${Number(a.target).toFixed(2)}` : '—'}</td>
              <td>${escHtml(a.analyst || '—')}</td>
            </tr>`;
          }).join('')
        : '<tr><td colspan="6" style="text-align:center; color:var(--text-dim); padding:12px;">No recent analyst ratings</td></tr>';
    }

    // Institutions
    const iRows = fundData.institutions || [];
    if (els.fundInstCount) els.fundInstCount.textContent = `Top ${iRows.length}`;
    if (els.fundInstTbody) {
      els.fundInstTbody.innerHTML = iRows.length
        ? iRows.map(inst => `<tr>
            <td>${escHtml(inst.name || '—')}</td>
            <td class="num num-font">${fmtFundShares(inst.shares)}</td>
            <td class="num num-font">${fmtFundMoney(inst.value)}</td>
            <td class="num num-font">${inst.pctOut !== null && inst.pctOut !== undefined ? `${Number(inst.pctOut).toFixed(2)}%` : '—'}</td>
            <td class="num num-font">${inst.avgPrice !== null && inst.avgPrice !== undefined ? `$${Number(inst.avgPrice).toFixed(2)}` : '—'}</td>
            <td class="mono">${escHtml(inst.reportDate || inst.filingDate || '—')}</td>
          </tr>`).join('')
        : '<tr><td colspan="6" style="text-align:center; color:var(--text-dim); padding:12px;">No institutional ownership data</td></tr>';
    }
  }

  async function loadFundamentals(symbol, { forceRefresh = false } = {}) {
    const cleanSym = sanitizeSymbol(symbol);
    if (!cleanSym) return;
    fundSymbol = cleanSym;
    if (els.fundSymInput && document.activeElement !== els.fundSymInput) {
      els.fundSymInput.value = cleanSym;
    }

    const seq = ++fundReqSeq;
    if (els.fundLoadingBadge) els.fundLoadingBadge.classList.remove('hidden');

    try {
      const res = await fetch(`/api/fundamentals/${encodeURIComponent(cleanSym)}${forceRefresh ? '?refresh=1' : ''}`);
      const data = await res.json();
      if (seq !== fundReqSeq) return;
      if (!res.ok || !data.ok) throw new Error(data.error || `Failed to load fundamentals for ${cleanSym}`);
      fundData = data;
      renderFundamentals();
    } catch (err) {
      if (seq === fundReqSeq) {
        showToast(err.message || `Failed to load fundamentals for ${cleanSym}`);
      }
    } finally {
      if (seq === fundReqSeq && els.fundLoadingBadge) els.fundLoadingBadge.classList.add('hidden');
    }
  }

  if (els.fundSymForm) {
    els.fundSymForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.fundSymInput?.value || '');
      if (!sym) return;
      loadFundamentals(sym);
      loadQuoteBox(sym, { silent: true });
      els.fundSymInput?.blur();
    });
  }
  if (els.btnFundRefresh) {
    els.btnFundRefresh.addEventListener('click', () => {
      if (fundSymbol) loadFundamentals(fundSymbol, { forceRefresh: true });
    });
  }
  document.querySelectorAll('[data-fund-fin]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      fundFinTab = btn.dataset.fundFin || 'income';
      document.querySelectorAll('[data-fund-fin]').forEach(b => b.classList.toggle('active', b === btn));
      renderFundFinancials();
    });
  });
  if (els.fundContent) {
    els.fundContent.addEventListener('click', (e) => {
      if (e.target.closest('a, .segmented')) return;
      const head = e.target.closest('.fund-card-head');
      if (!head) return;
      const card = head.closest('.fund-card');
      if (!card) return;
      const collapsed = card.classList.toggle('collapsed');
      const toggleBtn = head.querySelector('.fund-card-toggle');
      if (toggleBtn) {
        toggleBtn.textContent = collapsed ? '▸' : '▾';
        toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      }
    });
  }

  // Global Dismiss & Keyboard Shortcuts
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal($(btn.dataset.close)));
  });
  [els.modalUw, els.modalBulk, els.modalTest, els.modalDetail, els.modalWatchlist, els.modalScanConstructor].filter(Boolean).forEach(m => {
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); });
  });
  document.addEventListener('click', (e) => {
    if (!els.popColumns.contains(e.target) && e.target !== els.btnColumns) els.popColumns.classList.add('hidden');
    if (els.popRhColumns && !els.popRhColumns.contains(e.target) && e.target !== els.btnRhColumns) els.popRhColumns.classList.add('hidden');
    if (els.popOptColumns && !els.popOptColumns.contains(e.target) && e.target !== els.btnOptColumns) els.popOptColumns.classList.add('hidden');
    if (els.vcStudiesModal && !els.vcStudiesModal.contains(e.target) && !els.vcLegend?.contains(e.target) && e.target !== els.btnVcStudies) {
      els.vcStudiesModal.classList.add('hidden');
    }
    if (!els.popQty.contains(e.target) && !els.chipQty.contains(e.target)) els.popQty.classList.add('hidden');
    if (els.tsContractPopover && !els.tsContractPicker?.contains(e.target)) els.tsContractPopover.classList.add('hidden');
  });
  els.toastUndo.addEventListener('click', handleUndo);
  els.toastClose.addEventListener('click', () => els.toast.classList.add('hidden'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePopovers();
      if (els.tsContractPopover) els.tsContractPopover.classList.add('hidden');
      [els.modalUw, els.modalBulk, els.modalTest, els.modalDetail, els.modalWatchlist, els.modalScanConstructor].filter(Boolean).forEach(closeModal);
      return;
    }
    const tag = e.target?.tagName || '';
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) {
      e.preventDefault();
      toggleAutoScroll();
    }
  });

  // Auth status, Account modal, Change Password & Sign Out
  const modalAccount = $('modal-account');
  const accUsername = $('acc-username');
  const accEmail = $('acc-email');
  const formUpdateEmail = $('form-update-email');
  const accEmailInput = $('acc-email-input');
  const accEmailMsg = $('acc-email-msg');
  const formChangePass = $('form-change-password');
  const accCurPass = $('acc-cur-pass');
  const accNewPass = $('acc-new-pass');
  const accConfirmPass = $('acc-confirm-pass');
  const accPassMsg = $('acc-pass-msg');
  const btnAccSignout = $('btn-acc-signout');

  if (els.btnLogout) {
    els.btnLogout.addEventListener('click', () => {
      if (modalAccount) {
        if (accPassMsg) accPassMsg.textContent = '';
        if (accEmailMsg) accEmailMsg.textContent = '';
        if (formChangePass) formChangePass.reset();
        openModal(modalAccount);
      }
    });
  }
  if (formUpdateEmail) {
    formUpdateEmail.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (accEmailMsg) { accEmailMsg.textContent = ''; accEmailMsg.style.color = 'var(--red-tape)'; }
      try {
        const res = await fetch('/api/auth/update-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: accEmailInput.value.trim() })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update email');
        if (accEmail) accEmail.textContent = data.email;
        if (accEmailMsg) { accEmailMsg.style.color = 'var(--green-tape)'; accEmailMsg.textContent = 'Email saved!'; }
      } catch (err) {
        if (accEmailMsg) accEmailMsg.textContent = err.message || 'Failed to update email';
      }
    });
  }
  if (btnAccSignout) {
    btnAccSignout.addEventListener('click', async () => {
      try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
      window.location.replace('/login.html');
    });
  }
  if (formChangePass) {
    formChangePass.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (accPassMsg) { accPassMsg.textContent = ''; accPassMsg.style.color = 'var(--red-tape)'; }
      if (accNewPass.value !== accConfirmPass.value) {
        if (accPassMsg) accPassMsg.textContent = 'New passwords do not match.';
        return;
      }
      try {
        const res = await fetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: accCurPass.value, newPassword: accNewPass.value })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update password');
        if (accPassMsg) { accPassMsg.style.color = 'var(--green-tape)'; accPassMsg.textContent = 'Password updated!'; }
        formChangePass.reset();
        setTimeout(() => closeModal(modalAccount), 900);
      } catch (err) {
        if (accPassMsg) accPassMsg.textContent = err.message || 'Failed to update password';
      }
    });
  }
  fetch('/api/auth/me', { cache: 'no-store' })
    .then(r => r.json())
    .then(data => {
      if (!data.authenticated) {
        window.location.replace('/login.html');
        return;
      }
      if (els.btnLogout && data.user?.username) {
        els.btnLogout.textContent = `👤 ${data.user.displayName || data.user.username}`;
      }
      if (accUsername) accUsername.textContent = data.user?.displayName || data.user?.username || '—';
      if (accEmail) accEmail.textContent = data.user?.email || 'Not set';
      if (accEmailInput && data.user?.email) accEmailInput.value = data.user.email;
    })
    .catch(() => {});

  // Register PWA Service Worker for standalone home-screen app support & Web Push
  let swRegPromise = null;
  if ('serviceWorker' in navigator) {
    swRegPromise = navigator.serviceWorker.register('/sw.js').catch(() => null);
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  async function getActivePushSubscription() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
    try {
      const reg = (await swRegPromise) || (await navigator.serviceWorker.ready);
      if (!reg || !reg.pushManager) return null;
      return await reg.pushManager.getSubscription();
    } catch {
      return null;
    }
  }

  async function refreshPushUiStatus() {
    const maStatus = $('ma-push-status');
    const maBtn = $('btn-ma-push-toggle');
    const accStatus = $('acc-push-status');
    const accBtn = $('btn-acc-push-toggle');
    const supported = ('Notification' in window) && ('serviceWorker' in navigator) && ('PushManager' in window);
    if (!supported) {
      const msg = 'Not supported (on iPhone, install to Home Screen first)';
      if (maStatus) maStatus.textContent = msg;
      if (accStatus) accStatus.textContent = 'Unavailable';
      if (maBtn) maBtn.disabled = true;
      if (accBtn) accBtn.disabled = true;
      return;
    }
    if (Notification.permission === 'denied') {
      if (maStatus) maStatus.textContent = 'Blocked in browser/OS notification settings';
      if (accStatus) accStatus.textContent = 'Blocked';
      if (maBtn) { maBtn.textContent = 'Blocked'; maBtn.disabled = true; }
      if (accBtn) { accBtn.textContent = 'Blocked'; accBtn.disabled = true; }
      return;
    }
    const sub = await getActivePushSubscription();
    const isEnabled = Boolean(sub);
    if (maBtn) {
      maBtn.disabled = false;
      maBtn.textContent = isEnabled ? 'Disable Push' : 'Enable Push';
      maBtn.classList.toggle('btn-xs-blue', !isEnabled);
    }
    if (accBtn) {
      accBtn.disabled = false;
      accBtn.textContent = isEnabled ? 'Disable' : 'Enable Push';
      accBtn.classList.toggle('btn-xs-blue', !isEnabled);
    }
    if (maStatus) {
      maStatus.textContent = isEnabled
        ? 'Enabled on this device'
        : 'Not enabled on this device';
    }
    if (accStatus) {
      accStatus.textContent = isEnabled ? 'Enabled' : 'Off';
      accStatus.style.color = isEnabled ? '#4ade80' : 'var(--text-muted)';
    }
  }

  async function toggleDevicePush() {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast('Push notifications require an installed PWA on iOS or a supported browser');
      return;
    }
    const existing = await getActivePushSubscription();
    if (existing) {
      try {
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: existing.endpoint })
        });
        await existing.unsubscribe();
        showToast('Device push notifications disabled');
      } catch {
        showToast('Failed to disable push notifications');
      }
      await refreshPushUiStatus();
      return;
    }

    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Notification permission denied');
        await refreshPushUiStatus();
        return;
      }
      const keyRes = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
      const keyData = await keyRes.json();
      if (!keyRes.ok || !keyData.publicKey) {
        throw new Error('Missing VAPID public key');
      }
      const reg = (await swRegPromise) || (await navigator.serviceWorker.ready);
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
      });
      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() })
      });
      if (!subRes.ok) throw new Error('Failed to save push subscription');
      showToast('Push notifications enabled on this device');
    } catch (err) {
      showToast(err.message || 'Failed to enable push notifications');
    }
    await refreshPushUiStatus();
  }

  // ─── Watchlist Move Alerts (Alert 1: 10m Fast Mover) ────────────────────────
  function getMoveAlertsConfig() {
    const raw = serverConfig?.moveAlerts;
    if (raw && typeof raw === 'object' && Array.isArray(raw.items) && raw.items.length > 0) {
      return raw;
    }
    return {
      enabled: false,
      pushSchedule: 'extended',
      items: [{
        id: 'fast-mover-10m',
        name: '10m Fast Mover',
        enabled: true,
        pctThreshold: 3,
        dollarThreshold: 0.5,
        minVolume: 5000,
        windowMinutes: 10
      }],
      overrides: {}
    };
  }

  function updateDockBellState() {
    const btn = $('btn-dock-alerts');
    if (!btn) return;
    const cfg = getMoveAlertsConfig();
    const anySymOn = Object.values(cfg.overrides || {}).some(o => o && o.enabled === true);
    const anyOn = (cfg.enabled === true && (cfg.items || []).some(i => i.enabled !== false)) || anySymOn;
    const hasAlert = Object.keys(activeMoveAlerts).length > 0;
    btn.classList.toggle('active', anyOn);
    btn.classList.toggle('alerting', hasAlert);
  }

  function syncActiveMoveAlerts(list) {
    activeMoveAlerts = {};
    for (const a of list || []) {
      if (a && a.symbol) activeMoveAlerts[a.symbol] = a;
    }
    updateDockBellState();
    if (Object.keys(activeMoveAlerts).length > 0) {
      renderMoveAlertPopup();
    }
  }

  function renderMoveAlertsModal() {
    const cfg = getMoveAlertsConfig();
    const masterChk = $('ma-master-toggle');
    const masterLbl = $('ma-master-label');
    const listEl = $('ma-rules-list');
    const testSymEl = $('ma-test-symbol');
    if (!masterChk || !listEl) return;

    masterChk.checked = cfg.enabled === true;
    if (masterLbl) masterLbl.textContent = masterChk.checked ? 'All On' : 'All Off';
    const pushSchedEl = $('ma-push-schedule');
    if (pushSchedEl) pushSchedEl.value = cfg.pushSchedule || 'extended';
    refreshPushUiStatus();

    listEl.innerHTML = `
      <div class="ma-rules-header">
        <span>On</span>
        <span>Alert Name</span>
        <span style="text-align:right;">±%</span>
        <span style="text-align:right;">±$</span>
        <span style="text-align:right;">Min Vol</span>
        <span style="text-align:right;">Win (m)</span>
      </div>
      ${(cfg.items || []).map((item, idx) => `
        <div class="ma-rule-card" data-ma-idx="${idx}" data-ma-id="${escHtml(item.id)}">
          <input type="checkbox" class="ma-rule-enabled" ${item.enabled !== false ? 'checked' : ''} title="Enable or disable this alert" />
          <input type="text" class="ma-rule-name-input" value="${escHtml(item.name || '10m Fast Mover')}" maxlength="60" placeholder="Alert name" title="Edit alert name" />
          <input type="number" class="ma-rule-num ma-rule-pct" min="0.1" max="100" step="0.1" value="${Number(item.pctThreshold ?? 3)}" title="Min ±% move (abs)" />
          <input type="number" class="ma-rule-num ma-rule-dollar" min="0" max="1000" step="0.05" value="${Number(item.dollarThreshold ?? 0.5)}" title="Min ±$ move (abs)" />
          <input type="number" class="ma-rule-num ma-rule-vol" min="0" max="100000000" step="500" value="${Number(item.minVolume ?? 5000)}" title="Min share volume in window" />
          <input type="number" class="ma-rule-num ma-rule-window" min="1" max="60" step="1" value="${Number(item.windowMinutes ?? 10)}" title="Rolling window in minutes" />
        </div>
      `).join('')}
    `;

    if (testSymEl) {
      const syms = (serverConfig.portfolio || []).filter(p => p.enabled !== false).map(p => p.symbol);
      const opts = syms.length > 0 ? syms : ['SPY'];
      testSymEl.innerHTML = opts.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    }
  }

  function renderMoveAlertPopup() {
    const modal = $('modal-move-alert-popup');
    const listEl = $('ma-popup-list');
    if (!modal || !listEl) return;
    const alerts = Object.values(activeMoveAlerts).sort((a, b) => (b.triggeredAt || 0) - (a.triggeredAt || 0));
    if (alerts.length === 0) {
      modal.classList.add('hidden');
      return;
    }
    listEl.innerHTML = alerts.map(a => {
      const isUp = a.direction !== 'down';
      const sign = isUp ? '+' : '-';
      const dirLabel = isUp ? 'UP' : 'DOWN';
      const dirColor = isUp ? '#4ade80' : '#f87171';
      return `
        <div class="ma-popup-row ${isUp ? 'up' : 'down'}">
          <div>
            <div style="display:flex; align-items:center; gap:6px;">
              <strong class="mono" style="font-size:14px; color:var(--text-bright);">${escHtml(a.symbol)}</strong>
              <span style="font-size:11px; font-weight:700; color:${dirColor};">${dirLabel} ${sign}${Number(a.pctMove).toFixed(2)}% (${sign}$${Number(a.dollarMove).toFixed(2)})</span>
              ${a.isTest ? '<span class="btn-xs" style="padding:1px 5px; font-size:10px; color:var(--amber);">TEST</span>' : ''}
            </div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
              ${escHtml(a.alertName || '10m Fast Mover')} • $${Number(a.basePrice).toFixed(2)} → $${Number(a.price).toFixed(2)} (${Number(a.windowMinutes || 10)}m)
            </div>
          </div>
        </div>
      `;
    }).join('');
    modal.classList.remove('hidden');
  }

  async function ackAllMoveAlerts() {
    const modal = $('modal-move-alert-popup');
    if (modal) modal.classList.add('hidden');
    activeMoveAlerts = {};
    renderDock();
    updateDockBellState();
    try {
      await fetch('/api/move-alerts/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true })
      });
    } catch {}
  }

  let maMasterChanged = false;

  $('btn-dock-alerts')?.addEventListener('click', () => {
    maMasterChanged = false;
    renderMoveAlertsModal();
    $('modal-move-alerts')?.classList.remove('hidden');
  });

  $('ma-master-toggle')?.addEventListener('change', (e) => {
    maMasterChanged = true;
    const isOn = e.target.checked === true;
    const lbl = $('ma-master-label');
    if (lbl) lbl.textContent = isOn ? 'All On' : 'All Off';
    if (isOn) {
      document.querySelectorAll('#ma-rules-list .ma-rule-enabled').forEach((chk) => {
        chk.checked = true;
      });
    }
  });

  $('btn-ma-save')?.addEventListener('click', async () => {
    const masterEnabled = $('ma-master-toggle')?.checked === true;
    const cards = Array.from(document.querySelectorAll('#ma-rules-list .ma-rule-card'));
    const items = cards.map(card => ({
      id: card.dataset.maId || 'fast-mover-10m',
      name: card.querySelector('.ma-rule-name-input')?.value.trim() || '10m Fast Mover',
      enabled: card.querySelector('.ma-rule-enabled')?.checked !== false,
      pctThreshold: Math.max(0.1, Number(card.querySelector('.ma-rule-pct')?.value) || 3),
      dollarThreshold: Math.max(0, Number(card.querySelector('.ma-rule-dollar')?.value) || 0.5),
      minVolume: Math.max(0, Math.round(Number(card.querySelector('.ma-rule-vol')?.value ?? 5000) || 0)),
      windowMinutes: Math.max(1, Math.round(Number(card.querySelector('.ma-rule-window')?.value) || 10))
    }));
    const existingCfg = getMoveAlertsConfig();
    const prevMaster = existingCfg.enabled === true;
    const nextOverrides = { ...(existingCfg.overrides || {}) };
    if (maMasterChanged || masterEnabled !== prevMaster) {
      for (const [sym, ovr] of Object.entries(nextOverrides)) {
        if (!ovr) continue;
        const cleaned = { ...ovr, enabled: null };
        if (cleaned.pctThreshold !== null || cleaned.dollarThreshold !== null || cleaned.minVolume !== null) {
          nextOverrides[sym] = cleaned;
        } else {
          delete nextOverrides[sym];
        }
      }
    }
    const pushSchedule = $('ma-push-schedule')?.value || 'extended';
    const moveAlerts = { enabled: masterEnabled, pushSchedule, items, overrides: nextOverrides };
    serverConfig.moveAlerts = moveAlerts;
    maMasterChanged = false;
    updateDockBellState();
    $('modal-move-alerts')?.classList.add('hidden');
    await persistServerConfig({ moveAlerts }, true);
    renderDock();
    showToast('Alert settings saved');
  });

  $('btn-ma-push-toggle')?.addEventListener('click', toggleDevicePush);
  $('btn-acc-push-toggle')?.addEventListener('click', toggleDevicePush);
  els.btnLogout?.addEventListener('click', () => { refreshPushUiStatus(); });

  $('btn-ma-test-push')?.addEventListener('click', async () => {
    const symbol = $('ma-test-symbol')?.value || '';
    try {
      const sub = await getActivePushSubscription();
      if (!sub) {
        showToast('Click "Enable Push" first to subscribe this device');
        return;
      }
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol })
      });
      const data = await res.json();
      if (res.ok && data.sent > 0) {
        showToast(`Test push sent to ${data.sent} device${data.sent === 1 ? '' : 's'}`);
      } else {
        showToast(data?.error || 'No active push subscription delivered — try re-enabling Push');
      }
    } catch {
      showToast('Failed to send test push');
    }
  });

  function updateSymbolMoveAlertOverride(sym, patch) {
    const cfg = getMoveAlertsConfig();
    const cur = cfg.overrides?.[sym] || { enabled: null, pctThreshold: null, dollarThreshold: null, minVolume: null };
    const nextOvr = { ...cur, ...patch };
    const nextOverrides = { ...(cfg.overrides || {}) };
    if (typeof nextOvr.enabled === 'boolean' || nextOvr.pctThreshold !== null || nextOvr.dollarThreshold !== null || nextOvr.minVolume !== null) {
      nextOverrides[sym] = nextOvr;
    } else {
      delete nextOverrides[sym];
    }
    const nextMa = { ...cfg, overrides: nextOverrides };
    serverConfig.moveAlerts = nextMa;
    updateDockBellState();
    persistServerConfig({ moveAlerts: nextMa }, false);
  }

  els.dockList.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-sym-alert-enabled]');
    if (chk) {
      const sym = chk.dataset.symAlertEnabled;
      updateSymbolMoveAlertOverride(sym, { enabled: chk.checked });
      renderDock();
    }
  });

  els.dockList.addEventListener('input', (e) => {
    const pctInp = e.target.closest('[data-sym-alert-pct]');
    if (pctInp) {
      const sym = pctInp.dataset.symAlertPct;
      const raw = pctInp.value.trim();
      const val = raw === '' ? null : Math.max(0.1, Number(raw) || 0.1);
      updateSymbolMoveAlertOverride(sym, { pctThreshold: val });
      return;
    }
    const dolInp = e.target.closest('[data-sym-alert-dollar]');
    if (dolInp) {
      const sym = dolInp.dataset.symAlertDollar;
      const raw = dolInp.value.trim();
      const val = raw === '' ? null : Math.max(0, Number(raw) || 0);
      updateSymbolMoveAlertOverride(sym, { dollarThreshold: val });
      return;
    }
    const volInp = e.target.closest('[data-sym-alert-vol]');
    if (volInp) {
      const sym = volInp.dataset.symAlertVol;
      const raw = volInp.value.trim();
      const val = raw === '' ? null : Math.max(0, Math.round(Number(raw) || 0));
      updateSymbolMoveAlertOverride(sym, { minVolume: val });
    }
  });

  let moveAlertAudioCtx = null;
  function playOldPhoneRing() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!moveAlertAudioCtx) moveAlertAudioCtx = new AudioCtx();
      if (moveAlertAudioCtx.state === 'suspended') {
        moveAlertAudioCtx.resume().catch(() => {});
      }
      const ctx = moveAlertAudioCtx;
      const now = ctx.currentTime;

      // Two short mechanical bell bursts (~1.25s total)
      const bursts = [
        { start: 0.0, dur: 0.52 },
        { start: 0.68, dur: 0.52 }
      ];
      for (const b of bursts) {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const master = ctx.createGain();

        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(1180, now + b.start);
        osc2.frequency.setValueAtTime(1560, now + b.start);

        // ~22 Hz clapper trill
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(22, now + b.start);
        lfoGain.gain.setValueAtTime(0.09, now + b.start);

        master.gain.setValueAtTime(0.001, now + b.start);
        master.gain.linearRampToValueAtTime(0.14, now + b.start + 0.02);
        master.gain.setValueAtTime(0.14, now + b.start + b.dur - 0.04);
        master.gain.exponentialRampToValueAtTime(0.001, now + b.start + b.dur);

        lfo.connect(lfoGain);
        lfoGain.connect(master.gain);
        osc1.connect(master);
        osc2.connect(master);
        master.connect(ctx.destination);

        osc1.start(now + b.start);
        osc2.start(now + b.start);
        lfo.start(now + b.start);
        osc1.stop(now + b.start + b.dur + 0.02);
        osc2.stop(now + b.start + b.dur + 0.02);
        lfo.stop(now + b.start + b.dur + 0.02);
      }
    } catch {}
  }

  $('btn-ma-test')?.addEventListener('click', async () => {
    const symbol = $('ma-test-symbol')?.value || '';
    const direction = $('ma-test-dir')?.value || 'up';
    try {
      const res = await fetch('/api/move-alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, direction })
      });
      const data = await res.json();
      if (res.ok && data.alert) {
        $('modal-move-alerts')?.classList.add('hidden');
        const isNew = !activeMoveAlerts[data.alert.symbol] || activeMoveAlerts[data.alert.symbol].id !== data.alert.id;
        activeMoveAlerts[data.alert.symbol] = data.alert;
        renderDock();
        updateDockBellState();
        renderMoveAlertPopup();
        if (isNew) playOldPhoneRing();
      } else {
        showToast(data?.error || `Test alert failed (HTTP ${res.status})`);
      }
    } catch {
      showToast('Failed to trigger test alert');
    }
  });

  $('btn-ma-popup-ack')?.addEventListener('click', ackAllMoveAlerts);
  $('btn-ma-popup-x')?.addEventListener('click', ackAllMoveAlerts);

  // =========================================================================
  // Actant-Style Real-Time Options PRICER Tab
  // =========================================================================
  const PR_LEANS_STORAGE_KEY = 'ot_pricer_leans_v1';
  const PR_POS_STORAGE_KEY = 'ot_pricer_positions_v1';

  let prSymbol = '';
  let prQuote = null;
  let prExpiries = [];
  let prChains = new Map();     // expiry -> chain JSON { strikes, ... }
  let prSurfaces = new Map();   // expiry -> theoSurface payload
  let prLoadingExps = new Set();
  let prActiveExp = 'ALL';      // 'ALL' or YYYY-MM-DD (highlighted jump target)
  let prValPriceOverride = null;
  let prRiskCollapsed = false;
  let prExpCollapsed = true;
  let prSkewOpen = false;
  let prSkewExp = '';
  let prReqSeq = 0;
  let prRepriceTimer = null;

  function loadJsonStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJsonStore(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  let prLeansStore = loadJsonStore(PR_LEANS_STORAGE_KEY, {});
  let prPosStore = loadJsonStore(PR_POS_STORAGE_KEY, {});

  function prLeanKey(sym, exp, side, strike) {
    return `${sym}:${exp}:${side}:${Number(strike).toFixed(2)}`;
  }
  function getPrLean(sym, exp, side, strike) {
    const v = Number(prLeansStore[prLeanKey(sym, exp, side, strike)]);
    return Number.isFinite(v) ? v : 0;
  }
  function buildServerLeansForSymbol(targetSym) {
    const sym = sanitizeSymbol(targetSym);
    const out = {};
    if (!sym) return out;
    const pfx = `${sym}:`;
    for (const [k, rawVal] of Object.entries(prLeansStore || {})) {
      if (!k.startsWith(pfx)) continue;
      const parts = k.split(':');
      if (parts.length < 4) continue;
      const exp = parts[1];
      const side = String(parts[2] || '').toUpperCase().startsWith('C') ? 'C' : 'P';
      const strikeNum = Number(parts[3]);
      const val = Number(rawVal);
      if (!exp || !Number.isFinite(strikeNum) || !Number.isFinite(val) || Math.abs(val) < 1e-6) continue;
      out[`${exp}:${strikeNum}:${side}`] = val;
    }
    return out;
  }

  function buildAllServerLeansBySymbol() {
    const map = {};
    for (const [k, rawVal] of Object.entries(prLeansStore || {})) {
      const parts = k.split(':');
      if (parts.length < 4) continue;
      const sym = sanitizeSymbol(parts[0]);
      const exp = parts[1];
      const side = String(parts[2] || '').toUpperCase().startsWith('C') ? 'C' : 'P';
      const strikeNum = Number(parts[3]);
      const val = Number(rawVal);
      if (!sym || !exp || !Number.isFinite(strikeNum) || !Number.isFinite(val) || Math.abs(val) < 1e-6) continue;
      if (!map[sym]) map[sym] = {};
      map[sym][`${exp}:${strikeNum}:${side}`] = val;
    }
    return map;
  }

  async function syncPrLeansToServer(sym = null) {
    try {
      const payload = sym
        ? { symbol: sanitizeSymbol(sym), leans: buildServerLeansForSymbol(sym) }
        : { leansBySymbol: buildAllServerLeansBySymbol() };
      const data = await fetchJsonSafe('/api/opportunities/leans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (typeof applyOpportunitiesPayload === 'function') {
        applyOpportunitiesPayload(data);
      }
    } catch { /* silent */ }
  }

  function setPrLean(sym, exp, side, strike, val) {
    const k = prLeanKey(sym, exp, side, strike);
    const num = Number(val);
    if (!Number.isFinite(num) || Math.abs(num) < 1e-6) {
      delete prLeansStore[k];
    } else {
      prLeansStore[k] = Number(num.toFixed(4));
    }
    saveJsonStore(PR_LEANS_STORAGE_KEY, prLeansStore);
    void syncPrLeansToServer(sym);
  }

  function ensureSymPosObj(sym) {
    if (!prPosStore[sym] || typeof prPosStore[sym] !== 'object') {
      prPosStore[sym] = { ul: 0, ulCost: 0, legs: {} };
    }
    if (!prPosStore[sym].legs || typeof prPosStore[sym].legs !== 'object') {
      prPosStore[sym].legs = {};
    }
    return prPosStore[sym];
  }
  function prLegKey(exp, side, strike) {
    return `${exp}:${side}:${Number(strike).toFixed(2)}`;
  }
  function getPrLegPos(sym, exp, side, strike) {
    const obj = prPosStore[sym]?.legs?.[prLegKey(exp, side, strike)];
    return obj && Number.isFinite(Number(obj.qty)) ? Number(obj.qty) : 0;
  }
  function getPrLegCost(sym, exp, side, strike) {
    const obj = prPosStore[sym]?.legs?.[prLegKey(exp, side, strike)];
    return obj && Number.isFinite(Number(obj.cost)) ? Number(obj.cost) : null;
  }
  function setPrLegPos(sym, exp, side, strike, qty, refPrice = 0) {
    const bag = ensureSymPosObj(sym);
    const k = prLegKey(exp, side, strike);
    const n = Math.round(Number(qty) || 0);
    if (n === 0) {
      delete bag.legs[k];
    } else {
      const existing = bag.legs[k];
      bag.legs[k] = {
        qty: n,
        cost: existing && Number.isFinite(Number(existing.cost)) ? Number(existing.cost) : Number(refPrice || 0)
      };
    }
    saveJsonStore(PR_POS_STORAGE_KEY, prPosStore);
  }
  function getPrUlPos(sym) {
    return Number(prPosStore[sym]?.ul || 0);
  }
  function setPrUlPos(sym, qty, refPrice = 0) {
    const bag = ensureSymPosObj(sym);
    const n = Math.round(Number(qty) || 0);
    bag.ul = n;
    if (n !== 0 && (!bag.ulCost || !Number.isFinite(bag.ulCost))) {
      bag.ulCost = Number(refPrice || 0);
    } else if (n === 0) {
      bag.ulCost = 0;
    }
    saveJsonStore(PR_POS_STORAGE_KEY, prPosStore);
  }

  function computePrValPriceInfo() {
    if (Number.isFinite(prValPriceOverride) && prValPriceOverride > 0) {
      return { price: prValPriceOverride, mode: 'override', note: `Manual override: ${prValPriceOverride.toFixed(3)}` };
    }
    const q = (prQuote && prQuote.symbol === prSymbol) ? prQuote : ((quoteBoxData && quoteBoxData.symbol === prSymbol) ? quoteBoxData : null);
    const liveLast = (prSymbol && Number.isFinite(Number(livePrices[prSymbol])) && Number(livePrices[prSymbol]) > 0)
      ? Number(livePrices[prSymbol])
      : (Number.isFinite(Number(q?.last)) && Number(q.last) > 0 ? Number(q.last) : null);

    const b = Number(q?.bid);
    const a = Number(q?.ask);
    const qB = Number(q?.bidSize);
    const qA = Number(q?.askSize);
    const hasBbo = Number.isFinite(b) && Number.isFinite(a) && b > 0 && a > b;

    if (hasBbo) {
      // If live WS last has moved > 1% outside stale REST NBBO, use liveLast
      if (liveLast !== null && (liveLast > a * 1.01 || liveLast < b * 0.99)) {
        return { price: liveLast, mode: 'last', note: `Live Last (${liveLast.toFixed(3)}) — NBBO stale` };
      }
      const mid = 0.5 * (b + a);
      if (Number.isFinite(qB) && Number.isFinite(qA) && qB > 0 && qA > 0) {
        const micro = (b * qA + a * qB) / (qB + qA);
        const val = 0.5 * mid + 0.5 * micro;
        return {
          price: val,
          mode: 'blend50',
          mid,
          micro,
          note: `50% NBBO Mid (${mid.toFixed(3)}) + 50% Size-Weighted Micro (${micro.toFixed(3)}) = ${val.toFixed(3)}`
        };
      }
      return { price: mid, mode: 'mid', mid, note: `NBBO Mid (${mid.toFixed(3)}) — sizes unavailable` };
    }

    if (liveLast !== null) {
      return { price: liveLast, mode: 'last', note: `Last (${liveLast.toFixed(3)})` };
    }
    for (const s of prSurfaces.values()) {
      if (Number.isFinite(Number(s?.spot)) && Number(s.spot) > 0) {
        return { price: Number(s.spot), mode: 'surface', note: `Surface spot (${Number(s.spot).toFixed(3)})` };
      }
    }
    return { price: null, mode: 'none', note: '' };
  }

  function getPrValPrice() {
    return computePrValPriceInfo().price;
  }

  function fmtActantExpCode(iso, allExps = prExpiries) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
    const [y, m, d] = iso.split('-');
    const mon = (OPT_MONTHS[Number(m) - 1] || m).toUpperCase();
    const ymPrefix = `${y}-${m}-`;
    const sameMonthCnt = allExps.filter(e => String(e.expiry || '').startsWith(ymPrefix)).length;
    if (sameMonthCnt > 1) {
      return `${mon}${Number(d)}`;
    }
    return `${mon}${y.slice(2)}`;
  }

  function fmtPrNum(v, dec = 2, blankIfZero = false) {
    if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return '';
    const n = Number(v);
    if (blankIfZero && Math.abs(n) < 1e-9) return '';
    return n.toFixed(dec);
  }

  function fmtPrInt(v, blankIfZero = true) {
    if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return '';
    const n = Math.round(Number(v));
    if (blankIfZero && n === 0) return '';
    return n.toLocaleString();
  }

  function fmtPrSize(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) <= 0) return '—';
    return Math.round(Number(v)).toLocaleString();
  }

  function renderPricerUnderlyingBar() {
    if (!els.prUlSym) return;
    if (!prSymbol) {
      els.prUlSym.textContent = '—';
      els.prUlChg.textContent = '—';
      els.prUlQfb.textContent = '—';
      els.prUlFbid.textContent = '—';
      els.prUlFask.textContent = '—';
      els.prUlQfa.textContent = '—';
      if (els.prUlFwd) els.prUlFwd.textContent = '—';
      if (els.prUlFwdDiff) {
        els.prUlFwdDiff.textContent = '—';
        els.prUlFwdDiff.className = 'pr-ul-val num-font';
      }
      els.prUlLast.textContent = '—';
      els.prUlHigh.textContent = '—';
      els.prUlLow.textContent = '—';
      els.prUlVol.textContent = '—';
      if (els.prUlValpr && document.activeElement !== els.prUlValpr) els.prUlValpr.value = '';
      if (els.prUlPos && document.activeElement !== els.prUlPos) els.prUlPos.value = '0';
      return;
    }

    els.prUlSym.textContent = prSymbol;
    const q = (prQuote && prQuote.symbol === prSymbol) ? prQuote : ((quoteBoxData && quoteBoxData.symbol === prSymbol) ? quoteBoxData : null);
    const liveSpot = Number.isFinite(Number(livePrices[prSymbol])) ? Number(livePrices[prSymbol]) : (Number.isFinite(Number(q?.last)) ? Number(q.last) : null);
    const valInfo = computePrValPriceInfo();
    const valPr = valInfo.price;

    let chg = null;
    if (liveSpot !== null && Number.isFinite(Number(q?.prevClose)) && Number(q.prevClose) > 0) {
      chg = liveSpot - Number(q.prevClose);
    } else if (liveSpot !== null && Number.isFinite(Number(prevCloses[prSymbol])) && Number(prevCloses[prSymbol]) > 0) {
      chg = liveSpot - Number(prevCloses[prSymbol]);
    } else if (Number.isFinite(Number(q?.change))) {
      chg = Number(q.change);
    }
    if (chg !== null) {
      els.prUlChg.textContent = `${chg > 0 ? '+' : ''}${chg.toFixed(2)}`;
      els.prUlChg.className = `pr-ul-val num-font ${chg > 0 ? 'pos' : chg < 0 ? 'neg' : ''}`;
    } else {
      els.prUlChg.textContent = '—';
      els.prUlChg.className = 'pr-ul-val num-font';
    }

    const bid = Number.isFinite(Number(q?.bid)) && Number(q.bid) > 0 ? Number(q.bid) : (liveSpot ? liveSpot - 0.01 : null);
    const ask = Number.isFinite(Number(q?.ask)) && Number(q.ask) > 0 ? Number(q.ask) : (liveSpot ? liveSpot + 0.01 : null);
    els.prUlQfb.textContent = fmtPrSize(q?.bidSize);
    els.prUlFbid.textContent = bid !== null ? bid.toFixed(2) : '—';
    els.prUlFask.textContent = ask !== null ? ask.toFixed(2) : '—';
    els.prUlQfa.textContent = fmtPrSize(q?.askSize);
    els.prUlLast.textContent = liveSpot !== null ? liveSpot.toFixed(2) : '—';
    els.prUlHigh.textContent = Number.isFinite(Number(q?.high)) && Number(q.high) > 0 ? Number(q.high).toFixed(2) : '—';
    els.prUlLow.textContent = Number.isFinite(Number(q?.low)) && Number(q.low) > 0 ? Number(q.low).toFixed(2) : '—';
    const dayVolVal = Number(q?.dayVol ?? q?.volume);
    els.prUlVol.textContent = Number.isFinite(dayVolVal) && dayVolVal > 0 ? dayVolVal.toLocaleString() : '—';

    if (els.prUlValpr && document.activeElement !== els.prUlValpr) {
      els.prUlValpr.value = valPr !== null ? valPr.toFixed(3) : '';
      els.prUlValpr.classList.toggle('is-overridden', Number.isFinite(prValPriceOverride) && prValPriceOverride > 0);
      if (valInfo.note) {
        els.prUlValpr.title = `${valInfo.note}\nClick to override; clear & Enter to resume live.`;
      }
    }
    if (els.prUlPos && document.activeElement !== els.prUlPos) {
      els.prUlPos.value = String(getPrUlPos(prSymbol));
    }

    // Live Confidence, Forward Basis & HTB badges from primary active expiry surface
    const primarySurf = (prActiveExp !== 'ALL' && prSurfaces.get(prActiveExp))
      || prSurfaces.values().next().value
      || null;
    if (els.prUlFwd && els.prUlFwdDiff) {
      const fwdVal = Number(primarySurf?.effectiveForward);
      const refSpot = valPr ?? liveSpot ?? (Number.isFinite(Number(primarySurf?.spot)) ? Number(primarySurf.spot) : null);
      if (Number.isFinite(fwdVal) && fwdVal > 0) {
        els.prUlFwd.textContent = fwdVal.toFixed(2);
        const basis = (refSpot !== null && Number.isFinite(refSpot) && refSpot > 0) ? (fwdVal - refSpot) : null;
        const basisPct = (basis !== null && refSpot > 0) ? ((basis / refSpot) * 100) : null;
        if (basis !== null) {
          const sign = basis > 0.004 ? '+' : '';
          els.prUlFwdDiff.textContent = `${sign}${basis.toFixed(2)}`;
          els.prUlFwdDiff.className = `pr-ul-val num-font ${basis > 0.004 ? 'pos' : basis < -0.004 ? 'neg' : ''}`;
        } else {
          els.prUlFwdDiff.textContent = '—';
          els.prUlFwdDiff.className = 'pr-ul-val num-font';
        }
        const tipLines = [
          `Active Expiry: ${primarySurf.expiry || '—'}`,
          `Effective Fwd: ${fwdVal.toFixed(2)}${basis !== null ? ` (${basis >= 0 ? '+' : ''}${basis.toFixed(2)} / ${basisPct >= 0 ? '+' : ''}${basisPct.toFixed(2)}% vs Spot ${refSpot.toFixed(2)})` : ''}`
        ];
        if (Number.isFinite(Number(primarySurf.fStruct))) {
          tipLines.push(`Structural F_theo: ${Number(primarySurf.fStruct).toFixed(2)} (r ${Number(primarySurf.ratePct || 0).toFixed(2)}% · PV Divs $${Number(primarySurf.pvDividends || 0).toFixed(2)})`);
        }
        if (Number.isFinite(Number(primarySurf.fImplied))) {
          const res = Number(primarySurf.fwdResidualDollar);
          const resStr = Number.isFinite(res) ? ` (ΔTheo ${res >= 0 ? '+' : ''}${res.toFixed(2)})` : '';
          tipLines.push(`Implied F_imp: ${Number(primarySurf.fImplied).toFixed(2)}${resStr}`);
        }
        if (primarySurf.fwdShockMessage) {
          tipLines.push(primarySurf.fwdShockMessage);
        }
        const tip = tipLines.join('\n');
        if (els.prUlFwdWrap) els.prUlFwdWrap.title = tip;
        if (els.prUlFwdDiffWrap) els.prUlFwdDiffWrap.title = tip;
      } else {
        els.prUlFwd.textContent = '—';
        els.prUlFwdDiff.textContent = '—';
        els.prUlFwdDiff.className = 'pr-ul-val num-font';
      }
    }
    if (els.prConfBadge) {
      if (!primarySurf) {
        els.prConfBadge.textContent = 'Fits —';
        els.prConfBadge.className = 'opt-skew-badge opt-skew-conf';
      } else if (primarySurf.manualPinned) {
        els.prConfBadge.textContent = 'MANUAL';
        els.prConfBadge.className = 'opt-skew-badge opt-skew-conf conf-med';
        els.prConfBadge.title = 'Manual parameters pinned from Exp panel (click Reset to Live to resume 10-snapshot market fit)';
      } else {
        const fc = Number(primarySurf.fitCount || 0);
        const mh = Number(primarySurf.maxHistory || 10);
        els.prConfBadge.textContent = `10-Fit ${fc}/${mh}`;
        els.prConfBadge.className = 'opt-skew-badge opt-skew-conf';
        els.prConfBadge.title = `Pure 10-Snapshot Rolling Market Fit (${fc}/${mh} snapshots · Stability ${Math.round((primarySurf.bookStability || 0) * 100)}%)`;
      }
    }
    if (els.prHtbBadge) {
      if (primarySurf && primarySurf.isHtb) {
        els.prHtbBadge.classList.remove('hidden');
        els.prHtbBadge.textContent = `HTB · ${Number(primarySurf.borrowRatePct || 0).toFixed(1)}%`;
        els.prHtbBadge.title = `Hard-To-Borrow detected (${primarySurf.htbPairsUsed || 0} parity pairs · F_struct ${primarySurf.fStruct} vs F_imp ${primarySurf.fImplied})`;
      } else {
        els.prHtbBadge.classList.add('hidden');
      }
    }
  }

  function filterPricerStrikes(strikes, spot) {
    const mode = els.prStrikesSelect?.value || '12';
    if (mode === 'all' || !Array.isArray(strikes) || strikes.length === 0) return strikes;
    const half = Math.max(4, Number(mode) || 12);
    if (spot === null || !Number.isFinite(spot)) {
      const midIdx = Math.floor(strikes.length / 2);
      return strikes.slice(Math.max(0, midIdx - half), midIdx + half + 1);
    }
    let closestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < strikes.length; i++) {
      const d = Math.abs(strikes[i].strike - spot);
      if (d < bestDiff) { bestDiff = d; closestIdx = i; }
    }
    return strikes.slice(Math.max(0, closestIdx - half), Math.min(strikes.length, closestIdx + half + 1));
  }

  function roundCent(v) {
    return Math.round(Number(v) * 100) / 100;
  }

  function buildTheoStackTooltip(sideData, adjTh, lean = 0, mode = 'market') {
    const mkt = Number.isFinite(Number(sideData?.marketTheo)) ? Number(sideData.marketTheo)
      : (Number.isFinite(Number(sideData?.theo)) ? Number(sideData.theo) : null);
    const flw = Number.isFinite(Number(sideData?.flowTheo)) ? Number(sideData.flowTheo) : mkt;
    const execCost = Number.isFinite(Number(sideData?.execCost)) ? Number(sideData.execCost) : null;
    const shiftV = Number.isFinite(Number(sideData?.flowShiftVolPts)) ? Number(sideData.flowShiftVolPts) : 0;
    const lines = [`Active Base: ${mode === 'flow' ? 'Flow-Adjusted' : 'Market Quote Surface'}`];
    if (mkt !== null) lines.push(`1. Market Theo: $${mkt.toFixed(2)}`);
    if (flw !== null) {
      const shTxt = Math.abs(shiftV) >= 0.01 ? ` (${shiftV > 0 ? '+' : ''}${shiftV.toFixed(2)}v)` : ' (idle)';
      lines.push(`2. Flow Theo: $${flw.toFixed(2)}${shTxt}`);
    }
    if (Number.isFinite(adjTh)) {
      const leanTxt = Math.abs(lean) >= 0.001 ? ` (Lean ${lean > 0 ? '+' : ''}${lean.toFixed(2)})` : '';
      lines.push(`3. Reservation (AdjTh): $${adjTh.toFixed(2)}${leanTxt}`);
    }
    if (execCost !== null) {
      lines.push(`4. Hedge Exec Cost: $${execCost.toFixed(3)}/sh`);
    }
    return lines.join('\n');
  }

  function renderPrMidCell(sideData, adjTh) {
    const rawBid = Number(sideData?.bid);
    const bid = Number.isFinite(rawBid) && rawBid > 0 ? rawBid : 0;
    const ask = Number(sideData?.ask);
    if (!Number.isFinite(ask) || ask <= 0 || ask <= bid || !Number.isFinite(adjTh)) {
      return '<td class="pr-mid-cell pr-mid-na">na</td>';
    }
    const mid = 0.5 * (bid + ask);
    const diffMid = roundCent(adjTh - mid);
    const edgeAboveAsk = roundCent(adjTh - ask); // > 0 when Theo > Ask (buy edge)
    const edgeBelowBid = bid > 0 ? roundCent(bid - adjTh) : 0; // > 0 when Theo < Bid (sell edge)
    const execCost = Number.isFinite(Number(sideData?.execCost)) ? Number(sideData.execCost) : 0;
    const hedgeNote = execCost > 0 ? `\nHedge Exec Cost: $${execCost.toFixed(3)}/sh` : '';

    // Strictly outside BBO by >= $0.01: show executable edge outside BBO with dark flashing highlight
    if (edgeAboveAsk >= 0.01 - 1e-6) {
      const txt = `+${edgeAboveAsk.toFixed(2)}`;
      const net = roundCent(edgeAboveAsk - execCost);
      const netTxt = execCost > 0 ? ` · Net after Hedge: ${net >= 0 ? '+' : ''}${net.toFixed(2)}` : '';
      return `<td class="pr-mid-cell pr-mid-pos-outside" title="EDGE TO BUY: AdjTh (${adjTh.toFixed(2)}) − Ask (${ask.toFixed(2)}) = ${txt}${netTxt} · vs Mid: ${diffMid >= 0 ? '+' : ''}${diffMid.toFixed(2)}${hedgeNote}">${txt}</td>`;
    }
    if (bid > 0 && edgeBelowBid >= 0.01 - 1e-6) {
      const txt = `-${edgeBelowBid.toFixed(2)}`;
      const net = roundCent(edgeBelowBid - execCost);
      const netTxt = execCost > 0 ? ` · Net after Hedge: ${net >= 0 ? '+' : ''}${net.toFixed(2)}` : '';
      return `<td class="pr-mid-cell pr-mid-neg-outside" title="EDGE TO SELL: AdjTh (${adjTh.toFixed(2)}) − Bid (${bid.toFixed(2)}) = ${txt}${netTxt} · vs Mid: ${diffMid >= 0 ? '+' : ''}${diffMid.toFixed(2)}${hedgeNote}">${txt}</td>`;
    }

    // Standard calculation & steady light colors (inside/equal BBO or < $0.01 outside BBO)
    let cls = 'pr-mid-flat';
    let zoneTxt = 'at mid';
    if (diffMid >= 0.01 - 1e-6) {
      cls = 'pr-mid-pos-inside';
      zoneTxt = 'inside/at BBO (Theo > Mid)';
    } else if (diffMid <= -0.01 + 1e-6) {
      cls = 'pr-mid-neg-inside';
      zoneTxt = 'inside/at BBO (Theo < Mid)';
    }

    const txt = Math.abs(diffMid) < 0.005
      ? '0.00'
      : `${diffMid > 0 ? '+' : ''}${diffMid.toFixed(2)}`;
    return `<td class="pr-mid-cell ${cls}" title="AdjTh (${adjTh.toFixed(2)}) − NBBO Mid (${mid.toFixed(2)}) = ${txt} · ${zoneTxt}${hedgeNote}">${txt}</td>`;
  }

  function renderPricerTable() {
    if (!els.prTbody) return;
    const loadedExps = prExpiries
      .map(e => e.expiry)
      .filter(exp => prChains.has(exp) || prLoadingExps.has(exp));

    if (!prSymbol || loadedExps.length === 0) {
      els.prTbody.innerHTML = '';
      if (els.prEmpty) els.prEmpty.classList.remove('hidden');
      return;
    }
    if (els.prEmpty) els.prEmpty.classList.add('hidden');

    const valPr = getPrValPrice();
    const theoMode = els.prTheoMode?.value === 'flow' ? 'flow' : 'market';
    const rowsHtml = [];
    let expIdx = 0;

    for (const exp of loadedExps) {
      const chain = prChains.get(exp);
      const surf = prSurfaces.get(exp);
      const expCode = fmtActantExpCode(exp);
      const altCls = (expIdx % 2 === 1) ? ' pr-exp-alt' : '';
      expIdx++;

      const atmTxt = surf?.modelParams ? `${(surf.modelParams.atmVol * 100).toFixed(2)}%` : '—';
      const fwdNum = Number(surf?.effectiveForward);
      const fwdTxt = Number.isFinite(fwdNum) && fwdNum > 0 ? fwdNum.toFixed(2) : '—';
      const refSpot = valPr ?? (Number.isFinite(Number(surf?.spot)) ? Number(surf.spot) : null);
      let fwdBasisHtml = '';
      if (Number.isFinite(fwdNum) && fwdNum > 0 && refSpot !== null && Number.isFinite(refSpot) && refSpot > 0) {
        const diff = fwdNum - refSpot;
        const diffPct = (diff / refSpot) * 100;
        const cls = diff > 0.004 ? 'pos' : diff < -0.004 ? 'neg' : 'flat';
        const sign = diff > 0.004 ? '+' : '';
        fwdBasisHtml = ` <span class="pr-fwd-diff ${cls}" title="Forward minus Spot (${refSpot.toFixed(2)})">(${sign}${diff.toFixed(2)} / ${sign}${diffPct.toFixed(2)}%)</span>`;
      }
      let fwdImpHtml = '';
      const fImpNum = Number(surf?.fImplied);
      const resNum = Number(surf?.fwdResidualDollar);
      if (Number.isFinite(fImpNum) && fImpNum > 0 && Number.isFinite(resNum)) {
        const shockFlag = surf?.fwdShockFlag || 'OK';
        const isDanger = shockFlag === 'BORROW_OR_DIV_SHOCK';
        const isWarn = shockFlag === 'POSITIVE_RESIDUAL_SHOCK' || Math.abs(resNum) >= 0.15;
        const pillCls = isDanger ? ' danger' : isWarn ? ' warn' : '';
        const resSign = resNum > 0.004 ? '+' : '';
        const shockLabel = isDanger ? ' · HTB/DIV?' : (shockFlag === 'POSITIVE_RESIDUAL_SHOCK' ? ' · SPOT?' : '');
        const tip = [
          `Implied F_imp: ${fImpNum.toFixed(2)} (${surf?.fwdPairsUsed || 0} tight ATM pairs)`,
          `Structural F_theo: ${Number(surf?.fStruct || 0).toFixed(2)} (r ${Number(surf?.ratePct || 0).toFixed(2)}% · PV Divs $${Number(surf?.pvDividends || 0).toFixed(2)})`,
          `Residual (F_imp − F_theo): ${resSign}${resNum.toFixed(2)} (${Number(surf?.fwdResidualBps || 0).toFixed(1)} bps)`,
          surf?.fwdShockMessage || ''
        ].filter(Boolean).join('\n');
        fwdImpHtml = ` · <span class="pr-fwd-res${pillCls}" title="${escHtml(tip)}">F<sub>imp</sub> ${fImpNum.toFixed(2)} (ΔTheo ${resSign}${resNum.toFixed(2)}${shockLabel})</span>`;
      }
      let flowPillHtml = '';
      const fo = surf?.flowOverlay;
      if (fo && fo.isActive) {
        const parts = [];
        if (Math.abs(fo.atmShiftPts || 0) >= 0.05) parts.push(`ATM ${fo.atmShiftPts > 0 ? '+' : ''}${Number(fo.atmShiftPts).toFixed(2)}v`);
        if (Math.abs(fo.putWingShiftPts || 0) >= 0.05) parts.push(`PutW ${fo.putWingShiftPts > 0 ? '+' : ''}${Number(fo.putWingShiftPts).toFixed(2)}v`);
        if (Math.abs(fo.callWingShiftPts || 0) >= 0.05) parts.push(`CallW ${fo.callWingShiftPts > 0 ? '+' : ''}${Number(fo.callWingShiftPts).toFixed(2)}v`);
        const lbl = parts.length > 0 ? parts.join(' · ') : 'Active';
        flowPillHtml = ` · <span class="pr-flow-pill" title="Module 5 Decaying Trade-Fade Overlay (τ ATM ${fo.tauAtmSec}s / Wing ${fo.tauWingSec}s · ${fo.fadesTriggered || 0} fades)">Fade ${escHtml(lbl)}</span>`;
      }
      const teffTxt = Number.isFinite(surf?.effDays) ? `${surf.effDays.toFixed(1)}d` : '—';
      const pinBadge = surf?.manualPinned ? ' · <span style="color:#fcd34d;font-weight:700;">MANUAL</span>' : '';
      const htbTxt = surf?.isHtb ? ` · <span style="color:#fca5a5;font-weight:700;">HTB ${Number(surf.borrowRatePct || 0).toFixed(1)}%</span>` : '';

      rowsHtml.push(`
        <tr class="pr-exp-sep" data-pr-exp-anchor="${escHtml(exp)}">
          <td colspan="31">
            <div class="pr-exp-sep-wrap">
              <span class="pr-exp-sep-left">
                <span class="pr-exp-sep-tag">${escHtml(expCode)}</span>
                <span class="pr-exp-sep-meta">${escHtml(exp)} · T<sub>eff</sub> <b>${teffTxt}</b> · ATM <b>${atmTxt}</b> · F <b>${fwdTxt}</b>${fwdBasisHtml}${fwdImpHtml}${flowPillHtml}${pinBadge}${htbTxt}</span>
              </span>
              <span class="pr-exp-sep-meta">Click any <b>AbsA</b> (Lean) or <b>Pos</b> cell to edit inline</span>
            </div>
          </td>
        </tr>
      `);

      if (!chain) {
        rowsHtml.push(`<tr class="pr-row"><td colspan="31" style="text-align:center;color:var(--text-muted);padding:8px;">Loading ${escHtml(prSymbol)} ${escHtml(exp)}...</td></tr>`);
        continue;
      }

      const visible = filterPricerStrikes(chain.strikes || [], valPr);
      let atmAfterIdx = -1;
      if (valPr !== null) {
        for (let i = 0; i < visible.length - 1; i++) {
          if (visible[i].strike <= valPr && visible[i + 1].strike > valPr) {
            atmAfterIdx = i;
            break;
          }
        }
      }

      for (let i = 0; i < visible.length; i++) {
        const row = visible[i];
        const K = Number(row.strike);
        const c = row.call || {};
        const p = row.put || {};

        const cLean = getPrLean(prSymbol, exp, 'C', K);
        const pLean = getPrLean(prSymbol, exp, 'P', K);
        const cPos = getPrLegPos(prSymbol, exp, 'C', K);
        const pPos = getPrLegPos(prSymbol, exp, 'P', K);

        const cRawTheo = theoMode === 'flow' && Number.isFinite(Number(c.flowTheo)) ? Number(c.flowTheo) : Number(c.theo);
        const pRawTheo = theoMode === 'flow' && Number.isFinite(Number(p.flowTheo)) ? Number(p.flowTheo) : Number(p.theo);
        const cBaseTheo = Number.isFinite(cRawTheo) ? cRawTheo : (Number.isFinite(Number(c.mid)) ? Number(c.mid) : null);
        const pBaseTheo = Number.isFinite(pRawTheo) ? pRawTheo : (Number.isFinite(Number(p.mid)) ? Number(p.mid) : null);
        const cAdjTh = cBaseTheo !== null ? Math.max(0, roundCent(cBaseTheo + cLean)) : null;
        const pAdjTh = pBaseTheo !== null ? Math.max(0, roundCent(pBaseTheo + pLean)) : null;

        // Theoretical Reversal / Conversion Value (Actant ThR/C):
        // Call ThR/C = cAdjTh - pAdjTh + K - ValPr; Put ThR/C = -(Call ThR/C)
        const cRc = (cAdjTh !== null && pAdjTh !== null && valPr !== null) ? (cAdjTh - pAdjTh + K - valPr) : null;
        const pRc = cRc !== null ? -cRc : null;

        const cRawIv = theoMode === 'flow' && Number.isFinite(Number(c.flowIv)) ? Number(c.flowIv) : Number(c.theoIv);
        const pRawIv = theoMode === 'flow' && Number.isFinite(Number(p.flowIv)) ? Number(p.flowIv) : Number(p.theoIv);
        const cIv = Number.isFinite(cRawIv) ? cRawIv : (Number.isFinite(Number(c.iv)) ? Number(c.iv) : null);
        const pIv = Number.isFinite(pRawIv) ? pRawIv : (Number.isFinite(Number(p.iv)) ? Number(p.iv) : null);

        const cDelta = Number.isFinite(Number(c.theoDelta)) ? Number(c.theoDelta) : (Number.isFinite(Number(c.delta)) ? Number(c.delta) : null);
        const pDelta = Number.isFinite(Number(p.theoDelta)) ? Number(p.theoDelta) : (Number.isFinite(Number(p.delta)) ? Number(p.delta) : null);
        const cVega = Number.isFinite(Number(c.theoVega)) ? Number(c.theoVega) : (Number.isFinite(Number(c.vega)) ? Number(c.vega) : null);
        const pVega = Number.isFinite(Number(p.theoVega)) ? Number(p.theoVega) : (Number.isFinite(Number(p.vega)) ? Number(p.vega) : null);

        const callItm = valPr !== null && K < valPr ? ' pr-itm' : '';
        const putItm = valPr !== null && K > valPr ? ' pr-itm' : '';
        const isAtmClose = valPr !== null && Math.abs(K - valPr) <= Math.max(0.5, valPr * 0.012);
        const rowCls = `pr-row${altCls}${isAtmClose ? ' pr-atm-row' : ''}${i === atmAfterIdx ? ' pr-atm-after' : ''}`;
        const kLabel = Number.isInteger(K) ? String(K) : K.toFixed(2).replace(/\.?0+$/, '');
        const idTxt = `${expCode} ${kLabel}`;

        const cLeanCls = Math.abs(cLean) >= 0.0001 ? ' pr-lean-active' : ' pr-dim';
        const pLeanCls = Math.abs(pLean) >= 0.0001 ? ' pr-lean-active' : ' pr-dim';
        const cPosCls = cPos !== 0 ? ' pr-pos-active' : ' pr-dim';
        const pPosCls = pPos !== 0 ? ' pr-pos-active' : ' pr-dim';
        const cTheoTip = buildTheoStackTooltip(c, cAdjTh, cLean, theoMode);
        const pTheoTip = buildTheoStackTooltip(p, pAdjTh, pLean, theoMode);

        rowsHtml.push(`
          <tr class="${rowCls}">
            <td class="pr-rc-cell${callItm}">${fmtPrNum(cRc, 2)}</td>
            <td class="pr-dim${callItm}">${fmtPrInt(c.oi, true)}</td>
            <td class="pr-dim${callItm}">${fmtPrNum(cVega, 2)}</td>
            <td class="${callItm.trim()}">${fmtPrNum(cDelta, 2)}</td>
            <td class="pr-edit-cell${cPosCls}" data-pr-edit="pos" data-exp="${escHtml(exp)}" data-side="C" data-strike="${K}" data-ref="${cAdjTh ?? 0}">${cPos !== 0 ? cPos : ''}</td>
            <td class="pr-dim${callItm}">${fmtPrInt(c.volume, true)}</td>
            <td class="pr-dim${callItm}">${fmtPrNum(c.last, 2, true)}</td>
            <td class="pr-iv-cell${callItm}">${fmtPrNum(cIv, 1)}</td>
            <td class="pr-edit-cell${cLeanCls}" data-pr-edit="lean" data-exp="${escHtml(exp)}" data-side="C" data-strike="${K}">${Math.abs(cLean) >= 0.0001 ? `${cLean > 0 ? '+' : ''}${cLean.toFixed(2)}` : ''}</td>
            <td class="pr-dim${callItm}">${fmtPrSize(c.bidSize)}</td>
            <td class="pr-bid-px${callItm}">${fmtPrNum(c.bid, 2, true)}</td>
            <td class="pr-theo-cell" title="${escHtml(cTheoTip)}">${fmtPrNum(cAdjTh, 2)}</td>
            <td class="pr-ask-px${callItm}">${fmtPrNum(c.ask, 2, true)}</td>
            <td class="pr-dim${callItm}">${fmtPrSize(c.askSize)}</td>
            ${renderPrMidCell(c, cAdjTh)}
            <td class="pr-id-cell">${escHtml(idTxt)}</td>
            ${renderPrMidCell(p, pAdjTh)}
            <td class="pr-dim${putItm}">${fmtPrSize(p.bidSize)}</td>
            <td class="pr-bid-px${putItm}">${fmtPrNum(p.bid, 2, true)}</td>
            <td class="pr-theo-cell" title="${escHtml(pTheoTip)}">${fmtPrNum(pAdjTh, 2)}</td>
            <td class="pr-ask-px${putItm}">${fmtPrNum(p.ask, 2, true)}</td>
            <td class="pr-dim${putItm}">${fmtPrSize(p.askSize)}</td>
            <td class="pr-edit-cell${pLeanCls}" data-pr-edit="lean" data-exp="${escHtml(exp)}" data-side="P" data-strike="${K}">${Math.abs(pLean) >= 0.0001 ? `${pLean > 0 ? '+' : ''}${pLean.toFixed(2)}` : ''}</td>
            <td class="pr-iv-cell${putItm}">${fmtPrNum(pIv, 1)}</td>
            <td class="pr-dim${putItm}">${fmtPrInt(p.volume, true)}</td>
            <td class="pr-dim${putItm}">${fmtPrNum(p.last, 2, true)}</td>
            <td class="pr-edit-cell${pPosCls}" data-pr-edit="pos" data-exp="${escHtml(exp)}" data-side="P" data-strike="${K}" data-ref="${pAdjTh ?? 0}">${pPos !== 0 ? pPos : ''}</td>
            <td class="${putItm.trim()}">${fmtPrNum(pDelta, 2)}</td>
            <td class="pr-dim${putItm}">${fmtPrNum(pVega, 2)}</td>
            <td class="pr-dim${putItm}">${fmtPrInt(p.oi, true)}</td>
            <td class="pr-rc-cell${putItm}">${fmtPrNum(pRc, 2)}</td>
          </tr>
        `);
      }
    }

    els.prTbody.innerHTML = rowsHtml.join('');
  }

  function renderPricerRiskMatrix() {
    if (!els.prRiskTbody) return;
    if (!prSymbol) {
      els.prRiskTbody.innerHTML = '';
      if (els.prRiskSummary) els.prRiskSummary.textContent = 'No symbol loaded';
      return;
    }

    const valPr = getPrValPrice() || 0;
    const ulPos = getPrUlPos(prSymbol);
    const ulCost = Number(prPosStore[prSymbol]?.ulCost || valPr);

    const totals = {
      mktVal: ulPos * valPr,
      thVal: ulPos * valPr,
      pl: ulPos * (valPr - ulCost),
      thPl: ulPos * (valPr - ulCost),
      delta: ulPos,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
      pop: 0
    };

    let activeLegCount = ulPos !== 0 ? 1 : 0;
    const rows = [];

    for (const expObj of prExpiries) {
      const exp = expObj.expiry;
      const chain = prChains.get(exp);
      if (!chain) continue;

      const r = { mktVal: 0, thVal: 0, pl: 0, thPl: 0, delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, pop: 0 };
      let hasPos = false;

      for (const s of (chain.strikes || [])) {
        const K = Number(s.strike);
        for (const [sideChar, leg] of [['C', s.call], ['P', s.put]]) {
          if (!leg) continue;
          const qty = getPrLegPos(prSymbol, exp, sideChar, K);
          if (qty === 0) continue;
          hasPos = true;
          activeLegCount++;
          const lean = getPrLean(prSymbol, exp, sideChar, K);
          const baseTheo = Number.isFinite(Number(leg.theo)) ? Number(leg.theo) : Number(leg.mid || 0);
          const adjTh = Math.max(0, baseTheo + lean);
          const mid = Number.isFinite(Number(leg.mid)) ? Number(leg.mid) : adjTh;
          const cost = getPrLegCost(prSymbol, exp, sideChar, K) ?? adjTh;

          const delta = Number.isFinite(Number(leg.theoDelta)) ? Number(leg.theoDelta) : Number(leg.delta || 0);
          const gamma = Number.isFinite(Number(leg.theoGamma)) ? Number(leg.theoGamma) : Number(leg.gamma || 0);
          const theta = Number.isFinite(Number(leg.theoTheta)) ? Number(leg.theoTheta) : Number(leg.theta || 0);
          const vega = Number.isFinite(Number(leg.theoVega)) ? Number(leg.theoVega) : Number(leg.vega || 0);
          const rho = Number.isFinite(Number(leg.theoRho)) ? Number(leg.theoRho) : Number(leg.rho || 0);

          const mv = qty * mid * 100;
          const tv = qty * adjTh * 100;
          r.mktVal += mv;
          r.thVal += tv;
          r.pl += qty * (mid - cost) * 100;
          r.thPl += qty * (adjTh - cost) * 100;
          r.delta += qty * delta * 100;
          r.gamma += qty * gamma * 100;
          r.theta += qty * theta * 100;
          r.vega += qty * vega * 100;
          r.rho += qty * rho * 100;
          r.pop += (tv - mv);
        }
      }

      totals.mktVal += r.mktVal;
      totals.thVal += r.thVal;
      totals.pl += r.pl;
      totals.thPl += r.thPl;
      totals.delta += r.delta;
      totals.gamma += r.gamma;
      totals.theta += r.theta;
      totals.vega += r.vega;
      totals.rho += r.rho;
      totals.pop += r.pop;

      rows.push({ label: fmtActantExpCode(exp), ...r, hasPos });
    }

    const fmtR = (v, colorize = false) => {
      const n = Math.round(v || 0);
      const cls = colorize ? (n > 0 ? 'pr-risk-pos' : n < 0 ? 'pr-risk-neg' : '') : '';
      return `<td class="${cls}">${n.toLocaleString()}</td>`;
    };

    const html = rows.map(r => `
      <tr>
        <td class="pr-rk-left">${escHtml(r.label)}</td>
        ${fmtR(r.mktVal)}
        ${fmtR(r.thVal)}
        ${fmtR(r.pl, true)}
        ${fmtR(r.thPl, true)}
        ${fmtR(r.delta)}
        ${fmtR(r.gamma)}
        ${fmtR(r.theta, true)}
        ${fmtR(r.vega)}
        ${fmtR(r.rho)}
        ${fmtR(r.delta * valPr)}
        ${fmtR(r.pop, true)}
      </tr>
    `);

    html.push(`
      <tr class="pr-risk-total">
        <td class="pr-rk-left">${escHtml(prSymbol)}</td>
        ${fmtR(totals.mktVal)}
        ${fmtR(totals.thVal)}
        ${fmtR(totals.pl, true)}
        ${fmtR(totals.thPl, true)}
        ${fmtR(totals.delta)}
        ${fmtR(totals.gamma)}
        ${fmtR(totals.theta, true)}
        ${fmtR(totals.vega)}
        ${fmtR(totals.rho)}
        ${fmtR(totals.delta * valPr)}
        ${fmtR(totals.pop, true)}
      </tr>
    `);

    els.prRiskTbody.innerHTML = html.join('');
    if (els.prRiskSummary) {
      if (activeLegCount === 0) {
        els.prRiskSummary.textContent = 'No active positions (click any Pos cell to model live risk)';
      } else {
        els.prRiskSummary.textContent = `Δ ${Math.round(totals.delta).toLocaleString()} · Γ ${Math.round(totals.gamma).toLocaleString()} · Θ ${Math.round(totals.theta).toLocaleString()} · ν ${Math.round(totals.vega).toLocaleString()} · Edge ${totals.pop >= 0 ? '+' : ''}$${Math.round(totals.pop).toLocaleString()}`;
      }
    }
  }

  function renderPricerBottomBar() {
    if (!els.prExpButtons) return;
    if (!prSymbol || prExpiries.length === 0) {
      els.prExpButtons.innerHTML = '';
      return;
    }
    const btns = [
      `<button type="button" class="pr-exp-btn ${prActiveExp === 'ALL' ? 'active' : ''}" data-pr-exp-btn="ALL" title="Scrollable multi-expiration sheet">ALL</button>`
    ];
    for (const e of prExpiries) {
      const exp = e.expiry;
      const lbl = fmtActantExpCode(exp);
      const isLoaded = prChains.has(exp);
      const isAct = prActiveExp === exp;
      btns.push(`<button type="button" class="pr-exp-btn ${isAct ? 'active' : ''} ${isLoaded ? 'loaded' : ''}" data-pr-exp-btn="${escHtml(exp)}" title="${escHtml(exp)} (${e.dte}d)${isLoaded ? ' — loaded (click to jump)' : ' — click to load &amp; jump'}">${escHtml(lbl)}</button>`);
    }
    els.prExpButtons.innerHTML = btns.join('');
  }

  function renderPricerTickerStrip() {
    if (!els.prTickerStrip) return;
    const symSet = new Set((serverConfig.portfolio || []).map(p => sanitizeSymbol(p.symbol)).filter(Boolean));
    if (prSymbol) symSet.add(prSymbol);
    const syms = Array.from(symSet).sort((a, b) => a.localeCompare(b));
    if (syms.length === 0) {
      els.prTickerStrip.innerHTML = '';
      return;
    }
    els.prTickerStrip.innerHTML = syms.map(sym => `
      <button type="button" class="pr-tk-tab ${sym === prSymbol ? 'active' : ''}" data-pr-tk="${escHtml(sym)}">${escHtml(sym)}</button>
    `).join('');
  }

  function renderPricerSkewDrawer() {
    if (!prSkewOpen || !els.prSkewCanvas || !els.prSkewCanvasWrap) return;
    const loadedExps = Array.from(prSurfaces.keys()).sort();
    if (els.prSkewExpSelect) {
      if (loadedExps.length === 0) {
        els.prSkewExpSelect.innerHTML = '<option value="">No expiry</option>';
        prSkewExp = '';
      } else {
        if (!prSkewExp || !loadedExps.includes(prSkewExp)) prSkewExp = loadedExps[0];
        els.prSkewExpSelect.innerHTML = loadedExps.map(exp => `<option value="${escHtml(exp)}"${exp === prSkewExp ? ' selected' : ''}>${escHtml(fmtActantExpCode(exp))} (${escHtml(exp)})</option>`).join('');
      }
    }
    const surf = prSkewExp ? prSurfaces.get(prSkewExp) : null;
    if (els.prSkewPinnedBadge) {
      els.prSkewPinnedBadge.classList.toggle('hidden', !surf?.manualPinned);
    }
    const canvas = els.prSkewCanvas;
    const wrap = els.prSkewCanvasWrap;
    if (!surf || !Array.isArray(surf.curve) || surf.curve.length < 2) {
      if (els.prSkewEmpty) els.prSkewEmpty.classList.remove('hidden');
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (els.prSkewEmpty) els.prSkewEmpty.classList.add('hidden');

    const rect = wrap.getBoundingClientRect();
    const cssW = Math.max(240, Math.floor(rect.width));
    const cssH = Math.max(120, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { top: 10, right: 14, bottom: 22, left: 44 };
    const plotW = Math.max(40, cssW - pad.left - pad.right);
    const plotH = Math.max(30, cssH - pad.top - pad.bottom);
    const curve = surf.curve;
    let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
    for (const pt of curve) {
      if (pt.strike < xMin) xMin = pt.strike;
      if (pt.strike > xMax) xMax = pt.strike;
      for (const yv of [pt.marketIv, pt.modelIv, pt.blendedIv]) {
        if (Number.isFinite(yv)) {
          if (yv < yMin) yMin = yv;
          if (yv > yMax) yMax = yv;
        }
      }
    }
    const ySpan = Math.max(3, yMax - yMin);
    yMin = Math.max(0, yMin - ySpan * 0.14);
    yMax = yMax + ySpan * 0.16;
    const toX = (xv) => pad.left + ((xv - xMin) / Math.max(1e-6, xMax - xMin)) * plotW;
    const toY = (yv) => pad.top + (1 - (yv - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

    ctx.strokeStyle = 'rgba(148,163,184,0.11)';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#7c8899';
    for (let i = 0; i <= 3; i++) {
      const f = i / 3;
      const py = pad.top + plotH * f;
      const yv = yMin + (yMax - yMin) * (1 - f);
      ctx.beginPath(); ctx.moveTo(pad.left, py); ctx.lineTo(pad.left + plotW, py); ctx.stroke();
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(`${yv.toFixed(1)}%`, pad.left - 5, py);
    }
    for (let i = 0; i <= 6; i++) {
      const f = i / 6;
      const px = pad.left + plotW * f;
      const xv = xMin + (xMax - xMin) * f;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(xv >= 100 ? xv.toFixed(0) : xv.toFixed(1), px, pad.top + plotH + 5);
    }

    const fwd = surf.effectiveForward || surf.spot;
    if (Number.isFinite(fwd) && fwd >= xMin && fwd <= xMax) {
      const fx = toX(fwd);
      ctx.save();
      ctx.strokeStyle = 'rgba(251,191,36,0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(fx, pad.top); ctx.lineTo(fx, pad.top + plotH); ctx.stroke();
      ctx.restore();
    }

    for (const mp of (surf.marketPoints || [])) {
      if (mp.strike < xMin || mp.strike > xMax || !Number.isFinite(mp.iv)) continue;
      ctx.fillStyle = 'rgba(203,213,225,0.72)';
      ctx.beginPath(); ctx.arc(toX(mp.strike), toY(mp.iv), 2.1, 0, Math.PI * 2); ctx.fill();
    }

    const drawLine = (key, color, dash, width) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (const pt of curve) {
        if (!Number.isFinite(pt[key])) continue;
        const px = toX(pt.strike), py = toY(pt[key]);
        if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    };
    drawLine('marketIv', '#38bdf8', [2, 4], 1.7);
    drawLine('modelIv', '#f59e0b', [6, 4], 1.7);
    drawLine('blendedIv', '#10b981', [], 2.2);
  }

  function renderPricerAll() {
    renderPricerUnderlyingBar();
    renderPricerTable();
    renderPricerRiskMatrix();
    renderPricerExpParamsPanel();
    renderPricerBottomBar();
    renderPricerTickerStrip();
    if (prSkewOpen) renderPricerSkewDrawer();
  }

  async function fetchJsonSafe(url, opts) {
    const res = await fetch(url, opts);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new Error(`Server returned HTTP ${res.status} (non-JSON response — please retry)`);
    }
    if (!res.ok) {
      throw new Error(json?.error || `HTTP ${res.status}`);
    }
    return json;
  }

  async function loadPricerExpiry(expiry, { forceRefresh = false } = {}) {
    if (!prSymbol || !expiry) return;
    const targetSym = prSymbol;
    if (!forceRefresh && prChains.has(expiry)) return;
    prLoadingExps.add(expiry);
    renderPricerBottomBar();
    try {
      const qs = `expiry=${encodeURIComponent(expiry)}${forceRefresh ? '&refresh=1' : ''}`;
      const json = await fetchJsonSafe(`/api/options/chain/${encodeURIComponent(targetSym)}?${qs}`);
      if (targetSym !== prSymbol) return;
      if (json && json.ok) {
        prChains.set(expiry, json);
        if (json.theoSurface) {
          prSurfaces.set(expiry, json.theoSurface);
          if (!prSkewExp) prSkewExp = expiry;
        }
        if (Number.isFinite(Number(json.spot))) {
          livePrices[targetSym] = Number(json.spot);
        }
      }
    } catch (err) {
      console.warn(`Pricer chain load failed for ${targetSym} ${expiry}:`, err.message);
    } finally {
      prLoadingExps.delete(expiry);
      if (targetSym === prSymbol) renderPricerAll();
    }
  }

  async function loadPricerSymbol(rawSymbol, { forceRefresh = false } = {}) {
    const sym = sanitizeSymbol(rawSymbol);
    if (!sym) return;
    const seq = ++prReqSeq;
    const symChanged = sym !== prSymbol;
    prSymbol = sym;
    if (symChanged) {
      prQuote = (quoteBoxData && quoteBoxData.symbol === sym) ? quoteBoxData : null;
      prExpiries = [];
      prChains.clear();
      prSurfaces.clear();
      prLoadingExps.clear();
      prActiveExp = 'ALL';
      prValPriceOverride = null;
      prSkewExp = '';
    } else if (!prQuote && quoteBoxData && quoteBoxData.symbol === sym) {
      prQuote = quoteBoxData;
    }
    if (els.prLoadingBadge) els.prLoadingBadge.classList.remove('hidden');
    renderPricerAll();

    try {
      const expQs = `?light=1${forceRefresh ? '&refresh=1' : ''}`;
      const expRes = await fetchJsonSafe(`/api/options/expiries/${encodeURIComponent(sym)}${expQs}`);
      if (seq !== prReqSeq) return;
      if (!expRes || !expRes.ok) {
        throw new Error(expRes?.error || `No option expirations found for ${sym}`);
      }
      prExpiries = Array.isArray(expRes.expiries) ? expRes.expiries : [];
      if (Number.isFinite(Number(expRes.spot))) livePrices[sym] = Number(expRes.spot);
      renderPricerAll();

      // Preload first 2 expirations sequentially (respecting UW's 2-concurrent REST cap)
      const initialExps = prExpiries.slice(0, 2).map(e => e.expiry);
      for (const exp of initialExps) {
        if (seq !== prReqSeq) return;
        await loadPricerExpiry(exp, { forceRefresh });
      }

      // Background-refresh stock NBBO quote if we didn't already have it cached
      if (!prQuote || forceRefresh) {
        const qQs = forceRefresh ? '?refresh=1' : '';
        fetchJsonSafe(`/api/quote/${encodeURIComponent(sym)}${qQs}`).then((qRes) => {
          if (seq !== prReqSeq || !qRes?.ok || !qRes.quote) return;
          prQuote = qRes.quote;
          if (Number.isFinite(Number(qRes.quote.last))) livePrices[sym] = Number(qRes.quote.last);
          if (Number.isFinite(Number(qRes.quote.prevClose))) prevCloses[sym] = Number(qRes.quote.prevClose);
          renderPricerUnderlyingBar();
          if (prChains.size > 0 && prValPriceOverride === null) {
            repricePricerFromServer({ valPrice: getPrValPrice() });
          }
        }).catch(() => {});
      }
    } catch (err) {
      if (seq !== prReqSeq) return;
      showToast(err.message || `Failed to load Pricer for ${sym}`);
      renderPricerAll();
    } finally {
      if (seq === prReqSeq && els.prLoadingBadge) {
        els.prLoadingBadge.classList.add('hidden');
      }
    }
  }

  async function repricePricerFromServer({ valPrice = prValPriceOverride } = {}) {
    if (!prSymbol || prChains.size === 0) return;
    const targetSym = prSymbol;
    const expiriesPayload = [];
    for (const [exp, chain] of prChains.entries()) {
      expiriesPayload.push({
        expiry: exp,
        strikes: (chain.strikes || []).map(s => s.strike)
      });
    }
    try {
      const res = await fetch(`/api/theo/reprice/${encodeURIComponent(targetSym)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valPrice: Number.isFinite(valPrice) && valPrice > 0 ? valPrice : null,
          expiries: expiriesPayload
        })
      });
      const json = await res.json();
      if (!res.ok || !json.ok || targetSym !== prSymbol) return;
      for (const [exp, out] of Object.entries(json.results || {})) {
        if (out.surface) prSurfaces.set(exp, out.surface);
        const chain = prChains.get(exp);
        if (chain && out.priced) {
          for (const row of (chain.strikes || [])) {
            const upd = out.priced[row.strike];
            if (!upd) continue;
            if (row.call && upd.call) Object.assign(row.call, upd.call);
            if (row.put && upd.put) Object.assign(row.put, upd.put);
          }
        }
      }
      renderPricerAll();
    } catch (err) {
      console.warn('Pricer reprice failed:', err.message);
    }
  }

  function schedulePricerLiveReprice() {
    if (prRepriceTimer) return;
    prRepriceTimer = setTimeout(() => {
      prRepriceTimer = null;
      if (activeView === 'pricer' && prSymbol && prChains.size > 0) {
        repricePricerFromServer();
      }
    }, 350);
  }

  // --- Docked Collapsible Expiration Parameters Panel (Actant Exp) ---
  function setPrExpCollapsed(collapsed) {
    prExpCollapsed = Boolean(collapsed);
    els.prExpPanel?.classList.toggle('collapsed', prExpCollapsed);
    if (els.prExpChevron) els.prExpChevron.textContent = prExpCollapsed ? '▶' : '▼';
    els.btnPrExpParams?.classList.toggle('active', !prExpCollapsed);
    if (!prExpCollapsed) renderPricerExpParamsPanel(true);
  }

  function renderPricerExpParamsPanel(force = false) {
    if (!els.prExpParamsTbody) return;
    const loadedExps = prExpiries.map(e => e.expiry).filter(exp => prSurfaces.has(exp));
    const pinnedCnt = loadedExps.filter(exp => prSurfaces.get(exp)?.manualPinned).length;

    if (els.prExpSummary) {
      if (!prSymbol || loadedExps.length === 0) {
        els.prExpSummary.textContent = 'No expirations loaded';
      } else {
        const valPr = getPrValPrice();
        const pinTxt = pinnedCnt > 0 ? ` · ${pinnedCnt} MANUAL PINNED` : ' · Live Auto-Blend';
        els.prExpSummary.textContent = `${loadedExps.length} loaded${valPr ? ` · ValPr ${valPr.toFixed(3)}` : ''}${pinTxt}`;
      }
    }

    // Don't clobber an input the user is currently typing in unless forced (e.g. after Apply/Reset)
    if (!force && els.prExpParamsTbody.contains(document.activeElement)) return;

    if (!prSymbol || loadedExps.length === 0) {
      els.prExpParamsTbody.innerHTML = '<tr><td colspan="17" style="text-align:center;color:var(--text-muted);padding:6px;">Load a symbol to view &amp; edit expiration skew parameters.</td></tr>';
      return;
    }

    const expValPr = getPrValPrice();
    els.prExpParamsTbody.innerHTML = loadedExps.map(exp => {
      const s = prSurfaces.get(exp);
      const p = s.modelParams || {};
      const lbl = fmtActantExpCode(exp);
      const pinMark = s.manualPinned ? ' *' : '';
      const fNum = Number(s.effectiveForward || 0);
      const refS = expValPr ?? (Number.isFinite(Number(s.spot)) ? Number(s.spot) : null);
      let fDiffHtml = '';
      if (fNum > 0 && refS !== null && refS > 0) {
        const d = fNum - refS;
        const cls = d > 0.004 ? 'pos' : d < -0.004 ? 'neg' : 'flat';
        const sign = d > 0.004 ? '+' : '';
        fDiffHtml = ` <span class="pr-fwd-diff ${cls}" style="font-size:10px;">(${sign}${d.toFixed(2)})</span>`;
      }
      return `
        <tr data-pr-param-exp="${escHtml(exp)}">
          <td class="pr-rk-left"><b>${escHtml(lbl)}${pinMark}</b> <span style="color:var(--text-muted);font-size:10px;">${escHtml(exp)}</span></td>
          <td>${Number(s.effDays || 0).toFixed(1)}d</td>
          <td><input class="pr-param-inp" data-k="atmVolPct" type="number" step="0.1" value="${(Number(p.atmVol || 0.3) * 100).toFixed(2)}" /></td>
          <td style="white-space:nowrap;">${fNum.toFixed(2)}${fDiffHtml}</td>
          <td><input class="pr-param-inp" data-k="dnSkew" type="number" step="0.005" value="${Number(p.dnSkew || 0).toFixed(4)}" /></td>
          <td><input class="pr-param-inp" data-k="upSkew" type="number" step="0.005" value="${Number(p.upSkew || 0).toFixed(4)}" /></td>
          <td><input class="pr-param-inp" data-k="dnCurv" type="number" step="0.002" value="${Number(p.dnCurv || 0).toFixed(4)}" /></td>
          <td><input class="pr-param-inp" data-k="upCurv" type="number" step="0.002" value="${Number(p.upCurv || 0).toFixed(4)}" /></td>
          <td><input class="pr-param-inp" data-k="dnCutoff" type="number" step="0.1" value="${Number(p.dnCutoff ?? -1.5).toFixed(2)}" /></td>
          <td><input class="pr-param-inp" data-k="upCutoff" type="number" step="0.1" value="${Number(p.upCutoff ?? 1.5).toFixed(2)}" /></td>
          <td><input class="pr-param-inp" data-k="dnCap" type="number" step="0.05" value="${Number(p.dnCap ?? 0.45).toFixed(2)}" /></td>
          <td><input class="pr-param-inp" data-k="upCap" type="number" step="0.05" value="${Number(p.upCap ?? 0.40).toFixed(2)}" /></td>
          <td><input class="pr-param-inp" data-k="dnTail" type="number" step="0.02" value="${Number(p.dnTail || 0).toFixed(3)}" /></td>
          <td><input class="pr-param-inp" data-k="upTail" type="number" step="0.02" value="${Number(p.upTail || 0).toFixed(3)}" /></td>
          <td><input class="pr-param-inp" data-k="spotVolBeta" type="number" step="0.05" min="0" max="1" value="${Number(p.spotVolBeta ?? 0.5).toFixed(2)}" /></td>
          <td>${s.manualPinned ? 'PIN' : `${s.fitCount ?? 0}/${s.maxHistory ?? 10}`}</td>
          <td>${s.isHtb ? `${Number(s.borrowRatePct || 0).toFixed(1)}%` : '—'}</td>
        </tr>
      `;
    }).join('');
  }

  async function applyPrExpParams() {
    if (!prSymbol || !els.prExpParamsTbody) return;
    const rows = Array.from(els.prExpParamsTbody.querySelectorAll('tr[data-pr-param-exp]'));
    if (rows.length === 0) return;
    const expiries = [];
    for (const tr of rows) {
      const exp = tr.dataset.prParamExp;
      const params = {};
      tr.querySelectorAll('input[data-k]').forEach(inp => {
        const val = Number(inp.value);
        if (Number.isFinite(val)) params[inp.dataset.k] = val;
      });
      expiries.push({ expiry: exp, params });
    }
    try {
      const res = await fetch(`/api/theo/params/${encodeURIComponent(prSymbol)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiries })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to apply parameters');
      for (const [exp, surf] of Object.entries(json.surfaces || {})) {
        prSurfaces.set(exp, surf);
      }
      await repricePricerFromServer();
      renderPricerExpParamsPanel(true);
      showToast(`Applied skew parameters for ${prSymbol}`);
    } catch (err) {
      showToast(err.message || 'Could not apply parameters');
    }
  }

  async function resetPrExpParams() {
    if (!prSymbol) return;
    try {
      const res = await fetch(`/api/theo/reset/${encodeURIComponent(prSymbol)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        for (const [exp, surf] of Object.entries(json.surfaces || {})) {
          prSurfaces.set(exp, surf);
        }
        await repricePricerFromServer();
        renderPricerExpParamsPanel(true);
        showToast(`Reset ${prSymbol} parameters to live Market+Model blend`);
      }
    } catch {
      showToast('Failed to reset parameters');
    }
  }

  // --- Interest Rate Curve Modal (IR) ---
  async function openPrIrModal() {
    try {
      const res = await fetch('/api/theo/rates');
      const json = await res.json();
      const curve = json?.rateCurve;
      if (!curve || !Array.isArray(curve.points)) throw new Error('No rate curve available');
      if (els.prIrMeta) els.prIrMeta.textContent = `${curve.source || 'curve'} · ${curve.asOf || ''}`;
      els.prIrTbody.innerHTML = curve.points.map(pt => `
        <tr data-tenor-yrs="${pt.tenorYears}" data-tenor-lbl="${escHtml(pt.label)}">
          <td class="pr-rk-left"><b>${escHtml(pt.label)}</b></td>
          <td style="color:var(--text-muted);">${Number(pt.tenorYears).toFixed(3)}</td>
          <td><input class="pr-param-inp" type="number" step="0.05" value="${(Number(pt.rate) * 100).toFixed(3)}" /></td>
        </tr>
      `).join('');
      els.modalPrIr?.classList.remove('hidden');
    } catch (err) {
      showToast(err.message || 'Failed to load interest rates');
    }
  }

  async function savePrIrRates() {
    if (!els.prIrTbody) return;
    const points = Array.from(els.prIrTbody.querySelectorAll('tr[data-tenor-yrs]')).map(tr => ({
      tenorYears: Number(tr.dataset.tenorYrs),
      label: tr.dataset.tenorLbl,
      rate: Number(tr.querySelector('input')?.value || 0) / 100
    })).filter(p => Number.isFinite(p.tenorYears) && Number.isFinite(p.rate));
    try {
      const res = await fetch('/api/theo/rates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asOf: new Date().toISOString().slice(0, 10), source: 'manual', points })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save rates');
      els.modalPrIr?.classList.add('hidden');
      await repricePricerFromServer();
      showToast('Updated interest rate curve r(T) & repriced');
    } catch (err) {
      showToast(err.message || 'Failed to save rates');
    }
  }

  // --- Discrete Dividends Modal (DIV) ---
  function buildPrDivRowHtml(exDate = '', amount = '', projected = false) {
    return `
      <tr>
        <td class="pr-rk-left"><input class="pr-param-inp pr-div-date-inp" data-div="date" type="date" value="${escHtml(exDate)}" /></td>
        <td><input class="pr-param-inp" data-div="amt" type="number" step="0.01" min="0" value="${amount !== '' ? Number(amount).toFixed(3) : ''}" placeholder="0.25" /></td>
        <td style="color:var(--text-muted);font-size:10px;">${projected ? 'Projected' : 'Manual/Conf'}</td>
        <td><button type="button" class="btn-xs" data-div-del="1" title="Remove dividend">✕</button></td>
      </tr>
    `;
  }

  async function openPrDivModal() {
    if (!prSymbol) {
      showToast('Load a symbol in PRICER first');
      return;
    }
    if (els.prDivTitle) els.prDivTitle.textContent = `Discrete Dividends — ${prSymbol}`;
    try {
      const res = await fetch(`/api/theo/dividends/${encodeURIComponent(prSymbol)}`);
      const json = await res.json();
      const divs = Array.isArray(json?.dividends) ? json.dividends : [];
      els.prDivTbody.innerHTML = divs.length > 0
        ? divs.map(d => buildPrDivRowHtml(d.exDate, d.amount, d.projected)).join('')
        : buildPrDivRowHtml('', '', false);
      els.modalPrDiv?.classList.remove('hidden');
    } catch {
      showToast('Failed to load dividends');
    }
  }

  async function savePrDividends() {
    if (!prSymbol || !els.prDivTbody) return;
    const dividends = Array.from(els.prDivTbody.querySelectorAll('tr')).map(tr => ({
      exDate: String(tr.querySelector('input[data-div="date"]')?.value || '').trim(),
      amount: Number(tr.querySelector('input[data-div="amt"]')?.value || 0)
    })).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.exDate) && Number.isFinite(d.amount) && d.amount > 0);
    try {
      const res = await fetch(`/api/theo/dividends/${encodeURIComponent(prSymbol)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dividends })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save dividends');
      els.modalPrDiv?.classList.add('hidden');
      await repricePricerFromServer();
      showToast(`Updated ${dividends.length} dividend${dividends.length === 1 ? '' : 's'} for ${prSymbol} & repriced`);
    } catch (err) {
      showToast(err.message || 'Failed to save dividends');
    }
  }

  // --- PRICER Event Listeners ---
  if (els.prSymForm) {
    els.prSymForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const sym = sanitizeSymbol(els.prSymInput?.value || '');
      if (!sym) return;
      loadPricerSymbol(sym);
      if (els.prSymInput) {
        els.prSymInput.value = '';
        els.prSymInput.blur();
      }
    });
  }

  if (els.btnPrRefresh) {
    els.btnPrRefresh.addEventListener('click', () => {
      if (!prSymbol) return;
      loadPricerSymbol(prSymbol, { forceRefresh: true });
    });
  }

  if (els.prTheoMode) {
    els.prTheoMode.addEventListener('change', () => renderPricerTable());
  }

  if (els.prStrikesSelect) {
    els.prStrikesSelect.addEventListener('change', () => renderPricerTable());
  }

  if (els.btnPrRec) {
    const syncRecBtn = (rec) => {
      const active = Boolean(rec?.enabled);
      els.btnPrRec.classList.toggle('is-recording', active);
      els.btnPrRec.textContent = active ? '● REC ON' : '● REC';
      els.btnPrRec.title = active
        ? `Live NDJSON Tick Recorder ON (${rec?.writtenCount ?? 0} records saved to data/ticks/YYYY-MM-DD/) — click to stop`
        : 'Toggle live NDJSON Tick Recorder (saves ticks to data/ticks/YYYY-MM-DD/ for Module 6 Markout Backtesting)';
    };
    fetchJsonSafe('/api/recorder/status').then(d => { if (d?.recorder) syncRecBtn(d.recorder); }).catch(() => {});
    els.btnPrRec.addEventListener('click', async () => {
      try {
        const res = await fetchJsonSafe('/api/recorder/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        if (res?.recorder) {
          syncRecBtn(res.recorder);
          showToast(res.recorder.enabled ? 'Live NDJSON Tick Recorder STARTED (data/ticks/)' : 'Live NDJSON Tick Recorder STOPPED');
        }
      } catch (err) {
        showToast(err.message || 'Failed to toggle tick recorder');
      }
    });
  }

  if (els.btnPrSkew) {
    els.btnPrSkew.addEventListener('click', () => {
      prSkewOpen = !prSkewOpen;
      els.btnPrSkew.classList.toggle('active', prSkewOpen);
      els.prSkewDrawer?.classList.toggle('hidden', !prSkewOpen);
      if (prSkewOpen) requestAnimationFrame(renderPricerSkewDrawer);
    });
  }

  if (els.prSkewExpSelect) {
    els.prSkewExpSelect.addEventListener('change', () => {
      prSkewExp = els.prSkewExpSelect.value;
      renderPricerSkewDrawer();
    });
  }

  if (els.prSkewCanvasWrap && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (prSkewOpen && activeView === 'pricer') renderPricerSkewDrawer();
    }).observe(els.prSkewCanvasWrap);
  }

  // Editable ValPr in top underlying bar
  if (els.prUlValpr) {
    const commitValPr = () => {
      const raw = String(els.prUlValpr.value || '').trim();
      if (!raw) {
        prValPriceOverride = null;
        els.prUlValpr.classList.remove('is-overridden');
        repricePricerFromServer({ valPrice: null });
        showToast('Resumed live ValPr');
        return;
      }
      const num = Number(raw);
      if (Number.isFinite(num) && num > 0) {
        prValPriceOverride = num;
        els.prUlValpr.classList.add('is-overridden');
        repricePricerFromServer({ valPrice: num });
      } else {
        renderPricerUnderlyingBar();
      }
    };
    els.prUlValpr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitValPr(); els.prUlValpr.blur(); }
      if (e.key === 'Escape') { renderPricerUnderlyingBar(); els.prUlValpr.blur(); }
    });
    els.prUlValpr.addEventListener('blur', commitValPr);
  }

  // Editable Underlying Pos in top bar
  if (els.prUlPos) {
    const commitUlPos = () => {
      if (!prSymbol) return;
      const n = Math.round(Number(els.prUlPos.value) || 0);
      setPrUlPos(prSymbol, n, getPrValPrice() || 0);
      els.prUlPos.value = String(n);
      renderPricerRiskMatrix();
    };
    els.prUlPos.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitUlPos(); els.prUlPos.blur(); }
    });
    els.prUlPos.addEventListener('blur', commitUlPos);
  }

  // Inline click-to-edit on AbsA (Lean) and Pos cells in main PRICER table
  if (els.prTbody) {
    els.prTbody.addEventListener('click', (e) => {
      const td = e.target.closest('td[data-pr-edit]');
      if (!td || td.querySelector('input')) return;
      const kind = td.dataset.prEdit; // 'lean' | 'pos'
      const exp = td.dataset.exp;
      const side = td.dataset.side;
      const strike = Number(td.dataset.strike);
      const refPx = Number(td.dataset.ref || 0);
      const curVal = kind === 'lean'
        ? getPrLean(prSymbol, exp, side, strike)
        : getPrLegPos(prSymbol, exp, side, strike);

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'pr-inline-inp';
      inp.value = curVal !== 0 ? String(curVal) : '';
      inp.placeholder = kind === 'lean' ? '0.00' : '0';
      td.textContent = '';
      td.appendChild(inp);
      inp.focus();
      inp.select();

      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        if (commit) {
          const parsed = Number(String(inp.value || '').trim());
          if (kind === 'lean') {
            setPrLean(prSymbol, exp, side, strike, Number.isFinite(parsed) ? parsed : 0);
          } else {
            setPrLegPos(prSymbol, exp, side, strike, Number.isFinite(parsed) ? parsed : 0, refPx);
          }
        }
        renderPricerTable();
        renderPricerRiskMatrix();
      };

      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      });
      inp.addEventListener('blur', () => finish(true));
    });
  }

  // Collapsible Risk Matrix toggles & clear buttons
  function setPrRiskCollapsed(collapsed) {
    prRiskCollapsed = Boolean(collapsed);
    els.prRiskPanel?.classList.toggle('collapsed', prRiskCollapsed);
    if (els.prRiskChevron) els.prRiskChevron.textContent = prRiskCollapsed ? '▶' : '▼';
    els.btnPrRiskToggle?.classList.toggle('active', !prRiskCollapsed);
  }
  if (els.prRiskHead) {
    els.prRiskHead.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      setPrRiskCollapsed(!prRiskCollapsed);
    });
  }
  if (els.btnPrRiskToggle) {
    els.btnPrRiskToggle.addEventListener('click', () => setPrRiskCollapsed(!prRiskCollapsed));
  }
  if (els.btnPrClearPos) {
    els.btnPrClearPos.addEventListener('click', () => {
      if (!prSymbol) return;
      delete prPosStore[prSymbol];
      saveJsonStore(PR_POS_STORAGE_KEY, prPosStore);
      renderPricerAll();
      showToast(`Cleared positions for ${prSymbol}`);
    });
  }
  if (els.btnPrClearLeans) {
    els.btnPrClearLeans.addEventListener('click', () => {
      if (!prSymbol) return;
      const pfx = `${prSymbol}:`;
      for (const k of Object.keys(prLeansStore)) {
        if (k.startsWith(pfx)) delete prLeansStore[k];
      }
      saveJsonStore(PR_LEANS_STORAGE_KEY, prLeansStore);
      void syncPrLeansToServer(prSymbol);
      renderPricerAll();
      showToast(`Cleared $/¢ leans for ${prSymbol}`);
    });
  }

  // Bottom Expiration Jump Bar
  if (els.prExpButtons) {
    els.prExpButtons.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-pr-exp-btn]');
      if (!btn) return;
      const target = btn.dataset.prExpBtn;
      prActiveExp = target;
      renderPricerBottomBar();
      renderPricerUnderlyingBar();
      if (target === 'ALL') {
        if (els.prScroll) els.prScroll.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (!prChains.has(target)) {
        await loadPricerExpiry(target);
      }
      prSkewExp = target;
      if (prSkewOpen) renderPricerSkewDrawer();
      const anchor = els.prTbody?.querySelector(`tr[data-pr-exp-anchor="${CSS.escape(target)}"]`);
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // Bottom Watchlist Quick-Switch Ticker Strip
  if (els.prTickerStrip) {
    els.prTickerStrip.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-pr-tk]');
      if (!btn) return;
      const sym = sanitizeSymbol(btn.dataset.prTk);
      if (sym) loadPricerSymbol(sym);
    });
  }

  // Collapsible Expiration Parameters Panel & IR/DIV Modal Actions
  if (els.prExpHead) {
    els.prExpHead.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      setPrExpCollapsed(!prExpCollapsed);
    });
  }
  if (els.btnPrExpParams) {
    els.btnPrExpParams.addEventListener('click', () => setPrExpCollapsed(!prExpCollapsed));
  }
  if (els.btnPrExpApply) els.btnPrExpApply.addEventListener('click', () => applyPrExpParams());
  if (els.btnPrExpReset) els.btnPrExpReset.addEventListener('click', resetPrExpParams);
  if (els.prExpParamsTbody) {
    els.prExpParamsTbody.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input.pr-param-inp')) {
        e.preventDefault();
        applyPrExpParams();
      }
    });
  }

  if (els.btnPrIr) els.btnPrIr.addEventListener('click', openPrIrModal);
  if (els.btnPrIrSave) els.btnPrIrSave.addEventListener('click', savePrIrRates);

  if (els.btnPrDiv) els.btnPrDiv.addEventListener('click', openPrDivModal);
  if (els.btnPrDivAdd) {
    els.btnPrDivAdd.addEventListener('click', () => {
      els.prDivTbody?.insertAdjacentHTML('beforeend', buildPrDivRowHtml('', '', false));
    });
  }
  if (els.prDivTbody) {
    els.prDivTbody.addEventListener('click', (e) => {
      const del = e.target.closest('button[data-div-del]');
      if (del) del.closest('tr')?.remove();
    });
  }
  if (els.btnPrDivSave) els.btnPrDivSave.addEventListener('click', savePrDividends);

  // ============================================================================
  // OPPORTUNITIES TAB — Watchlist Resting Market Edge Scanner
  // ============================================================================
  let oppRawItems = [];
  let oppUiPaused = false;
  let oppWasAutoLoopBeforePause = false;
  let oppBufferedPayload = null;
  let oppScannerState = {
    running: false,
    autoLoop: false,
    maxExpiries: 2,
    currentSymbol: null,
    scannedCount: 0,
    totalSymbols: 0,
    excludedSymbols: [],
    lastCycleAt: null,
    lastError: null
  };
  let oppFilters = {
    side: 'ALL',        // 'ALL' | 'BUY' | 'SELL'
    category: 'ALL',    // 'ALL' | 'CORE' | 'PINNED' | 'POST_FLOW' | 'WING'
    minEdge: 0.01,
    minDelta: 0.05,
    hideCabinet: true,
    hideStale: true,
    sort: 'edge_desc'
  };

  const OPP_EXCLUDED_KEY = 'ot_opp_excluded_v1';
  let oppExcludedSymbols = new Set();
  try {
    const rawEx = JSON.parse(localStorage.getItem(OPP_EXCLUDED_KEY) || '[]');
    if (Array.isArray(rawEx)) {
      for (const s of rawEx) {
        const clean = sanitizeSymbol(s);
        if (clean) oppExcludedSymbols.add(clean);
      }
    }
  } catch { /* ignore storage errors */ }
  let oppSoloSymbol = null;
  let oppSymSearch = '';
  let oppSymPopoverOpen = false;

  function saveOppExcludedLocal() {
    try {
      localStorage.setItem(OPP_EXCLUDED_KEY, JSON.stringify(Array.from(oppExcludedSymbols).sort()));
    } catch { /* ignore */ }
  }

  function getAllWatchlistSymbolsForOpp() {
    const set = new Set();
    if (serverConfig?.scope === 'symbol') {
      const focused = sanitizeSymbol(serverConfig?.focusedSymbol);
      if (focused) set.add(focused);
      return Array.from(set);
    }
    const port = Array.isArray(serverConfig?.portfolio) ? serverConfig.portfolio : [];
    for (const p of port) {
      if (p?.enabled === false) continue;
      const s = sanitizeSymbol(p?.symbol);
      if (s) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function getActiveWatchlistSymbolsForOpp() {
    return getAllWatchlistSymbolsForOpp().filter(s => !oppExcludedSymbols.has(s));
  }

  function onOppWatchlistChanged({ skipFetch = false } = {}) {
    const scopeSet = new Set(getAllWatchlistSymbolsForOpp());
    if (oppSoloSymbol && !scopeSet.has(oppSoloSymbol)) {
      oppSoloSymbol = null;
    }
    updateOppTabBadge();
    if (activeView === 'opportunities') {
      renderOpportunitiesView();
    } else {
      renderOppSymbolControls();
    }
    if (!skipFetch && !oppUiPaused) {
      void fetchOpportunitiesSnapshot();
    }
  }

  async function syncOppExclusionsToServer() {
    try {
      const excludedSymbols = Array.from(oppExcludedSymbols).sort();
      const data = await fetchJsonSafe('/api/opportunities/exclusions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ excludedSymbols })
      });
      if (data && typeof data === 'object') {
        applyOpportunitiesPayload(data);
      }
    } catch { /* silent */ }
  }

  function setOppPopoverOpen(open) {
    oppSymPopoverOpen = Boolean(open);
    if (els.oppSymPopover) {
      els.oppSymPopover.classList.toggle('hidden', !oppSymPopoverOpen);
    }
    if (oppSymPopoverOpen) {
      renderOppSymbolPopoverList();
      if (els.oppSymSearch) {
        els.oppSymSearch.focus();
        els.oppSymSearch.select();
      }
    }
  }

  function muteOppSymbol(sym, { showNotice = true } = {}) {
    const s = sanitizeSymbol(sym);
    if (!s) return;
    oppExcludedSymbols.add(s);
    if (oppSoloSymbol === s) oppSoloSymbol = null;
    saveOppExcludedLocal();
    renderOpportunitiesView();
    void syncOppExclusionsToServer();
    if (showNotice) {
      showToast(`Deselected ${s} from Opportunities scanner — re-enable anytime in Symbols`);
    }
  }

  function unmuteOppSymbol(sym, { showNotice = true } = {}) {
    const s = sanitizeSymbol(sym);
    if (!s) return;
    oppExcludedSymbols.delete(s);
    saveOppExcludedLocal();
    renderOpportunitiesView();
    void syncOppExclusionsToServer();
    if (showNotice) {
      showToast(`Re-enabled ${s} in Opportunities scanner`);
    }
  }

  function toggleOppSymbolExcluded(sym, shouldInclude) {
    const s = sanitizeSymbol(sym);
    if (!s) return;
    if (shouldInclude) {
      oppExcludedSymbols.delete(s);
    } else {
      oppExcludedSymbols.add(s);
      if (oppSoloSymbol === s) oppSoloSymbol = null;
    }
    saveOppExcludedLocal();
    renderOpportunitiesView();
    void syncOppExclusionsToServer();
  }

  function setOppSoloSymbol(sym) {
    const s = sanitizeSymbol(sym);
    if (!s || oppSoloSymbol === s) {
      oppSoloSymbol = null;
      renderOpportunitiesView();
      return;
    }
    // If user solos a muted symbol, automatically unmute it so the scanner can hydrate it too
    if (oppExcludedSymbols.has(s)) {
      oppExcludedSymbols.delete(s);
      saveOppExcludedLocal();
      void syncOppExclusionsToServer();
    }
    oppSoloSymbol = s;
    setOppPopoverOpen(false);
    renderOpportunitiesView();
  }

  function enableAllOppSymbols() {
    oppExcludedSymbols.clear();
    oppSoloSymbol = null;
    saveOppExcludedLocal();
    renderOpportunitiesView();
    void syncOppExclusionsToServer();
    showToast('Enabled all watchlist symbols in Opportunities scanner');
  }

  function deselectAllOppSymbols() {
    const allSyms = getAllWatchlistSymbolsForOpp();
    oppExcludedSymbols = new Set(allSyms);
    oppSoloSymbol = null;
    saveOppExcludedLocal();
    renderOpportunitiesView();
    void syncOppExclusionsToServer();
  }

  function getOppCountsBySymbol() {
    const liveItems = enrichOppItemsLive(oppRawItems);
    const counts = new Map();
    for (const it of liveItems) {
      if (oppFilters.hideCabinet && it.isCabinet) continue;
      if (oppFilters.hideStale && it.isStale) continue;
      counts.set(it.symbol, (counts.get(it.symbol) || 0) + 1);
    }
    return counts;
  }

  function renderOppSymbolPopoverList() {
    if (!els.oppSymList) return;
    const allSyms = getAllWatchlistSymbolsForOpp();
    const counts = getOppCountsBySymbol();
    const q = oppSymSearch.trim().toUpperCase();
    const visible = q ? allSyms.filter(s => s.includes(q)) : allSyms;
    const activeCount = allSyms.filter(s => !oppExcludedSymbols.has(s)).length;

    if (els.oppSymMeta) {
      const soloHint = oppSoloSymbol ? ` · Solo: ${oppSoloSymbol}` : '';
      els.oppSymMeta.textContent = `${activeCount}/${allSyms.length} active in scanner${soloHint} · Uncheck to exclude or click Only`;
    }

    const prevScroll = els.oppSymList.scrollTop;
    if (visible.length === 0) {
      els.oppSymList.dataset.lastHtml = '';
      els.oppSymList.innerHTML = `<div style="grid-column:1/-1;color:#94a3b8;padding:12px;text-align:center;">No symbols match "${escHtml(q)}"</div>`;
      return;
    }

    const html = visible.map(sym => {
      const isMuted = oppExcludedSymbols.has(sym);
      const isSolo = oppSoloSymbol === sym;
      const cnt = counts.get(sym) || 0;
      const cls = `opp-sym-item${isMuted ? ' is-muted' : ''}${isSolo ? ' is-solo' : ''}`;
      return `
        <div class="${cls}">
          <label class="opp-sym-chk-lbl" title="${isMuted ? `Re-enable ${sym} in scanner` : `Deselect ${sym} from scanner`}">
            <input type="checkbox" data-opp-sym-toggle="${escHtml(sym)}" ${isMuted ? '' : 'checked'} />
            <span class="opp-sym-name">${escHtml(sym)}</span>
            ${cnt > 0 && !isMuted ? `<span class="opp-sym-cnt" title="${cnt} live edges">${cnt}</span>` : ''}
          </label>
          <button type="button" class="opp-sym-only-btn" data-opp-solo="${escHtml(sym)}" title="${isSolo ? 'Exit solo view' : `Show only ${sym}`}">${isSolo ? 'Exit' : 'Only'}</button>
        </div>
      `;
    }).join('');
    if (els.oppSymList.dataset.lastHtml !== html) {
      els.oppSymList.dataset.lastHtml = html;
      els.oppSymList.innerHTML = html;
      els.oppSymList.scrollTop = prevScroll;
    }
  }

  function renderOppSymbolControls() {
    const allSyms = getAllWatchlistSymbolsForOpp();
    const totalCount = allSyms.length;
    const mutedSyms = allSyms.filter(s => oppExcludedSymbols.has(s));
    const activeCount = totalCount - mutedSyms.length;
    const wlLabel = serverConfig?.scope === 'symbol'
      ? `Symbol`
      : (getWatchlistDisplayName(getActiveWatchlist()) || 'Watchlist');

    if (els.oppSymTriggerLabel && els.btnOppSymPicker) {
      els.btnOppSymPicker.classList.toggle('is-solo', Boolean(oppSoloSymbol));
      els.btnOppSymPicker.classList.toggle('is-filtered', !oppSoloSymbol && mutedSyms.length > 0);
      if (oppSoloSymbol) {
        els.oppSymTriggerLabel.textContent = `Solo: ${oppSoloSymbol}`;
      } else if (mutedSyms.length > 0) {
        els.oppSymTriggerLabel.textContent = `${wlLabel}: ${activeCount}/${totalCount} (${mutedSyms.length} off)`;
      } else {
        els.oppSymTriggerLabel.textContent = `${wlLabel}: All (${totalCount})`;
      }
    }

    if (els.oppActiveChips) {
      const chips = [];
      if (oppSoloSymbol) {
        chips.push(`<button type="button" class="opp-chip-btn opp-chip-solo" data-opp-clear-solo="1" title="Exit solo view and show all selected symbols">Solo: ${escHtml(oppSoloSymbol)} ✕</button>`);
      } else if (mutedSyms.length > 0 && mutedSyms.length <= 4) {
        for (const sym of mutedSyms) {
          chips.push(`<button type="button" class="opp-chip-btn opp-chip-muted" data-opp-unmute="${escHtml(sym)}" title="Click to re-enable ${escHtml(sym)} in Opportunities scanner">OFF: ${escHtml(sym)} ✕</button>`);
        }
      } else if (mutedSyms.length > 4) {
        chips.push(`<button type="button" class="opp-chip-btn opp-chip-muted" data-opp-enable-all="1" title="Re-enable all ${mutedSyms.length} deselected symbols">OFF: ${mutedSyms.length} names · Reset ✕</button>`);
      }
      els.oppActiveChips.innerHTML = chips.join('');
    }

    if (oppSymPopoverOpen) {
      renderOppSymbolPopoverList();
    }
  }

  function applyOpportunitiesPayload(payload, { force = false } = {}) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.scanner && typeof payload.scanner === 'object') {
      oppScannerState = { ...oppScannerState, ...payload.scanner };
    }
    if (oppUiPaused && !force) {
      if (Array.isArray(payload.items)) {
        oppBufferedPayload = payload;
      }
      renderOpportunitiesStatusBar();
      return;
    }
    if (Array.isArray(payload.items)) {
      oppRawItems = payload.items;
    }
    updateOppTabBadge();
    if (activeView === 'opportunities') {
      renderOpportunitiesView();
    }
  }

  function enrichOppItemsLive(items) {
    const nowMs = Date.now();
    const out = [];
    for (const raw of items) {
      const sym = raw.symbol;
      const exp = raw.expiry;
      // Always trust live PRICER AbsA lean (including 0 when user cleared a previous lean)
      const lean = getPrLean(sym, exp, raw.type, raw.strike);

      const theoBase = Number(raw.theo);
      const adjThRaw = Math.max(0, (Number.isFinite(theoBase) ? theoBase : Number(raw.adjTh || 0)) + lean);
      const adjTh = roundCent(adjThRaw);
      let side = raw.side;
      let edge = roundCent(raw.edge);
      if (Math.abs(lean - (Number(raw.lean) || 0)) > 1e-6) {
        const edgeAboveAsk = raw.ask > 0 ? roundCent(adjTh - raw.ask) : 0;
        const edgeBelowBid = raw.bid > 0 ? roundCent(raw.bid - adjTh) : 0;
        if (raw.ask > 0 && edgeAboveAsk >= 0.01 - 1e-9) {
          side = 'BUY';
          edge = edgeAboveAsk;
        } else if (raw.bid > 0 && edgeBelowBid >= 0.01 - 1e-9) {
          side = 'SELL';
          edge = edgeBelowBid;
        } else {
          continue; // Local lean pulled it back inside BBO
        }
      }

      const quoteAgeSec = raw.snapshotAt ? Math.max(0, Math.round((nowMs - raw.snapshotAt) / 1000)) : (raw.quoteAgeSec || 0);
      const liveSpot = Number.isFinite(Number(livePrices[sym])) ? Number(livePrices[sym]) : raw.liveSpot;
      const snapSpot = Number(raw.spotAtSnapshot);
      const spotDriftPct = (Number.isFinite(liveSpot) && Number.isFinite(snapSpot) && snapSpot > 0)
        ? Number(((Math.abs(liveSpot - snapSpot) / snapSpot) * 100).toFixed(2))
        : (raw.spotDriftPct || 0);
      const isStale = quoteAgeSec > 90 || spotDriftPct > 0.75;
      const staleReason = quoteAgeSec > 90
        ? `age ${quoteAgeSec}s`
        : (spotDriftPct > 0.75 ? `spot ${spotDriftPct.toFixed(2)}%` : null);

      const hasLocalLean = Math.abs(lean) >= 0.001;
      const isManualPin = Boolean(raw.isManualPin || hasLocalLean);
      const isCabinet = Boolean(raw.isCabinet) && !isManualPin;
      const category = isManualPin ? 'PINNED' : raw.category;
      const tags = Array.isArray(raw.tags) ? [...raw.tags] : [];
      if (hasLocalLean && !tags.includes('LEAN')) tags.push('LEAN');

      const refPx = side === 'BUY' ? (raw.ask || 0) : (raw.bid || 0);
      const edgePct = refPx > 0 ? Number(((edge / Math.max(0.05, refPx)) * 100).toFixed(1)) : (raw.edgePct || 0);

      out.push({
        ...raw,
        side,
        edge,
        signedEdge: side === 'BUY' ? edge : -edge,
        edgePct,
        adjTh,
        lean,
        isManualPin,
        isCabinet,
        category,
        tags,
        quoteAgeSec,
        spotDriftPct,
        isStale,
        staleReason
      });
    }
    return out;
  }

  function getFilteredOppItems() {
    const scopeSet = new Set(getAllWatchlistSymbolsForOpp());
    const liveItems = enrichOppItemsLive(oppRawItems).filter(it => scopeSet.has(it.symbol));
    const filtered = liveItems.filter(it => {
      if (oppSoloSymbol) {
        if (it.symbol !== oppSoloSymbol) return false;
      } else if (oppExcludedSymbols.has(it.symbol)) {
        return false;
      }
      if (oppFilters.side !== 'ALL' && it.side !== oppFilters.side) return false;
      if (oppFilters.category !== 'ALL' && it.category !== oppFilters.category) return false;
      if (it.edge < oppFilters.minEdge - 1e-9) return false;
      if (oppFilters.minDelta > 0 && it.absDelta !== null && it.absDelta < oppFilters.minDelta - 1e-9) return false;
      if (oppFilters.hideCabinet && it.isCabinet) return false;
      if (oppFilters.hideStale && it.isStale) return false;
      return true;
    });

    filtered.sort((a, b) => {
      if (a.isStale !== b.isStale) return a.isStale ? 1 : -1;
      switch (oppFilters.sort) {
        case 'edge_pct_desc':
          return (b.edgePct || 0) - (a.edgePct || 0);
        case 'vol_edge_desc':
          return Math.abs(b.volEdge || 0) - Math.abs(a.volEdge || 0);
        case 'fresh_asc':
          return (a.quoteAgeSec || 0) - (b.quoteAgeSec || 0);
        case 'symbol_asc':
          return a.symbol.localeCompare(b.symbol) || a.expiry.localeCompare(b.expiry) || (a.strike - b.strike);
        case 'edge_desc':
        default:
          return (b.edge || 0) - (a.edge || 0) || (a.quoteAgeSec || 0) - (b.quoteAgeSec || 0);
      }
    });
    return { filtered, totalLive: liveItems.length };
  }

  function updateOppTabBadge() {
    if (!els.tabOppCount) return;
    const { filtered } = getFilteredOppItems();
    const freshFiltered = filtered.filter(i => !i.isStale).length;
    els.tabOppCount.textContent = String(freshFiltered);
  }

  function renderOpportunitiesStatusBar() {
    const sc = oppScannerState;
    const nSyms = sc.totalSymbols || getActiveWatchlistSymbolsForOpp().length;
    const hydTxt = Number.isFinite(Number(sc.hydratedCount)) ? ` · Theo ${sc.hydratedCount}/${nSyms} live` : '';
    if (els.oppScanStatus) {
      els.oppScanStatus.classList.toggle('scanning', !oppUiPaused && Boolean(sc.running));
      els.oppScanStatus.classList.toggle('paused', oppUiPaused);
      if (oppUiPaused) {
        els.oppScanStatus.textContent = `⏸ Paused${hydTxt} — table frozen & scanner stopped`;
      } else if (sc.running) {
        const modeTxt = sc.autoLoop ? 'Auto-Loop' : 'Scanning';
        const curTxt = sc.currentSymbol ? ` · ${sc.currentSymbol}` : '';
        els.oppScanStatus.textContent = `${modeTxt} ${sc.scannedCount}/${nSyms}${curTxt}${hydTxt}`;
      } else if (sc.userPaused) {
        els.oppScanStatus.textContent = `Stopped${hydTxt} — click Auto-Loop or Scan Watchlist to resume`;
      } else if (sc.lastCycleAt) {
        const ago = Math.max(0, Math.round((Date.now() - sc.lastCycleAt) / 1000));
        els.oppScanStatus.textContent = `Last full sweep ${ago}s ago${hydTxt}${sc.lastError ? ` · ${sc.lastError}` : ''}`;
      } else {
        els.oppScanStatus.textContent = `Starting background Theo Engine (${nSyms} names)...`;
      }
    }
    if (els.btnOppPause) {
      els.btnOppPause.classList.toggle('is-paused', oppUiPaused);
      els.btnOppPause.textContent = oppUiPaused ? '▶ Resume' : '⏸ Pause / Stop';
      els.btnOppPause.title = oppUiPaused
        ? 'Resume live Opportunities table updates and background scanner'
        : 'Pause Opportunities table updates and stop background watchlist scan';
    }
    if (els.btnOppAutoLoop) {
      els.btnOppAutoLoop.textContent = sc.autoLoop && sc.running ? 'Auto-Loop: ON' : 'Auto-Loop: OFF';
      els.btnOppAutoLoop.classList.toggle('btn-xs-blue', Boolean(sc.autoLoop && sc.running));
    }
  }

  function renderOpportunitiesView() {
    renderOpportunitiesStatusBar();
    renderOppSymbolControls();
    updateOppTabBadge();
    if (!els.oppTbody) return;

    const { filtered, totalLive } = getFilteredOppItems();
    const buyCnt = filtered.filter(i => i.side === 'BUY').length;
    const sellCnt = filtered.filter(i => i.side === 'SELL').length;
    if (els.oppSummaryCounts) {
      els.oppSummaryCounts.textContent = `${filtered.length} shown (${buyCnt} BUY · ${sellCnt} SELL)${totalLive > filtered.length ? ` · ${totalLive - filtered.length} filtered` : ''}`;
    }

    if (filtered.length === 0) {
      const allSyms = getAllWatchlistSymbolsForOpp();
      const activeCount = allSyms.filter(s => !oppExcludedSymbols.has(s)).length;
      let hint;
      if (oppSoloSymbol) {
        hint = `No resting outside-BBO edges currently shown for <b>${escHtml(oppSoloSymbol)}</b> under active filters. ` +
          `<button type="button" class="btn-xs btn-xs-blue" data-opp-scan-one="${escHtml(oppSoloSymbol)}" style="margin-left:8px;">Scan ${escHtml(oppSoloSymbol)} Now</button> ` +
          `<button type="button" class="btn-xs" data-opp-clear-solo="1" style="margin-left:4px;">Show All Symbols</button>`;
      } else if (allSyms.length > 0 && activeCount === 0) {
        hint = `All ${allSyms.length} symbols are currently deselected from the scanner. ` +
          `<button type="button" class="btn-xs btn-xs-blue" data-opp-enable-all="1" style="margin-left:8px;">Enable All Symbols</button>`;
      } else if (totalLive > 0) {
        hint = `All ${totalLive} detected edges are hidden by current filters (try unchecking <b>Hide Cabinet</b> or <b>Hide Stale</b>, checking <b>Symbols</b>, or clicking <b>Scan Watchlist</b>).`;
      } else {
        hint = 'No resting outside-BBO opportunities yet. Click <b>Scan Watchlist</b> above (or open any symbol in <b>PRICER</b>) to evaluate live markets against your Theo surfaces.';
      }
      els.oppTbody.innerHTML = `<tr><td colspan="16" class="opp-empty-cell">${hint}</td></tr>`;
      return;
    }

    els.oppTbody.innerHTML = filtered.map(it => {
      const expCode = fmtActantExpCode(it.expiry);
      const isBuy = it.side === 'BUY';
      const edgeCls = isBuy ? 'opp-edge-buy' : 'opp-edge-sell';
      const edgeTxt = isBuy ? `+${it.edge.toFixed(2)}` : `-${it.edge.toFixed(2)}`;
      const execCost = Number.isFinite(Number(it.execCost)) ? Number(it.execCost) : 0;
      const netVal = Number.isFinite(Number(it.netEdge)) ? Number(it.netEdge) : roundCent(it.edge - execCost);
      const netCls = netVal >= 0.01 ? (isBuy ? 'opp-edge-buy' : 'opp-edge-sell') : 'pr-dim';
      const netTxt = netVal >= 0.01
        ? (isBuy ? `+${netVal.toFixed(2)}` : `-${netVal.toFixed(2)}`)
        : `${netVal.toFixed(2)}`;
      const netTip = `Raw Edge $${it.edge.toFixed(2)} − Hedge Exec Cost $${execCost.toFixed(3)}/sh = Net $${netVal.toFixed(2)}`;
      const sideBadge = isBuy
        ? '<span class="opp-side-pill opp-side-buy">BUY</span>'
        : '<span class="opp-side-pill opp-side-sell">SELL</span>';
      const bidTxt = it.bid !== null ? it.bid.toFixed(2) : '0.00';
      const askTxt = it.ask !== null ? it.ask.toFixed(2) : '—';
      const szTxt = (it.bidSize || it.askSize) ? ` <span style="color:var(--text-muted);font-size:10px;">(${it.bidSize ?? '—'}×${it.askSize ?? '—'})</span>` : '';
      const volEdgeTxt = it.volEdge !== null ? `${it.volEdge > 0 ? '+' : ''}${it.volEdge.toFixed(1)}v` : '—';
      const leanStar = Math.abs(it.lean) >= 0.001 ? ` <span title="Includes AbsA lean ${it.lean > 0 ? '+' : ''}${it.lean.toFixed(2)}" style="color:#fbbf24;">*</span>` : '';
      const adjTip = [
        `Market Theo: $${Number(it.theo ?? 0).toFixed(2)}`,
        `Flow Theo: $${Number(it.flowTheo ?? it.theo ?? 0).toFixed(2)}${Math.abs(it.flowShiftVolPts || 0) >= 0.01 ? ` (${it.flowShiftVolPts > 0 ? '+' : ''}${Number(it.flowShiftVolPts).toFixed(2)}v)` : ''}`,
        `Reservation (AdjTh): $${Number(it.adjTh ?? 0).toFixed(2)}`,
        `Hedge Exec Cost: $${execCost.toFixed(3)}/sh`
      ].join('\n');
      const catLabel = it.category === 'POST_FLOW' ? 'FLOW' : it.category;
      const verMark = it.verified ? ' <span title="Double-checked &amp; confirmed across consecutive snapshots" style="color:#4ade80;font-weight:800;">✓</span>' : '';
      const freshCls = it.isStale ? 'opp-fresh-stale' : (it.quoteAgeSec > 35 ? 'opp-fresh-warn' : 'opp-fresh-ok');
      const driftTxt = it.spotDriftPct >= 0.15 ? ` · ΔS ${it.spotDriftPct.toFixed(2)}%` : '';
      const freshTxt = it.isStale ? `STALE (${it.staleReason || `${it.quoteAgeSec}s`})` : `${it.quoteAgeSec}s${driftTxt}`;

      return `
        <tr class="${it.isStale ? 'opp-row-stale' : ''}" data-opp-sym="${escHtml(it.symbol)}" data-opp-exp="${escHtml(it.expiry)}" data-opp-strike="${it.strike}">
          <td class="opp-left"><button type="button" class="opp-sym-btn" data-opp-open="${escHtml(it.symbol)}" data-opp-exp="${escHtml(it.expiry)}" title="Open ${escHtml(it.symbol)} in PRICER">${escHtml(it.symbol)}</button></td>
          <td class="opp-left"><b>${escHtml(expCode)} ${it.strike} ${it.type}</b>${verMark} <span style="color:var(--text-muted);font-size:10px;">${it.dte ?? '—'}d</span></td>
          <td>${sideBadge}</td>
          <td class="opp-edge-cell ${edgeCls}">${edgeTxt}</td>
          <td class="opp-edge-cell ${netCls}" title="${escHtml(netTip)}">${netTxt}</td>
          <td>${it.edgePct.toFixed(1)}%</td>
          <td>${volEdgeTxt}</td>
          <td>${bidTxt} × ${askTxt}${szTxt}</td>
          <td title="${escHtml(adjTip)}"><b>${Number(it.adjTh || 0).toFixed(2)}</b>${leanStar}</td>
          <td>${it.modelIv !== null ? it.modelIv.toFixed(1) : '—'}</td>
          <td>${it.delta !== null ? it.delta.toFixed(2) : '—'}</td>
          <td>${it.oi ? it.oi.toLocaleString() : '—'}</td>
          <td>${it.volume ? it.volume.toLocaleString() : '—'}</td>
          <td><span class="opp-cat-badge opp-cat-${escHtml(it.category)}">${escHtml(catLabel)}</span></td>
          <td class="${freshCls}">${escHtml(freshTxt)}</td>
          <td>
            <span class="opp-act-wrap">
              <button type="button" class="opp-mini-btn" data-opp-verify="${escHtml(it.symbol)}" data-opp-exp="${escHtml(it.expiry)}" title="Re-fetch fresh NBBO &amp; verify this expiry now">↻</button>
              <button type="button" class="opp-mini-btn opp-mini-btn-go" data-opp-open="${escHtml(it.symbol)}" data-opp-exp="${escHtml(it.expiry)}" title="Open ${escHtml(it.symbol)} ${escHtml(expCode)} in PRICER">PRICER →</button>
              <button type="button" class="opp-mini-btn opp-mini-btn-mute" data-opp-mute="${escHtml(it.symbol)}" title="Deselect ${escHtml(it.symbol)} from Opportunities scanner">✕</button>
            </span>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function fetchOpportunitiesSnapshot() {
    try {
      const data = await fetchJsonSafe('/api/opportunities');
      applyOpportunitiesPayload(data);
    } catch { /* silent */ }
  }

  async function scanSingleSymbolForOpportunities(sym) {
    const s = sanitizeSymbol(sym);
    if (!s) return;
    try {
      const maxExpiries = Math.max(1, Math.min(3, Number(els.oppMaxExp?.value) || 2));
      showToast(`Scanning ${s} (Front ${maxExpiries} Exps)...`);
      const data = await fetchJsonSafe('/api/opportunities/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scan-one', symbol: s, maxExpiries })
      });
      applyOpportunitiesPayload(data);
    } catch (err) {
      showToast(err.message || `Scan failed for ${s}`);
    }
  }

  async function triggerOpportunityScan(action, { keepPaused = false, silent = false } = {}) {
    try {
      if (action !== 'stop' && !keepPaused && oppUiPaused) {
        oppUiPaused = false;
        oppBufferedPayload = null;
      }
      const symbols = getActiveWatchlistSymbolsForOpp();
      const maxExpiries = Math.max(1, Math.min(3, Number(els.oppMaxExp?.value) || 2));
      const data = await fetchJsonSafe('/api/opportunities/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, symbols, maxExpiries, includeCabinet: !oppFilters.hideCabinet })
      });
      applyOpportunitiesPayload(data, { force: !keepPaused });
      if (!silent) {
        if (action === 'stop') showToast('Stopped watchlist opportunity scan');
        else if (action === 'reverify-stale') {
          const q = Number(data?.queuedCount || 0);
          showToast(q > 0 ? `Double-checking ${q} stale series...` : 'No stale opportunity series need double-checking');
        } else if (action === 'start') showToast(`Auto-looping ${symbols.length} active watchlist symbols (Front ${maxExpiries} Exps)`);
        else showToast(`Scanning ${symbols.length} active watchlist symbols (Front ${maxExpiries} Exps)...`);
      }
    } catch (err) {
      if (!silent) showToast(err.message || 'Opportunity scan failed');
    }
  }

  async function toggleOpportunitiesPause() {
    if (!oppUiPaused) {
      oppWasAutoLoopBeforePause = Boolean(oppScannerState.autoLoop && oppScannerState.running);
      oppUiPaused = true;
      renderOpportunitiesStatusBar();
      if (oppScannerState.running) {
        await triggerOpportunityScan('stop', { keepPaused: true, silent: true });
      }
      showToast('Opportunities paused & scanner stopped');
    } else {
      oppUiPaused = false;
      if (oppBufferedPayload) {
        const buf = oppBufferedPayload;
        oppBufferedPayload = null;
        applyOpportunitiesPayload(buf, { force: true });
      } else {
        renderOpportunitiesView();
      }
      if (oppWasAutoLoopBeforePause) {
        oppWasAutoLoopBeforePause = false;
        await triggerOpportunityScan('start');
      } else {
        void fetchOpportunitiesSnapshot();
        showToast('Opportunities resumed');
      }
    }
  }

  async function verifySingleOpportunityChain(sym, exp) {
    try {
      showToast(`Verifying ${sym} ${fmtActantExpCode(exp)}...`);
      const data = await fetchJsonSafe('/api/opportunities/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', symbol: sym, expiry: exp })
      });
      applyOpportunitiesPayload(data, { force: true });
    } catch (err) {
      showToast(err.message || `Verify failed for ${sym}`);
    }
  }

  async function openOpportunityInPricer(sym, exp) {
    switchView('pricer');
    if (sym && (sym !== prSymbol || prExpiries.length === 0)) {
      await loadPricerSymbol(sym);
    }
    if (exp && prExpiries.some(e => e.expiry === exp)) {
      prActiveExp = exp;
      if (!prChains.has(exp)) {
        await loadPricerExpiry(exp, { forceRefresh: false });
      }
      renderPricerAll();
      const anchor = els.prTbody?.querySelector(`tr[data-pr-exp-anchor="${CSS.escape(exp)}"]`);
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  if (els.btnOppPause) els.btnOppPause.addEventListener('click', () => { void toggleOpportunitiesPause(); });
  if (els.btnOppScanOnce) els.btnOppScanOnce.addEventListener('click', () => triggerOpportunityScan('once'));
  if (els.btnOppAutoLoop) {
    els.btnOppAutoLoop.addEventListener('click', () => {
      triggerOpportunityScan(oppScannerState.autoLoop && oppScannerState.running ? 'stop' : 'start');
    });
  }
  if (els.btnOppReverifyStale) els.btnOppReverifyStale.addEventListener('click', () => triggerOpportunityScan('reverify-stale'));

  if (els.btnOppSymPicker) {
    els.btnOppSymPicker.addEventListener('click', (e) => {
      e.stopPropagation();
      setOppPopoverOpen(!oppSymPopoverOpen);
    });
  }
  if (els.btnOppSymClose) {
    els.btnOppSymClose.addEventListener('click', () => setOppPopoverOpen(false));
  }
  if (els.btnOppSymAll) {
    els.btnOppSymAll.addEventListener('click', () => enableAllOppSymbols());
  }
  if (els.btnOppSymNone) {
    els.btnOppSymNone.addEventListener('click', () => deselectAllOppSymbols());
  }
  if (els.oppSymSearch) {
    els.oppSymSearch.addEventListener('input', () => {
      oppSymSearch = els.oppSymSearch.value || '';
      renderOppSymbolPopoverList();
    });
    els.oppSymSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setOppPopoverOpen(false);
      } else if (e.key === 'Enter') {
        const q = (els.oppSymSearch.value || '').trim().toUpperCase();
        const matches = getAllWatchlistSymbolsForOpp().filter(s => s.includes(q));
        if (matches.length === 1) {
          e.preventDefault();
          setOppSoloSymbol(matches[0]);
        }
      }
    });
  }
  if (els.oppSymList) {
    els.oppSymList.addEventListener('change', (e) => {
      const chk = e.target.closest('input[data-opp-sym-toggle]');
      if (!chk) return;
      toggleOppSymbolExcluded(chk.dataset.oppSymToggle, chk.checked);
    });
  }
  document.addEventListener('click', (e) => {
    if (oppSymPopoverOpen && els.oppSymPicker && !els.oppSymPicker.contains(e.target)) {
      setOppPopoverOpen(false);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && oppSymPopoverOpen) {
      setOppPopoverOpen(false);
    }
  });

  if (els.oppMain) {
    els.oppMain.addEventListener('click', (e) => {
      const soloBtn = e.target.closest('button[data-opp-solo]');
      if (soloBtn) {
        setOppSoloSymbol(soloBtn.dataset.oppSolo);
        return;
      }
      const clearSoloBtn = e.target.closest('button[data-opp-clear-solo]');
      if (clearSoloBtn) {
        oppSoloSymbol = null;
        renderOpportunitiesView();
        return;
      }
      const unmuteBtn = e.target.closest('button[data-opp-unmute]');
      if (unmuteBtn) {
        unmuteOppSymbol(unmuteBtn.dataset.oppUnmute);
        return;
      }
      const enableAllBtn = e.target.closest('button[data-opp-enable-all]');
      if (enableAllBtn) {
        enableAllOppSymbols();
        return;
      }
      const muteBtn = e.target.closest('button[data-opp-mute]');
      if (muteBtn) {
        muteOppSymbol(muteBtn.dataset.oppMute);
        return;
      }
      const scanOneBtn = e.target.closest('button[data-opp-scan-one]');
      if (scanOneBtn) {
        void scanSingleSymbolForOpportunities(scanOneBtn.dataset.oppScanOne);
        return;
      }
      const sideBtn = e.target.closest('button[data-opp-side]');
      if (sideBtn) {
        oppFilters.side = sideBtn.dataset.oppSide || 'ALL';
        els.oppMain.querySelectorAll('button[data-opp-side]').forEach(b => b.classList.toggle('active', b === sideBtn));
        renderOpportunitiesView();
        return;
      }
      const catBtn = e.target.closest('button[data-opp-cat]');
      if (catBtn) {
        oppFilters.category = catBtn.dataset.oppCat || 'ALL';
        els.oppMain.querySelectorAll('button[data-opp-cat]').forEach(b => b.classList.toggle('active', b === catBtn));
        renderOpportunitiesView();
        return;
      }
      const verBtn = e.target.closest('button[data-opp-verify]');
      if (verBtn) {
        verifySingleOpportunityChain(verBtn.dataset.oppVerify, verBtn.dataset.oppExp);
        return;
      }
      const openBtn = e.target.closest('button[data-opp-open]');
      if (openBtn) {
        openOpportunityInPricer(openBtn.dataset.oppOpen, openBtn.dataset.oppExp);
      }
    });
  }

  if (els.oppMinEdge) {
    els.oppMinEdge.addEventListener('input', () => {
      const v = Number(els.oppMinEdge.value);
      oppFilters.minEdge = Number.isFinite(v) && v >= 0.005 ? v : 0.01;
      renderOpportunitiesView();
    });
  }
  if (els.oppMinDelta) {
    els.oppMinDelta.addEventListener('input', () => {
      const v = Number(els.oppMinDelta.value);
      oppFilters.minDelta = Number.isFinite(v) && v >= 0 ? v : 0;
      renderOpportunitiesView();
    });
  }
  if (els.oppHideCabinet) {
    els.oppHideCabinet.addEventListener('change', () => {
      oppFilters.hideCabinet = Boolean(els.oppHideCabinet.checked);
      renderOpportunitiesView();
    });
  }
  if (els.oppHideStale) {
    els.oppHideStale.addEventListener('change', () => {
      oppFilters.hideStale = Boolean(els.oppHideStale.checked);
      renderOpportunitiesView();
    });
  }
  if (els.oppSortSelect) {
    els.oppSortSelect.addEventListener('change', () => {
      oppFilters.sort = els.oppSortSelect.value || 'edge_desc';
      renderOpportunitiesView();
    });
  }

  // Smoothly update quote age & spot-drift badges every 2s, and fall back to HTTP refresh
  // every 4s while OPPORTUNITIES is open (or 8s in background if WS dropped) so updates never stall
  let oppPollTick = 0;
  setInterval(() => {
    if (oppUiPaused) return;
    oppPollTick += 1;
    if (activeView === 'opportunities') {
      if (oppRawItems.length > 0) renderOpportunitiesView();
      if (oppPollTick % 2 === 0) void fetchOpportunitiesSnapshot();
    } else {
      if (oppRawItems.length > 0) updateOppTabBadge();
      if (!wsConnected && oppPollTick % 4 === 0) void fetchOpportunitiesSnapshot();
    }
  }, 2000);

  // Boot
  const isMobileViewport = window.innerWidth <= 768;
  setDockOpen(isMobileViewport ? false : prefs.dockOpen);
  setQuoteBoxCollapsed(prefs.quoteBoxCollapsed);
  renderTableHeader();
  renderRhHeader();
  renderOptTableHeader();
  renderTsHeader();
  renderVcStudiesModal();
  renderScanSidebar();
  renderToolbar();
  connectStream();
  setTimeout(() => {
    void syncPrLeansToServer();
    void syncOppExclusionsToServer();
    fetchOpportunitiesSnapshot();
  }, 1000);
  setTimeout(() => {
    if (!wsInitReceived) loadInitialStateFromHttp();
  }, 1500);
})();
