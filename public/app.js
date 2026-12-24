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

    { key: 'iv',       label: 'MIDIV',   group: 'IV & Greeks',        defaultOn: true  },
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
    const isRh = Boolean(p.rh || p.isFlowAlert || rhTradeMap.has(String(p.id)));
    const passesVolume = isRh || metric >= rule.threshold;
    if (!passesVolume && !prefs.showDimmed) {
      return { visible: false, passesVolume: false, rule };
    }
    if (prefs.rhOnly && !isRh) {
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
    tabVolChart: $('tab-vol-chart'),
    tabScanner: $('tab-scanner'),
    tabStrategies: $('tab-strategies'),
    tabStrategiesCount: $('tab-strategies-count'),
    strategiesMain: $('strategies-main'),
    stratSchedulePill: $('strat-schedule-pill'),
    stratAllBox: $('strat-all-box'),
    chkStratAll: $('chk-strat-all'),
    stratAllCount: $('strat-all-count'),
    stratList: $('strat-list'),
    stratAlertsFeed: $('strat-alerts-feed'),
    stratActiveTitle: $('strat-active-title'),
    stratActiveBadge: $('strat-active-badge'),
    stratActiveDesc: $('strat-active-desc'),
    stratLiveBadge: $('strat-live-badge'),
    stratLoadingBadge: $('strat-loading-badge'),
    stratMetaPill: $('strat-meta-pill'),
    btnStratAlertsToggle: $('btn-strat-alerts-toggle'),
    btnStratRunOne: $('btn-strat-run-one'),
    btnStratRunAll: $('btn-strat-run-all'),
    stratFunnelBar: $('strat-funnel-bar'),
    stratScroll: $('strat-scroll'),
    stratPlaybookView: $('strat-playbook-view'),
    stratXrayView: $('strat-xray-view'),
    stratTestForm: $('strat-test-form'),
    stratTestInput: $('strat-test-input'),
    btnStratTest: $('btn-strat-test'),
    btnOptTdIv: $('btn-opt-td-iv'),
    btnOptTdIvInfo: $('btn-opt-td-iv-info'),
    btnStratTdIv: $('btn-strat-td-iv'),
    btnOptTestStrat: $('btn-opt-test-strat'),
    stratThead: $('strat-thead'),
    stratTbody: $('strat-tbody'),
    stratEmpty: $('strat-empty'),
    stratEmptyTitle: $('strat-empty-title'),
    stratEmptyMsg: $('strat-empty-msg'),
    tabNews: $('tab-news'),
    tabNewsCount: $('tab-news-count'),
    tabFundamentals: $('tab-fundamentals'),
    tabInfo: $('tab-info'),
    infoMain: $('info-main'),
    infoLiveRem: $('info-live-rem'),
    infoLiveHol: $('info-live-hol'),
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
    optLiveBadge: $('opt-live-badge'),
    optLoadingBadge: $('opt-loading-badge'),
    btnOptRefresh: $('btn-opt-refresh'),
    btnOptExport: $('btn-opt-export'),
    optSpotSym: $('opt-spot-sym'),
    optSpotPrice: $('opt-spot-price'),
    optSpotChg: $('opt-spot-chg'),
    optSpotNbbo: $('opt-spot-nbbo'),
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
    const popG = $('popover-global-columns');
    if (popG) popG.classList.add('hidden');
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

  let quoteBoxInFlight = false;

  async function loadQuoteBox(rawSymbol, { forceRefresh = false, silent = false } = {}) {
    const sym = sanitizeSymbol(rawSymbol);
    if (!sym) return;
    const seq = ++quoteBoxReqSeq;
    quoteBoxSymbol = sym;
    prefs.quoteBoxSymbol = sym;
    savePrefs();

    quoteBoxInFlight = true;
    if (els.qbRefreshBtn && !silent) els.qbRefreshBtn.classList.add('spinning');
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
      if (els.qbStatus && !silent) {
        els.qbStatus.textContent = err.message || `Could not load ${sym}`;
        els.qbStatus.classList.remove('hidden');
        els.qbStatus.classList.add('error');
      }
    } finally {
      if (seq === quoteBoxReqSeq) {
        quoteBoxInFlight = false;
        if (els.qbRefreshBtn) els.qbRefreshBtn.classList.remove('spinning');
      }
    }
  }

  // Keep active Quote Box (Bid/Ask, Size, Vol, IV30) fresh every 15s while tab is visible
  setInterval(() => {
    if (!quoteBoxSymbol || quoteBoxInFlight || document.hidden || serverConfig.feedPaused) return;
    loadQuoteBox(quoteBoxSymbol, { forceRefresh: false, silent: true });
  }, 15000);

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
    if (els.tabVolChart) els.tabVolChart.classList.toggle('active', view === 'vol-chart');
    if (els.tabScanner) els.tabScanner.classList.toggle('active', view === 'scanner');
    if (els.tabStrategies) els.tabStrategies.classList.toggle('active', view === 'strategies');
    if (els.tabNews) els.tabNews.classList.toggle('active', view === 'news');
    if (els.tabFundamentals) els.tabFundamentals.classList.toggle('active', view === 'fundamentals');
    if (els.tabInfo) els.tabInfo.classList.toggle('active', view === 'info');
    if (els.tabTs) els.tabTs.classList.toggle('active', view === 'ts');

    els.tapeMain.classList.toggle('hidden', view !== 'tape');
    els.rhMain.classList.toggle('hidden', view !== 'rh');
    if (els.optionsMain) els.optionsMain.classList.toggle('hidden', view !== 'options');
    if (els.volChartMain) els.volChartMain.classList.toggle('hidden', view !== 'vol-chart');
    if (els.scannerMain) els.scannerMain.classList.toggle('hidden', view !== 'scanner');
    if (els.strategiesMain) els.strategiesMain.classList.toggle('hidden', view !== 'strategies');
    if (els.newsMain) els.newsMain.classList.toggle('hidden', view !== 'news');
    if (els.fundMain) els.fundMain.classList.toggle('hidden', view !== 'fundamentals');
    if (els.infoMain) els.infoMain.classList.toggle('hidden', view !== 'info');
    if (els.tsMain) els.tsMain.classList.toggle('hidden', view !== 'ts');
    if (els.tapeToolbar) els.tapeToolbar.classList.toggle('hidden', view === 'options' || view === 'vol-chart' || view === 'scanner' || view === 'strategies' || view === 'ts' || view === 'news' || view === 'fundamentals' || view === 'info');

    syncOptionsWatch();
    syncStrategiesWatch();
    if (view === 'info' && typeof updateInfoLiveStats === 'function') updateInfoLiveStats();

    if (view === 'tape') {
      if (tapeDirty) {
        tapeDirty = false;
        renderTapeFull(true);
      }
    } else if (view === 'rh') {
      renderRhTable();
    } else if (view === 'options') {
      const targetSym = quoteBoxSymbol
        || optChainSymbol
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
      syncOptionsWatch();
    syncStrategiesWatch();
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
    } else if (view === 'strategies') {
      stratUnreadAlerts = 0;
      updateStrategiesBadge();
      if (stratDefs.length && Object.keys(stratResults).length) {
        renderStrategiesView();
      }
      if (!stratLoaded || !stratDefs.length) {
        loadStrategiesData();
      } else {
        renderStrategiesView();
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
      totalSize: alert.size,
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
    let unrenderedMatch = false;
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
      if (tagDomRow(strId)) {
        matchedAnyDomRow = true;
      } else if (print) {
        unrenderedMatch = true;
      }
    }

    // Fallback match by contract + timestamp when REST flow-alerts omit tradeIds
    if (!matchedAnyPrint && alert.optionChain && alert.timestamp) {
      for (const p of rawPrints) {
        if (p.optionChain === alert.optionChain && Math.abs((p.timestamp || 0) - alert.timestamp) <= 3000) {
          p.rh = rhInfo;
          rhTradeMap.set(String(p.id), rhInfo);
          matchedAnyPrint = true;
          if (tagDomRow(String(p.id))) {
            matchedAnyDomRow = true;
          } else {
            unrenderedMatch = true;
          }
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
    } else if (!batchMode && (insertedToTape || unrenderedMatch || (matchedAnyDomRow && prefs.rhOnly))) {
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
      if (els.optSpotNbbo) els.optSpotNbbo.innerHTML = '';
      return;
    }
    els.optSpotSym.textContent = optChainSymbol;
    const spot = getOptSpotPrice();
    els.optSpotPrice.textContent = spot !== null ? spot.toFixed(2) : '—';

    let chg = null;
    let pct = null;
    const hasQb = Boolean(quoteBoxData && quoteBoxData.symbol === optChainSymbol);
    const prevCl = hasQb && Number.isFinite(Number(quoteBoxData.prevClose)) && Number(quoteBoxData.prevClose) > 0
      ? Number(quoteBoxData.prevClose)
      : (Number.isFinite(Number(prevCloses[optChainSymbol])) && Number(prevCloses[optChainSymbol]) > 0 ? Number(prevCloses[optChainSymbol]) : null);
    if (spot !== null && prevCl !== null) {
      chg = spot - prevCl;
      pct = (chg / prevCl) * 100;
    } else if (hasQb && Number.isFinite(Number(quoteBoxData.change))) {
      chg = Number(quoteBoxData.change);
      pct = Number.isFinite(Number(quoteBoxData.changePct)) ? Number(quoteBoxData.changePct) : null;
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

    if (els.optSpotNbbo) {
      if (hasQb && (quoteBoxData.bid !== null && quoteBoxData.bid !== undefined || quoteBoxData.ask !== null && quoteBoxData.ask !== undefined)) {
        const bidStr = fmtOptNum(quoteBoxData.bid, 2);
        const askStr = fmtOptNum(quoteBoxData.ask, 2);
        const bsHtml = quoteBoxData.bidSize !== null && quoteBoxData.bidSize !== undefined
          ? `<span class="opt-spot-sz">× ${Number(quoteBoxData.bidSize).toLocaleString()}</span>`
          : '';
        const asHtml = quoteBoxData.askSize !== null && quoteBoxData.askSize !== undefined
          ? `<span class="opt-spot-sz">× ${Number(quoteBoxData.askSize).toLocaleString()}</span>`
          : '';
        els.optSpotNbbo.innerHTML =
          `<span class="opt-spot-nbbo-side"><span class="opt-spot-lbl">BID</span><span class="opt-spot-bid">${bidStr}</span>${bsHtml}</span>` +
          `<span class="opt-spot-nbbo-side"><span class="opt-spot-lbl">ASK</span><span class="opt-spot-ask">${askStr}</span>${asHtml}</span>`;
      } else {
        els.optSpotNbbo.innerHTML = '';
      }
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

  // ==================== UNIFIED CONTINUOUS TRUE TRADING-DAY IV (TD IV) ENGINE ====================
  // Empirical weights (3Y SPY + 502 stocks): Weekday 1.00 (0.33 ovn + 0.67 RTH), Weekend 0.10, Holiday 0.10, Half-day 0.60
  const CLIENT_US_HOLIDAYS = new Set([
    '2025-01-01','2025-01-20','2025-02-17','2025-04-18','2025-05-26','2025-06-19','2025-07-04','2025-09-01','2025-11-27','2025-12-25',
    '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
    '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24'
  ]);
  const CLIENT_US_HALF_DAYS = new Set([
    '2025-07-03','2025-11-28','2025-12-24','2026-11-27','2026-12-24','2027-11-26'
  ]);
  // 50-day SPY empirical remaining intraday RTH variance curve (09:30 -> 16:00 ET, 27 knots)
  const CLIENT_INTRADAY_KNOTS = [
    [570,1.0000],[585,0.8848],[600,0.8026],[615,0.7202],[630,0.6642],[645,0.6091],
    [660,0.5581],[675,0.5182],[690,0.4826],[705,0.4485],[720,0.4198],[735,0.3886],
    [750,0.3621],[765,0.3333],[780,0.3014],[795,0.2802],[810,0.2634],[825,0.2441],
    [840,0.2232],[855,0.1936],[870,0.1698],[885,0.1460],[900,0.1223],[915,0.0976],
    [930,0.0791],[945,0.0596],[960,0.0000]
  ];
  const CLIENT_ET_PARTS_FMT = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  let optTdIvEnabled = false;
  try { optTdIvEnabled = localStorage.getItem('ot_opt_td_iv') === '1'; } catch {}

  function getClientEtClock(nowMs = Date.now()) {
    const ps = CLIENT_ET_PARTS_FMT.formatToParts(new Date(nowMs));
    const m = {};
    for (const p of ps) if (p.type !== 'literal') m[p.type] = p.value;
    const h = Number(m.hour) === 24 ? 0 : Number(m.hour || 0);
    const min = Number(m.minute || 0);
    const sec = Number(m.second || 0);
    const dateStr = `${m.year}-${m.month}-${m.day}`;
    const [yy, mm, dd] = dateStr.split('-').map(Number);
    const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
    const isTrading = dow >= 1 && dow <= 5 && !CLIENT_US_HOLIDAYS.has(dateStr);
    return { dateStr, minutes: h * 60 + min + sec / 60, isTrading, isHalf: CLIENT_US_HALF_DAYS.has(dateStr) };
  }

  const CLIENT_INDEX_ETF_SET = new Set([
    'SPY', 'QQQ', 'IWM', 'DIA', 'SPX', 'SPXW', 'NDX', 'RUT', 'XSP', 'VIX', 'OEX', 'XEO',
    'TLT', 'IEF', 'HYG', 'LQD', 'GLD', 'SLV', 'GDX', 'USO', 'UNG', 'EEM', 'EFA', 'FXI', 'KWEB',
    'SMH', 'XLF', 'XLE', 'XLK', 'XLV', 'XLI', 'XLU', 'XLP', 'XLY', 'XLB', 'XLRE', 'XLC',
    'XBI', 'IBB', 'ARKK', 'KRE', 'OIH', 'XRT', 'XHB', 'ITB', 'JETS',
    'TQQQ', 'SQQQ', 'UVXY', 'VXX', 'SVXY', 'SOXL', 'SOXS', 'BITO', 'IBIT', 'FBTC', 'ETHA'
  ]);

  const CLIENT_INTRADAY_KNOTS_STOCK = [
    [570, 1.0000], [585, 0.7373], [600, 0.6346], [615, 0.5475], [630, 0.4905],
    [645, 0.4450], [660, 0.4028], [675, 0.3673], [690, 0.3362], [705, 0.3116],
    [720, 0.2880], [735, 0.2640], [750, 0.2426], [765, 0.2223], [780, 0.2052],
    [795, 0.1895], [810, 0.1770], [825, 0.1623], [840, 0.1494], [855, 0.1328],
    [870, 0.1209], [885, 0.1039], [900, 0.0901], [915, 0.0735], [930, 0.0600],
    [945, 0.0463], [960, 0.0000]
  ];

  function getClientTdIvCurve(symbol = optChainSymbol) {
    const s = String(symbol || '').trim().toUpperCase().replace(/^\^/, '');
    if (!s || CLIENT_INDEX_ETF_SET.has(s)) return 'index';
    return 'stock';
  }

  function getClientIntradayRemShare(nowMs = Date.now(), curve = 'index') {
    const et = getClientEtClock(nowMs);
    if (!et.isTrading) return 0;
    const openMin = 570;
    const closeMin = et.isHalf ? 780 : 960;
    if (et.minutes <= openMin) return 1.0;
    if (et.minutes >= closeMin) return 0.0;
    const mapped = et.isHalf ? openMin + ((et.minutes - openMin) / (closeMin - openMin)) * 390 : et.minutes;
    const knots = curve === 'stock' ? CLIENT_INTRADAY_KNOTS_STOCK : CLIENT_INTRADAY_KNOTS;
    for (let i = 0; i < knots.length - 1; i++) {
      const [m0, r0] = knots[i];
      const [m1, r1] = knots[i + 1];
      if (mapped >= m0 && mapped <= m1) {
        return r0 + ((mapped - m0) / (m1 - m0)) * (r1 - r0);
      }
    }
    return 0;
  }

  function getClientHoliday30Info(todayIso) {
    const [y, m, d] = todayIso.split('-').map(Number);
    const startUtc = Date.UTC(y, m - 1, d);
    let norm = 0, act = 0, lost = 0;
    for (let k = 1; k <= 30; k++) {
      const dt = new Date(startUtc + k * 86400000);
      const dow = dt.getUTCDay();
      if (dow === 0 || dow === 6) { norm += 0.10; act += 0.10; continue; }
      norm += 1.00;
      const iso = dt.toISOString().slice(0, 10);
      if (CLIENT_US_HOLIDAYS.has(iso)) { act += 0.10; lost += 1.0; }
      else if (CLIENT_US_HALF_DAYS.has(iso)) { act += 0.60; lost += 0.5; }
      else { act += 1.00; }
    }
    const mult = (norm > 0 && act > 0) ? Math.sqrt(norm / act) : 1;
    return { mult, lost: Number(lost.toFixed(1)), adjPct: Number(((mult - 1) * 100).toFixed(1)) };
  }

  function getClientExpiryTdIvInfo(expiryIso, nowMs = Date.now(), symbol = optChainSymbol) {
    const curve = getClientTdIvCurve(symbol);
    if (!expiryIso || !/^\d{4}-\d{2}-\d{2}$/.test(expiryIso)) {
      return { mult: 1, calDays: 0, effVarDays: 0, holDaysLost: 0, is0dte: false, curve };
    }
    const et = getClientEtClock(nowMs);
    const todayIso = et.dateStr;
    const [ey, em, ed] = expiryIso.split('-').map(Number);
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const startUtc = Date.UTC(ty, tm - 1, td);
    const wholeCalDays = Math.round((Date.UTC(ey, em - 1, ed) - startUtc) / 86400000);
    if (wholeCalDays < 0) return { mult: 1, calDays: 0, effVarDays: 0, holDaysLost: 0, is0dte: false, curve };

    const is0dte = wholeCalDays === 0;
    const remShare = getClientIntradayRemShare(nowMs, curve);
    const rthShare = curve === 'stock' ? 0.78 : 0.67;
    const todayIntradayWt = et.isHalf ? (0.60 * rthShare) : rthShare;
    const todayRemVar = todayIntradayWt * remShare;
    const closeMin = et.isHalf ? 780 : 960;
    const fracDayLeft = Math.max(0, (closeMin - et.minutes) / 1440);
    const calDays = is0dte ? Math.max(1 / 96, fracDayLeft) : Math.max(0.25, wholeCalDays + fracDayLeft - (closeMin - 960) / 1440);

    let effVarDays = todayRemVar;
    let holDaysLost = 0;
    if (wholeCalDays > 0) {
      for (let k = 1; k <= wholeCalDays; k++) {
        const dt = new Date(startUtc + k * 86400000);
        const dow = dt.getUTCDay();
        if (dow === 0 || dow === 6) { effVarDays += 0.10; continue; }
        const iso = dt.toISOString().slice(0, 10);
        if (CLIENT_US_HOLIDAYS.has(iso)) { effVarDays += 0.10; holDaysLost += 1.0; }
        else if (CLIENT_US_HALF_DAYS.has(iso)) { effVarDays += 0.60; holDaysLost += 0.5; }
        else { effVarDays += 1.00; }
      }
    } else {
      effVarDays = Math.max(0.015, todayRemVar);
    }

    const tCal = calDays / 365;
    const tEff = effVarDays / 262.5;
    const rawMult = (tCal > 0 && tEff > 0) ? Math.sqrt(tCal / tEff) : 1;
    const mult = Number(Math.max(0.45, Math.min(1.65, rawMult)).toFixed(4));
    return { mult, calDays: Number(calDays.toFixed(2)), effVarDays: Number(effVarDays.toFixed(2)), holDaysLost: Number(holDaysLost.toFixed(1)), is0dte, curve };
  }

  function applyOptTdIv(rawIv, expiryIso) {
    if (rawIv === null || rawIv === undefined || !Number.isFinite(Number(rawIv))) return rawIv;
    const v = Number(rawIv);
    if (!optTdIvEnabled || !expiryIso) return v;
    return v * getClientExpiryTdIvInfo(expiryIso).mult;
  }

  function updateInfoLiveStats() {
    const et = getClientEtClock();
    if (els.infoLiveRem) {
      if (!et.isTrading) {
        els.infoLiveRem.textContent = 'Closed (0%)';
      } else if (et.minutes < 570) {
        els.infoLiveRem.textContent = '100% (Pre-Open)';
      } else if (et.minutes >= (et.isHalf ? 780 : 960)) {
        els.infoLiveRem.textContent = '0% (After Close)';
      } else {
        const remIdx = getClientIntradayRemShare(Date.now(), 'index');
        const remStk = getClientIntradayRemShare(Date.now(), 'stock');
        els.infoLiveRem.textContent = `ETF ${(remIdx * 100).toFixed(1)}% · Stock ${(remStk * 100).toFixed(1)}%`;
      }
    }
    if (els.infoLiveHol) {
      const h = getClientHoliday30Info(et.dateStr);
      els.infoLiveHol.textContent = h.lost > 0 ? `+${h.adjPct}% (${h.lost}d off)` : 'None (1.00×)';
    }
  }

  function formatStratOptIv(rawIv, expiryIso, ticker) {
    if (rawIv === null || rawIv === undefined || !Number.isFinite(Number(rawIv))) {
      return { text: '-', title: '', dispIv: null };
    }
    const raw = Number(rawIv);
    if (!optTdIvEnabled || !expiryIso) {
      return {
        text: `${raw.toFixed(1)}%`,
        title: `Raw UW Calendar IV ${raw.toFixed(1)}% (turn on TD IV to adjust for weekends/holidays & intraday decay)`,
        dispIv: raw
      };
    }
    const tdInfo = getClientExpiryTdIvInfo(expiryIso, Date.now(), ticker);
    const disp = raw * tdInfo.mult;
    const curveLbl = tdInfo.curve === 'stock' ? 'Single-Stock curve' : 'Index/ETF curve';
    return {
      text: `${disp.toFixed(1)}%`,
      title: `TD IV ${disp.toFixed(1)}% · Raw UW IV ${raw.toFixed(1)}% (${tdInfo.effVarDays} eff var d / ${tdInfo.calDays} cal d · ×${tdInfo.mult.toFixed(3)} · ${curveLbl})`,
      dispIv: disp
    };
  }

  function syncOptTdIvButton() {
    for (const btn of [els.btnOptTdIv, els.btnStratTdIv]) {
      if (!btn) continue;
      btn.classList.toggle('active', optTdIvEnabled);
      btn.textContent = optTdIvEnabled ? 'TD IV: ON' : 'TD IV: OFF';
    }
  }
  function toggleTdIvMode() {
    optTdIvEnabled = !optTdIvEnabled;
    try { localStorage.setItem('ot_opt_td_iv', optTdIvEnabled ? '1' : '0'); } catch {}
    syncOptTdIvButton();
    renderOptTermRibbon();
    renderOptTableBody();
    if (typeof renderStrategiesTable === 'function') renderStrategiesTable();
  }
  syncOptTdIvButton();
  if (els.btnOptTdIv) els.btnOptTdIv.addEventListener('click', toggleTdIvMode);
  if (els.btnStratTdIv) els.btnStratTdIv.addEventListener('click', toggleTdIvMode);
  function switchInfoSection(sec) {
    const target = sec || 'playbook';
    document.querySelectorAll('.info-subtab').forEach(btn => {
      const active = btn.dataset.infoSec === target;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.info-panel').forEach(panel => {
      panel.classList.toggle('active', panel.dataset.infoPanel === target);
    });
    const scrollEl = els.infoMain?.querySelector('.info-scroll');
    if (scrollEl) scrollEl.scrollTop = 0;
  }
  document.querySelectorAll('.info-subtab').forEach(btn => {
    btn.addEventListener('click', () => switchInfoSection(btn.dataset.infoSec));
  });
  if (els.btnOptTdIvInfo) {
    els.btnOptTdIvInfo.addEventListener('click', () => {
      switchView('info');
      switchInfoSection('tdiv');
    });
  }
  if (els.tabInfo) {
    els.tabInfo.addEventListener('click', () => switchView('info'));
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
      const rawIv = (e.atmIv !== null && e.atmIv !== undefined) ? Number(e.atmIv) : null;
      const dispIv = rawIv !== null ? applyOptTdIv(rawIv, e.expiry) : null;
      const ivStr = dispIv !== null ? dispIv.toFixed(2) : '—';
      const hasChg = e.atmIvChg !== null && e.atmIvChg !== undefined && Number.isFinite(Number(e.atmIvChg));
      const chgNum = hasChg ? applyOptTdIv(Number(e.atmIvChg), e.expiry) : null;
      const chgStr = hasChg ? `${chgNum > 0 ? '+' : ''}${chgNum.toFixed(2)}` : '—';
      const chgCls = !hasChg || Math.abs(chgNum) < 0.005 ? 'flat' : (chgNum > 0 ? 'pos' : 'neg');
      const prevStr = e.prevAtmIv !== null && e.prevAtmIv !== undefined ? ` (Prev: ${applyOptTdIv(Number(e.prevAtmIv), e.expiry).toFixed(2)}%)` : '';
      const tdInfo = optTdIvEnabled ? getClientExpiryTdIvInfo(e.expiry) : null;
      const tdTip = (optTdIvEnabled && rawIv !== null && tdInfo)
        ? ` · TD IV ${ivStr}% vs Raw Cal IV ${rawIv.toFixed(2)}% (${tdInfo.effVarDays} eff d / ${tdInfo.calDays} cal d)`
        : '';
      return `
        <button type="button" class="opt-term-chip ${isOpen ? 'open' : ''}" data-opt-chip="${escHtml(e.expiry)}" title="${escHtml(e.expiry)} (${e.dte}d) · ATM IV ${ivStr}% · Chg ${chgStr}${prevStr}${tdTip}">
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

  function formatOptCellText(colKey, sideData, expiry = '') {
    if (!sideData) return '';
    const v = sideData[colKey];
    switch (colKey) {
      case 'oi':
      case 'askVol':
      case 'bidVol':
      case 'sweepVol':
      case 'multiVol':
        return v > 0 ? Number(v).toLocaleString() : '';
      case 'oiChg':
        if (v === null || v === undefined || v === 0) return '';
        return `${v > 0 ? '+' : ''}${Number(v).toLocaleString()}`;
      case 'volume':
        return v > 0 ? Number(v).toLocaleString() : '';
      case 'volOi':
        return (v !== null && v !== undefined && v > 0) ? `${Number(v).toFixed(2)}x` : '';
      case 'premium':
        return v > 0 ? fmtPremium(v) : '';
      case 'bid':
      case 'mid':
      case 'ask':
      case 'last':
      case 'highPrice':
      case 'lowPrice':
      case 'avgPrice':
      case 'spread':
        return (v !== null && v !== undefined && Number.isFinite(Number(v)) && (colKey === 'mid' || Number(v) > 0))
          ? Number(v).toFixed(2)
          : '';
      case 'iv': {
        if (v === null || v === undefined || !Number.isFinite(Number(v))) return '';
        const disp = applyOptTdIv(Number(v), expiry);
        return Number(disp).toFixed(2);
      }
      case 'delta':
        return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Math.abs(Number(v)).toFixed(2) : '';
      case 'gamma':
      case 'theta':
      case 'vega':
      case 'rho':
      case 'charm':
      case 'vanna':
        return (v !== null && v !== undefined && Number.isFinite(Number(v))) ? Number(v).toFixed(3) : '';
      default:
        return '';
    }
  }

  function formatOptCell(colKey, sideData, { isItm = false, hotThreshold = 250, optionSymbol = '', contractLabel = '', side = '', expiry = '' } = {}) {
    const itmCls = isItm ? ' opt-itm' : '';
    const dataAttrs = side ? ` data-opt-side="${side}" data-opt-col="${escHtml(colKey)}"` : '';
    if (!sideData) {
      return `<td class="opt-muted${itmCls}"${dataAttrs}></td>`;
    }
    const v = sideData[colKey];
    const txt = formatOptCellText(colKey, sideData, expiry);
    if (colKey === 'iv' && optTdIvEnabled && expiry && v !== null && v !== undefined && Number.isFinite(Number(v))) {
      const tdInfo = getClientExpiryTdIvInfo(expiry);
      const curveLbl = tdInfo.curve === 'stock' ? 'Single-Stock curve' : 'Index/ETF curve';
      const tip = `TD IV ${txt}% · Raw Cal IV ${Number(v).toFixed(2)}% (${tdInfo.effVarDays} eff var d / ${tdInfo.calDays} cal d · ×${tdInfo.mult.toFixed(3)} · ${curveLbl})`;
      return `<td class="${itmCls.trim()}"${dataAttrs} title="${escHtml(tip)}">${txt}</td>`;
    }
    if (colKey === 'oiChg') {
      if (v === null || v === undefined || v === 0) return `<td class="opt-muted${itmCls}"${dataAttrs}></td>`;
      const cCls = v > 0 ? ' opt-pos' : ' opt-neg';
      return `<td class="${(itmCls + cCls).trim()}"${dataAttrs}>${txt}</td>`;
    }
    if (colKey === 'volume') {
      if (!v || v <= 0) return `<td class="${itmCls.trim()}"${dataAttrs}></td>`;
      const osi = sideData.optionSymbol || optionSymbol || '';
      const volCls = v >= hotThreshold ? ' opt-vol-hot' : ' opt-vol-active';
      const selCls = (osi && osi === optTradesContract) ? ' opt-vol-selected' : '';
      const clickCls = osi ? ' opt-vol-clickable' : '';
      const attrs = osi ? ` data-opt-vol-sym="${escHtml(osi)}" data-opt-vol-label="${escHtml(contractLabel)}" title="Click to view individual trades for ${escHtml(contractLabel || osi)}"` : '';
      return `<td class="${(itmCls + volCls + clickCls + selCls).trim()}"${dataAttrs}${attrs}>${txt}</td>`;
    }
    return `<td class="${itmCls.trim()}"${dataAttrs}>${txt}</td>`;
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
      const expChgNum = hasExpChg ? applyOptTdIv(Number(expObj.atmIvChg), exp) : null;
      const expChgHtml = hasExpChg
        ? ` (<span style="color:${Math.abs(expChgNum) < 0.005 ? 'var(--text-dim)' : (expChgNum > 0 ? 'var(--green-tape)' : 'var(--red-tape)')};">${expChgNum > 0 ? '+' : ''}${expChgNum.toFixed(2)}</span>)`
        : '';
      const dispExpIv = (expObj.atmIv !== null && expObj.atmIv !== undefined) ? applyOptTdIv(Number(expObj.atmIv), exp) : null;
      const expTdInfo = optTdIvEnabled ? getClientExpiryTdIvInfo(exp) : null;
      const expCurveLbl = expTdInfo?.curve === 'stock' ? 'Single-Stock curve' : 'Index/ETF curve';
      const expIvTitle = (optTdIvEnabled && dispExpIv !== null && expTdInfo)
        ? ` title="TD IV ${dispExpIv.toFixed(2)}% · Raw Cal IV ${Number(expObj.atmIv).toFixed(2)}% (${expTdInfo.effVarDays} eff var d / ${expTdInfo.calDays} cal d · ${expCurveLbl})"`
        : '';
      const ivChip = dispExpIv !== null
        ? `<span><span class="opt-exp-stat-lbl">${optTdIvEnabled ? 'TD IV:' : 'IV:'}</span><span class="opt-exp-stat-val iv" data-opt-exp-iv="${escHtml(exp)}"${expIvTitle}>${dispExpIv.toFixed(2)}%${expChgHtml}</span></span>`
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
          contractLabel: `${strikeTxt} C`,
          side: 'call',
          expiry: exp
        })).join('');
        const pCells = putCols.map(c => formatOptCell(c.key, s.put, {
          isItm: putItm,
          hotThreshold,
          optionSymbol: putOsi,
          contractLabel: `${strikeTxt} P`,
          side: 'put',
          expiry: exp
        })).join('');
        rowsHtml.push(`<tr class="${rowCls}" data-opt-exp="${escHtml(exp)}" data-opt-strike="${Number(s.strike)}">${cCells}<td class="opt-strike-cell">${escHtml(strikeTxt)}</td>${pCells}</tr>`);
      }
    }

    els.optTbody.innerHTML = rowsHtml.join('');
    renderOptTermRibbon();
    updateOptSpotBar();
  }

  let liveWs = null;
  let lastOptWatchSig = '';

  function updateOptLiveBadge(isLive) {
    if (!els.optLiveBadge) return;
    if (!optChainSymbol || activeView !== 'options') {
      els.optLiveBadge.classList.add('hidden');
      return;
    }
    els.optLiveBadge.classList.remove('hidden');
    els.optLiveBadge.classList.toggle('paused', !isLive);
    els.optLiveBadge.textContent = isLive ? '● LIVE WS' : '○ WS OFF';
  }

  function syncOptionsWatch(force = false) {
    const shouldStream = activeView === 'options' && Boolean(optChainSymbol) && !document.hidden;
    const sym = shouldStream ? optChainSymbol : null;
    const expiries = shouldStream ? Array.from(optExpandedExpiries).sort() : [];
    const sig = JSON.stringify({ sym, expiries });
    if (!force && sig === lastOptWatchSig) return;
    if (!liveWs || liveWs.readyState !== WebSocket.OPEN) {
      updateOptLiveBadge(false);
      return;
    }
    lastOptWatchSig = sig;
    try {
      liveWs.send(JSON.stringify({ type: 'options-watch', symbol: sym, expiries }));
    } catch {}
    if (!shouldStream) updateOptLiveBadge(false);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureStreamAlive('visibility');
    }
    syncOptionsWatch();
    syncStrategiesWatch();
  });

  function flashOptCell(td, deltaVal) {
    if (!td || !Number.isFinite(deltaVal) || deltaVal === 0) return;
    const cls = deltaVal > 0 ? 'opt-cell-flash-up' : 'opt-cell-flash-down';
    td.classList.remove('opt-cell-flash-up', 'opt-cell-flash-down');
    void td.offsetWidth; // restart animation
    td.classList.add(cls);
  }

  function applyOptionsChainBatch(msg) {
    if (!msg || !optChainSymbol || msg.symbol !== optChainSymbol) return;
    const contracts = Array.isArray(msg.contracts) ? msg.contracts : [];
    const terms = Array.isArray(msg.terms) ? msg.terms : [];

    // 1. Patch per-contract quotes, greeks, and volume in memory + in-place DOM
    if (contracts.length > 0 && els.optTbody) {
      const flashCols = new Set(['bid', 'ask', 'mid', 'last', 'iv']);
      for (const patch of contracts) {
        const exp = patch.expiry;
        const chain = optLoadedChains.get(exp);
        if (!chain || !Array.isArray(chain.strikes)) continue;
        const strikeNum = Number(patch.strike);
        const rowObj = chain.strikes.find(s => Math.abs(Number(s.strike) - strikeNum) < 1e-6);
        if (!rowObj) continue;
        const sideKey = patch.type === 'CALL' ? 'call' : (patch.type === 'PUT' ? 'put' : null);
        if (!sideKey) continue;
        if (!rowObj[sideKey]) rowObj[sideKey] = { optionSymbol: patch.optionSymbol || null };
        const side = rowObj[sideKey];
        const changedKeys = [];
        const prevVals = {};

        const applyField = (k, val) => {
          if (val === undefined || val === null) return;
          if (side[k] !== val) {
            prevVals[k] = side[k];
            side[k] = val;
            changedKeys.push(k);
          }
        };

        applyField('bid', patch.bid);
        applyField('ask', patch.ask);
        applyField('last', patch.last);
        applyField('iv', patch.iv);
        applyField('delta', patch.delta);
        applyField('gamma', patch.gamma);
        applyField('theta', patch.theta);
        applyField('vega', patch.vega);
        applyField('rho', patch.rho);
        applyField('charm', patch.charm);
        applyField('vanna', patch.vanna);
        applyField('oi', patch.oi);
        applyField('oiChg', patch.oiChg);
        applyField('askVol', patch.askVol);
        applyField('bidVol', patch.bidVol);
        applyField('sweepVol', patch.sweepVol);
        applyField('multiVol', patch.multiVol);
        applyField('premium', patch.premium);
        applyField('avgPrice', patch.avgPrice);
        applyField('highPrice', patch.highPrice);
        applyField('lowPrice', patch.lowPrice);

        if (patch.volume !== undefined && patch.volume !== null) {
          applyField('volume', patch.volume);
        } else if (patch.tradeSize > 0) {
          applyField('volume', (Number(side.volume) || 0) + Number(patch.tradeSize));
        }

        // Recompute derived mid, spread, and volOi when underlying inputs changed
        if (patch.bid !== undefined || patch.ask !== undefined || patch.last !== undefined) {
          const b = Number(side.bid);
          const a = Number(side.ask);
          const l = Number(side.last);
          let nextMid = side.mid;
          if (Number.isFinite(b) && Number.isFinite(a) && (b > 0 || a > 0)) {
            nextMid = Number(((b + a) / 2).toFixed(2));
          } else if (Number.isFinite(l) && l > 0) {
            nextMid = Number(l.toFixed(2));
          }
          applyField('mid', nextMid);
          if (Number.isFinite(b) && Number.isFinite(a)) {
            applyField('spread', Number(Math.max(0, a - b).toFixed(2)));
          }
        }
        if ((patch.volume !== undefined || patch.tradeSize > 0 || patch.oi !== undefined) && Number(side.oi) > 0) {
          applyField('volOi', Number(((Number(side.volume) || 0) / Number(side.oi)).toFixed(2)));
        }

        if (changedKeys.length === 0 || !optExpandedExpiries.has(exp)) continue;

        const tr = els.optTbody.querySelector(`tr.opt-strike-row[data-opt-exp="${CSS.escape(exp)}"][data-opt-strike="${strikeNum}"]`);
        if (!tr) continue;
        for (const colKey of changedKeys) {
          const td = tr.querySelector(`td[data-opt-side="${sideKey}"][data-opt-col="${CSS.escape(colKey)}"]`);
          if (!td) continue;
          const nextText = formatOptCellText(colKey, side, exp);
          if (td.textContent !== nextText) {
            td.textContent = nextText;
            if (flashCols.has(colKey) && Number.isFinite(Number(prevVals[colKey])) && Number.isFinite(Number(side[colKey]))) {
              flashOptCell(td, Number(side[colKey]) - Number(prevVals[colKey]));
            }
          }
        }
      }
    }

    // 2. Patch per-expiry ATM IV / term structure in place
    if (terms.length > 0 && optExpiries.length > 0) {
      let termChanged = false;
      for (const t of terms) {
        const expObj = optExpiries.find(e => e.expiry === t.expiry);
        if (!expObj) continue;
        if (Number.isFinite(t.atmIv) && expObj.atmIv !== t.atmIv) {
          const prevIv = expObj.atmIv;
          expObj.atmIv = t.atmIv;
          if (Number.isFinite(Number(expObj.prevAtmIv))) {
            expObj.atmIvChg = Number((t.atmIv - Number(expObj.prevAtmIv)).toFixed(2));
          }
          termChanged = true;
          const ivEl = els.optTbody?.querySelector(`[data-opt-exp-iv="${CSS.escape(t.expiry)}"]`);
          if (ivEl) {
            const hasChg = expObj.atmIvChg !== null && expObj.atmIvChg !== undefined && Number.isFinite(Number(expObj.atmIvChg));
            const chgNum = hasChg ? applyOptTdIv(Number(expObj.atmIvChg), t.expiry) : null;
            const chgHtml = hasChg
              ? ` (<span style="color:${Math.abs(chgNum) < 0.005 ? 'var(--text-dim)' : (chgNum > 0 ? 'var(--green-tape)' : 'var(--red-tape)')};">${chgNum > 0 ? '+' : ''}${chgNum.toFixed(2)}</span>)`
              : '';
            const dispIv = applyOptTdIv(Number(t.atmIv), t.expiry);
            ivEl.innerHTML = `${dispIv.toFixed(2)}%${chgHtml}`;
            if (Number.isFinite(prevIv)) flashOptCell(ivEl, t.atmIv - prevIv);
          }
        }
      }
      if (termChanged) renderOptTermRibbon();
    }
  }

  async function loadExpiryChain(expiry, { forceRefresh = false } = {}) {
    if (!optChainSymbol || !expiry) return;
    const targetSym = optChainSymbol;
    if (!forceRefresh && optLoadedChains.has(expiry)) {
      renderOptTableBody();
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
        syncOptionsWatch();
      }
    }
  }

  async function toggleOptExpiry(expiry, { scrollIntoView = false } = {}) {
    if (!expiry) return;
    if (optExpandedExpiries.has(expiry)) {
      optExpandedExpiries.delete(expiry);
      renderOptTableBody();
      syncOptionsWatch();
      return;
    }
    optExpandedExpiries.add(expiry);
    syncOptionsWatch();
    await loadExpiryChain(expiry);
    if (scrollIntoView) {
      const row = els.optTbody?.querySelector(`tr.opt-exp-row[data-opt-exp="${CSS.escape(expiry)}"]`);
      if (row) row.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function loadOptionsSymbol(rawSymbol, { forceRefresh = false, targetExpiry = '' } = {}) {
    const sym = sanitizeSymbol(rawSymbol);
    if (!sym) return;
    const seq = ++optReqSeq;
    const symChanged = sym !== optChainSymbol;
    optChainSymbol = sym;
    if (els.optSymInput) els.optSymInput.value = sym;
    if (symChanged) {
      optExpiries = [];
      optExpandedExpiries.clear();
      optLoadedChains.clear();
      optLoadingExpiries.clear();
    }
    if (els.optLoadingBadge) els.optLoadingBadge.classList.remove('hidden');
    renderOptTableHeader();
    updateOptSpotBar();
    syncOptionsWatch(true);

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

      const desiredExp = targetExpiry && optExpiries.some(e => e.expiry === targetExpiry)
        ? targetExpiry
        : (optExpiries[0]?.expiry || '');

      if (desiredExp && (optExpandedExpiries.size === 0 || (targetExpiry && !optExpandedExpiries.has(desiredExp)))) {
        optExpandedExpiries.add(desiredExp);
        renderOptTableBody();
        syncOptionsWatch(true);
        await loadExpiryChain(desiredExp, { forceRefresh });
      } else if (forceRefresh && optExpandedExpiries.size > 0) {
        renderOptTableBody();
        syncOptionsWatch(true);
        for (const exp of Array.from(optExpandedExpiries)) {
          if (seq !== optReqSeq) return;
          await loadExpiryChain(exp, { forceRefresh: true });
        }
      } else {
        renderOptTableBody();
        syncOptionsWatch(true);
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

  // Live Feed Stream Connection (WebSocket with Heartbeat, Watchdog & HTTP Delta Fallback)
  let lastLiveMsgTs = Date.now();
  let isPollingDelta = false;
  let wsConnected = false;
  let wsInitReceived = false;
  let wsReconnectTimer = null;
  let wsReconnectAttempt = 0;
  let wsPingProbeTimer = null;

  async function pollDelta(force = false) {
    if (isPollingDelta || serverConfig.feedPaused) return;
    if (!force && wsConnected && (Date.now() - lastLiveMsgTs < 25000)) return;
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
  setInterval(() => pollDelta(false), 30000);

  function scheduleStreamReconnect(immediate = false) {
    if (wsReconnectTimer) {
      if (!immediate) return;
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    const delayMs = immediate
      ? 50
      : Math.min(15000, 1000 * Math.pow(2, Math.min(wsReconnectAttempt, 4)));
    if (!immediate) wsReconnectAttempt++;
    wsReconnectTimer = setTimeout(() => {
      wsReconnectTimer = null;
      connectStream(true);
    }, delayMs);
  }

  function forceReconnectStream(reason) {
    clearTimeout(wsPingProbeTimer);
    wsPingProbeTimer = null;
    const prev = liveWs;
    liveWs = null;
    wsConnected = false;
    if (prev) {
      try { prev.onopen = prev.onmessage = prev.onerror = prev.onclose = null; } catch {}
      try { prev.close(); } catch {}
    }
    wsReconnectAttempt = 0;
    pollDelta(true);
    scheduleStreamReconnect(true);
  }

  function ensureStreamAlive(reason = 'watchdog') {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (!liveWs || liveWs.readyState === WebSocket.CLOSED || liveWs.readyState === WebSocket.CLOSING) {
      forceReconnectStream(reason);
      return;
    }
    if (liveWs.readyState === WebSocket.CONNECTING) {
      // Stuck connecting for >12s
      if (Date.now() - lastLiveMsgTs > 12000) {
        forceReconnectStream(`${reason}-stuck-connecting`);
      }
      return;
    }
    const silenceMs = Date.now() - lastLiveMsgTs;
    // Server broadcasts status every 2s; >20s silence on a visible tab means half-open socket
    if (silenceMs > 20000) {
      forceReconnectStream(`${reason}-stale`);
      return;
    }
    // On tab wake or network restore, probe liveness if quiet >6s
    if ((reason === 'visibility' || reason === 'online') && silenceMs > 6000) {
      const sentAt = lastLiveMsgTs;
      try {
        liveWs.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      } catch {
        forceReconnectStream(`${reason}-send-failed`);
        return;
      }
      clearTimeout(wsPingProbeTimer);
      wsPingProbeTimer = setTimeout(() => {
        wsPingProbeTimer = null;
        if (lastLiveMsgTs === sentAt) {
          forceReconnectStream(`${reason}-pong-timeout`);
        }
      }, 3000);
    }
  }

  // Watchdog: every 5s while tab is visible, detect silent/half-open WS drops and auto-reconnect
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      ensureStreamAlive('watchdog');
    }
  }, 5000);

  window.addEventListener('online', () => {
    ensureStreamAlive('online');
  });

  function connectStream(force = false) {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    if (!force && liveWs && (liveWs.readyState === WebSocket.OPEN || liveWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (liveWs) {
      const old = liveWs;
      liveWs = null;
      try { old.onopen = old.onmessage = old.onerror = old.onclose = null; } catch {}
      try { old.close(); } catch {}
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${location.host}/stream`);
    liveWs = sock;
    lastLiveMsgTs = Date.now();

    sock.onopen = () => {
      if (liveWs !== sock) {
        try { sock.close(); } catch {}
        return;
      }
      wsConnected = true;
      wsReconnectAttempt = 0;
      lastLiveMsgTs = Date.now();
      clearTimeout(wsPingProbeTimer);
      wsPingProbeTimer = null;
      syncOptionsWatch(true);
      syncStrategiesWatch(true);
    };

    sock.onmessage = (ev) => {
      if (liveWs !== sock) return;
      lastLiveMsgTs = Date.now();
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'pong') return;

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
          syncOptionsWatch(true);
          syncStrategiesWatch(true);
        } else if (msg.type === 'options-watch-ack') {
          updateOptLiveBadge(Boolean(msg.live && activeView === 'options' && optChainSymbol && msg.symbol === optChainSymbol));
        } else if (msg.type === 'options-chain-batch') {
          applyOptionsChainBatch(msg);
        } else if (msg.type === 'strategies-watch-ack') {
          updateStratLiveBadge(Boolean(msg.live && activeView === 'strategies' && !stratPlaybookOpen && !stratXrayOpen && msg.count > 0));
        } else if (msg.type === 'strategies-live-batch') {
          applyStrategiesLiveBatch(msg);
        } else if (msg.type === 'alert') {
          ingestAlert(msg.alert, msg.matchedTradeIds);
        } else if (msg.type === 'move-alert') {
          if (msg.alert && msg.alert.symbol) {
            activateMoveAlert(msg.alert);
          }
        } else if (msg.type === 'move-alert-ack') {
          const syms = Array.isArray(msg.symbols) ? msg.symbols : [];
          clearMoveAlertSymbols(syms);
        } else if (msg.type === 'news') {
          ingestNewsItem(msg.item);
        } else if (msg.type === 'strategy-update') {
          handleStrategyUpdateMsg(msg);
        } else if (msg.type === 'strategy-settings') {
          if (msg.alertsEnabled) {
            stratAlertsEnabled = { ...stratAlertsEnabled, ...msg.alertsEnabled };
            if (activeView === 'strategies') renderStrategiesView();
          }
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
        } else if (msg.type === 'clear') {
          rawPrints = [];
          seenClientIds.clear();
          pausedQueue = [];
          clearAllMoveAlertsLocal();
          els.queuedCount.classList.add('hidden');
          renderDock();
          updateDockBellState();
          renderTapeFull(true);
        }
      } catch (err) {
        console.error('Error handling WebSocket message:', err);
      }
    };

    sock.onerror = () => {
      if (liveWs !== sock) return;
      pollDelta(true);
    };

    sock.onclose = () => {
      if (liveWs && liveWs !== sock) return;
      if (liveWs === sock) liveWs = null;
      wsConnected = false;
      lastOptWatchSig = '';
      updateOptLiveBadge(false);
      pollDelta(true);
      scheduleStreamReconnect(false);
    };
  }

  // Event Listeners
  els.tabTape.addEventListener('click', () => switchView('tape'));
  if (els.tabTs) els.tabTs.addEventListener('click', () => switchView('ts'));
  els.tabRh.addEventListener('click', () => switchView('rh'));
  if (els.tabOptions) els.tabOptions.addEventListener('click', () => switchView('options'));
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

  const MOVE_ALERT_FLASH_MS = 20000;
  const moveAlertTimers = new Map();

  function clearMoveAlertTimer(sym) {
    const t = moveAlertTimers.get(sym);
    if (t) {
      clearTimeout(t);
      moveAlertTimers.delete(sym);
    }
  }

  function clearAllMoveAlertsLocal() {
    for (const t of moveAlertTimers.values()) clearTimeout(t);
    moveAlertTimers.clear();
    activeMoveAlerts = {};
  }

  function clearMoveAlertSymbols(syms) {
    for (const s of syms || []) {
      clearMoveAlertTimer(s);
      delete activeMoveAlerts[s];
    }
    renderDock();
    updateDockBellState();
  }

  function scheduleMoveAlertAutoExpire(alertObj) {
    if (!alertObj || !alertObj.symbol) return;
    const sym = alertObj.symbol;
    clearMoveAlertTimer(sym);
    const elapsed = alertObj.triggeredAt ? Math.max(0, Date.now() - alertObj.triggeredAt) : 0;
    const remaining = Math.max(250, MOVE_ALERT_FLASH_MS - elapsed);
    const timer = setTimeout(() => {
      moveAlertTimers.delete(sym);
      if (activeMoveAlerts[sym] && activeMoveAlerts[sym].id === alertObj.id) {
        delete activeMoveAlerts[sym];
        renderDock();
        updateDockBellState();
      }
    }, remaining);
    moveAlertTimers.set(sym, timer);
  }

  function activateMoveAlert(alertObj, { playSound = true } = {}) {
    if (!alertObj || !alertObj.symbol) return;
    const sym = alertObj.symbol;
    const isNew = !activeMoveAlerts[sym] || activeMoveAlerts[sym].id !== alertObj.id;
    activeMoveAlerts[sym] = alertObj;
    scheduleMoveAlertAutoExpire(alertObj);
    renderDock();
    updateDockBellState();
    if (playSound && isNew) playOldPhoneRing();
  }

  function syncActiveMoveAlerts(list) {
    clearAllMoveAlertsLocal();
    const now = Date.now();
    for (const a of list || []) {
      if (!a || !a.symbol) continue;
      if (a.triggeredAt && now - a.triggeredAt >= MOVE_ALERT_FLASH_MS) continue;
      activeMoveAlerts[a.symbol] = a;
      scheduleMoveAlertAutoExpire(a);
    }
    updateDockBellState();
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

  async function ackAllMoveAlerts() {
    clearAllMoveAlertsLocal();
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
        activateMoveAlert(data.alert);
      } else {
        showToast(data?.error || `Test alert failed (HTTP ${res.status})`);
      }
    } catch {
      showToast('Failed to trigger test alert');
    }
  });

  // ==================== SCHEDULED VOLATILITY STRATEGIES TAB ====================
  let stratDefs = [];
  let stratScheduleEt = ['09:45', '12:00', '14:30'];
  let stratResults = {};
  let stratAlertsEnabled = { 'deep-contango-25d': true, 'neg-rate-coiled': true, 'pre-er-straddle': true, 'intraday-vol-iv30': true, 'cheap-time-spread': true, 'pre-er-calendar': true, 'vol-spike-calendar': true, 'macro-panic-put-credit': true };
  let stratRecentAlerts = [];
  let stratActiveId = 'deep-contango-25d';
  let stratShowAll = true;
  let stratPlaybookOpen = false;
  let stratXrayOpen = false;
  let stratXrayLoading = false;
  let stratXrayTicker = '';
  let stratXrayReport = null;
  let stratXrayError = '';
  let stratLoaded = false;
  let stratRunning = false;
  let stratUnreadAlerts = 0;
  let stratSort = { key: 'rankScore', dir: 'desc' };
  const stratExpandedKeys = new Set();

  const STRAT_LOCAL_CACHE_KEY = 'ot_strategies_cache_v1';

  function saveStrategiesLocalCache() {
    try {
      localStorage.setItem(STRAT_LOCAL_CACHE_KEY, JSON.stringify({
        defs: stratDefs,
        results: stratResults,
        alertsEnabled: stratAlertsEnabled,
        recentAlerts: stratRecentAlerts.slice(0, 60),
        savedAt: Date.now()
      }));
    } catch {}
  }

  function hydrateStrategiesLocalCache() {
    try {
      const raw = localStorage.getItem(STRAT_LOCAL_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.defs) && parsed.defs.length && !stratDefs.length) stratDefs = parsed.defs;
      if (parsed?.results && typeof parsed.results === 'object' && !Object.keys(stratResults).length) {
        stratResults = parsed.results;
      }
      if (parsed?.alertsEnabled && typeof parsed.alertsEnabled === 'object') {
        stratAlertsEnabled = { ...stratAlertsEnabled, ...parsed.alertsEnabled };
      }
      if (Array.isArray(parsed?.recentAlerts) && !stratRecentAlerts.length) {
        stratRecentAlerts = parsed.recentAlerts;
      }
    } catch {}
  }
  hydrateStrategiesLocalCache();

  function updateStrategiesBadge() {
    if (!els.tabStrategiesCount) return;
    els.tabStrategiesCount.textContent = String(stratUnreadAlerts);
    els.tabStrategiesCount.classList.toggle('hidden', stratUnreadAlerts <= 0);
  }

  function formatStratTime(ts) {
    if (!ts) return 'Never';
    try {
      const d = new Date(ts);
      const todayEt = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York' });
      const dEt = d.toLocaleDateString('en-US', { timeZone: 'America/New_York' });
      const timeStr = d.toLocaleTimeString('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit'
      });
      if (todayEt !== dEt) {
        const datePart = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
        return `${datePart} ${timeStr} ET`;
      }
      return `${timeStr} ET`;
    } catch {
      return '';
    }
  }

  function mergeStrategyResultsByRecency(existing, incoming) {
    const merged = { ...(existing || {}) };
    if (!incoming || typeof incoming !== 'object') return merged;
    for (const [sid, res] of Object.entries(incoming)) {
      if (!res || typeof res !== 'object') continue;
      const cur = merged[sid];
      const curTs = Number(cur?.ranAt) || 0;
      const incTs = Number(res.ranAt) || 0;
      if (!cur || incTs >= curTs) {
        merged[sid] = res;
      }
    }
    return merged;
  }

  function handleStrategyUpdateMsg(msg) {
    if (Array.isArray(msg.strategies) && msg.strategies.length) stratDefs = msg.strategies;
    if (msg.results && typeof msg.results === 'object' && Object.keys(msg.results).length > 0) {
      stratResults = mergeStrategyResultsByRecency(stratResults, msg.results);
    }
    if (msg.alertsEnabled) stratAlertsEnabled = { ...stratAlertsEnabled, ...msg.alertsEnabled };
    if (Array.isArray(msg.recentAlerts)) {
      stratRecentAlerts = msg.recentAlerts;
    }
    if (stratDefs.length > 0) stratLoaded = true;
    stratRunning = false;
    saveStrategiesLocalCache();

    const fresh = Array.isArray(msg.newAlerts) ? msg.newAlerts : [];
    if (fresh.length > 0) {
      if (activeView !== 'strategies') {
        stratUnreadAlerts += fresh.length;
        updateStrategiesBadge();
      }
      const tickers = fresh.slice(0, 4).map(a => a.ticker).join(', ');
      const extra = fresh.length > 4 ? ` +${fresh.length - 4}` : '';
      showToast(`New ${fresh[0].strategyName} setup: ${tickers}${extra}`);
      if (typeof playAlertChime === 'function' && prefs?.rhSoundEnabled !== false) {
        try { playAlertChime(); } catch {}
      }
    }
    if (activeView === 'strategies') {
      if (!stratDefs.length) loadStrategiesData();
      else renderStrategiesView();
    }
  }

  async function loadStrategiesData() {
    try {
      const res = await fetch('/api/strategies');
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to load strategies');
      stratDefs = Array.isArray(data.strategies) ? data.strategies : [];
      if (Array.isArray(data.scheduleEt)) stratScheduleEt = data.scheduleEt;
      const serverResults = data.results || {};
      if (Object.keys(serverResults).length > 0) {
        stratResults = mergeStrategyResultsByRecency(stratResults, serverResults);
      }
      stratAlertsEnabled = { ...stratAlertsEnabled, ...(data.alertsEnabled || {}) };
      if (Array.isArray(data.recentAlerts) && (Object.keys(serverResults).length > 0 || data.recentAlerts.length > 0)) {
        stratRecentAlerts = data.recentAlerts;
      }
      stratRunning = Boolean(data.running);
      stratLoaded = true;
      if (stratDefs.length && !stratDefs.some(s => s.id === stratActiveId)) {
        stratActiveId = stratDefs[0].id;
      }
      saveStrategiesLocalCache();
      renderStrategiesView();
    } catch (err) {
      showToast(err.message || 'Failed to load strategies');
    }
  }

  async function runStrategiesNow(strategyId) {
    if (stratRunning) return;
    stratRunning = true;
    renderStrategiesHeader();
    try {
      const res = await fetch('/api/strategies/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategyId, forceRefresh: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Strategy run failed (HTTP ${res.status})`);
      if (Array.isArray(data.strategies)) stratDefs = data.strategies;
      stratResults = data.results || stratResults;
      stratAlertsEnabled = { ...stratAlertsEnabled, ...(data.alertsEnabled || {}) };
      stratRecentAlerts = Array.isArray(data.recentAlerts) ? data.recentAlerts : stratRecentAlerts;
      stratLoaded = true;
      saveStrategiesLocalCache();
      const freshCount = Array.isArray(data.newAlerts) ? data.newAlerts.length : 0;
      showToast(freshCount > 0
        ? `Scan complete — ${freshCount} new ticker${freshCount === 1 ? '' : 's'} entered`
        : 'Strategy scan complete');
    } catch (err) {
      showToast(err.message || 'Failed to run strategy');
    } finally {
      stratRunning = false;
      renderStrategiesView();
    }
  }

  async function toggleActiveStrategyAlerts() {
    const nextVal = stratAlertsEnabled[stratActiveId] === false;
    stratAlertsEnabled[stratActiveId] = nextVal;
    renderStrategiesHeader();
    try {
      const res = await fetch('/api/strategies/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategyId: stratActiveId, alertsEnabled: nextVal })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save alert setting');
      if (data.alertsEnabled) stratAlertsEnabled = { ...stratAlertsEnabled, ...data.alertsEnabled };
      showToast(`New-entry alerts ${nextVal ? 'ENABLED' : 'MUTED'} for ${stratDefs.find(s => s.id === stratActiveId)?.shortName || stratActiveId}`);
    } catch (err) {
      showToast(err.message || 'Failed to update strategy alert setting');
    }
  }

  function jumpToSymbolFromStrategy(ticker, targetView, { targetExpiry = '' } = {}) {
    const sym = sanitizeSymbol(ticker);
    if (!sym) return;
    quoteBoxSymbol = sym;
    if (targetView === 'vol-chart') {
      vcSymbol = sym;
      switchView('vol-chart');
      loadVolChart(sym);
    } else {
      activeView = 'options';
      switchView('options');
      loadOptionsSymbol(sym, { targetExpiry });
    }
  }

  function renderStrategiesSidebar() {
    if (els.stratSchedulePill) {
      els.stratSchedulePill.textContent = stratScheduleEt.join(' · ') + ' ET';
    }
    const totalCount = stratDefs.reduce((sum, def) => sum + (stratResults[def.id]?.rows?.length ?? 0), 0);
    if (els.stratAllCount) els.stratAllCount.textContent = String(totalCount);
    if (els.chkStratAll) els.chkStratAll.checked = stratShowAll;
    if (els.stratAllBox) els.stratAllBox.classList.toggle('active', stratShowAll);

    if (els.stratList) {
      els.stratList.innerHTML = stratDefs.map(def => {
        const res = stratResults[def.id];
        const count = res?.rows?.length ?? 0;
        const ranTxt = res?.ranAt ? formatStratTime(res.ranAt) : 'Not run';
        const alertsOn = stratAlertsEnabled[def.id] !== false;
        const isSelected = !stratShowAll && def.id === stratActiveId;
        const activeCls = isSelected ? ' active' : '';
        const isGuideActive = isSelected && stratPlaybookOpen;
        return `<div class="strat-item-wrap${isSelected ? ' expanded' : ''}">
          <button type="button" class="strat-item${activeCls}" data-strat-id="${def.id}">
            <div class="strat-item-top">
              <span class="strat-item-name"><span class="strat-item-caret">${isSelected ? '▾' : '▸'}</span>${escHtml(def.shortName)}</span>
              <span class="strat-item-count mono">${count}</span>
            </div>
            <div class="strat-item-sub">
              <span>${escHtml(def.badge || '')}</span>
              <span class="mono">${alertsOn ? '🔔' : '🔕'} ${ranTxt}</span>
            </div>
          </button>
          ${isSelected ? `<div class="strat-item-expand">
            <button type="button" class="strat-playbook-btn${isGuideActive ? ' active' : ''}" data-strat-playbook="${def.id}" title="Open full strategy rules, factor attribution, backtest results & execution guide in the right pane">
              <span>${isGuideActive ? '← Back to Live Setups' : '📖 Strategy Playbook & Backtest'}</span>
              <span class="strat-playbook-arrow">${isGuideActive ? '✕' : '→'}</span>
            </button>
          </div>` : ''}
        </div>`;
      }).join('');
    }
    const newCountEl = $('strat-new-count');
    if (newCountEl) newCountEl.textContent = String(stratRecentAlerts.length);
    if (els.stratAlertsFeed) {
      if (!stratRecentAlerts.length) {
        els.stratAlertsFeed.innerHTML = '<div class="strat-empty-note">No new strategy entries yet. Fresh tickers from scheduled (09:45, 12:00, 14:30 ET) or manual runs will appear here.</div>';
      } else {
        els.stratAlertsFeed.innerHTML = stratRecentAlerts.slice(0, 30).map(a => {
          const isNegAlert = a.strategyId === 'neg-rate-coiled';
          const isPreErAlert = a.strategyId === 'pre-er-straddle';
          const isParkAlert = a.strategyId === 'intraday-vol-iv30';
          const isTsAlert = a.strategyId === 'cheap-time-spread';
          const isErCalAlert = a.strategyId === 'pre-er-calendar';
          const tagCls = isNegAlert ? 'neg' : (isPreErAlert ? 'strd' : (isParkAlert ? 'park' : (isTsAlert ? 'ts' : (isErCalAlert ? 'ercal' : 'deep'))));
          const detail = isErCalAlert
            ? `${a.calTag || 'ER Cal'} · ${a.pfLabel || ''} · FwdVol ${a.fwdVolRatio ?? '-'}× · ${a.calPctOfBack ?? '-'}% of Back ($${a.calMid ?? '-'})`
            : (isTsAlert
              ? `${a.tsTag || 'Calendar'} · ${a.pfLabel || ''} · ${a.calPctOfBack ?? '-'}% of Back ($${a.calMid ?? '-'})`
              : (isParkAlert
                ? `TrimHV/IV30 ${a.parkIvRatio ?? '-'}× (${a.trimParkPct ?? '-'}% / ${a.iv30Pct ?? '-'}%) · IV30/90 ${a.termRatio ?? '-'} · Strd ${a.straddlePct ?? '-'}%`
                : (isPreErAlert
                  ? `Carry ${a.carryRatio ?? '-'}× · Base/Hist ${a.baseRatio ?? '-'} · Strd ${a.straddlePct ?? '-'}% · ER ${a.daysToEr ?? '-'}d`
                  : (a.rebateRate != null
                    ? `Rebate ${a.rebateRate}% · IV30 ${a.iv30Pct}%${a.termRatio != null ? ` · IV30/90 ${a.termRatio}` : ''}`
                    : `IV30 ${a.iv30Pct}% · IV30/90 ${a.termRatio ?? '-'}${a.callSkewPts != null ? ` · 25dC-ATM ${a.callSkewPts > 0 ? '+' : ''}${a.callSkewPts}` : ''}${a.recHedge ? ` · Hedge ${a.recHedge}` : ''}`))));
          return `<div class="strat-new-row" data-alert-sym="${escHtml(a.ticker)}">
            <div class="strat-new-row-left">
              <strong class="mono">${escHtml(a.ticker)}</strong>
              <span class="mono">$${Number(a.close || 0).toFixed(2)}</span>
              <span class="strat-tag ${tagCls}">${escHtml(a.strategyName)}</span>
              <span class="strat-new-row-metrics mono">${escHtml(detail)}</span>
            </div>
            <div class="strat-new-row-right mono">
              <span>${formatStratTime(a.timestamp)}</span>
              <button type="button" class="strat-mini-link" data-alert-vc="${escHtml(a.ticker)}" title="Open Vol Chart">Vol</button>
            </div>
          </div>`;
        }).join('');
      }
    }
  }

  function renderStrategiesHeader() {
    if (stratShowAll) {
      const totalCount = stratDefs.reduce((sum, def) => sum + (stratResults[def.id]?.rows?.length ?? 0), 0);
      const latestRan = stratDefs.reduce((mx, def) => Math.max(mx, stratResults[def.id]?.ranAt || 0), 0);
      if (els.stratActiveTitle) els.stratActiveTitle.textContent = 'All Strategies — Combined Opportunities';
      if (els.stratActiveBadge) {
        els.stratActiveBadge.textContent = 'Ranked Best → Worst';
        els.stratActiveBadge.classList.remove('convex');
      }
      if (els.stratActiveDesc) {
        els.stratActiveDesc.textContent = 'All active setups across every strategy combined and ranked by conviction score. Click any individual strategy on the left to filter.';
      }
      if (els.stratLoadingBadge) els.stratLoadingBadge.classList.toggle('hidden', !stratRunning);
      if (els.btnStratRunOne) els.btnStratRunOne.classList.add('hidden');
      if (els.btnStratAlertsToggle) els.btnStratAlertsToggle.classList.add('hidden');
      if (els.btnStratRunAll) {
        els.btnStratRunAll.disabled = stratRunning;
        els.btnStratRunAll.classList.add('btn-xs-blue');
      }
      if (els.stratMetaPill) {
        els.stratMetaPill.textContent = latestRan
          ? `${totalCount} total setups · ${formatStratTime(latestRan)}`
          : 'Not run yet';
      }
      if (els.stratFunnelBar) {
        const parts = stratDefs.map(def => `${def.shortName}: ${stratResults[def.id]?.rows?.length ?? 0}`);
        els.stratFunnelBar.textContent = `Combined View  |  ${parts.join('   ·   ')}`;
        els.stratFunnelBar.classList.toggle('hidden', !latestRan);
      }
      return;
    }

    const def = stratDefs.find(s => s.id === stratActiveId);
    const res = stratResults[stratActiveId];
    if (els.stratActiveTitle) els.stratActiveTitle.textContent = def?.name || 'Strategy';
    if (els.stratActiveBadge) {
      els.stratActiveBadge.textContent = def?.badge || '';
      els.stratActiveBadge.classList.toggle('convex', stratActiveId === 'neg-rate-coiled');
    }
    if (els.stratActiveDesc) els.stratActiveDesc.textContent = def?.summary || '';
    if (els.stratLoadingBadge) els.stratLoadingBadge.classList.toggle('hidden', !stratRunning);
    if (els.btnStratRunOne) {
      els.btnStratRunOne.classList.remove('hidden');
      els.btnStratRunOne.disabled = stratRunning;
    }
    if (els.btnStratRunAll) {
      els.btnStratRunAll.disabled = stratRunning;
      els.btnStratRunAll.classList.remove('btn-xs-blue');
    }

    const alertsOn = stratAlertsEnabled[stratActiveId] !== false;
    if (els.btnStratAlertsToggle) {
      els.btnStratAlertsToggle.classList.remove('hidden');
      els.btnStratAlertsToggle.textContent = alertsOn ? '🔔 Alerts ON' : '🔕 Alerts OFF';
      els.btnStratAlertsToggle.classList.toggle('btn-xs-blue', alertsOn);
    }
    if (els.stratMetaPill) {
      if (res?.ranAt) {
        const sec = res.durationMs ? ` (${(res.durationMs / 1000).toFixed(1)}s)` : '';
        els.stratMetaPill.textContent = `${res.rows.length} setups · ${formatStratTime(res.ranAt)}${sec}`;
      } else {
        els.stratMetaPill.textContent = 'Not run yet';
      }
    }
    if (els.stratFunnelBar) {
      const f = res?.funnel;
      if (f) {
        const parts = [
          `Screener: ${f.screenerTotal?.toLocaleString() ?? '-'}`,
          `Pass 0 (Price/OptVol/IV/Ex-ER): ${f.pass0Pre ?? '-'}`,
          `Pass 1 (>50DMA & Vol): ${f.pass1TrendVol ?? '-'}`
        ];
        if (f.pass2NegRebate != null) parts.push(`Pass 2 (Rebate < 0%): ${f.pass2NegRebate}`);
        parts.push(`Final Cheap-Wing Setups: ${f.finalCount ?? 0}`);
        els.stratFunnelBar.textContent = `Waterfall: ${parts.join('  →  ')}`;
        els.stratFunnelBar.classList.remove('hidden');
      } else {
        els.stratFunnelBar.classList.add('hidden');
      }
    }
  }

  function computeClientUnifiedRank(strategyId, row = {}) {
    if (row.rankBreakdown && Number.isFinite(row.rankBreakdown.rankScore) && row.rankBreakdown.metrics?.maxDdLabel) {
      return row.rankBreakdown;
    }
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : NaN);
    let pf = 2.0, pfLabel = 'PF 2.0', winRatePct = 50.0, medRoiLabel = '+15%', sampleN = null, maxDdLabel = '−6.0% DD';
    let holdPts = 8, holdDaysLabel = '20–25d', exitRule = 'Exit ~20d', sizingLabel = 'Full size';
    let triggerPts = 3, timingLabel = 'Coiled baseline', downsideBase = 7, downsideLabel = 'Defined risk';
    let spreadPct = num(row.c25SpreadPct), spreadType = 'call', isBioPenalty = false, qualityAdj = 0;

    if (strategyId === 'deep-contango-25d') {
      const ext = Boolean(row.extremeContango) || (num(row.termRatio) <= 0.80);
      const act = Boolean(row.activeToday);
      const sig = num(row.todaySigma);
      const park = num(row.todayParkRatio);
      const strong = (Number.isFinite(sig) && sig >= 1.25) || (Number.isFinite(park) && park >= 1.40);
      const hotIntraday = Number.isFinite(park) && park >= 1.25;
      pf = num(row.pfNum);
      if (!Number.isFinite(pf)) {
        if (ext && act) pf = hotIntraday ? 58.6 : (strong ? 26.9 : 18.0);
        else if (ext) pf = 18.5;
        else if (act) pf = strong ? 10.3 : 9.0;
        else pf = 5.0;
      }
      pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
      if (ext && act) {
        winRatePct = hotIntraday ? 87.5 : (strong ? 84.0 : 83.6);
        medRoiLabel = hotIntraday ? '+76.8% Med' : (strong ? '+66.1% Med' : '+51.7% Med');
        sampleN = hotIntraday ? 16 : (strong ? 25 : 67);
        maxDdLabel = hotIntraday ? '−3.5% DD' : '−4.5% DD';
      } else if (ext) {
        winRatePct = 81.5; medRoiLabel = '+52.4% Med'; sampleN = 254; maxDdLabel = '−5.5% DD';
      } else if (act) {
        winRatePct = strong ? 70.9 : 68.1; medRoiLabel = strong ? '+24.6% Med' : '+22.6% Med';
        sampleN = strong ? 278 : 361; maxDdLabel = strong ? '−6.5% DD' : '−7.0% DD';
      } else {
        winRatePct = 60.4; medRoiLabel = '+15.5% Med'; sampleN = 1460; maxDdLabel = '−7.9% DD';
      }
      holdPts = 12; holdDaysLabel = '~25 trading days'; exitRule = 'Static −20d · No TP/SL · Close ~5–7 DTE (ex-ER)'; sizingLabel = 'Full size';
      triggerPts = act ? (strong ? 10 : 7) : 3;
      timingLabel = act ? (strong ? '⚡ Active Today (≥1.25σ)' : '⚡ Active Today (≥1.10σ)') : 'Coiled (quiet today)';
      downsideBase = 8; downsideLabel = `Static ${row.recHedge || '-20d'} hedge`;
      const skew = num(row.callSkewPts);
      if (Number.isFinite(skew)) { if (skew <= -2.5) qualityAdj += 3; else if (skew <= -1.0) qualityAdj += 1; else if (skew > 0) qualityAdj -= 1; }
      if (Number.isFinite(num(row.ivPct1y)) && num(row.ivPct1y) <= 10) qualityAdj += 1;
    } else if (strategyId === 'pre-er-calendar') {
      pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 4.0;
      pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
      const isM12 = row.pairType === 'M1/M2';
      if (pf >= 11) { winRatePct = 75.0; medRoiLabel = '+50.9% Med'; sampleN = 112; maxDdLabel = '−1.7% DD'; }
      else if (pf >= 9) { winRatePct = 73.0; medRoiLabel = '+53.2% Med'; sampleN = 65; maxDdLabel = '−1.9% DD'; }
      else { winRatePct = 66.0; medRoiLabel = '+28.4% Med'; sampleN = 943; maxDdLabel = '−3.2% DD'; }
      holdPts = isM12 ? 15 : 10; holdDaysLabel = isM12 ? '10–18d' : '20–28d';
      exitRule = isM12 ? 'Exit 1d pre-M1 expiry' : 'Exit 15d pre-ER';
      triggerPts = isM12 ? 8 : 5; timingLabel = isM12 ? `ER +${row.erAfterFront ?? '?'}d after M1` : 'M2/M3 DoubleCheap';
      isBioPenalty = Boolean(row.isBiotech);
      downsideBase = 9 - (isBioPenalty ? 3 : 0);
      downsideLabel = isBioPenalty ? 'Unhedged Cal (−3 ⚠ BIO)' : 'Unhedged Calendar';
      sizingLabel = isBioPenalty ? '½ size (⚠ BIO)' : 'Full size';
      spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
      spreadType = 'cal';
      const fwd = num(row.fwdVolRatio);
      if (Number.isFinite(fwd)) { if (fwd <= 0.72) qualityAdj += 2; else if (fwd <= 0.80) qualityAdj += 1; }
      if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
    } else if (strategyId === 'cheap-time-spread') {
      pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 4.6;
      pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
      const isM12 = row.pairType === 'M1/M2';
      if (pf >= 10) { winRatePct = 74.0; medRoiLabel = '+41.5% Med'; sampleN = 48; maxDdLabel = '−2.1% DD'; }
      else if (pf >= 4.5) { winRatePct = 67.0; medRoiLabel = '+23.0% Med'; sampleN = 220; maxDdLabel = '−3.6% DD'; }
      else { winRatePct = 62.0; medRoiLabel = '+16.0% Med'; sampleN = 280; maxDdLabel = '−4.5% DD'; }
      holdPts = isM12 ? 12 : 9; holdDaysLabel = isM12 ? '18–22d' : '22–28d';
      exitRule = isM12 ? 'Exit ~15–20d (pre-M1)' : 'Exit ~20–25d';
      triggerPts = pf >= 10 ? 5 : 4; timingLabel = row.tsTag || 'Cheap Calendar';
      isBioPenalty = Boolean(row.isBiotech);
      downsideBase = 9 - (isBioPenalty ? 3 : 0);
      downsideLabel = isBioPenalty ? 'Unhedged Cal (−3 ⚠ BIO)' : 'Unhedged Calendar';
      sizingLabel = isBioPenalty ? '½ size (⚠ BIO)' : 'Full size';
      spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
      spreadType = 'cal';
      if (Number.isFinite(num(row.backVsBase)) && num(row.backVsBase) <= 0.88) qualityAdj += 2;
      if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
    } else if (strategyId === 'vol-spike-calendar') {
      const cheapCal = Number.isFinite(num(row.calPctOfBack)) && num(row.calPctOfBack) < 28;
      pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : (cheapCal ? 26.8 : 6.1);
      pfLabel = row.pfLabel || (cheapCal ? 'PF 26.8 (Elite Spike)' : 'PF 6.1 (Hi-Vol Spike)');
      winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : (cheapCal ? 87.1 : 74.0);
      medRoiLabel = row.medRoiLabel || (cheapCal ? '+28.4% Med' : '+16.0% Med');
      sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : (cheapCal ? 85 : 400);
      maxDdLabel = row.maxDdLabel || (cheapCal ? '−3.8% DD' : '−15.4% DD');
      holdPts = 15; holdDaysLabel = '7d (+35% TP)';
      exitRule = 'Unhedged M1/M2 Cal · +35% TP or 7 trading days';
      triggerPts = cheapCal ? 9 : 8;
      timingLabel = `⚡ 3d +${Number.isFinite(num(row.dIv3Pts)) ? num(row.dIv3Pts).toFixed(0) : '8+'}v · Back ${Number.isFinite(num(row.termRatio)) ? num(row.termRatio).toFixed(2) : '≥1.20'}`;
      downsideBase = 9; downsideLabel = 'Unhedged Hi-Vol Cal'; sizingLabel = 'Full size (2% / $25k max)';
      spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
      spreadType = 'cal';
      if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) >= 1.25) qualityAdj += 2;
      if (Number.isFinite(num(row.minOi)) && num(row.minOi) >= 1000) qualityAdj += 1;
    } else if (strategyId === 'macro-panic-put-credit') {
      pf = Number.isFinite(num(row.pfNum)) ? num(row.pfNum) : 3.5;
      pfLabel = row.pfLabel || 'PF 3.5 (Macro Panic)';
      winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : 88.5;
      medRoiLabel = row.medRoiLabel || '+18.7% Med';
      sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : 522;
      maxDdLabel = row.maxDdLabel || '−16.8% DD (¼ sz)';
      holdPts = 14; holdDaysLabel = '6–10d (+40% TP)';
      exitRule = '21-DTE 30Δ/15Δ Put Credit · +40% TP or 10d';
      triggerPts = 6;
      timingLabel = `SPY IV≥18% · 10d ${Number.isFinite(num(row.ret10Pct)) ? num(row.ret10Pct).toFixed(0) : '≤−10'}%`;
      downsideBase = 5; downsideLabel = 'Defined-Risk Short Put (¼ sz)'; sizingLabel = '¼ size (0.5% / $10k max risk)';
      spreadPct = Number.isFinite(num(row.maxLegSpreadPct)) ? num(row.maxLegSpreadPct) : num(row.c25SpreadPct);
      spreadType = 'cal';
      if (Number.isFinite(num(row.ret10Pct)) && num(row.ret10Pct) <= -15) qualityAdj += 1;
      if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) >= 1.15) qualityAdj += 1;
    } else if (strategyId === 'pre-er-straddle') {
      const carry = num(row.carryRatio);
      const isPullback = row.above50 === false;
      const baseVolDec = Number.isFinite(num(row.liveBaseVolPct)) ? num(row.liveBaseVolPct) / 100 : null;
      const isCalm = Number.isFinite(baseVolDec) && baseVolDec <= 0.45;
      if (Number.isFinite(num(row.pfNum))) {
        pf = num(row.pfNum); pfLabel = row.pfLabel || `PF ${pf.toFixed(1)}`;
        winRatePct = Number.isFinite(num(row.winRatePct)) ? num(row.winRatePct) : 71.5;
        medRoiLabel = row.medRoiLabel || '+10.4% Med'; sampleN = Number.isFinite(num(row.sampleN)) ? num(row.sampleN) : 144;
        maxDdLabel = row.maxDdLabel || '−1.6% DD';
      } else if (Number.isFinite(carry) && carry <= 1.00 && isPullback) {
        pf = 31.2; pfLabel = 'PF 31.2 (Pullback)'; winRatePct = 87.8; medRoiLabel = '+29.4% Med'; sampleN = 41; maxDdLabel = '−0.6% DD';
      } else if (Number.isFinite(carry) && carry <= 1.00 && isCalm) {
        pf = 18.0; pfLabel = 'PF 18.0 (Calm)'; winRatePct = 77.9; medRoiLabel = '+26.4% Med'; sampleN = 68; maxDdLabel = '−0.6% DD';
      } else if (Boolean(row.elitePf5)) {
        pf = 13.9; pfLabel = 'PF 13.9 (Elite)'; winRatePct = 73.4; medRoiLabel = '+22.1% Med'; sampleN = 109; maxDdLabel = '−0.8% DD';
      } else {
        pf = 10.9; pfLabel = 'PF 10.9 (Core v2)'; winRatePct = 71.5; medRoiLabel = '+10.4% Med'; sampleN = 144; maxDdLabel = '−1.6% DD';
      }
      const dEr = num(row.daysToEr);
      const isE20 = Number.isFinite(dEr) && dEr <= 25;
      holdPts = isE20 ? 14 : 9; holdDaysLabel = Number.isFinite(dEr) ? `≤${Math.max(1, Math.round(dEr - 1))}d (+40–50% TP)` : '≤25d (+40–50% TP)';
      exitRule = 'EOD Δ-Hedge (|Δ|≥0.15) · +40–50% TP or T−1 ER';
      triggerPts = isPullback ? 9 : (isE20 ? 8 : 6); timingLabel = isPullback ? 'Pullback Pre-ER Window' : (isE20 ? 'E20 Pre-ER Window' : 'E40 Pre-ER Carry');
      downsideBase = 9; downsideLabel = 'EOD Δ-Hedge (|Δ|≥0.15)'; sizingLabel = 'Full size'; spreadType = 'straddle';
      if (Number.isFinite(carry) && carry <= 0.95) qualityAdj += 2;
      if (Number.isFinite(num(row.baseRatio)) && num(row.baseRatio) <= 0.85) qualityAdj += 2;
    } else if (strategyId === 'intraday-vol-iv30') {
      const isBelow50 = row.above50 === false;
      const elite = Boolean(row.elitePf10);
      if (isBelow50) {
        pf = 60.8; pfLabel = 'PF 60.8 (Pullback)'; winRatePct = 87.5; medRoiLabel = '+30.9% Med'; sampleN = 16; maxDdLabel = '−0.2% DD';
      } else if (elite) {
        pf = 11.8; pfLabel = 'PF 11.8 (Elite)'; winRatePct = 79.4; medRoiLabel = '+23.5% Med'; sampleN = 34; maxDdLabel = '−0.6% DD';
      } else {
        pf = 10.8; pfLabel = 'PF 10.8 (Core)'; winRatePct = 80.0; medRoiLabel = '+22.8% Med'; sampleN = 50; maxDdLabel = '−1.0% DD';
      }
      holdPts = 14; holdDaysLabel = '≤15d (+25% TP)'; exitRule = 'Daily EOD Δ-Hedge · +25% TP or 15d';
      const ratio = num(row.parkIvRatio);
      const volAccel = Boolean(row.volAccel) || (Number.isFinite(num(row.park10Ratio)) && num(row.park10Ratio) >= 1.00);
      triggerPts = isBelow50 ? 9 : (volAccel ? 9 : (elite ? 8 : 7));
      timingLabel = volAccel
        ? `⚡ Vol Accel (10d/20d ${Number.isFinite(num(row.park10Ratio)) ? num(row.park10Ratio).toFixed(2) + '×' : '≥1.0×'})`
        : (Number.isFinite(ratio) ? `Intraday ${ratio.toFixed(2)}× IV30` : 'Hot Intraday Vol');
      downsideBase = 9; downsideLabel = 'Daily EOD Δ-Hedge'; sizingLabel = 'Full size'; spreadType = 'straddle';
      if (volAccel) qualityAdj += 2;
      if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) <= 0.82) qualityAdj += 2;
      if (Number.isFinite(num(row.ivPct1y)) && num(row.ivPct1y) <= 15) qualityAdj += 1;
    } else if (strategyId === 'neg-rate-coiled') {
      pf = 2.4; pfLabel = '2.4 PF'; winRatePct = 50.0; medRoiLabel = '+52.9% Avg (Tail)';
      sampleN = 31; maxDdLabel = '−3.0% DD (½ sz)';
      holdPts = 8; holdDaysLabel = '21–30d'; exitRule = 'Scale out on squeeze / ~10 DTE';
      const reb = num(row.rebateRate);
      triggerPts = (Number.isFinite(reb) && reb <= -15) ? 5 : 3;
      timingLabel = Number.isFinite(reb) ? `Rebate ${reb.toFixed(1)}%` : 'Coiled HTB';
      downsideBase = 4; downsideLabel = 'Unhedged defined risk'; sizingLabel = '½ size (tail)'; spreadType = 'call';
      if (Number.isFinite(num(row.callSkewPts)) && num(row.callSkewPts) <= -1.0) qualityAdj += 2;
      if (Number.isFinite(num(row.termRatio)) && num(row.termRatio) <= 0.88) qualityAdj += 1;
    }

    const pfPts = clamp(Math.round(40 * (Math.log(Math.max(1, pf)) / Math.log(25))), 0, 40);
    const timingPts = clamp(holdPts + triggerPts, 0, 25);
    const winPts = clamp(Math.round(((winRatePct - 40) / 45) * 20), 0, 20);
    let spreadPts = 3;
    if (Number.isFinite(spreadPct)) {
      if (spreadType === 'straddle') spreadPts = spreadPct <= 3.5 ? 5 : (spreadPct <= 5.5 ? 4 : (spreadPct <= 7.0 ? 2 : 1));
      else if (spreadType === 'cal') spreadPts = spreadPct <= 8.0 ? 5 : (spreadPct <= 14.0 ? 4 : (spreadPct <= 20.0 ? 2 : 1));
      else spreadPts = spreadPct <= 8.0 ? 5 : (spreadPct <= 15.0 ? 4 : (spreadPct <= 22.0 ? 2 : 1));
    }
    const downsidePts = clamp(downsideBase + spreadPts, 0, 15);
    qualityAdj = clamp(qualityAdj, -4, 4);
    const rankScore = clamp(pfPts + timingPts + winPts + downsidePts + qualityAdj, 0, 100);
    const ddPctMatch = String(maxDdLabel || '').match(/([\d.]+)\s*%/);
    const ddPctVal = ddPctMatch ? Number(ddPctMatch[1]) : NaN;
    const streakDdLabel = Number.isFinite(ddPctVal)
      ? `−${Math.max(0.1, Math.round((ddPctVal / 2) * 10) / 10).toFixed(1)}× Trade`
      : 'Defined Risk';
    const avgLossByStrat = {
      'deep-contango-25d': pf >= 18 ? '−38% Avg Loser' : '−41% Avg Loser',
      'pre-er-calendar': '−30% Avg Loser',
      'cheap-time-spread': row.pairType === 'M1/M2' ? '−30% Avg Loser' : '−23% Avg Loser',
      'vol-spike-calendar': '−19% Avg Loser',
      'macro-panic-put-credit': '−48% Avg Loser',
      'pre-er-straddle': pf >= 25 ? '−19% Avg Loser' : '−12% Avg Loser',
      'intraday-vol-iv30': pf >= 50 ? '−5% Avg Loser' : '−12% Avg Loser',
      'neg-rate-coiled': '−75% Avg Loser'
    };
    const avgLossLabel = row.avgLossLabel || avgLossByStrat[strategyId] || '−30% Avg Loser';
    return {
      rankScore, pfPts, timingPts, winPts, downsidePts, qualityAdj,
      metrics: {
        pf: Number(pf.toFixed(1)), pfLabel, winRatePct: Number(winRatePct.toFixed(1)),
        medRoiLabel, sampleN, maxDdLabel, streakDdLabel, avgLossLabel,
        holdDaysLabel, exitRule, timingLabel, downsideLabel, sizingLabel,
        spreadPct: Number.isFinite(spreadPct) ? Number(spreadPct.toFixed(1)) : null,
        isBioPenalty
      }
    };
  }

  function renderStratDetailDrawerHtml(rowStratId, r, rank, colCount) {
    const m = rank.metrics || {};
    const stratDef = stratDefs.find(d => d.id === rowStratId);
    const stratTitle = stratDef?.name || r._strategyName || rowStratId;
    const kvs = [];
    if (m.sizingLabel) kvs.push(['Sizing', m.sizingLabel]);
    if (m.exitRule) kvs.push(['Exit Rule', m.exitRule]);
    if (m.spreadPct != null) kvs.push(['Live Spread', `${m.spreadPct}%`]);
    if (r.c25Mid != null) kvs.push(['Mid', `$${Number(r.c25Mid).toFixed(2)}`]);
    if (r.c25Oi != null || r.minOi != null) kvs.push(['OI', Number(r.minOi ?? r.c25Oi).toLocaleString()]);
    if (r.c25Vol != null) kvs.push(['Strike Vol', Number(r.c25Vol).toLocaleString()]);
    if (rowStratId === 'deep-contango-25d') {
      if (r.todaySigmaSigned != null) kvs.push(['Today Move', `${r.todaySigmaSigned >= 0 ? '+' : ''}${Number(r.todaySigmaSigned).toFixed(2)}σ (${r.ret1dPct >= 0 ? '+' : ''}${r.ret1dPct ?? '-'}%)`]);
      if (r.todayParkRatio != null) kvs.push(['Intraday Vol', `${Number(r.todayParkRatio).toFixed(2)}× IV30`]);
      if (r.termRatio != null) kvs.push(['IV30/IV90', Number(r.termRatio).toFixed(2)]);
      if (r.callSkewPts != null) kvs.push(['25dC−ATM', `${r.callSkewPts > 0 ? '+' : ''}${Number(r.callSkewPts).toFixed(1)} pts`]);
      if (r.ivPct1y != null) kvs.push(['1Y IV30 %', `${r.ivPct1y}%`]);
    } else if (rowStratId === 'pre-er-calendar') {
      if (r.calPctOfBack != null) kvs.push(['% of Back', `${Number(r.calPctOfBack).toFixed(1)}%`]);
      if (r.fwdVolRatio != null) kvs.push(['FwdVol Ratio', `${Number(r.fwdVolRatio).toFixed(2)}×`]);
      if (r.baseVolRatio != null) kvs.push(['Front BaseVol', `${Number(r.baseVolRatio).toFixed(2)}×`]);
      if (r.erAfterFront != null) kvs.push(['ER After M1', `+${r.erAfterFront}d (${r.nextEr || '-'})`]);
    } else if (rowStratId === 'cheap-time-spread') {
      if (r.calPctOfBack != null) kvs.push(['% of Back', `${Number(r.calPctOfBack).toFixed(1)}%`]);
      if (r.backVsBase != null) kvs.push(['Back/1Y Base', `${Number(r.backVsBase).toFixed(2)}×`]);
      if (r.frontIvPct != null && r.backIvPct != null) kvs.push(['F / B IV', `${r.frontIvPct}% / ${r.backIvPct}%`]);
    } else if (rowStratId === 'vol-spike-calendar') {
      if (r.dIv3Pts != null) kvs.push(['3d ΔIV30', `+${Number(r.dIv3Pts).toFixed(1)} pts`]);
      if (r.ivVsMed != null) kvs.push(['IV30 / 1Y Med', `${Number(r.ivVsMed).toFixed(2)}×`]);
      if (r.termRatio != null) kvs.push(['IV30/IV90', Number(r.termRatio).toFixed(2)]);
      if (r.calPctOfBack != null) kvs.push(['% of Back', `${Number(r.calPctOfBack).toFixed(1)}%`]);
      if (r.frontIvPct != null && r.backIvPct != null) kvs.push(['F / B IV', `${r.frontIvPct}% / ${r.backIvPct}%`]);
    } else if (rowStratId === 'macro-panic-put-credit') {
      if (r.spyIv30Pct != null) kvs.push(['SPY IV30', `${Number(r.spyIv30Pct).toFixed(1)}% (≥18% gate)`]);
      if (r.ret10Pct != null) kvs.push(['10d Return', `${Number(r.ret10Pct).toFixed(1)}%`]);
      if (r.shortK != null && r.longK != null) kvs.push(['30Δ/15Δ Put Cr', `${r.shortK}/${r.longK}P ($${r.width} wide)`]);
      if (r.maxLoss != null) kvs.push(['Max Risk/Sh', `$${Number(r.maxLoss).toFixed(2)} (Max ROI ${r.maxRoiPct ?? '-'}%)`]);
    } else if (rowStratId === 'pre-er-straddle') {
      if (r.carryRatio != null) kvs.push(['Carry Ratio', `${Number(r.carryRatio).toFixed(2)}×`]);
      if (r.baseRatio != null) kvs.push(['Base/Hist', `${Number(r.baseRatio).toFixed(2)}×`]);
      if (r.liveErMovePct != null && r.histErMovePct != null) kvs.push(['2d ER Move', `${r.liveErMovePct}% vs ${r.histErMovePct}% hist`]);
      if (r.daysToEr != null) kvs.push(['Days to ER', `${r.daysToEr}d`]);
    } else if (rowStratId === 'intraday-vol-iv30') {
      if (r.trimParkPct != null) kvs.push(['TrimPark20', `${Number(r.trimParkPct).toFixed(1)}%`]);
      if (r.parkIvRatio != null) kvs.push(['Park20/IV30', `${Number(r.parkIvRatio).toFixed(2)}×`]);
      if (r.park5Ratio != null) kvs.push(['Park5/20', `${Number(r.park5Ratio).toFixed(2)}×${r.volAccel5 ? ' ⚡' : ''}`]);
      if (r.park10Ratio != null) kvs.push(['Park10/20', `${Number(r.park10Ratio).toFixed(2)}×${r.volAccel10 ? ' ⚡' : ''}`]);
      if (r.straddlePct != null) kvs.push(['30d Strd %', `${Number(r.straddlePct).toFixed(1)}%`]);
    } else if (rowStratId === 'neg-rate-coiled') {
      if (r.rebateRate != null) kvs.push(['Rebate', `${Number(r.rebateRate).toFixed(1)}%`]);
      if (r.feeRate != null) kvs.push(['Borrow Fee', `${Number(r.feeRate).toFixed(1)}%`]);
      if (r.callSkewPts != null) kvs.push(['25dC−ATM', `${r.callSkewPts > 0 ? '+' : ''}${Number(r.callSkewPts).toFixed(1)} pts`]);
    }
    kvs.push(['Plan', r.recHedge || 'See Playbook']);
    if (r.holidayDaysLost30 != null && Number(r.holidayDaysLost30) >= 0.5) {
      kvs.push(['Holiday-Adj', `+${r.holidayAdj30Pct ?? 0}% IV30 (${r.holidayDaysLost30}d closed/half in 30d)`]);
    }
    kvs.push(['Raw Strat Score', `${r.score ?? '-'}`]);
    if (rank.qualityAdj !== 0) kvs.push(['Tier Tie-Break', `${rank.qualityAdj > 0 ? '+' : ''}${rank.qualityAdj} pts`]);

    const pfHeadline = m.pf != null ? `${Number(m.pf).toFixed(1)} PF` : (m.pfLabel || '-');
    const pfSub = [m.sampleN ? `n=${m.sampleN.toLocaleString()} trades` : '', m.medRoiLabel || ''].filter(Boolean).join(' · ');
    const timingHeadline = `${m.holdDaysLabel || '~20d'} Hold`;
    const timingSub = m.timingLabel || m.exitRule || '-';
    const winHeadline = m.winRatePct != null ? `${Number(m.winRatePct).toFixed(1)}% Win` : '-';
    const winSub = m.medRoiLabel ? `${m.medRoiLabel} typical outcome` : 'Backtested win rate';
    const streakDd = m.streakDdLabel || (() => {
      const dm = String(m.maxDdLabel || '').match(/([\d.]+)\s*%/);
      return dm ? `−${Math.max(0.1, Math.round((Number(dm[1]) / 2) * 10) / 10).toFixed(1)}× Trade` : '';
    })();
    const ddHeadline = [streakDd, m.avgLossLabel].filter(Boolean).join(' · ') || m.maxDdLabel || 'Defined Risk';
    const portDdNote = m.maxDdLabel ? `(${m.maxDdLabel.replace(/\s*DD\b/, '')} Port @ 2%)` : '';
    const ddSub = [portDdNote, m.downsideLabel || '-', m.spreadPct != null ? `${m.spreadPct}% sprd` : ''].filter(Boolean).join(' · ');

    const kvHtml = kvs.map(([k, v]) => `<span class="strat-metric-kv"><span class="strat-metric-k">${escHtml(k)}:</span><span class="strat-metric-v mono">${escHtml(String(v))}</span></span>`).join('');
    return `<tr class="strat-detail-row" data-strat-detail="${escHtml(rowStratId + ':' + r.ticker)}">
      <td colspan="${colCount}">
        <div class="strat-detail-panel">
          <div class="strat-detail-head">
            <div class="strat-detail-title">
              <span>${escHtml(r.ticker)}</span>
              <span class="strat-detail-sub">${escHtml(stratTitle)} · Unified Rank <strong>${rank.rankScore}/100</strong></span>
            </div>
            <div class="strat-row-actions">
              <button type="button" class="strat-mini-link" data-open-playbook="${escHtml(rowStratId)}" title="Open full Strategy Playbook & Backtest">📖 Playbook</button>
              <button type="button" class="strat-mini-link" data-jump-opt="${escHtml(r.ticker)}" data-jump-exp="${escHtml(r.expiry || r.frontExp || '')}">Options Chain</button>
              <button type="button" class="strat-mini-link" data-jump-vc="${escHtml(r.ticker)}">Vol Chart</button>
            </div>
          </div>
          <div class="strat-pillars-grid">
            <div class="strat-pillar-card">
              <div class="strat-pillar-top"><span>Profit Factor (40%)</span><span class="strat-pillar-pts mono">${rank.pfPts}/40</span></div>
              <div class="strat-pillar-val pf mono">${escHtml(pfHeadline)}</div>
              <div class="strat-pillar-track"><div class="strat-pillar-fill pf" style="width:${Math.round((rank.pfPts / 40) * 100)}%"></div></div>
              <div class="strat-pillar-note mono" title="${escHtml(pfSub)}">${escHtml(pfSub || 'Backtested cohort')}</div>
            </div>
            <div class="strat-pillar-card">
              <div class="strat-pillar-top"><span>Timing &amp; Velocity (25%)</span><span class="strat-pillar-pts mono">${rank.timingPts}/25</span></div>
              <div class="strat-pillar-val timing mono">${escHtml(timingHeadline)}</div>
              <div class="strat-pillar-track"><div class="strat-pillar-fill timing" style="width:${Math.round((rank.timingPts / 25) * 100)}%"></div></div>
              <div class="strat-pillar-note" title="${escHtml(timingSub)} · ${escHtml(m.exitRule || '')}">${escHtml(timingSub)}</div>
            </div>
            <div class="strat-pillar-card">
              <div class="strat-pillar-top"><span>Win Rate (20%)</span><span class="strat-pillar-pts mono">${rank.winPts}/20</span></div>
              <div class="strat-pillar-val win mono">${escHtml(winHeadline)}</div>
              <div class="strat-pillar-track"><div class="strat-pillar-fill win" style="width:${Math.round((rank.winPts / 20) * 100)}%"></div></div>
              <div class="strat-pillar-note mono" title="${escHtml(winSub)}">${escHtml(winSub)}</div>
            </div>
            <div class="strat-pillar-card">
              <div class="strat-pillar-top"><span>Downside &amp; Exec (15%)</span><span class="strat-pillar-pts mono">${rank.downsidePts}/15</span></div>
              <div class="strat-pillar-val downside mono">${escHtml(ddHeadline)}</div>
              <div class="strat-pillar-track"><div class="strat-pillar-fill downside" style="width:${Math.round((rank.downsidePts / 15) * 100)}%"></div></div>
              <div class="strat-pillar-note" title="${escHtml(ddSub)}">${escHtml(ddSub)}</div>
            </div>
          </div>
          <div class="strat-metrics-strip">${kvHtml}</div>
        </div>
      </td>
    </tr>`;
  }

  function renderStrategiesTable() {
    if (!els.stratThead || !els.stratTbody) return;

    let rows = [];
    let hasRun = false;
    if (stratShowAll) {
      for (const def of stratDefs) {
        const res = stratResults[def.id];
        if (res?.ranAt) hasRun = true;
        if (Array.isArray(res?.rows)) {
          for (const r of res.rows) {
            const rank = computeClientUnifiedRank(def.id, r);
            rows.push({
              ...r,
              rankScore: rank.rankScore,
              rankBreakdown: rank,
              _strategyId: def.id,
              _strategyName: def.shortName
            });
          }
        }
      }
    } else {
      const res = stratResults[stratActiveId];
      hasRun = Boolean(res?.ranAt);
      if (Array.isArray(res?.rows)) {
        const def = stratDefs.find(s => s.id === stratActiveId);
        rows = res.rows.map(r => {
          const rank = computeClientUnifiedRank(stratActiveId, r);
          return { ...r, rankScore: rank.rankScore, rankBreakdown: rank, _strategyId: stratActiveId, _strategyName: def?.shortName || stratActiveId };
        });
      }
    }

    const isNeg = !stratShowAll && stratActiveId === 'neg-rate-coiled';
    const isPreEr = !stratShowAll && stratActiveId === 'pre-er-straddle';
    const isPark = !stratShowAll && stratActiveId === 'intraday-vol-iv30';
    const isTs = !stratShowAll && (stratActiveId === 'cheap-time-spread' || stratActiveId === 'vol-spike-calendar');
    const isErCal = !stratShowAll && stratActiveId === 'pre-er-calendar';

    const cols = stratShowAll
      ? [
          { key: 'ticker', label: 'Ticker' },
          { key: '_strategyName', label: 'Strategy' },
          { key: 'close', label: 'Price', num: true },
          { key: 'ret20Pct', label: '20d Ret', num: true },
          { key: 'iv30Pct', label: 'IV30', num: true },
          { key: 'ivPct1y', label: 'IV30 %', num: true },
          { key: 'termRatio', label: 'IV30/90', num: true },
          { key: 'rebateRate', label: 'Rebate', num: true },
          { key: 'expiry', label: 'Contract' },
          { key: 'c25Bid', label: 'NBBO', num: true },
          { key: 'c25Mid', label: 'Exec Mid', num: true },
          { key: 'c25Vol', label: 'Vol', num: true },
          { key: 'c25IV', label: optTdIvEnabled ? 'Opt TD IV' : 'Opt IV', num: true },
          { key: 'callSkewPts', label: 'Edge Metric', num: true },
          { key: 'nextEr', label: 'Next ER' },
          { key: 'recHedge', label: 'Hedge' },
          { key: 'rankScore', label: 'Rank', num: true },
          { key: 'actions', label: 'Open' }
        ]
      : isNeg
        ? [
            { key: 'ticker', label: 'Ticker' },
            { key: 'close', label: 'Price', num: true },
            { key: 'feeRate', label: 'Fee', num: true },
            { key: 'rebateRate', label: 'Rebate', num: true },
            { key: 'feeChg7d', label: '7d Δ', num: true },
            { key: 'ret20Pct', label: '20d Ret', num: true },
            { key: 'iv30Pct', label: 'IV30', num: true },
            { key: 'ivPct1y', label: 'IV30 %', num: true },
            { key: 'termRatio', label: 'IV30/90', num: true },
            { key: 'expiry', label: '25d Call' },
            { key: 'c25Bid', label: 'NBBO', num: true },
            { key: 'c25Mid', label: 'Exec Mid', num: true },
            { key: 'c25Vol', label: 'Vol', num: true },
            { key: 'c25IV', label: optTdIvEnabled ? '25d TD IV' : '25d IV', num: true },
            { key: 'callSkewPts', label: '25dC-ATM', num: true },
            { key: 'nextEr', label: 'Next ER' },
            { key: 'rankScore', label: 'Rank', num: true },
            { key: 'actions', label: 'Open' }
          ]
        : isPreEr
          ? [
              { key: 'ticker', label: 'Ticker' },
              { key: 'close', label: 'Price', num: true },
              { key: 'daysToEr', label: 'Next ER', num: true },
              { key: 'expiry', label: 'Straddle' },
              { key: 'straddleBid', label: 'NBBO', num: true },
              { key: 'straddleMid', label: 'Exec Mid', num: true },
              { key: 'straddleVol', label: 'Vol', num: true },
              { key: 'straddlePct', label: 'Strd %', num: true },
              { key: 'estPreErPct', label: 'Est Pre-ER', num: true },
              { key: 'carryRatio', label: 'Carry', num: true },
              { key: 'baseRatio', label: 'Base/Hist', num: true },
              { key: 'liveErMovePct', label: 'Live/Hist ER', num: true },
              { key: 'recHedge', label: 'Hedge' },
              { key: 'rankScore', label: 'Rank', num: true },
              { key: 'actions', label: 'Open' }
            ]
          : isPark
            ? [
                { key: 'ticker', label: 'Ticker' },
                { key: 'close', label: 'Price', num: true },
                { key: 'trimParkPct', label: 'TrimHV20', num: true },
                { key: 'iv30Pct', label: 'IV30', num: true },
                { key: 'parkIvRatio', label: 'HV/IV30', num: true },
                { key: 'ivPct1y', label: 'IV30 %', num: true },
                { key: 'termRatio', label: 'IV30/90', num: true },
                { key: 'expiry', label: '30d Strd' },
                { key: 'straddleBid', label: 'NBBO', num: true },
                { key: 'straddleMid', label: 'Exec Mid', num: true },
                { key: 'straddleVol', label: 'Vol', num: true },
                { key: 'straddlePct', label: 'Strd %', num: true },
                { key: 'nextEr', label: 'Next ER' },
                { key: 'recHedge', label: 'Hedge' },
                { key: 'rankScore', label: 'Rank', num: true },
                { key: 'actions', label: 'Open' }
              ]
            : isTs
              ? [
                  { key: 'ticker', label: 'Ticker' },
                  { key: 'pfNum', label: 'Setup & PF' },
                  { key: 'close', label: 'Price', num: true },
                  { key: 'frontExp', label: 'Spread' },
                  { key: 'calMid', label: 'Exec Mid', num: true },
                  { key: 'calPctOfBack', label: '% Back', num: true },
                  { key: 'frontIvPct', label: optTdIvEnabled ? 'F/B TD IV' : 'F / B IV', num: true },
                  { key: 'backVsBase', label: 'Back/Base', num: true },
                  { key: 'minOi', label: 'Min OI', num: true },
                  { key: 'nextEr', label: 'Next ER' },
                  { key: 'recHedge', label: 'Plan' },
                  { key: 'rankScore', label: 'Rank', num: true },
                  { key: 'actions', label: 'Open' }
                ]
              : isErCal
                ? [
                    { key: 'ticker', label: 'Ticker' },
                    { key: 'pfNum', label: 'Setup & PF' },
                    { key: 'close', label: 'Price', num: true },
                    { key: 'frontExp', label: 'Spread' },
                    { key: 'calMid', label: 'Exec Mid', num: true },
                    { key: 'calPctOfBack', label: '% Back', num: true },
                    { key: 'fwdVolRatio', label: 'FwdVol', num: true },
                    { key: 'baseVolRatio', label: 'BaseVol', num: true },
                    { key: 'erAfterFront', label: 'ER+M', num: true },
                    { key: 'minOi', label: 'Min OI', num: true },
                    { key: 'recHedge', label: 'Plan' },
                    { key: 'rankScore', label: 'Rank', num: true },
                    { key: 'actions', label: 'Open' }
                  ]
                : [
                { key: 'ticker', label: 'Ticker' },
                { key: 'close', label: 'Price', num: true },
                { key: 'todaySigma', label: 'Today σ', num: true },
                { key: 'ret20Pct', label: '20d Ret', num: true },
                { key: 'iv30Pct', label: 'IV30', num: true },
                { key: 'ivPct1y', label: 'IV30 %', num: true },
                { key: 'ivInHvPct', label: '1Y HV%', num: true },
                { key: 'termRatio', label: 'IV30/90', num: true },
                { key: 'expiry', label: '25d Call' },
                { key: 'c25Bid', label: 'NBBO', num: true },
                { key: 'c25Mid', label: 'Exec Mid', num: true },
                { key: 'c25Vol', label: 'Vol', num: true },
                { key: 'c25IV', label: optTdIvEnabled ? '25d TD IV' : '25d IV', num: true },
                { key: 'callSkewPts', label: '25dC-ATM', num: true },
                { key: 'nextEr', label: 'Next ER' },
                { key: 'recHedge', label: 'Hedge' },
                { key: 'rankScore', label: 'Rank', num: true },
                { key: 'actions', label: 'Open' }
              ];

    els.stratThead.innerHTML = '<tr>' + cols.map(c => {
      const arrow = stratSort.key === c.key ? (stratSort.dir === 'asc' ? ' ▲' : ' ▼') : '';
      const cls = c.num ? 'num' : '';
      return `<th class="${cls}" data-strat-sort="${c.key}" style="cursor:${c.key === 'actions' ? 'default' : 'pointer'}">${c.label}${arrow}</th>`;
    }).join('') + '</tr>';

    if (rows.length === 0) {
      els.stratTbody.innerHTML = '';
      if (els.stratEmpty) els.stratEmpty.classList.remove('hidden');
      if (els.stratEmptyTitle) els.stratEmptyTitle.textContent = hasRun ? 'No matching stocks right now' : 'No strategy results yet';
      if (els.stratEmptyMsg) {
        els.stratEmptyMsg.innerHTML = hasRun
          ? 'No stocks currently pass every filter. Scheduled runs will alert you automatically when a new name enters.'
          : 'Click <strong>↻ RUN ALL</strong> to execute the live market-wide waterfall scan, or wait for the next scheduled run (09:45, 12:00, 14:30 ET).';
      }
      return;
    }

    if (els.stratEmpty) els.stratEmpty.classList.add('hidden');

    const { key, dir } = stratSort;
    rows.sort((a, b) => {
      const va = a[key];
      const vb = b[key];
      if (va == null && vb == null) return (b.score - a.score) || ((a.callSkewPts ?? 99) - (b.callSkewPts ?? 99));
      if (va == null) return 1;
      if (vb == null) return -1;
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = dir === 'asc' ? va - vb : vb - va;
      } else {
        cmp = dir === 'asc'
          ? String(va).localeCompare(String(vb))
          : String(vb).localeCompare(String(va));
      }
      if (cmp !== 0) return cmp;
      return (b.score - a.score) || ((a.callSkewPts ?? 99) - (b.callSkewPts ?? 99)) || ((b.avgOptVol || 0) - (a.avgOptVol || 0));
    });

    const nowMsForEr = Date.now();
    els.stratTbody.innerHTML = rows.map(r => {
      const rowStratId = r._strategyId || stratActiveId;
      const isRowPreEr = rowStratId === 'pre-er-straddle';
      const isRowPark = rowStratId === 'intraday-vol-iv30';
      const isRowTs = rowStratId === 'cheap-time-spread' || rowStratId === 'vol-spike-calendar';
      const isRowErCal = rowStratId === 'pre-er-calendar';
      const isRowCal = isRowTs || isRowErCal;
      const isRowStrd = isRowPreEr || isRowPark;
      const newBadge = r.isNew ? '<span class="strat-new-pill">NEW</span>' : '';
      const isBioRow = Boolean(r.isBiotech) || (/biotech|pharma|drug|therapeut|biolog/i.test(String(r.industry || ''))) || (!r.industry && /health/i.test(String(r.sector || '')));
      const bioWarnBadge = (isRowCal && isBioRow)
        ? `<span class="strat-bio-warn" title="Biotech / Pharma Warning (${escHtml(r.industry || r.sector || 'Healthcare')}) — check for upcoming FDA/PDUFA or clinical trial readouts before trading an unhedged calendar">⚠ BIO</span>`
        : '';
      const nextErValid = r.nextEr && r.nextEr !== 'N/A' && /^\d{4}-\d{2}-\d{2}/.test(String(r.nextEr));
      const nextErDays = nextErValid ? Math.round((Date.parse(r.nextEr) - nowMsForEr) / 86400000) : null;
      const cleanErForExtreme = nextErDays == null || nextErDays >= 55 || nextErDays < 0;
      const isRowDeep = rowStratId === 'deep-contango-25d';
      const isExtreme = !isRowStrd && !isRowCal && cleanErForExtreme && (Boolean(r.extremeContango) || (r.termRatio != null && Number(r.termRatio) <= 0.80));
      const isActiveTodayDc = isRowDeep && Boolean(r.activeToday);
      const isPf5FreeGamma = isRowPreEr && Boolean(r.elitePf5);
      const isPf10Park = isRowPark && Boolean(r.elitePf10);
      const isEliteTs = isRowTs && Boolean(r.elite);
      const isEliteErCal = isRowErCal && Boolean(r.elite);
      const calLabelText = isRowErCal ? (r.calTag || '') : (r.tsTag || '');
      const tsTagHtml = isRowCal && calLabelText
        ? `<span class="strat-ts-pill${(isEliteTs || isEliteErCal) ? ' elite' : ''}" title="${escHtml(calLabelText)} · Backtested Unhedged ${escHtml(r.pfLabel || '')}">${escHtml(calLabelText)}${r.pfLabel ? ' · ' + escHtml(r.pfLabel) : ''}</span>`
        : '';
      const dcTodayDetail = isRowDeep
        ? [
            r.todaySigmaSigned != null ? `Today Move: ${r.todaySigmaSigned >= 0 ? '+' : ''}${Number(r.todaySigmaSigned).toFixed(2)}σ (${r.ret1dPct != null ? (r.ret1dPct >= 0 ? '+' : '') + r.ret1dPct + '%' : '-'})` : '',
            r.todayParkRatio != null ? `Intraday Vol: ${Number(r.todayParkRatio).toFixed(2)}× IV30` : '',
            r.termRatio != null ? `IV30/IV90: ${Number(r.termRatio).toFixed(2)}` : ''
          ].filter(Boolean).join(' · ')
        : '';
      let dcBadgeHtml = '';
      if (isRowDeep) {
        const pfTxt = r.pfLabel || (isExtreme && isActiveTodayDc ? 'PF 26.9' : (isExtreme ? 'PF 18.5' : (isActiveTodayDc ? 'PF 10.3' : 'PF 5.0')));
        if (isExtreme && isActiveTodayDc) {
          dcBadgeHtml = `<span class="strat-extreme-pill hot-active" title="Extreme Contango + Active Today Vol Wake-Up (${escHtml(pfTxt)} backtested, 84–88% Win) · ${escHtml(dcTodayDetail)}">⚡ EXT+ACT · ${escHtml(pfTxt)}</span>`;
        } else if (isExtreme) {
          dcBadgeHtml = `<span class="strat-extreme-pill" title="Clean Ex-ER Extreme Contango (IV30/IV90 ≤ 0.80, ${escHtml(pfTxt)} backtested, 81.5% Win) · ${escHtml(dcTodayDetail)}">★ EXTREME · ${escHtml(pfTxt)}</span>`;
        } else if (isActiveTodayDc) {
          dcBadgeHtml = `<span class="strat-active-pill" title="Deep Contango + Active Today Vol Wake-Up (|1d| ≥ 1.10σ or Intraday ≥ 1.40×, ${escHtml(pfTxt)} backtested, 70.9% Win) · ${escHtml(dcTodayDetail)}">⚡ ACTIVE · ${escHtml(pfTxt)}</span>`;
        } else {
          dcBadgeHtml = `<span class="strat-pf-pill" title="Deep Contango Baseline (IV30/IV90 0.80–0.88, ${escHtml(pfTxt)} backtested, 60.4% Win) · ${escHtml(dcTodayDetail)}">${escHtml(pfTxt)}</span>`;
        }
      }
      const hasAcc5 = Boolean(r.volAccel5) || (r.park5Ratio != null && Number(r.park5Ratio) >= 1.05);
      const hasAcc10 = Boolean(r.volAccel10) || (r.park10Ratio != null && Number(r.park10Ratio) >= 1.00);
      const volAccelLbl = (hasAcc5 && hasAcc10) ? '⚡ VOL ACCEL 5d+10d' : (hasAcc5 ? '⚡ VOL ACCEL 5d' : '⚡ VOL ACCEL 10d');
      const volAccelBadge = (isRowPark && (Boolean(r.volAccel) || hasAcc5 || hasAcc10))
        ? `<span class="strat-active-pill" title="Accelerating Intraday Vol: Park5/20 ${r.park5Ratio ?? '-'}× (gate ≥1.05×) · Park10/20 ${r.park10Ratio ?? '-'}× (gate ≥1.00×) — 80–81% Win, 7.7–7.8+ PF">${volAccelLbl}</span>`
        : '';
      const parkBadgeHtml = isRowPark
        ? `${r.above50 === false
            ? '<span class="strat-extreme-pill" title="Pullback Below 50-DMA · Backtested 60.8 PF, 87.5% Win, −0.2% DD">PF 60+</span>'
            : (isPf10Park
              ? '<span class="strat-extreme-pill" title="Elite v2 Intraday Vol Dislocation · Backtested 11.8 PF, 79.4% Win, −0.6% DD">PF 11.8</span>'
              : '<span class="strat-pf-pill" title="Core v2 Intraday Vol Dislocation · Backtested 10.8 PF, 80.0% Win, −1.0% DD">PF 10.8</span>')}${volAccelBadge}`
        : '';
      const preErBadgeHtml = isRowPreEr
        ? `<span class="${isPf5FreeGamma ? 'strat-extreme-pill' : 'strat-pf-pill'}" title="${escHtml(r.profile || 'Pre-ER Free-Gamma v2')} · EOD Δ-Hedge (|Δ|≥0.15) · +40–50% TP or T−1 ER">${escHtml(r.pfLabel || (isPf5FreeGamma ? 'PF 13.9+' : 'PF 10.9'))}</span>`
        : '';
      const highlightBadge = isRowCal
        ? (stratShowAll ? tsTagHtml : '')
        : (isRowDeep
          ? dcBadgeHtml
          : (isRowPark
            ? parkBadgeHtml
            : (isRowPreEr
              ? preErBadgeHtml
              : (isExtreme
                ? '<span class="strat-extreme-pill" title="Clean Ex-ER Extreme Contango (IV30/IV90 ≤ 0.80, ≥55d to ER)">EXTREME</span>'
                : ''))));
      const rowKey = `${rowStratId}:${r.ticker}`;
      const isExpanded = stratExpandedKeys.has(rowKey);
      const rank = r.rankBreakdown || computeClientUnifiedRank(rowStratId, r);
      const rankTierCls = rank.rankScore >= 80 ? 'elite' : (rank.rankScore >= 65 ? 'strong' : (rank.rankScore >= 50 ? 'mid' : 'tail'));
      const rankTip = [
        `Unified Rank: ${rank.rankScore}/100 (click row to ${isExpanded ? 'hide' : 'expand'} metrics)`,
        `• PF (40%): ${rank.pfPts}/40 (${rank.metrics?.pfLabel || '-'})`,
        `• Timing (25%): ${rank.timingPts}/25 (${rank.metrics?.holdDaysLabel || '-'} · ${rank.metrics?.timingLabel || '-'})`,
        `• Win Rate (20%): ${rank.winPts}/20 (${rank.metrics?.winRatePct != null ? rank.metrics.winRatePct + '%' : '-'})`,
        `• Downside/Exec (15%): ${rank.downsidePts}/15 (${rank.metrics?.downsideLabel || '-'})`,
        rank.qualityAdj ? `• Tier Tie-Break: ${rank.qualityAdj > 0 ? '+' : ''}${rank.qualityAdj} pts` : ''
      ].filter(Boolean).join('\n');
      const rankPillHtml = `<button type="button" class="strat-rank-pill ${rankTierCls} mono" data-toggle-rank="${escHtml(rowKey)}" title="${escHtml(rankTip)}">${rank.rankScore}<span class="strat-rank-caret">${isExpanded ? '▴' : '▾'}</span></button>`;
      const detailRowHtml = isExpanded ? renderStratDetailDrawerHtml(rowStratId, r, rank, cols.length) : '';
      const rowClasses = ['strat-row-clickable'];
      const rowPf = Number(rank?.metrics?.pf ?? r.pfNum);
      const rowWinPct = Number(rank?.metrics?.winRatePct);
      const ddMatch = String(rank?.metrics?.maxDdLabel || '').match(/([\d.]+)\s*%/);
      const rowMaxDd = ddMatch ? Number(ddMatch[1]) : NaN;
      const isElitePulse = (Number.isFinite(rowPf) && rowPf >= 9)
        || (Number.isFinite(rowWinPct) && rowWinPct > 70)
        || (Number.isFinite(rowMaxDd) && rowMaxDd < 3);
      if (isElitePulse) rowClasses.push('strat-row-elite-pulse');
      if (isExpanded) rowClasses.push('strat-row-expanded');
      const rowClsAttr = ` class="${rowClasses.join(' ')}"`;
      const termCls = isExtreme || isPf10Park ? 'strat-term-extreme' : (r.termRatio != null && Number(r.termRatio) <= 0.92 ? 'strat-skew-cheap' : '');
      const termTitle = isExtreme
        ? 'Clean Ex-ER Extreme Contango (IV30/IV90 ≤ 0.80)'
        : (r.termRatio != null && Number(r.termRatio) <= 0.88 ? 'Deep Contango (IV30/IV90 ≤ 0.88)' : 'IV30 / IV90 Term Ratio');
      const skewStr = r.callSkewPts != null ? `${r.callSkewPts > 0 ? '+' : ''}${r.callSkewPts.toFixed(1)}` : '-';
      const skewCls = r.callSkewPts != null ? (r.callSkewPts <= 0.5 ? 'strat-skew-cheap' : 'strat-skew-rich') : '';
      const ivPctStr = r.ivPct1y != null ? `${r.ivPct1y}%` : '-';
      const ivPctCls = r.ivPct1y != null && r.ivPct1y <= 25 ? 'strat-skew-cheap' : '';
      const expShort = r.expiry ? `${r.expiry.slice(5)}${!isRowPreEr && !isRowCal && r.preErExp === false ? '*' : ''}` : '';
      const tsSpreadLabel = (r.frontExp && r.backExp && r.strike != null)
        ? `${r.frontExp.slice(5)}/${r.backExp.slice(5)} ${r.strike}${r.cp || 'C'}`
        : '-';
      const contractLabel = isRowCal
        ? tsSpreadLabel
        : (isRowStrd
          ? ((expShort && r.straddleK != null) ? `${expShort} ${r.straddleK} Strd` : (expShort || '-'))
          : ((expShort && r.c25K != null) ? `${expShort} ${r.c25K}C` : (expShort || '-')));
      const contractTitle = isRowTs
        ? [
            `${r.tsTag || 'Calendar'} (${r.pfLabel || ''})`,
            `Short ${r.frontExp} ($${r.frontMid ?? '-'}, ${r.frontDte ?? '-'}d) / Long ${r.backExp} ($${r.backMid ?? '-'}, ${r.backDte ?? '-'}d)`,
            `Cal Mid $${r.calMid ?? '-'} (${r.calPctOfBack ?? '-'}% of Back) · Min Leg OI ${r.minOi != null ? r.minOi.toLocaleString() : '-'}`,
            r.divAdjusted ? 'Auto-switched to Put Calendar (ex-dividend safe)' : ''
          ].filter(Boolean).join('\n')
        : (isRowStrd
          ? [
              r.dte != null ? `${r.dte} DTE` : '',
              isRowPreEr && r.postErDays != null ? `+${r.postErDays}d post-ER` : '',
              r.straddleVol != null ? `Vol ${Number(r.straddleVol).toLocaleString()}` : '',
              r.straddleOi != null ? `OI ${Number(r.straddleOi).toLocaleString()}` : ''
            ].filter(Boolean).join(' · ')
          : [
              r.c25Symbol ? r.c25Symbol : '',
              r.c25Delta != null ? `Delta ${r.c25Delta.toFixed(2)}` : '',
              r.dte != null ? `${r.dte} DTE` : '',
              r.c25Vol != null ? `Vol ${r.c25Vol.toLocaleString()}` : '',
              r.c25Oi != null ? `OI ${r.c25Oi.toLocaleString()}` : '',
              r.preErExp === false ? '(*straddles ER)' : ''
            ].filter(Boolean).join(' · '));
      const nbboStr = (r.c25Bid != null && r.c25Ask != null)
        ? `${r.c25Bid.toFixed(2)}×${r.c25Ask.toFixed(2)}`
        : '-';
      const rawExecMid = r._scanExecMid != null
        ? r._scanExecMid
        : (isRowCal
          ? (r.calMid ?? r.c25Mid)
          : (isRowStrd ? (r.straddleMid ?? r.c25Mid) : r.c25Mid));
      const execMidNum = (rawExecMid != null && Number.isFinite(Number(rawExecMid)))
        ? Number(rawExecMid)
        : ((r.c25Bid != null && r.c25Ask != null) ? (Number(r.c25Bid) + Number(r.c25Ask)) / 2 : null);
      const execMidStr = Number.isFinite(execMidNum) ? `$${execMidNum.toFixed(2)}` : '-';
      const execMidTitle = Number.isFinite(execMidNum)
        ? `Scan Reference Midpoint (frozen at strategy calculation): $${execMidNum.toFixed(2)} · Max Entry (+2% desk slip): $${(execMidNum * 1.02).toFixed(2)} · Compare against live NBBO (updates only on new scan or ↻)`
        : 'Click ↻ to load execution midpoint';
      const nbboTitle = (r.c25Mid != null)
        ? `Mid $${r.c25Mid.toFixed(2)}${r.c25SpreadPct != null ? ` · Spread ${r.c25SpreadPct}%` : ''}`
        : 'Click ↻ to load live NBBO';
      const c25VolStr = r.c25Vol != null ? Number(r.c25Vol).toLocaleString() : '-';
      const c25VolTitle = r.c25Oi != null
        ? `${isRowTs ? 'Calendar Combined Vol · Min Leg' : (isRowStrd ? 'Straddle' : '25d Call') + ' Strike Vol ·'} OI ${Number(r.c25Oi).toLocaleString()}`
        : 'Chosen Strike Volume';
      const ivExpiry = (isRowTs || isRowErCal) ? (r.backExp || r.expiry) : r.expiry;
      const c25IvFmt = formatStratOptIv(r.c25IV, ivExpiry, r.ticker);
      const c25IvStr = c25IvFmt.text;
      const c25IvTitleAttr = c25IvFmt.title ? ` title="${escHtml(c25IvFmt.title)}"` : '';
      const nextErStr = nextErValid ? String(r.nextEr).slice(5, 10) : '-';
      const nextErTitle = nextErValid
        ? `Next Earnings: ${r.nextEr}${nextErDays != null ? ` (${nextErDays}d)` : ''}`
        : 'No upcoming earnings date reported';
      const isRefreshing = stratRefreshingTickers.has(`${rowStratId}:${r.ticker}`);
      const refreshedTitle = r.refreshedAt ? `Last verified ${formatStratTime(r.refreshedAt)} — click to re-check live` : 'Re-check live price, IV, NBBO & rules — removes row if no longer valid';
      const tickerBtnHtml = `<button type="button" class="strat-ticker-link" data-jump-opt="${escHtml(r.ticker)}" data-jump-exp="${escHtml(r.expiry || '')}" title="Open ${escHtml(r.ticker)} live Options Chain${r.expiry ? ' (' + escHtml(r.expiry) + ')' : ''}">${escHtml(r.ticker)}</button>`;
      const actionsHtml = `<span class="strat-row-actions">
        <button type="button" class="strat-mini-link" data-refresh-ticker="${escHtml(r.ticker)}" data-refresh-strat="${escHtml(rowStratId)}" title="${escHtml(refreshedTitle)}" ${isRefreshing ? 'disabled' : ''}>${isRefreshing ? '…' : '↻'}</button>
        <button type="button" class="strat-mini-link" data-jump-opt="${escHtml(r.ticker)}" data-jump-exp="${escHtml(r.expiry || '')}" title="Open Options Chain">Chain</button>
        <button type="button" class="strat-mini-link" data-jump-vc="${escHtml(r.ticker)}" title="Open Vol Chart">Vol</button>
      </span>`;

      const preErBreakdownTitle = isRowPreEr
        ? [
            `Pre-ER Straddle Breakdown${r.daysToEr != null ? ` (${r.daysToEr}d to ER)` : ''}`,
            `Today Straddle: ${r.straddlePct != null ? r.straddlePct.toFixed(1) + '%' : '-'}  |  Est T-1 Pre-ER: ${r.estPreErPct != null ? r.estPreErPct.toFixed(1) + '%' : '-'}  |  Carry: ${r.carryRatio != null ? r.carryRatio.toFixed(2) + '×' : '-'}`,
            `Live Base Vol: ${r.liveBaseVolPct != null ? r.liveBaseVolPct + '%' : '-'}  vs  Hist Post-ER Base: ${r.histBaseVolPct != null ? r.histBaseVolPct + '%' : '-'}  (${r.baseRatio != null ? r.baseRatio.toFixed(2) + '×' : '-'})`,
            `2d Implied ER: ${r.liveErMovePct != null ? r.liveErMovePct + '%' : '-'}  vs  Hist Implied: ${r.histErMovePct != null ? r.histErMovePct + '%' : '-'}${r.medRealErMovePct != null ? `  |  Realized Med: ${r.medRealErMovePct}% (${r.quartersUsed || 0}Q)` : ''}`
          ].join('\n')
        : '';

      const tsBreakdownTitle = isRowTs
        ? [
            `${r.tsTag || 'Cheap Time Spread'} (${r.pfLabel || ''}) — ${tsSpreadLabel}`,
            `Front $${r.frontMid ?? '-'} (${r.frontIvPct ?? '-'}% IV)  |  Back $${r.backMid ?? '-'} (${r.backIvPct ?? '-'}% IV)`,
            `Calendar Mid: $${r.calMid ?? '-'} (${r.calPctOfBack ?? '-'}% of Back Leg)  |  Back/1Y Base: ${r.backVsBase != null ? r.backVsBase.toFixed(2) + '×' : '-'}${r.baseVolPct != null ? ` (Base ${r.baseVolPct}%)` : ''}`,
            `Min Leg OI: ${r.minOi != null ? r.minOi.toLocaleString() : '-'}  |  Plan: ${r.recHedge || 'Unhedged'}${r.divAdjusted ? '  |  Put Cal (ex-div safe)' : ''}`
          ].join('\n')
        : '';

      if (stratShowAll) {
        const isRowNeg = rowStratId === 'neg-rate-coiled';
        const tagCls = isRowNeg ? 'neg' : (isRowPreEr ? 'strd' : (isRowPark ? 'park' : (isRowTs ? 'ts' : (isRowErCal ? 'ercal' : 'deep'))));
        const hedgeCls = (isRowNeg || isRowCal) ? 'strat-hedge-pill unhedged' : 'strat-hedge-pill';
        const erCalBreakdownTitle = isRowErCal
          ? [
              `Pre-ER Earnings Calendar · ${r.calTag || ''} (${r.pfLabel || ''})`,
              `Spread: ${tsSpreadLabel} (${r.frontDte ?? '-'}d / ${r.backDte ?? '-'}d)  |  ER +${r.erAfterFront ?? '-'}d after front (${r.nextEr || '-'})`,
              `Forward Vol: ${r.fwdVolRatio != null ? r.fwdVolRatio.toFixed(2) + '×' : '-'} hist  |  Front/Hist Base: ${r.baseVolRatio != null ? r.baseVolRatio.toFixed(2) + '×' : '-'}`,
              `Cal Mid: $${r.calMid ?? '-'} (${r.calPctOfBack ?? '-'}% of Back)  |  Min OI: ${r.minOi != null ? r.minOi.toLocaleString() : '-'}  |  ${r.recHedge || 'Unhedged'}`
            ].join('\n')
          : '';
        const stratTagTitle = isRowErCal
          ? erCalBreakdownTitle
          : (isRowTs
            ? tsBreakdownTitle
            : (isRowPreEr
              ? preErBreakdownTitle
              : (isRowPark
                ? `Intraday Vol / IV30 Dislocation\nTrimmed 20d Intraday Vol: ${r.trimParkPct ?? '-'}%  ÷  IV30: ${r.iv30Pct ?? '-'}% = ${r.parkIvRatio != null ? r.parkIvRatio.toFixed(2) + '×' : '-'}${r.c25IV != null ? `  |  vs Expiry IV ${r.c25IV}% (${r.strdParkRatio != null ? r.strdParkRatio.toFixed(2) + '×' : '-'})` : ''}\nIV30/IV90: ${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}  |  1Y IV30%: ${ivPctStr}  |  30d Strd: ${r.straddlePct != null ? r.straddlePct.toFixed(1) + '%' : '-'}`
                : (isRowNeg
                  ? `Neg-Rate Coiled Squeeze\nRebate: ${r.rebateRate != null ? r.rebateRate.toFixed(1) + '%' : '-'}  |  Borrow Fee: ${r.feeRate != null ? r.feeRate.toFixed(1) + '%' : '-'}  |  25d Call Skew: ${skewStr} pts`
                  : `Deep Contango 25d Call\nIV30/IV90: ${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}  |  1Y IV30%: ${ivPctStr}  |  25d Call Skew vs ATM: ${skewStr} pts`))));
        const rebateCell = r.rebateRate != null
          ? `<td class="num mono strat-neg-rebate">${r.rebateRate.toFixed(1)}%</td>`
          : `<td class="num mono muted">ETB</td>`;
        const rowKeyAttr = ` data-strat-row="${escHtml(rowStratId + ':' + r.ticker)}"`;
        const metricCell = isRowErCal
          ? `<td data-sc="edge" class="num mono ${isEliteErCal ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="${escHtml(erCalBreakdownTitle)}">${r.fwdVolRatio != null ? r.fwdVolRatio.toFixed(2) + '×' : '-'}</td>`
          : (isRowTs
            ? `<td data-sc="calPct" class="num mono ${isEliteTs ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="${escHtml(tsBreakdownTitle)}">${r.calPctOfBack != null ? r.calPctOfBack.toFixed(1) + '%' : '-'}</td>`
            : (isRowPark
              ? `<td data-sc="edge" class="num mono ${isPf10Park ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="Trimmed 20d Intraday Parkinson Vol ${r.trimParkPct ?? '-'}% ÷ IV30 ${r.iv30Pct ?? '-'}%">${r.parkIvRatio != null ? r.parkIvRatio.toFixed(2) + '×' : '-'}</td>`
              : (isRowPreEr
                ? `<td data-sc="edge" class="num mono ${isPf5FreeGamma ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="${escHtml(preErBreakdownTitle)}">${r.carryRatio != null ? r.carryRatio.toFixed(2) + '×' : '-'}</td>`
                : `<td data-sc="edge" class="num mono ${skewCls}">${skewStr}</td>`)));
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono">${tickerBtnHtml}${bioWarnBadge}${highlightBadge}${newBadge}</td>
          <td><span class="strat-tag ${tagCls}" title="${escHtml(stratTagTitle)}">${escHtml(r._strategyName || rowStratId)}</span></td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="num mono ${r.ret20Pct >= 0 ? 'pos' : 'neg'}">${r.ret20Pct >= 0 ? '+' : ''}${r.ret20Pct}%</td>
          <td class="num mono">${r.iv30Pct}%</td>
          <td class="num mono ${ivPctCls}" title="1-Year IV30 Percentile">${ivPctStr}</td>
          <td class="num mono ${termCls}" title="${escHtml(termTitle)}">${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}</td>
          ${rebateCell}
          <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(contractLabel)}</strong></td>
          <td data-sc="nbbo" class="num mono" title="${escHtml(nbboTitle)}">${nbboStr}</td>
          <td data-sc="execMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="vol" class="num mono" title="${escHtml(c25VolTitle)}">${c25VolStr}</td>
          <td data-sc="iv" class="num mono"${c25IvTitleAttr}>${c25IvStr}</td>
          ${metricCell}
          <td class="mono muted" title="${escHtml(nextErTitle)}">${escHtml(nextErStr)}</td>
          <td><span class="${hedgeCls}">${escHtml(r.recHedge || '-20d')}</span></td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      const rowKeyAttr = ` data-strat-row="${escHtml(rowStratId + ':' + r.ticker)}"`;

      if (isNeg) {
        const feeChgStr = r.feeChg7d != null ? `${r.feeChg7d > 0 ? '+' : ''}${r.feeChg7d.toFixed(1)}%` : '-';
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono">${tickerBtnHtml}${highlightBadge}${newBadge}</td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="num mono">${r.feeRate != null ? r.feeRate.toFixed(1) + '%' : '-'}</td>
          <td class="num mono strat-neg-rebate">${r.rebateRate != null ? r.rebateRate.toFixed(1) + '%' : '-'}</td>
          <td class="num mono">${feeChgStr}</td>
          <td class="num mono ${r.ret20Pct >= 0 ? 'pos' : 'neg'}">${r.ret20Pct >= 0 ? '+' : ''}${r.ret20Pct}%</td>
          <td class="num mono">${r.iv30Pct}%</td>
          <td class="num mono ${ivPctCls}" title="1-Year IV30 Percentile">${ivPctStr}</td>
          <td class="num mono ${termCls}" title="${escHtml(termTitle)}">${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}</td>
          <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(contractLabel)}</strong></td>
          <td data-sc="nbbo" class="num mono" title="${escHtml(nbboTitle)}">${nbboStr}</td>
          <td data-sc="execMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="vol" class="num mono" title="${escHtml(c25VolTitle)}">${c25VolStr}</td>
          <td data-sc="iv" class="num mono"${c25IvTitleAttr}>${c25IvStr}</td>
          <td class="num mono ${skewCls}">${skewStr}</td>
          <td class="mono muted" title="${escHtml(nextErTitle)}">${escHtml(nextErStr)}</td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      if (isPreEr) {
        const carryCls = isPf5FreeGamma ? 'strat-term-extreme' : (r.carryRatio != null && r.carryRatio <= 1.15 ? 'strat-skew-cheap' : '');
        const baseCls = r.baseRatio != null && r.baseRatio <= 0.90 ? 'strat-skew-cheap' : '';
        const erMoveStr = (r.liveErMovePct != null && r.histErMovePct != null)
          ? `${r.liveErMovePct}% / ${r.histErMovePct}%`
          : '-';
        const erMoveTitle = r.medRealErMovePct != null
          ? `Live 2-Day Implied ER ${r.liveErMovePct}% vs Hist Implied ${r.histErMovePct}% · Realized Med ${r.medRealErMovePct}% (${r.quartersUsed || 0}Q)`
          : 'Live vs Historical 2-Day Implied Earnings Move';
        const erCellStr = nextErValid ? `${nextErStr} (${r.daysToEr ?? nextErDays}d)` : '-';
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono" title="${escHtml(preErBreakdownTitle)}">${tickerBtnHtml}${highlightBadge}${newBadge}</td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="num mono" title="${escHtml(nextErTitle)}">${escHtml(erCellStr)}</td>
          <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(contractLabel)}</strong></td>
          <td data-sc="nbbo" class="num mono" title="${escHtml(nbboTitle)}">${nbboStr}</td>
          <td data-sc="execMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="vol" class="num mono" title="${escHtml(c25VolTitle)}">${c25VolStr}</td>
          <td data-sc="strdPct" class="num mono" title="${escHtml(preErBreakdownTitle)}">${r.straddlePct != null ? r.straddlePct.toFixed(1) + '%' : '-'}</td>
          <td class="num mono" title="${escHtml(preErBreakdownTitle)}">${r.estPreErPct != null ? r.estPreErPct.toFixed(1) + '%' : '-'}</td>
          <td class="num mono ${carryCls}" title="${escHtml(preErBreakdownTitle)}">${r.carryRatio != null ? r.carryRatio.toFixed(2) + '×' : '-'}</td>
          <td class="num mono ${baseCls}" title="${escHtml(preErBreakdownTitle)}">${r.baseRatio != null ? r.baseRatio.toFixed(2) + '×' : '-'}</td>
          <td class="num mono" title="${escHtml(erMoveTitle)}">${erMoveStr}</td>
          <td><span class="strat-hedge-pill">${escHtml(r.recHedge || 'Daily Δ-Hedge')}</span></td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      if (isPark) {
        const ratioCls = isPf10Park ? 'strat-term-extreme' : 'strat-skew-cheap';
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono">${tickerBtnHtml}${highlightBadge}${newBadge}</td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="num mono" title="20-day Trimmed Parkinson Intraday High–Low Vol (2 largest days dropped)">${r.trimParkPct != null ? r.trimParkPct.toFixed(1) + '%' : '-'}</td>
          <td class="num mono">${r.iv30Pct}%</td>
          <td class="num mono ${ratioCls}" title="Trimmed 20d Intraday Vol ÷ IV30">${r.parkIvRatio != null ? r.parkIvRatio.toFixed(2) + '×' : '-'}</td>
          <td class="num mono ${ivPctCls}" title="1-Year IV30 Percentile">${ivPctStr}</td>
          <td class="num mono ${termCls}" title="${escHtml(termTitle)}">${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}</td>
          <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(contractLabel)}</strong></td>
          <td data-sc="nbbo" class="num mono" title="${escHtml(nbboTitle)}">${nbboStr}</td>
          <td data-sc="execMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="vol" class="num mono" title="${escHtml(c25VolTitle)}">${c25VolStr}</td>
          <td data-sc="strdPct" class="num mono">${r.straddlePct != null ? r.straddlePct.toFixed(1) + '%' : '-'}</td>
          <td class="mono muted" title="${escHtml(nextErTitle)}">${escHtml(nextErStr)}</td>
          <td><span class="strat-hedge-pill">${escHtml(r.recHedge || 'Daily Δ-Hedge')}</span></td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      if (isTs) {
        const fRaw = r.frontIvRawPct ?? r.frontIvPct;
        const bRaw = r.backIvRawPct ?? r.backIvPct;
        const fFmt = formatStratOptIv(fRaw, r.frontExp, r.ticker);
        const bFmt = formatStratOptIv(bRaw, r.backExp, r.ticker);
        const fbIvStr = (fFmt.dispIv != null || bFmt.dispIv != null)
          ? `${fFmt.dispIv != null ? fFmt.dispIv.toFixed(1) : '-'} / ${bFmt.dispIv != null ? bFmt.dispIv.toFixed(1) : '-'}`
          : '-';
        const fbIvTip = [
          optTdIvEnabled ? 'Front / Back Leg TD IV %' : 'Front / Back Leg Raw UW IV %',
          fFmt.title ? `Front: ${fFmt.title}` : '',
          bFmt.title ? `Back: ${bFmt.title}` : ''
        ].filter(Boolean).join('\n');
        const baseCls = r.backVsBase != null && r.backVsBase <= 1.00 ? 'strat-term-extreme' : (r.backVsBase != null && r.backVsBase <= 1.15 ? 'strat-skew-cheap' : '');
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono" title="${escHtml(tsBreakdownTitle)}">${tickerBtnHtml}${bioWarnBadge}${newBadge}</td>
          <td title="${escHtml(tsBreakdownTitle)}">${tsTagHtml}</td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(tsSpreadLabel)}</strong></td>
          <td data-sc="calMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="calPct" class="num mono ${isEliteTs ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="${escHtml(tsBreakdownTitle)}">${r.calPctOfBack != null ? r.calPctOfBack.toFixed(1) + '%' : '-'}</td>
          <td data-sc="fbIv" class="num mono" title="${escHtml(fbIvTip)}">${fbIvStr}</td>
          <td class="num mono ${baseCls}" title="Back Leg IV ÷ 1Y Median Base Vol (${r.baseVolPct ?? '-'}%)">${r.backVsBase != null ? r.backVsBase.toFixed(2) + '×' : '-'}</td>
          <td class="num mono" title="Minimum Open Interest across Front & Back legs">${r.minOi != null ? Number(r.minOi).toLocaleString() : '-'}</td>
          <td class="mono muted" title="${escHtml(nextErTitle)}">${escHtml(nextErStr)}</td>
          <td><span class="strat-hedge-pill unhedged">${escHtml(r.recHedge || 'Unhedged')}</span></td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      if (isErCal) {
        const erCalTip = [
          `${r.calTag || 'Pre-ER Calendar'} · ${r.pfLabel || ''} (${r.nCleanCycles || '-'} clean ER cycles)`,
          `Spread: ${tsSpreadLabel} (${r.frontDte ?? '-'}d / ${r.backDte ?? '-'}d)  |  ER: ${r.nextEr || '-'} (+${r.erAfterFront ?? '-'}d after front)`,
          `Cal NBBO: $${r.calBid != null ? r.calBid.toFixed(2) : '-'} × $${r.calAsk != null ? r.calAsk.toFixed(2) : '-'} (Mid $${r.calMid != null ? r.calMid.toFixed(2) : '-'}, ${r.calPctOfBack ?? '-'}% of Back)`,
          `FwdVol: ${r.fwdVolRatio != null ? r.fwdVolRatio.toFixed(2) + '×' : '-'} hist  |  Front/Hist Base: ${r.baseVolRatio != null ? r.baseVolRatio.toFixed(2) + '×' : '-'} (Hist Base ${r.histBaseVolPct ?? '-'}%)`
        ].join('\n');
        return `<tr${rowClsAttr}${rowKeyAttr}>
          <td class="mono" title="${escHtml(erCalTip)}">${tickerBtnHtml}${bioWarnBadge}${newBadge}</td>
          <td title="${escHtml(erCalTip)}">${tsTagHtml}</td>
          <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
          <td class="mono" title="${escHtml(erCalTip)}"><strong>${escHtml(tsSpreadLabel)}</strong></td>
          <td data-sc="calMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
          <td data-sc="calPct" class="num mono ${isEliteErCal ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="${escHtml(erCalTip)}">${r.calPctOfBack != null ? r.calPctOfBack.toFixed(1) + '%' : '-'}</td>
          <td class="num mono ${r.fwdVolRatio != null && r.fwdVolRatio <= 0.80 ? 'strat-term-extreme' : 'strat-skew-cheap'}" title="Forward Vol ÷ Historical Expected Forward Vol">${r.fwdVolRatio != null ? r.fwdVolRatio.toFixed(2) + '×' : '-'}</td>
          <td class="num mono" title="Front Leg IV ÷ Historical Post-ER Base Vol (${r.histBaseVolPct ?? '-'}%)">${r.baseVolRatio != null ? r.baseVolRatio.toFixed(2) + '×' : '-'}</td>
          <td class="num mono" title="Days ER falls after front leg expiration (${r.nextEr || '-'})">+${r.erAfterFront ?? '-'}d</td>
          <td class="num mono" title="Minimum Open Interest across Front & Back legs">${r.minOi != null ? Number(r.minOi).toLocaleString() : '-'}</td>
          <td><span class="strat-hedge-pill unhedged">${escHtml(r.recHedge || 'Unhedged')}</span></td>
          <td class="num mono">${rankPillHtml}</td>
          <td>${actionsHtml}</td>
        </tr>${detailRowHtml}`;
      }

      const dcTodaySigStr = r.todaySigmaSigned != null
        ? `${r.todaySigmaSigned >= 0 ? '+' : ''}${Number(r.todaySigmaSigned).toFixed(2)}σ`
        : '-';
      const dcTodaySigCls = isActiveTodayDc
        ? 'strat-term-extreme'
        : (r.todaySigmaSigned != null ? (r.todaySigmaSigned >= 0 ? 'pos' : 'neg') : 'muted');
      const dcTodaySigTip = [
        dcTodayDetail || 'Today move in daily implied sigma units (|1d| / (IV30 / √252))',
        isActiveTodayDc ? '⚡ Active Today (≥ 1.10σ or ≥ 1.40× intraday vol) — doubles Deep Contango PF' : 'Quiet today (< 1.10σ)'
      ].filter(Boolean).join('\n');

      return `<tr${rowClsAttr}${rowKeyAttr}>
        <td class="mono">${tickerBtnHtml}${highlightBadge}${newBadge}</td>
        <td data-sc="close" class="num mono">$${Number(r.close).toFixed(2)}</td>
        <td data-sc="todaySigma" class="num mono ${dcTodaySigCls}" title="${escHtml(dcTodaySigTip)}">${dcTodaySigStr}</td>
        <td class="num mono ${r.ret20Pct >= 0 ? 'pos' : 'neg'}">${r.ret20Pct >= 0 ? '+' : ''}${r.ret20Pct}%</td>
        <td class="num mono">${r.iv30Pct}%</td>
        <td class="num mono ${ivPctCls}" title="1-Year IV30 Percentile">${ivPctStr}</td>
        <td class="num mono">${r.ivInHvPct != null ? r.ivInHvPct + '%' : '-'}</td>
        <td class="num mono ${termCls}" title="${escHtml(termTitle)}">${r.termRatio != null ? r.termRatio.toFixed(2) : '-'}</td>
        <td class="mono" title="${escHtml(contractTitle)}"><strong>${escHtml(contractLabel)}</strong></td>
        <td data-sc="nbbo" class="num mono" title="${escHtml(nbboTitle)}">${nbboStr}</td>
        <td data-sc="execMid" class="num mono" title="${escHtml(execMidTitle)}"><strong>${execMidStr}</strong></td>
        <td data-sc="vol" class="num mono" title="${escHtml(c25VolTitle)}">${c25VolStr}</td>
        <td data-sc="iv" class="num mono"${c25IvTitleAttr}>${c25IvStr}</td>
        <td class="num mono ${skewCls}">${skewStr}</td>
        <td class="mono muted" title="${escHtml(nextErTitle)}">${escHtml(nextErStr)}</td>
        <td><span class="strat-hedge-pill">${escHtml(r.recHedge || '-20d')}</span></td>
        <td class="num mono">${rankPillHtml}</td>
        <td>${actionsHtml}</td>
      </tr>${detailRowHtml}`;
    }).join('');

    stratVisibleSymbols = [...new Set(rows.map(r => r.ticker).filter(Boolean))].slice(0, 30);
  }

  let stratVisibleSymbols = [];
  let lastStratWatchSig = '';
  const stratLegCache = new Map(); // key: `${sym}:${exp}:${strike}:${type}` -> { bid, ask, mid, iv, volume }

  function updateStratLiveBadge(isLive) {
    if (!els.stratLiveBadge) return;
    if (activeView !== 'strategies' || stratPlaybookOpen || stratXrayOpen || stratVisibleSymbols.length === 0) {
      els.stratLiveBadge.classList.add('hidden');
      return;
    }
    els.stratLiveBadge.classList.remove('hidden');
    els.stratLiveBadge.classList.toggle('paused', !isLive);
    els.stratLiveBadge.textContent = isLive ? '● LIVE WS' : '○ WS OFF';
  }

  function syncStrategiesWatch(force = false) {
    const shouldStream = activeView === 'strategies' && !document.hidden && !stratPlaybookOpen && !stratXrayOpen && stratVisibleSymbols.length > 0;
    const symbols = shouldStream ? [...stratVisibleSymbols].sort() : [];
    const sig = JSON.stringify(symbols);
    if (!force && sig === lastStratWatchSig) return;
    if (!liveWs || liveWs.readyState !== WebSocket.OPEN) {
      updateStratLiveBadge(false);
      return;
    }
    lastStratWatchSig = sig;
    try {
      liveWs.send(JSON.stringify({ type: 'strategies-watch', symbols }));
    } catch {}
    if (!shouldStream) updateStratLiveBadge(false);
  }

  function applyStrategiesLiveBatch(msg) {
    if (activeView !== 'strategies' || stratPlaybookOpen || stratXrayOpen || !els.stratTbody) return;
    const prices = msg?.prices || {};
    const quotes = Array.isArray(msg?.quotes) ? msg.quotes : [];

    // 1. Update live leg cache from incoming option quotes
    const touchedSyms = new Set(Object.keys(prices));
    for (const q of quotes) {
      if (!q?.symbol || !q?.expiry || q.strike == null || !q.type) continue;
      touchedSyms.add(q.symbol);
      const k = `${q.symbol}:${q.expiry}:${Number(q.strike)}:${q.type}`;
      const prev = stratLegCache.get(k) || {};
      const next = { ...prev };
      if (Number.isFinite(Number(q.bid))) next.bid = Number(q.bid);
      if (Number.isFinite(Number(q.ask))) next.ask = Number(q.ask);
      if (Number.isFinite(next.bid) && Number.isFinite(next.ask) && next.ask > 0) {
        next.mid = (next.bid + next.ask) / 2;
      } else if (Number.isFinite(Number(q.mid))) {
        next.mid = Number(q.mid);
      }
      if (Number.isFinite(Number(q.iv))) next.iv = Number(q.iv);
      if (Number.isFinite(Number(q.volume))) next.volume = Number(q.volume);
      stratLegCache.set(k, next);
    }
    if (touchedSyms.size === 0) return;

    // 2. Patch matching in-memory strategy rows & visible DOM cells in-place
    const sids = stratShowAll ? stratDefs.map(d => d.id) : [stratActiveId];
    for (const sid of sids) {
      const rows = stratResults[sid]?.rows;
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        if (!touchedSyms.has(r.ticker)) continue;
        const tr = els.stratTbody.querySelector(`tr[data-strat-row="${CSS.escape(sid + ':' + r.ticker)}"]`);

        // Live underlying spot price
        const newPx = Number(prices[r.ticker]);
        if (Number.isFinite(newPx) && newPx > 0 && newPx !== r.close) {
          const prevPx = Number(r.close) || newPx;
          r.close = Number(newPx.toFixed(2));
          if (tr) {
            const td = tr.querySelector('td[data-sc="close"]');
            if (td) {
              td.textContent = `$${r.close.toFixed(2)}`;
              flashOptCell(td, r.close - prevPx);
            }
          }
          // Recompute Deep Contango Today σ live on spot ticks
          if (sid === 'deep-contango-25d' && Number.isFinite(r.prevClose) && r.prevClose > 0 && Number.isFinite(r.iv30Pct) && r.iv30Pct > 0) {
            const dailySig = (r.iv30Pct / 100) / Math.sqrt(252);
            const ret1d = r.close / r.prevClose - 1;
            const prevSig = r.todaySigmaSigned ?? 0;
            r.ret1dPct = Number((ret1d * 100).toFixed(2));
            r.todaySigmaSigned = Number((ret1d / dailySig).toFixed(2));
            r.todaySigma = Math.abs(r.todaySigmaSigned);
            r.activeToday = (r.todaySigma >= 1.10) || (Number.isFinite(r.todayParkRatio) && r.todayParkRatio >= 1.40);
            if (tr) {
              const tdSig = tr.querySelector('td[data-sc="todaySigma"]');
              if (tdSig) {
                tdSig.textContent = `${r.todaySigmaSigned >= 0 ? '+' : ''}${r.todaySigmaSigned.toFixed(2)}σ`;
                tdSig.classList.toggle('strat-term-extreme', r.activeToday);
                flashOptCell(tdSig, r.todaySigmaSigned - prevSig);
              }
            }
          }
          // Recompute straddle % of spot if applicable
          if ((sid === 'pre-er-straddle' || sid === 'intraday-vol-iv30') && Number.isFinite(r.straddleMid) && r.close > 0) {
            const newPct = Number(((r.straddleMid / r.close) * 100).toFixed(1));
            const prevPct = r.straddlePct ?? newPct;
            r.straddlePct = newPct;
            if (tr) {
              const td = tr.querySelector('td[data-sc="strdPct"]');
              if (td) {
                td.textContent = `${newPct.toFixed(1)}%`;
                flashOptCell(td, newPct - prevPct);
              }
            }
          }
        }

        // Live option NBBO / IV / Vol updates by strategy type
        if (sid === 'deep-contango-25d' || sid === 'neg-rate-coiled') {
          if (!r.expiry || r.c25K == null) continue;
          const leg = stratLegCache.get(`${r.ticker}:${r.expiry}:${Number(r.c25K)}:CALL`);
          if (!leg) continue;
          if (Number.isFinite(leg.bid) && Number.isFinite(leg.ask) && leg.ask > 0) {
            const prevMid = Number(r.c25Mid) || ((leg.bid + leg.ask) / 2);
            if (r._scanExecMid == null && Number.isFinite(Number(r.c25Mid))) r._scanExecMid = Number(r.c25Mid);
            r.c25Bid = Number(leg.bid.toFixed(2));
            r.c25Ask = Number(leg.ask.toFixed(2));
            r.c25Mid = Number(((leg.bid + leg.ask) / 2).toFixed(2));
            if (tr) {
              const td = tr.querySelector('td[data-sc="nbbo"]');
              if (td) {
                td.textContent = `${r.c25Bid.toFixed(2)}×${r.c25Ask.toFixed(2)}`;
                flashOptCell(td, r.c25Mid - prevMid);
              }
            }
          }
          if (Number.isFinite(leg.iv) && leg.iv > 0) {
            const prevIv = Number(r.c25IV) || leg.iv;
            r.c25IV = Number(leg.iv.toFixed(1));
            if (tr) {
              const td = tr.querySelector('td[data-sc="iv"]');
              if (td) {
                const ivFmt = formatStratOptIv(r.c25IV, r.expiry, r.ticker);
                td.textContent = ivFmt.text;
                if (ivFmt.title) td.title = ivFmt.title;
                flashOptCell(td, r.c25IV - prevIv);
              }
            }
          }
          if (Number.isFinite(leg.volume) && leg.volume !== r.c25Vol) {
            r.c25Vol = leg.volume;
            if (tr) {
              const td = tr.querySelector('td[data-sc="vol"]');
              if (td) td.textContent = Number(leg.volume).toLocaleString();
            }
          }
        } else if (sid === 'pre-er-straddle' || sid === 'intraday-vol-iv30') {
          if (!r.expiry || r.straddleK == null) continue;
          const cLeg = stratLegCache.get(`${r.ticker}:${r.expiry}:${Number(r.straddleK)}:CALL`);
          const pLeg = stratLegCache.get(`${r.ticker}:${r.expiry}:${Number(r.straddleK)}:PUT`);
          if (cLeg && pLeg && Number.isFinite(cLeg.bid) && Number.isFinite(cLeg.ask) && Number.isFinite(pLeg.bid) && Number.isFinite(pLeg.ask)) {
            const prevMid = Number(r.straddleMid) || 0;
            if (r._scanExecMid == null && Number.isFinite(Number(r.straddleMid ?? r.c25Mid))) r._scanExecMid = Number(r.straddleMid ?? r.c25Mid);
            const bid = Number((cLeg.bid + pLeg.bid).toFixed(2));
            const ask = Number((cLeg.ask + pLeg.ask).toFixed(2));
            const mid = Number(((bid + ask) / 2).toFixed(2));
            r.straddleBid = r.c25Bid = bid;
            r.straddleAsk = r.c25Ask = ask;
            r.straddleMid = r.c25Mid = mid;
            if (r.close > 0) r.straddlePct = Number(((mid / r.close) * 100).toFixed(1));
            if (tr) {
              const tdNbbo = tr.querySelector('td[data-sc="nbbo"]');
              if (tdNbbo) {
                tdNbbo.textContent = `${bid.toFixed(2)}×${ask.toFixed(2)}`;
                flashOptCell(tdNbbo, mid - prevMid);
              }
              const tdPct = tr.querySelector('td[data-sc="strdPct"]');
              if (tdPct && r.straddlePct != null) {
                tdPct.textContent = `${r.straddlePct.toFixed(1)}%`;
                flashOptCell(tdPct, mid - prevMid);
              }
            }
          }
          if (cLeg && pLeg && Number.isFinite(cLeg.volume) && Number.isFinite(pLeg.volume)) {
            const totV = cLeg.volume + pLeg.volume;
            r.straddleVol = r.c25Vol = totV;
            if (tr) {
              const td = tr.querySelector('td[data-sc="vol"]');
              if (td) td.textContent = totV.toLocaleString();
            }
          }
        } else if (sid === 'cheap-time-spread' || sid === 'pre-er-calendar' || sid === 'vol-spike-calendar') {
          if (!r.frontExp || !r.backExp || r.strike == null) continue;
          const cpType = (r.cp === 'P') ? 'PUT' : 'CALL';
          const fLeg = stratLegCache.get(`${r.ticker}:${r.frontExp}:${Number(r.strike)}:${cpType}`);
          const bLeg = stratLegCache.get(`${r.ticker}:${r.backExp}:${Number(r.strike)}:${cpType}`);
          if (fLeg && bLeg && Number.isFinite(fLeg.mid) && Number.isFinite(bLeg.mid) && bLeg.mid > 0) {
            const prevCalMid = Number(r.calMid) || 0;
            if (r._scanExecMid == null && Number.isFinite(Number(r.calMid ?? r.c25Mid))) r._scanExecMid = Number(r.calMid ?? r.c25Mid);
            const calMid = Number((bLeg.mid - fLeg.mid).toFixed(2));
            const calPct = Number(((calMid / bLeg.mid) * 100).toFixed(1));
            if (Number.isFinite(bLeg.bid) && Number.isFinite(fLeg.ask)) r.calBid = r.c25Bid = Number(Math.max(0, bLeg.bid - fLeg.ask).toFixed(2));
            if (Number.isFinite(bLeg.ask) && Number.isFinite(fLeg.bid)) r.calAsk = r.c25Ask = Number(Math.max(r.calBid || 0, bLeg.ask - fLeg.bid).toFixed(2));
            r.calMid = r.c25Mid = calMid;
            r.calPctOfBack = calPct;
            if (tr) {
              const tdNbbo = tr.querySelector('td[data-sc="nbbo"]');
              if (tdNbbo && r.calBid != null && r.calAsk != null) {
                tdNbbo.textContent = `${r.calBid.toFixed(2)}×${r.calAsk.toFixed(2)}`;
                flashOptCell(tdNbbo, calMid - prevCalMid);
              }
              const tdPct = tr.querySelector('td[data-sc="calPct"]');
              if (tdPct) {
                tdPct.textContent = `${calPct.toFixed(1)}%`;
                flashOptCell(tdPct, calMid - prevCalMid);
              }
            }
          }
          if ((fLeg?.iv || bLeg?.iv) && tr) {
            if (Number.isFinite(fLeg?.iv)) r.frontIvRawPct = r.frontIvPct = Number(fLeg.iv.toFixed(1));
            if (Number.isFinite(bLeg?.iv)) r.backIvRawPct = r.backIvPct = r.c25IV = Number(bLeg.iv.toFixed(1));
            const fFmt = formatStratOptIv(r.frontIvRawPct ?? r.frontIvPct, r.frontExp, r.ticker);
            const bFmt = formatStratOptIv(r.backIvRawPct ?? r.backIvPct, r.backExp, r.ticker);
            const tdFb = tr.querySelector('td[data-sc="fbIv"]');
            if (tdFb) {
              tdFb.textContent = `${fFmt.dispIv != null ? fFmt.dispIv.toFixed(1) : '-'} / ${bFmt.dispIv != null ? bFmt.dispIv.toFixed(1) : '-'}`;
            }
            const tdIv = tr.querySelector('td[data-sc="iv"]');
            if (tdIv && bFmt.dispIv != null) {
              tdIv.textContent = bFmt.text;
              if (bFmt.title) tdIv.title = bFmt.title;
            }
          }
        } else if (sid === 'macro-panic-put-credit') {
          if (!r.expiry || r.shortK == null || r.longK == null) continue;
          const sLeg = stratLegCache.get(`${r.ticker}:${r.expiry}:${Number(r.shortK)}:PUT`);
          const lLeg = stratLegCache.get(`${r.ticker}:${r.expiry}:${Number(r.longK)}:PUT`);
          if (sLeg && lLeg && Number.isFinite(sLeg.mid) && Number.isFinite(lLeg.mid)) {
            const prevCrMid = Number(r.creditMid) || 0;
            if (r._scanExecMid == null && Number.isFinite(Number(r.creditMid ?? r.c25Mid))) r._scanExecMid = Number(r.creditMid ?? r.c25Mid);
            const crMid = Number(Math.max(0.01, sLeg.mid - lLeg.mid).toFixed(2));
            if (Number.isFinite(sLeg.bid) && Number.isFinite(lLeg.ask)) r.creditBid = r.c25Bid = Number(Math.max(0.01, sLeg.bid - lLeg.ask).toFixed(2));
            if (Number.isFinite(sLeg.ask) && Number.isFinite(lLeg.bid)) r.creditAsk = r.c25Ask = Number(Math.max(r.creditBid || 0.01, sLeg.ask - lLeg.bid).toFixed(2));
            r.creditMid = r.c25Mid = crMid;
            if (tr) {
              const tdNbbo = tr.querySelector('td[data-sc="nbbo"]');
              if (tdNbbo && r.creditBid != null && r.creditAsk != null) {
                tdNbbo.textContent = `${r.creditBid.toFixed(2)}×${r.creditAsk.toFixed(2)}`;
                flashOptCell(tdNbbo, crMid - prevCrMid);
              }
            }
          }
        }
      }
    }
  }

  const stratRefreshingTickers = new Set();

  async function refreshStrategyTickerRow(ticker, targetStrategyId) {
    const sym = sanitizeSymbol(ticker);
    const sid = targetStrategyId || stratActiveId;
    if (!sym || !sid) return;
    const key = `${sid}:${sym}`;
    if (stratRefreshingTickers.has(key)) return;
    stratRefreshingTickers.add(key);
    renderStrategiesTable();
    try {
      const res = await fetch('/api/strategies/refresh-ticker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategyId: sid, ticker: sym })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Refresh failed (HTTP ${res.status})`);
      if (data.results) {
        stratResults = data.results;
        saveStrategiesLocalCache();
      }
      if (data.stillValid && data.row) {
        const skewNote = data.row.callSkewPts != null ? `, 25dC-ATM ${data.row.callSkewPts > 0 ? '+' : ''}${data.row.callSkewPts}` : '';
        showToast(`${sym} still qualifies ($${Number(data.row.close).toFixed(2)}, IV30 ${data.row.iv30Pct}%${skewNote})`);
      } else {
        const reason = Array.isArray(data.reasons) && data.reasons.length ? data.reasons[0] : 'no longer meets strategy criteria';
        showToast(`Removed ${sym} — ${reason}`);
      }
    } catch (err) {
      showToast(err.message || `Failed to refresh ${sym}`);
    } finally {
      stratRefreshingTickers.delete(key);
      renderStrategiesView();
    }
  }

  function buildPlaybookHtml(stratId, { forPrint = false } = {}) {
    const pb = window.STRATEGY_PLAYBOOKS?.[stratId];
    if (!pb) return '<div class="strat-pb-empty">Playbook not available for this strategy.</div>';

    const kpiHtml = (pb.kpis || []).map(k => `
      <div class="strat-pb-kpi">
        <div class="strat-pb-kpi-label">${escHtml(k.label)}</div>
        <div class="strat-pb-kpi-val mono">${escHtml(k.value)}</div>
        <div class="strat-pb-kpi-sub">${escHtml(k.sub || '')}</div>
      </div>`).join('');

    const thesisHtml = (pb.thesis || []).map(p => `<p>${escHtml(p)}</p>`).join('');

    const uniRows = (pb.universe || []).map(u => `
      <tr>
        <td class="strat-pb-key">${escHtml(u.filter)}</td>
        <td>${escHtml(u.rule)}</td>
      </tr>`).join('');

    const factorRows = (pb.factors || []).map(f => `
      <tr>
        <td class="strat-pb-key">${escHtml(f.factor)}</td>
        <td class="mono">${escHtml(f.rule)}</td>
        <td class="mono strat-pb-weight">${escHtml(f.weight)}</td>
        <td>${escHtml(f.contribution)}</td>
      </tr>`).join('');

    const btHead = (pb.backtest?.columns || []).map(c => `<th>${escHtml(c)}</th>`).join('');
    const btRows = (pb.backtest?.rows || []).map((row, idx) => `
      <tr class="${idx === 0 ? 'strat-pb-bt-lead' : ''}">
        ${row.map((cell, ci) => `<td class="${ci > 0 && ci < row.length - 1 ? 'mono' : ''}">${escHtml(cell)}</td>`).join('')}
      </tr>`).join('');

    const execSteps = (pb.execution || []).map((ex, i) => `
      <div class="strat-pb-step">
        <div class="strat-pb-step-num mono">${i + 1}</div>
        <div class="strat-pb-step-body">
          <div class="strat-pb-step-title">${escHtml(ex.step)}</div>
          <div class="strat-pb-step-detail">${escHtml(ex.detail)}</div>
        </div>
      </div>`).join('');

    return `
      <div class="strat-pb-doc accent-${escHtml(pb.accent || 'blue')}">
        ${forPrint ? '' : `<div class="strat-pb-toolbar">
          <button type="button" class="btn-xs btn-xs-blue" data-playbook-close>← Back to Live Opportunities</button>
          <div class="strat-pb-toolbar-right">
            <span class="strat-pb-toolbar-hint">Research &amp; Execution Playbook</span>
            <button type="button" class="btn-xs" data-playbook-print="${escHtml(stratId)}" title="Open clean printable view to save as PDF">🖨 Print / Save PDF</button>
          </div>
        </div>`}

        <div class="strat-pb-hero">
          <div class="strat-pb-hero-top">
            <h2 class="strat-pb-title">${escHtml(pb.title)}</h2>
            <span class="strat-pb-badge">${escHtml(pb.badge)}</span>
          </div>
          <p class="strat-pb-subtitle">${escHtml(pb.subtitle)}</p>
          <div class="strat-pb-kpis">${kpiHtml}</div>
        </div>

        <section class="strat-pb-section">
          <h3>1. Core Thesis &amp; Edge Mechanics</h3>
          <div class="strat-pb-prose">${thesisHtml}</div>
        </section>

        <section class="strat-pb-section">
          <h3>2. Universe &amp; Pre-Filter Waterfall</h3>
          <table class="strat-pb-table">
            <thead><tr><th style="width:28%;">Filter Gate</th><th>Live Scanner Rule</th></tr></thead>
            <tbody>${uniRows}</tbody>
          </table>
        </section>

        <section class="strat-pb-section">
          <h3>3. Factors, Weights &amp; Empirical Contributions</h3>
          <table class="strat-pb-table">
            <thead><tr><th style="width:22%;">Factor</th><th style="width:24%;">Rule / Threshold</th><th style="width:12%;">Score</th><th>Contribution to Profit Factor</th></tr></thead>
            <tbody>${factorRows}</tbody>
          </table>
        </section>

        <section class="strat-pb-section">
          <h3>4. Backtested Performance</h3>
          <p class="strat-pb-caption">${escHtml(pb.backtest?.caption || '')}</p>
          <table class="strat-pb-table strat-pb-bt-table">
            <thead><tr>${btHead}</tr></thead>
            <tbody>${btRows}</tbody>
          </table>
        </section>

        <section class="strat-pb-section">
          <h3>5. Optimal Execution &amp; Trade Management</h3>
          <div class="strat-pb-steps">${execSteps}</div>
        </section>
      </div>`;
  }

  function printStrategyPlaybook(stratId) {
    const pb = window.STRATEGY_PLAYBOOKS?.[stratId];
    if (!pb) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(pb.title)} — Strategy Playbook</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; margin: 28px 34px; line-height: 1.5; font-size: 13px; }
        .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
        .strat-pb-hero-top { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; margin-bottom: 8px; }
        .strat-pb-title { margin: 0; font-size: 20px; color: #0f172a; }
        .strat-pb-badge { background: #e0e7ff; color: #1e3a8a; font-weight: 700; font-size: 11px; padding: 3px 9px; border-radius: 99px; }
        .strat-pb-subtitle { color: #374151; margin: 0 0 14px; font-size: 13px; }
        .strat-pb-kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 18px; }
        .strat-pb-kpi { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
        .strat-pb-kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
        .strat-pb-kpi-val { font-size: 15px; font-weight: 700; color: #0f172a; margin: 2px 0; }
        .strat-pb-kpi-sub { font-size: 10px; color: #475569; }
        .strat-pb-section { margin-bottom: 18px; page-break-inside: avoid; }
        .strat-pb-section h3 { font-size: 14px; color: #1e3a8a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 0 0 8px; }
        .strat-pb-prose p { margin: 0 0 7px; color: #1f2937; }
        .strat-pb-caption { margin: 0 0 6px; font-size: 11.5px; color: #475569; font-style: italic; }
        .strat-pb-table { width: 100%; border-collapse: collapse; font-size: 12px; }
        .strat-pb-table th { text-align: left; background: #f1f5f9; border: 1px solid #cbd5e1; padding: 6px 8px; font-weight: 700; color: #0f172a; }
        .strat-pb-table td { border: 1px solid #e2e8f0; padding: 6px 8px; vertical-align: top; }
        .strat-pb-key { font-weight: 600; color: #0f172a; }
        .strat-pb-bt-lead td { background: #fefce8; font-weight: 600; }
        .strat-pb-steps { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .strat-pb-step { display: flex; gap: 10px; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
        .strat-pb-step-num { width: 22px; height: 22px; border-radius: 50%; background: #1e3a8a; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 11px; flex-shrink: 0; }
        .strat-pb-step-title { font-weight: 700; color: #0f172a; margin-bottom: 2px; }
        .strat-pb-step-detail { font-size: 11.5px; color: #334155; }
      </style>
    </head><body>${buildPlaybookHtml(stratId, { forPrint: true })}</body></html>`);
    win.document.close();
    setTimeout(() => { try { win.focus(); win.print(); } catch {} }, 250);
  }

  function renderStrategyXray() {
    if (!els.stratXrayView || !els.stratScroll) return;
    if (!stratXrayOpen) {
      els.stratXrayView.classList.add('hidden');
      return;
    }
    els.stratXrayView.classList.remove('hidden');
    els.stratScroll.classList.add('hidden');
    if (els.stratPlaybookView) els.stratPlaybookView.classList.add('hidden');
    if (els.stratFunnelBar) els.stratFunnelBar.classList.add('hidden');

    if (stratXrayLoading) {
      els.stratXrayView.innerHTML = `
        <div class="strat-pb-doc">
          <div class="strat-pb-toolbar">
            <button type="button" class="btn-xs btn-xs-blue" data-xray-close>← Back to Live Opportunities</button>
            <span class="strat-pb-toolbar-hint">Symbol Strategy X-Ray</span>
          </div>
          <div class="strat-xray-loading">
            <div class="strat-xray-spinner"></div>
            <div>Testing <strong class="mono">${escHtml(stratXrayTicker)}</strong> live across all 5 volatility strategies...</div>
            <div class="muted" style="font-size:11px;">Pulling live spot, IV30/IV90 term structure, 20d Parkinson intraday vol, borrow rebate, ER decomposition &amp; option chains</div>
          </div>
        </div>`;
      return;
    }

    if (stratXrayError) {
      els.stratXrayView.innerHTML = `
        <div class="strat-pb-doc">
          <div class="strat-pb-toolbar">
            <button type="button" class="btn-xs btn-xs-blue" data-xray-close>← Back to Live Opportunities</button>
            <span class="strat-pb-toolbar-hint">Symbol Strategy X-Ray</span>
          </div>
          <div class="strat-xray-error">
            <strong>Could not test ${escHtml(stratXrayTicker || 'symbol')}:</strong> ${escHtml(stratXrayError)}
          </div>
        </div>`;
      return;
    }

    const rep = stratXrayReport;
    if (!rep) return;
    const s = rep.snapshot || {};
    const passCount = (rep.strategies || []).filter(x => x.status === 'PASS').length;
    const nearCount = (rep.strategies || []).filter(x => x.status === 'NEAR_MISS').length;

    const snapPills = [
      { k: 'Spot', v: `$${Number(s.close || 0).toFixed(2)}`, sub: `${s.above50 ? 'Above' : 'Below'} 50-DMA ($${s.sma50 ?? '-'})` },
      { k: 'IV30 / IV90', v: `${s.iv30Pct ?? '-'}% / ${s.iv90Pct ?? '-'}%`, sub: `Ratio ${s.termRatio ?? '-'} · 1Y Pct ${s.ivPct1y != null ? s.ivPct1y + '%' : '-'}` },
      { k: 'TrimPark20', v: s.trimParkPct != null ? `${s.trimParkPct}%` : 'N/A', sub: s.parkIvRatio != null ? `${s.parkIvRatio}× IV30` : '20d Intraday Vol' },
      { k: 'Borrow Rebate', v: s.rebateRate != null ? `${s.rebateRate}%` : 'ETB', sub: s.feeRate != null ? `Fee ${s.feeRate}%` : 'Easy to Borrow' },
      { k: 'Next ER', v: s.nextEr || 'N/A', sub: s.daysToEr != null ? `${s.daysToEr}d away` : 'No upcoming ER' }
    ].map(p => `
      <div class="strat-pb-kpi">
        <div class="strat-pb-kpi-label">${escHtml(p.k)}</div>
        <div class="strat-pb-kpi-val mono">${escHtml(p.v)}</div>
        <div class="strat-pb-kpi-sub">${escHtml(p.sub)}</div>
      </div>`).join('');

    const cardsHtml = (rep.strategies || []).map(st => {
      const stCls = st.status === 'PASS' ? 'pass' : (st.status === 'NEAR_MISS' ? 'near' : 'fail');
      const stLabel = st.status === 'PASS' ? '✓ PASS' : (st.status === 'NEAR_MISS' ? '~ NEAR MISS' : '✕ FAIL');
      const scoreTxt = st.status === 'PASS'
        ? `${st.score}/${st.maxScore}`
        : (st.potentialScore > 0 ? `Pot. ${st.potentialScore}/${st.maxScore}` : `0/${st.maxScore}`);
      const checksHtml = (st.checks || []).map(c => {
        const ckCls = c.pass ? 'pass' : (c.near || c.soft ? 'near' : 'fail');
        const ckIcon = c.pass ? '✓' : (c.near || c.soft ? '~' : '✕');
        return `<div class="strat-xray-check ${ckCls}" title="Target: ${escHtml(c.target)}">
          <span class="strat-xray-check-icon">${ckIcon}</span>
          <div class="strat-xray-check-body">
            <div class="strat-xray-check-lbl">${escHtml(c.label)}${c.soft ? ' <em>(cap)</em>' : ''}</div>
            <div class="strat-xray-check-val mono">${escHtml(c.value)}</div>
            <div class="strat-xray-check-tgt">Need: ${escHtml(c.target)}</div>
          </div>
        </div>`;
      }).join('');

      const warnHtml = (st.softWarnings || []).length
        ? `<div class="strat-xray-warns">${st.softWarnings.map(w => `<div class="strat-xray-warn-item">⚠ ${escHtml(w)}</div>`).join('')}</div>`
        : '';

      const idea = st.tradeIdea;
      const ideaHtml = idea ? `
        <div class="strat-xray-idea mono">
          <span><strong>Contract:</strong> ${escHtml(idea.contract)}</span>
          <span><strong>NBBO:</strong> ${escHtml(idea.nbbo)}</span>
          <span><strong>Mid:</strong> ${escHtml(idea.mid)}</span>
          <span><strong>IV:</strong> ${escHtml(idea.ivPct)}</span>
          <span><strong>Plan:</strong> ${escHtml(idea.plan)}</span>
        </div>` : '';

      return `
        <div class="strat-xray-card ${stCls}">
          <div class="strat-xray-card-head">
            <div class="strat-xray-card-title-wrap">
              <span class="strat-xray-status ${stCls}">${stLabel}</span>
              <strong class="strat-xray-card-title">${escHtml(st.name)}</strong>
              ${st.highlight ? `<span class="strat-extreme-pill">${escHtml(st.highlight)}</span>` : ''}
            </div>
            <div class="strat-xray-card-right">
              <span class="strat-xray-score mono">${escHtml(scoreTxt)}</span>
              <button type="button" class="btn-xs" data-xray-playbook="${escHtml(st.id)}" title="Open this strategy's Playbook">📖 Rules</button>
            </div>
          </div>
          <div class="strat-xray-summary">${escHtml(st.summary)}</div>
          ${ideaHtml}
          ${warnHtml}
          <div class="strat-xray-checks">${checksHtml}</div>
        </div>`;
    }).join('');

    els.stratXrayView.innerHTML = `
      <div class="strat-pb-doc">
        <div class="strat-pb-toolbar">
          <button type="button" class="btn-xs btn-xs-blue" data-xray-close>← Back to Live Opportunities</button>
          <div class="strat-pb-toolbar-right">
            <button type="button" class="btn-xs" data-xray-open-opt="${escHtml(rep.ticker)}">Options Chain</button>
            <button type="button" class="btn-xs" data-xray-open-vc="${escHtml(rep.ticker)}">Vol Chart</button>
            <button type="button" class="btn-xs btn-xs-blue" data-xray-retest="${escHtml(rep.ticker)}">↻ Re-Test</button>
          </div>
        </div>

        <div class="strat-pb-hero">
          <div class="strat-pb-hero-top">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <h2 class="strat-pb-title mono">${escHtml(rep.ticker)}</h2>
              <span style="font-size:13px;color:#cbd5e1;">${escHtml(s.name || '')}</span>
              ${s.isBiotech ? '<span class="strat-bio-warn">⚠ BIO</span>' : ''}
              ${s.hasDividend ? '<span class="strat-xray-div-pill">DIVIDEND PAYER</span>' : ''}
            </div>
            <span class="strat-pb-badge">${passCount} Pass · ${nearCount} Near Miss · ${Math.max(0, (rep.strategies || []).length - passCount - nearCount)} Fail</span>
          </div>
          <p class="strat-pb-subtitle">${escHtml([s.sector, s.industry, s.issueType].filter(Boolean).join(' · ') || 'Live 6-Strategy X-Ray Diagnostic')} · Tested ${formatStratTime(rep.testedAt)}</p>
          <div class="strat-pb-kpis">${snapPills}</div>
        </div>

        <div class="strat-xray-cards">${cardsHtml}</div>
      </div>`;
    els.stratXrayView.scrollTop = 0;
  }

  async function runSymbolStrategyTest(rawTicker) {
    const sym = sanitizeSymbol(rawTicker);
    if (!sym) {
      showToast('Enter a valid ticker symbol to test');
      return;
    }
    if (els.stratTestInput) els.stratTestInput.value = sym;
    stratXrayTicker = sym;
    stratXrayOpen = true;
    stratPlaybookOpen = false;
    stratXrayLoading = true;
    stratXrayError = '';
    stratXrayReport = null;
    if (activeView !== 'strategies') switchView('strategies');
    else renderStrategiesView();

    if (els.btnStratTest) els.btnStratTest.disabled = true;
    try {
      const resp = await fetch('/api/strategies/test-symbol', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker: sym })
      });
      const data = await resp.json();
      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || 'Failed to test symbol');
      }
      stratXrayReport = data.report;
      stratXrayError = '';
    } catch (err) {
      stratXrayError = err.message || 'Failed to test symbol';
      stratXrayReport = null;
    } finally {
      stratXrayLoading = false;
      if (els.btnStratTest) els.btnStratTest.disabled = false;
      renderStrategiesView();
    }
  }

  function renderStrategyPlaybook() {
    if (!els.stratPlaybookView || !els.stratScroll) return;
    if (stratXrayOpen) {
      els.stratPlaybookView.classList.add('hidden');
      renderStrategyXray();
      return;
    }
    if (els.stratXrayView) els.stratXrayView.classList.add('hidden');
    const showGuide = !stratShowAll && stratPlaybookOpen;
    els.stratPlaybookView.classList.toggle('hidden', !showGuide);
    els.stratScroll.classList.toggle('hidden', showGuide);
    if (showGuide) {
      if (els.stratFunnelBar) els.stratFunnelBar.classList.add('hidden');
      els.stratPlaybookView.innerHTML = buildPlaybookHtml(stratActiveId);
      els.stratPlaybookView.scrollTop = 0;
    }
  }

  function renderStrategiesView() {
    renderStrategiesSidebar();
    renderStrategiesHeader();
    if (stratXrayOpen) {
      renderStrategyXray();
    } else if (!stratShowAll && stratPlaybookOpen) {
      renderStrategyPlaybook();
    } else {
      renderStrategyPlaybook();
      renderStrategiesTable();
    }
    syncStrategiesWatch();
  }

  if (els.stratTestForm) {
    els.stratTestForm.addEventListener('submit', (e) => {
      e.preventDefault();
      runSymbolStrategyTest(els.stratTestInput?.value || '');
    });
  }
  if (els.btnOptTestStrat) {
    els.btnOptTestStrat.addEventListener('click', () => {
      const sym = sanitizeSymbol(optSymbol || els.optSymInput?.value || '');
      if (!sym) return showToast('Load a symbol in Options first');
      runSymbolStrategyTest(sym);
    });
  }
  if (els.stratXrayView) {
    els.stratXrayView.addEventListener('click', (e) => {
      if (e.target.closest('[data-xray-close]')) {
        stratXrayOpen = false;
        renderStrategiesView();
        return;
      }
      const retestBtn = e.target.closest('[data-xray-retest]');
      if (retestBtn) {
        return runSymbolStrategyTest(retestBtn.dataset.xrayRetest);
      }
      const optBtn = e.target.closest('[data-xray-open-opt]');
      if (optBtn) {
        return jumpToSymbolFromStrategy(optBtn.dataset.xrayOpenOpt, 'options');
      }
      const vcBtn = e.target.closest('[data-xray-open-vc]');
      if (vcBtn) {
        return jumpToSymbolFromStrategy(vcBtn.dataset.xrayOpenVc, 'vol-chart');
      }
      const pbBtn = e.target.closest('[data-xray-playbook]');
      if (pbBtn) {
        stratXrayOpen = false;
        stratShowAll = false;
        stratActiveId = pbBtn.dataset.xrayPlaybook;
        stratPlaybookOpen = true;
        renderStrategiesView();
      }
    });
  }

  if (els.tabStrategies) {
    els.tabStrategies.addEventListener('click', () => switchView('strategies'));
  }
  if (els.chkStratAll) {
    els.chkStratAll.addEventListener('change', () => {
      stratShowAll = Boolean(els.chkStratAll.checked);
      stratXrayOpen = false;
      if (stratShowAll) stratPlaybookOpen = false;
      stratSort = { key: 'rankScore', dir: 'desc' };
      renderStrategiesView();
    });
  }
  if (els.stratList) {
    els.stratList.addEventListener('click', (e) => {
      stratXrayOpen = false;
      const pbBtn = e.target.closest('[data-strat-playbook]');
      if (pbBtn) {
        e.stopPropagation();
        const id = pbBtn.dataset.stratPlaybook;
        if (!stratShowAll && stratActiveId === id && stratPlaybookOpen) {
          stratPlaybookOpen = false;
        } else {
          stratShowAll = false;
          stratActiveId = id;
          stratPlaybookOpen = true;
        }
        renderStrategiesView();
        return;
      }
      const btn = e.target.closest('[data-strat-id]');
      if (!btn) return;
      stratShowAll = false;
      stratActiveId = btn.dataset.stratId;
      stratSort = { key: 'rankScore', dir: 'desc' };
      renderStrategiesView();
    });
  }
  if (els.stratPlaybookView) {
    els.stratPlaybookView.addEventListener('click', (e) => {
      if (e.target.closest('[data-playbook-close]')) {
        stratPlaybookOpen = false;
        renderStrategiesView();
        return;
      }
      const printBtn = e.target.closest('[data-playbook-print]');
      if (printBtn) {
        printStrategyPlaybook(printBtn.dataset.playbookPrint);
      }
    });
  }
  const stratNewDrawer = $('strat-new-drawer');
  const stratNewDrawerHead = $('strat-new-drawer-head');
  const stratNewChevron = $('strat-new-chevron');
  let stratNewCollapsed = false;
  try { stratNewCollapsed = localStorage.getItem('ot_strat_new_collapsed') === '1'; } catch {}
  function applyStratNewDrawerState() {
    if (stratNewDrawer) stratNewDrawer.classList.toggle('collapsed', stratNewCollapsed);
    if (stratNewChevron) stratNewChevron.textContent = stratNewCollapsed ? '▸' : '▾';
  }
  applyStratNewDrawerState();
  if (stratNewDrawerHead) {
    stratNewDrawerHead.addEventListener('click', () => {
      stratNewCollapsed = !stratNewCollapsed;
      try { localStorage.setItem('ot_strat_new_collapsed', stratNewCollapsed ? '1' : '0'); } catch {}
      applyStratNewDrawerState();
    });
  }
  if (els.stratAlertsFeed) {
    els.stratAlertsFeed.addEventListener('click', (e) => {
      const vcBtn = e.target.closest('[data-alert-vc]');
      if (vcBtn) {
        e.stopPropagation();
        return jumpToSymbolFromStrategy(vcBtn.dataset.alertVc, 'vol-chart');
      }
      const card = e.target.closest('[data-alert-sym]');
      if (card) jumpToSymbolFromStrategy(card.dataset.alertSym, 'options');
    });
  }
  if (els.btnStratRunOne) {
    els.btnStratRunOne.addEventListener('click', () => runStrategiesNow(stratActiveId));
  }
  if (els.btnStratRunAll) {
    els.btnStratRunAll.addEventListener('click', () => runStrategiesNow('all'));
  }
  if (els.btnStratAlertsToggle) {
    els.btnStratAlertsToggle.addEventListener('click', () => toggleActiveStrategyAlerts());
  }
  if (els.stratThead) {
    els.stratThead.addEventListener('click', (e) => {
      const th = e.target.closest('[data-strat-sort]');
      if (!th || th.dataset.stratSort === 'actions') return;
      const k = th.dataset.stratSort;
      if (stratSort.key === k) {
        stratSort.dir = stratSort.dir === 'desc' ? 'asc' : 'desc';
      } else {
        stratSort = { key: k, dir: k === 'ticker' ? 'asc' : 'desc' };
      }
      renderStrategiesTable();
    });
  }
  if (els.stratTbody) {
    els.stratTbody.addEventListener('click', (e) => {
      const refBtn = e.target.closest('[data-refresh-ticker]');
      if (refBtn) return refreshStrategyTickerRow(refBtn.dataset.refreshTicker, refBtn.dataset.refreshStrat);
      const optBtn = e.target.closest('[data-jump-opt]');
      if (optBtn) return jumpToSymbolFromStrategy(optBtn.dataset.jumpOpt, 'options', { targetExpiry: optBtn.dataset.jumpExp || '' });
      const vcBtn = e.target.closest('[data-jump-vc]');
      if (vcBtn) return jumpToSymbolFromStrategy(vcBtn.dataset.jumpVc, 'vol-chart');
      const pbBtn = e.target.closest('[data-open-playbook]');
      if (pbBtn) {
        stratShowAll = false;
        stratXrayOpen = false;
        stratActiveId = pbBtn.dataset.openPlaybook;
        stratPlaybookOpen = true;
        renderStrategiesView();
        return;
      }
      if (e.target.closest('.strat-detail-row')) return;
      const toggleBtn = e.target.closest('[data-toggle-rank]');
      const rowEl = e.target.closest('tr[data-strat-row]');
      const key = toggleBtn?.dataset.toggleRank || rowEl?.dataset.stratRow;
      if (key) {
        if (stratExpandedKeys.has(key)) stratExpandedKeys.delete(key);
        else stratExpandedKeys.add(key);
        renderStrategiesTable();
      }
    });
  }

  // ==================== PROGRAM-WIDE COLUMN CHOOSER, DRAG-REORDER & RESIZE ====================
  const TABLE_LAYOUTS_STORAGE_KEY = 'ot_table_layouts_v1';
  let tableLayouts = {};
  try {
    tableLayouts = JSON.parse(localStorage.getItem(TABLE_LAYOUTS_STORAGE_KEY) || '{}') || {};
  } catch {
    tableLayouts = {};
  }
  function saveTableLayouts() {
    try {
      localStorage.setItem(TABLE_LAYOUTS_STORAGE_KEY, JSON.stringify(tableLayouts));
    } catch {}
  }

  const btnGlobalColumns = $('btn-global-columns');
  const popGlobalColumns = $('popover-global-columns');
  const globalColTitle = $('global-col-title');
  const globalColList = $('global-col-list');
  const btnGlobalColClose = $('btn-global-col-close');
  const btnGlobalColShowAll = $('btn-global-col-showall');
  const btnGlobalColReset = $('btn-global-col-reset');

  function getTableContextForView(view) {
    if (view === 'tape') {
      return { key: 'tape', title: 'Trade Tape Columns', table: document.querySelector('#tape-main table.tape-table'), allowReorder: true, allowHide: true };
    }
    if (view === 'ts') {
      return { key: 'ts', title: 'Time & Sales Columns', table: document.querySelector('#ts-main table.ts-table'), allowReorder: true, allowHide: true };
    }
    if (view === 'rh') {
      return { key: 'rh', title: 'Repeated Hits Columns', table: document.querySelector('#rh-main table.rh-table'), allowReorder: true, allowHide: true };
    }
    if (view === 'options') {
      return { key: 'options', title: 'Options Chain Columns', table: document.querySelector('#options-main table.opt-table'), allowReorder: false, allowHide: false, useNativeOptPop: true };
    }
    if (view === 'scanner') {
      return { key: 'scanner', title: 'Scanner Columns', table: $('scan-table'), allowReorder: true, allowHide: true };
    }
    if (view === 'strategies') {
      const subKey = stratShowAll ? 'all' : stratActiveId;
      const subTitle = stratShowAll ? 'All Strategies' : (stratDefs.find(s => s.id === stratActiveId)?.shortName || stratActiveId);
      return { key: `strategies:${subKey}`, title: `${subTitle} Columns`, table: $('strat-table'), allowReorder: true, allowHide: true };
    }
    if (view === 'news') {
      return { key: 'news', title: 'News Columns', table: $('news-table'), allowReorder: true, allowHide: true };
    }
    return null;
  }

  function getHeaderRow(table) {
    if (!table || !table.tHead || !table.tHead.rows.length) return null;
    // Use the last header row (handles multi-row headers like Options Chain cleanly)
    return table.tHead.rows[table.tHead.rows.length - 1];
  }

  function deriveColKey(th, idx) {
    if (th.dataset.colKey) return th.dataset.colKey;
    const raw = th.dataset.col || th.dataset.stratSort || th.dataset.sort || th.dataset.scanSort || th.textContent.replace(/[▲▼]/g, '').trim();
    const norm = String(raw || `col_${idx}`).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const key = norm || `col_${idx}`;
    th.dataset.colKey = key;
    return key;
  }

  function deriveColLabel(th, key) {
    const txt = th.textContent.replace(/[▲▼]/g, '').trim();
    return txt || key.toUpperCase();
  }

  function ensureResizeHandle(th, getLayoutKey) {
    if (th.querySelector('.col-resize-handle')) return;
    const handle = document.createElement('span');
    handle.className = 'col-resize-handle';
    handle.title = 'Drag to resize column (double-click to reset)';
    handle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    handle.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const colKey = th.dataset.colKey;
      const lKey = getLayoutKey();
      if (lKey && colKey && tableLayouts[lKey]?.widths) {
        delete tableLayouts[lKey].widths[colKey];
        saveTableLayouts();
      }
      th.style.width = '';
      th.style.minWidth = '';
    });
    handle.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = th.getBoundingClientRect().width;
      handle.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      const table = th.closest('table');
      if (table) table._otSuppressClickUntil = Date.now() + 300;

      const onMove = (me) => {
        const nextW = Math.max(42, Math.min(600, Math.round(startW + (me.clientX - startX))));
        th.style.width = `${nextW}px`;
        th.style.minWidth = `${nextW}px`;
      };
      const onUp = (ue) => {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        handle.classList.remove('resizing');
        document.body.style.cursor = '';
        if (table) table._otSuppressClickUntil = Date.now() + 200;
        const finalW = Math.max(42, Math.min(600, Math.round(startW + (ue.clientX - startX))));
        const lKey = getLayoutKey();
        const colKey = th.dataset.colKey;
        if (lKey && colKey) {
          if (!tableLayouts[lKey]) tableLayouts[lKey] = {};
          if (!tableLayouts[lKey].widths) tableLayouts[lKey].widths = {};
          tableLayouts[lKey].widths[colKey] = finalW;
          saveTableLayouts();
        }
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
    th.appendChild(handle);
  }

  let dragColState = null;

  function applyTableLayout(table, layoutKey, { allowReorder = true, allowHide = true } = {}) {
    if (!table || table._otApplying) return;
    const hRow = getHeaderRow(table);
    if (!hRow) return;
    const ths = Array.from(hRow.children).filter(el => el.tagName === 'TH');
    if (ths.length < 2) return;

    table._otApplying = true;
    try {
      // Tag every TH with a unique stable key
      const seenKeys = new Map();
      const keys = ths.map((th, idx) => {
        let k = deriveColKey(th, idx);
        const count = seenKeys.get(k) || 0;
        seenKeys.set(k, count + 1);
        if (count > 0) {
          k = `${k}_${count}`;
          th.dataset.colKey = k;
        }
        return k;
      });

      const layout = tableLayouts[layoutKey] || {};
      const widths = layout.widths || {};
      const hiddenSet = new Set(Array.isArray(layout.hidden) ? layout.hidden : []);

      // 1. Reorder columns if custom order exists and matches current table columns
      let activeKeys = keys;
      if (allowReorder && Array.isArray(layout.order) && layout.order.length > 0) {
        const currentSet = new Set(keys);
        const desired = layout.order.filter(k => currentSet.has(k));
        for (const k of keys) if (!desired.includes(k)) desired.push(k);

        const needsMove = desired.some((k, i) => keys[i] !== k);
        if (needsMove) {
          const idxByKey = new Map(keys.map((k, i) => [k, i]));
          const perm = desired.map(k => idxByKey.get(k));

          // Reorder header cells
          const reorderedThs = perm.map(i => ths[i]);
          for (const th of reorderedThs) hRow.appendChild(th);

          // Reorder matching tbody rows
          const bodies = Array.from(table.tBodies || []);
          for (const tbody of bodies) {
            for (const tr of Array.from(tbody.rows)) {
              if (tr.children.length !== ths.length) continue;
              const cells = Array.from(tr.children);
              for (const idx of perm) tr.appendChild(cells[idx]);
            }
          }
          activeKeys = desired;
        }
      }

      // 2. Apply widths, visibility, resize handles & drag handlers
      const finalThs = Array.from(hRow.children).filter(el => el.tagName === 'TH');
      const getLKey = () => table._otLayoutKey || layoutKey;

      for (let i = 0; i < finalThs.length; i++) {
        const th = finalThs[i];
        const k = activeKeys[i] || th.dataset.colKey;
        const w = widths[k];
        if (Number.isFinite(w) && w >= 40) {
          th.style.width = `${w}px`;
          th.style.minWidth = `${w}px`;
        } else {
          th.style.width = '';
          th.style.minWidth = '';
        }

        const isHidden = allowHide && hiddenSet.has(k);
        th.style.display = isHidden ? 'none' : '';

        ensureResizeHandle(th, getLKey);

        if (allowReorder && !th._otDragBound) {
          th._otDragBound = true;
          th.classList.add('col-draggable');
          th.setAttribute('draggable', 'true');
          th.addEventListener('dragstart', (e) => {
            if (e.target.closest('.col-resize-handle')) {
              e.preventDefault();
              return;
            }
            dragColState = { table, colKey: th.dataset.colKey, layoutKey: getLKey() };
            th.classList.add('col-dragging');
            try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', th.dataset.colKey); } catch {}
          });
          th.addEventListener('dragend', () => {
            th.classList.remove('col-dragging');
            for (const x of hRow.children) x.classList.remove('col-drop-left', 'col-drop-right');
            dragColState = null;
          });
          th.addEventListener('dragover', (e) => {
            if (!dragColState || dragColState.table !== table || dragColState.colKey === th.dataset.colKey) return;
            e.preventDefault();
            const rect = th.getBoundingClientRect();
            const isRight = (e.clientX - rect.left) > rect.width / 2;
            th.classList.toggle('col-drop-left', !isRight);
            th.classList.toggle('col-drop-right', isRight);
          });
          th.addEventListener('dragleave', () => {
            th.classList.remove('col-drop-left', 'col-drop-right');
          });
          th.addEventListener('drop', (e) => {
            if (!dragColState || dragColState.table !== table || dragColState.colKey === th.dataset.colKey) return;
            e.preventDefault();
            e.stopPropagation();
            const rect = th.getBoundingClientRect();
            const insertAfter = (e.clientX - rect.left) > rect.width / 2;
            th.classList.remove('col-drop-left', 'col-drop-right');

            const lKey = dragColState.layoutKey;
            const curOrder = Array.from(hRow.children).filter(el => el.tagName === 'TH').map(el => el.dataset.colKey);
            const fromIdx = curOrder.indexOf(dragColState.colKey);
            if (fromIdx === -1) return;
            curOrder.splice(fromIdx, 1);
            let toIdx = curOrder.indexOf(th.dataset.colKey);
            if (toIdx === -1) return;
            if (insertAfter) toIdx += 1;
            curOrder.splice(toIdx, 0, dragColState.colKey);

            if (!tableLayouts[lKey]) tableLayouts[lKey] = {};
            tableLayouts[lKey].order = curOrder;
            saveTableLayouts();
            table._otSuppressClickUntil = Date.now() + 200;
            applyTableLayout(table, lKey, { allowReorder: true, allowHide: true });
            if (popGlobalColumns && !popGlobalColumns.classList.contains('hidden')) {
              renderGlobalColumnsPopover();
            }
          });
        }
      }

      // Apply visibility to tbody cells
      if (allowHide) {
        const bodies = Array.from(table.tBodies || []);
        for (const tbody of bodies) {
          for (const tr of Array.from(tbody.rows)) {
            if (tr.children.length !== finalThs.length) continue;
            for (let i = 0; i < finalThs.length; i++) {
              const k = activeKeys[i] || finalThs[i].dataset.colKey;
              tr.children[i].style.display = hiddenSet.has(k) ? 'none' : '';
            }
          }
        }
      }
    } finally {
      table._otApplying = false;
    }
  }

  function observeManagedTable(table, getContext) {
    if (!table || table._otObserved) return;
    table._otObserved = true;

    // Prevent sort click right after resize/drag
    table.addEventListener('click', (e) => {
      if (table._otSuppressClickUntil && Date.now() < table._otSuppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    let rafId = 0;
    const schedule = () => {
      if (table._otApplying || rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const ctx = getContext();
        if (!ctx) return;
        table._otLayoutKey = ctx.key;
        applyTableLayout(table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
      });
    };

    const obs = new MutationObserver(schedule);
    obs.observe(table, { childList: true, subtree: true });
    schedule();
  }

  function renderGlobalColumnsPopover() {
    if (!popGlobalColumns || !globalColList) return;
    const ctx = getTableContextForView(activeView);
    if (!ctx || !ctx.table) {
      if (globalColTitle) globalColTitle.textContent = 'Columns';
      globalColList.innerHTML = '<div class="strat-empty-note">No configurable table on this tab.</div>';
      return;
    }

    if (globalColTitle) globalColTitle.textContent = ctx.title;
    const hRow = getHeaderRow(ctx.table);
    if (!hRow) {
      globalColList.innerHTML = '<div class="strat-empty-note">Table has not loaded yet.</div>';
      return;
    }

    const ths = Array.from(hRow.children).filter(el => el.tagName === 'TH');
    const layout = tableLayouts[ctx.key] || {};
    const hiddenSet = new Set(Array.isArray(layout.hidden) ? layout.hidden : []);

    globalColList.innerHTML = ths.map((th, idx) => {
      const k = deriveColKey(th, idx);
      const label = deriveColLabel(th, k);
      const checked = !hiddenSet.has(k);
      return `<div class="global-col-item" data-gcol-key="${escHtml(k)}">
        <input type="checkbox" ${checked ? 'checked' : ''} data-gcol-toggle="${escHtml(k)}" />
        <span class="global-col-name">${escHtml(label)}</span>
        <span class="global-col-move">
          <button type="button" data-gcol-up="${escHtml(k)}" title="Move column left" ${idx === 0 ? 'disabled' : ''}>◀</button>
          <button type="button" data-gcol-dn="${escHtml(k)}" title="Move column right" ${idx === ths.length - 1 ? 'disabled' : ''}>▶</button>
        </span>
      </div>`;
    }).join('');
  }

  function closeGlobalColumnsPopover() {
    if (popGlobalColumns) popGlobalColumns.classList.add('hidden');
  }

  if (btnGlobalColumns) {
    btnGlobalColumns.addEventListener('click', (e) => {
      e.stopPropagation();
      const ctx = getTableContextForView(activeView);
      if (ctx?.useNativeOptPop && els.btnOptColumns) {
        closeGlobalColumnsPopover();
        els.btnOptColumns.click();
        return;
      }
      if (!ctx || !ctx.table) {
        showToast('Switch to a table tab (Tape, T&S, RH, Options, Scanner, Strategies, or News) to customize columns');
        return;
      }
      const wasOpen = popGlobalColumns && !popGlobalColumns.classList.contains('hidden');
      closePopovers();
      if (!wasOpen && popGlobalColumns) {
        ctx.table._otLayoutKey = ctx.key;
        applyTableLayout(ctx.table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
        renderGlobalColumnsPopover();
        const rect = btnGlobalColumns.getBoundingClientRect();
        popGlobalColumns.style.top = `${rect.bottom + 6}px`;
        popGlobalColumns.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
        popGlobalColumns.classList.remove('hidden');
      }
    });
  }

  if (btnGlobalColClose) {
    btnGlobalColClose.addEventListener('click', closeGlobalColumnsPopover);
  }

  if (globalColList) {
    globalColList.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-gcol-toggle]');
      if (!cb) return;
      const ctx = getTableContextForView(activeView);
      if (!ctx || !ctx.table) return;
      const k = cb.dataset.gcolToggle;
      if (!tableLayouts[ctx.key]) tableLayouts[ctx.key] = {};
      const hidden = new Set(Array.isArray(tableLayouts[ctx.key].hidden) ? tableLayouts[ctx.key].hidden : []);
      const hRow = getHeaderRow(ctx.table);
      const totalCols = hRow ? Array.from(hRow.children).filter(el => el.tagName === 'TH').length : 0;

      if (!cb.checked) {
        if (totalCols - hidden.size <= 2) {
          cb.checked = true;
          showToast('Keep at least 2 columns visible');
          return;
        }
        hidden.add(k);
      } else {
        hidden.delete(k);
      }
      tableLayouts[ctx.key].hidden = Array.from(hidden);
      saveTableLayouts();
      applyTableLayout(ctx.table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
    });

    globalColList.addEventListener('click', (e) => {
      const upBtn = e.target.closest('[data-gcol-up]');
      const dnBtn = e.target.closest('[data-gcol-dn]');
      const targetBtn = upBtn || dnBtn;
      if (!targetBtn) return;
      const ctx = getTableContextForView(activeView);
      if (!ctx || !ctx.table) return;
      const hRow = getHeaderRow(ctx.table);
      if (!hRow) return;
      const k = upBtn ? upBtn.dataset.gcolUp : dnBtn.dataset.gcolDn;
      const curOrder = Array.from(hRow.children).filter(el => el.tagName === 'TH').map((el, i) => deriveColKey(el, i));
      const idx = curOrder.indexOf(k);
      if (idx === -1) return;
      const swapIdx = upBtn ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= curOrder.length) return;
      [curOrder[idx], curOrder[swapIdx]] = [curOrder[swapIdx], curOrder[idx]];

      if (!tableLayouts[ctx.key]) tableLayouts[ctx.key] = {};
      tableLayouts[ctx.key].order = curOrder;
      saveTableLayouts();
      applyTableLayout(ctx.table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
      renderGlobalColumnsPopover();
    });
  }

  if (btnGlobalColShowAll) {
    btnGlobalColShowAll.addEventListener('click', () => {
      const ctx = getTableContextForView(activeView);
      if (!ctx || !ctx.table) return;
      if (!tableLayouts[ctx.key]) tableLayouts[ctx.key] = {};
      tableLayouts[ctx.key].hidden = [];
      saveTableLayouts();
      applyTableLayout(ctx.table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
      renderGlobalColumnsPopover();
    });
  }

  if (btnGlobalColReset) {
    btnGlobalColReset.addEventListener('click', () => {
      const ctx = getTableContextForView(activeView);
      if (!ctx || !ctx.table) return;
      delete tableLayouts[ctx.key];
      saveTableLayouts();
      if (activeView === 'strategies') renderStrategiesTable();
      else if (activeView === 'scanner') runActiveScan();
      else if (activeView === 'tape') { renderTableHeader(); renderTapeFull(true); }
      else if (activeView === 'rh') { renderRhHeader(); renderRhTable(); }
      else if (activeView === 'ts') renderTsHeader();
      else applyTableLayout(ctx.table, ctx.key, { allowReorder: ctx.allowReorder, allowHide: ctx.allowHide });
      renderGlobalColumnsPopover();
      showToast(`Reset ${ctx.title} to default`);
    });
  }

  document.addEventListener('click', (e) => {
    if (popGlobalColumns && !popGlobalColumns.classList.contains('hidden')) {
      if (!popGlobalColumns.contains(e.target) && e.target !== btnGlobalColumns) {
        closeGlobalColumnsPopover();
      }
    }
  });

  function initProgramWideTableManager() {
    observeManagedTable(document.querySelector('#tape-main table.tape-table'), () => getTableContextForView('tape'));
    observeManagedTable(document.querySelector('#ts-main table.ts-table'), () => getTableContextForView('ts'));
    observeManagedTable(document.querySelector('#rh-main table.rh-table'), () => getTableContextForView('rh'));
    observeManagedTable(document.querySelector('#options-main table.opt-table'), () => getTableContextForView('options'));
    observeManagedTable($('scan-table'), () => getTableContextForView('scanner'));
    observeManagedTable($('strat-table'), () => getTableContextForView('strategies'));
    observeManagedTable($('news-table'), () => getTableContextForView('news'));
  }

  function initTopMarketClock() {
    const el = $('top-market-clock');
    if (!el) return;
    let mode = 'ET';
    try {
      const saved = localStorage.getItem('ot_clock_tz');
      if (saved === 'LOCAL' || saved === 'ET') mode = saved;
    } catch {}

    const renderClock = () => {
      const now = new Date();
      try {
        if (mode === 'ET') {
          const t = now.toLocaleTimeString('en-US', {
            timeZone: 'America/New_York',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
          });
          el.textContent = `${t} ET`;
          el.title = 'Live US Market Clock (ET) — click to switch to Local time';
        } else {
          const t = now.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
          });
          const tzPart = now.toLocaleTimeString('en-US', { timeZoneName: 'short' }).split(' ').pop() || 'Local';
          el.textContent = `${t} ${tzPart}`;
          el.title = `Live Local Clock (${tzPart}) — click to switch to ET`;
        }
      } catch {
        el.textContent = now.toTimeString().slice(0, 8);
      }
    };

    el.addEventListener('click', () => {
      mode = mode === 'ET' ? 'LOCAL' : 'ET';
      try { localStorage.setItem('ot_clock_tz', mode); } catch {}
      renderClock();
    });

    renderClock();
    setInterval(renderClock, 1000);
  }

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
  initTopMarketClock();
  initProgramWideTableManager();
  connectStream();
  setTimeout(() => {
    if (!wsInitReceived) loadInitialStateFromHttp();
  }, 1500);
})();
