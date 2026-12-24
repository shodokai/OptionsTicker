/* Strategy Playbooks & Backtest Research — exposed as window.STRATEGY_PLAYBOOKS */
(function () {
  window.STRATEGY_PLAYBOOKS = {
    'deep-contango-25d': {
      title: 'Deep Contango — Hedged 25d Call',
      badge: 'Core Workhorse',
      accent: 'blue',
      subtitle: 'Buying structurally cheap 30-DTE 25-delta calls in rallying, ex-earnings stocks with steep term-structure contango and flat/discounted upside skew.',
      kpis: [
        { label: 'Ext + Active Today', value: '18.0–58.6 PF', sub: 'IV30/90 ≤ 0.80 + |1d| ≥ 1.10σ (84–88% Win)' },
        { label: 'Extreme Contango', value: '18.5 PF', sub: 'IV30/IV90 ≤ 0.80 (81.5% Win, +52.4% Med)' },
        { label: 'Deep + Active Today', value: '9.0–10.3 PF', sub: '0.80–0.88 + |1d| ≥ 1.10σ up/down (68–71% Win)' },
        { label: 'Base Deep Contango', value: '5.0 PF', sub: '0.80–0.88 + IV30% ≤ 15% (−20d static hedge)' },
        { label: 'Structure & Exit', value: '~30-DTE 25dC', sub: 'Static −20d · No TP/SL · Hold ~25d (~5–7 DTE, ex-ER)' }
      ],
      thesis: [
        'When a stock trends steadily higher above its 50-DMA, dealers and covered-call sellers push front-month implied volatility down faster than back-month vol, creating steep term-structure contango (IV30/IV90 ≤ 0.88) and compressing the 25-delta call wing below ATM IV.',
        'Buying a 25-delta call with a light static short-stock hedge (−20d to −25d) isolates the convexity of a volatility expansion or upside breakout while capping downside drift if the stock stalls. Because front vol is already pinned at extreme discounts, vega expansion and right-tail gamma pay disproportionately more than theta decay.',
        'Today Vol Wake-Up Multiplier: When a coiled Deep Contango stock prints a ≥ 1.10σ move today (symmetric UP or DOWN) or ≥ 1.40× intraday Parkinson vol while IV30 is still in contango, you catch the vol inflection right as it triggers — lifting regular Deep PF from 5.0 to 9.0 PF (≥ 1.10σ) and 10.3 PF (≥ 1.25σ), and Extreme up to 26.9–58.6 PF.'
      ],
      universe: [
        { filter: 'Asset Class & Borrow', rule: 'Common Stock / ADR (ETB only — exclude ETFs and negative-rebate HTB names)' },
        { filter: 'Stock Price', rule: '$7 – $300 (penny-quoted $0.01 chain required if < $20)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 500 contracts/day' },
        { filter: 'Implied Volatility Cap', rule: 'IV30 between 12% and 70%' },
        { filter: 'Earnings-Kink Guard', rule: 'Next ER ≥ 55 calendar days away (ensures contango is genuine, not an ER spike in IV90)' },
        { filter: 'Strike Liquidity & Expiry', rule: '25d Call OI ≥ 200, NBBO spread ≤ 30%, bid ≥ $0.15; favors 3rd-Friday monthly (10-day proximity bonus)' }
      ],
      factors: [
        { factor: 'IV30 / IV90 Contango (Primary Gate)', rule: 'Hard gate ≤ 0.88; Extreme ≤ 0.80', weight: 'Up to +4 pts', contribution: '#1 structural driver: Extreme (≤ 0.80) delivered 18.53 PF (81.5% Win); Deep (0.80–0.88) delivered 5.00 PF.' },
        { factor: 'Today Vol Wake-Up (⚡ ACTIVE TODAY)', rule: '|1d Move| ≥ 1.10σ (up or down) or Intraday Vol ≥ 1.40× IV30', weight: '+2 to +3 pts', contribution: 'Combined ≥ 1.10σ = 9.68 PF (n=428); ≥ 1.25σ = 11.24 PF (Big Up 11.26 PF, Big Down 11.13 PF); Ext+Active = 18.0–58.6 PF.' },
        { factor: '25d Call − ATM Wing Discount', rule: 'Hard gate 25dC ≤ ATM (≤ 0 pts); bonus ≤ −1.5 / −3.0 pts', weight: 'Up to +3 pts', contribution: 'Prevents overpaying for bid-up call skew; cheap wings add +2.1 PF over flat/upskewed calls.' },
        { factor: '1Y IV30 Percentile & HV Regime', rule: '≤ 15% for Deep; ≤ 35% allowed for Extreme', weight: 'Up to +3 pts', contribution: 'Confirms absolute vol is historically compressed, not just temporarily inverted.' },
        { factor: 'Trend, 52W High & Flow Confirmation', rule: 'Price > 50-DMA, spot–vol corr ≤ −0.15, near 52w high', weight: 'Up to +2 pts', contribution: 'Breakout/air-pocket upside gamma booster (core 12 pts + up to +3 pts Active Today = 15 pts max).' }
      ],
      backtest: {
        caption: '3-year backtest across 562 liquid US equities (Dec 2023 – Dec 2026, n=1,714 Deep Contango events), 25d Call, −20d static hedge, 20d hold.',
        columns: ['Cohort / Test', 'Trades (n)', 'Win Rate', 'Median ROI', 'Profit Factor', 'Notes'],
        rows: [
          ['⚡ Extreme (≤ 0.80) + Hot Intraday (≥ 1.25×)', '16', '87.5%', '+76.8%', '58.63', 'Highest conviction tier · +55.9% avg 20d IV expansion'],
          ['⚡ Extreme (≤ 0.80) + Big Move (≥ 1.25σ)', '25', '84.0%', '+66.1%', '26.89', 'Gold+Cyan EXT + ACTIVE highlight · −25d hedge = 22.92 PF'],
          ['★ Extreme Contango (IV30/90 ≤ 0.80)', '254', '81.5%', '+52.4%', '18.53', 'Gold EXTREME highlight · −25d hedge = 16.14 PF'],
          ['⚡ All Deep (≤ 0.88) + Big Move (≥ 1.25σ)', '328', '72.9%', '+32.1%', '11.24', 'Symmetric: Big Up = 11.26 PF (n=280), Big Down = 11.13 PF (n=48)'],
          ['⚡ All Deep (≤ 0.88) + Active (≥ 1.10σ)', '428', '70.6%', '+27.3%', '9.68', 'Regular Deep 0.80–0.88 at ≥ 1.10σ = 8.98 PF (n=361, 68.1% Win)'],
          ['Deep Contango Baseline (0.80–0.88)', '1,460', '60.4%', '+15.5%', '5.00', 'Core workhorse bucket (requires IV30% ≤ 15%)'],
          ['Combined Portfolio (−20d Hedge, 5% slip)', '167', '41.3%', '+32.9% avg', '2.31', '37.0% CAGR · 7.9% Max DD · 1.17 Sharpe · 4.70 Calmar (0% slip)']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ~30-DTE (21–45 DTE) 25-delta Call, preferring the standard 3rd-Friday monthly expiration. Verify OI ≥ 200 and NBBO spread ≤ 30%.' },
        { step: 'Prioritize ⚡ Active Today & ★ Extreme', detail: 'Highest edge is when a coiled Deep/Extreme Contango stock wakes up TODAY (|1d move| ≥ 1.25σ up or down, or intraday range ≥ 1.40× IV30).' },
        { step: 'Initial Delta Hedge', detail: 'Sell 20 shares of stock per 1 call contract (−20d) at entry. Keep as a static initial hedge—unhedged quadruples Streak DD, while daily re-hedging whipsaws gamma.' },
        { step: 'Exit & Risk Rules (No TP / No SL)', detail: 'Hold ~25 trading days (exit ~5–7 DTE before expiration, always ex-ER). Do NOT use early take-profits or stop-losses—both cut off the fat-tail convexity that drives PF (Extreme ≤ 0.80 + steep negative 25d skew = 1.94 PF under 2%/5% friction even before live skew edge).' }
      ]
    },

    'neg-rate-coiled': {
      title: 'Negative-Rebate Coiled Squeeze',
      badge: 'Convex Tail',
      accent: 'purple',
      subtitle: 'Defined-risk unhedged 25-delta calls on hard-to-borrow stocks with negative short-borrow rebates that are quietly coiling above their 50-DMA with compressed volatility.',
      kpis: [
        { label: 'Coiled HTB PF', value: '2.39 PF', sub: '+52.9% avg ROI vs 0.53 PF uncoiled HTB' },
        { label: 'Borrow Gate', value: 'Rebate < 0%', sub: 'Negative short-stock rebate (hard-to-borrow)' },
        { label: 'Structure', value: '~42-DTE 25d Call', sub: '30–60 DTE (room for squeeze to ignite)' },
        { label: 'Hedge Rule', value: 'UNHEDGED', sub: 'Never short-stock hedge negative-rebate names!' },
        { label: 'Exit Timing', value: '21–30 Days', sub: 'Scale out into squeeze spikes or exit ~10 DTE' }
      ],
      thesis: [
        'Hard-to-borrow stocks with negative short rebates carry extreme crowded-short positioning. Buying calls blindly on every HTB stock is a losing trade (0.53 PF) because most HTB names are crashing with sky-high IV.',
        'The edge appears when you filter strictly for "coiled" HTB stocks: already trending above their 50-DMA, with compressed vol (low IV30 percentile or contango) and flat/cheap 25-delta call wings. When shorts are trapped in an uptrend and call skew has not yet exploded, forced buy-ins create violent right-tail payoffs.',
        'Because borrow fees punish short stock positions directly, this strategy is expressed strictly UNHEDGED via defined-risk 25-delta calls (max loss = premium paid).'
      ],
      universe: [
        { filter: 'Asset Class & Borrow', rule: 'Common Stock / ADR with Negative Borrow Rebate (< 0%)' },
        { filter: 'Stock Price', rule: '$7 – $300 (penny-quoted $0.01 chain required if < $20)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 500 contracts/day' },
        { filter: 'Implied Volatility Cap', rule: 'IV30 between 15% and 85% (excludes already-blown-out 100%+ IV memes)' },
        { filter: 'Earnings Guard', rule: 'Next ER ≥ 20 calendar days away (avoids imminent binary gap risk)' },
        { filter: 'Strike Liquidity & Expiry', rule: '25d Call OI ≥ 200, NBBO spread ≤ 30%, bid ≥ $0.15; ~42-DTE (30–60 DTE), 3rd-Friday monthly preferred' }
      ],
      factors: [
        { factor: 'Negative Borrow Rebate', rule: 'Short rebate < 0% (deeper negative = higher squeeze fuel)', weight: 'Hard Gate + +3 pts', contribution: 'Identifies crowded short interest with ongoing carry pain for shorts.' },
        { factor: 'Coiled Uptrend (> 50-DMA)', rule: 'Price > 50-DMA & not already parabolic', weight: 'Hard Gate + +2 pts', contribution: 'Separates coiled squeezes (2.39 PF, +52.9% avg ROI) from crashing HTB traps (0.53 PF, −24.6% avg ROI).' },
        { factor: 'Compressed Vol / Contango', rule: 'IV30/IV90 ≤ 0.94 or 1Y IV30% ≤ 35%', weight: 'Up to +3 pts', contribution: 'Ensures you are buying calls before implied vol explodes.' },
        { factor: 'Flat / Cheap 25d Call Wing', rule: '25dC − ATM ≤ +1 pt (no blow-off upskew)', weight: 'Up to +2 pts', contribution: 'Avoids chasing names where upside calls are already priced for a squeeze.' },
        { factor: 'Tight Spread & Liquidity', rule: 'OI ≥ 200, spread ≤ 30%', weight: '+2 pts', contribution: 'Keeps execution slippage manageable on HTB option chains (max score = 12 pts).' }
      ],
      backtest: {
        caption: 'HTB universe scan (516 eligible stocks, 31 negative-rebate names), ~42-DTE 25d Call unhedged, 28-day hold.',
        columns: ['Cohort / Test', 'Trades (n)', 'Win Rate', 'Avg ROI', 'Profit Factor', 'Max DD / Notes'],
        rows: [
          ['All Negative-Rebate HTB (No Coil Filter)', '27', '29.6%', '−24.6%', '0.53', '16.8% Max DD — proves why uncoiled HTB calls lose money'],
          ['Coiled HTB (>50DMA + Compressed Vol)', '4', '50.0%', '+52.9%', '2.39', '3.0% Max DD · 5.76 Calmar · Asymmetric right-tail winners'],
          ['Coiled HTB (5% Round-Trip Slippage)', '4', '50.0%', '+47.9%', '2.18', '3.2% Max DD — edge survives realistic HTB spreads'],
          ['Coiled HTB (10% Round-Trip Slippage)', '4', '50.0%', '+42.9%', '2.00', '3.4% Max DD — robust even under wide execution']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ~42-DTE (30–60 DTE) 25-delta Call (3rd-Friday monthly preferred). Give the squeeze 4–6 weeks to trigger without rapid front-month decay.' },
        { step: 'Zero Stock Hedge', detail: 'Trade strictly UNHEDGED. Never short stock against a negative-rebate name—the borrow fee and recall risk destroy the risk/reward.' },
        { step: 'Position Sizing', detail: 'Size smaller than Core Workhorse (e.g., 0.5× unit risk) since win rate is ~50% with convex, fat-tail payoffs.' },
        { step: 'Exit & Profit-Taking', detail: 'Take partial or full profits into +100%–200% squeeze spikes when call upskew blows out; otherwise exit at 25–30 days held (~10–14 DTE remaining).' }
      ]
    },

    'pre-er-straddle': {
      title: 'Pre-ER Free-Gamma Straddle (v2)',
      badge: 'Free Gamma',
      accent: 'gold',
      subtitle: 'Buying post-earnings ATM straddles 14–55 days before earnings on calm-vol (BaseVol ≤ 50%) or pullback (Below 50-DMA) stocks priced at or below historical pre-ER carry—with EOD Δ-hedging (|Δ| ≥ 0.15 band) and a +40–50% take-profit.',
      kpis: [
        { label: 'Pullback Free-Gamma', value: '31.2 PF', sub: 'Carry ≤ 1.00 + <50-DMA · 87.8% win · −0.6% DD (n=41)' },
        { label: 'Calm Free-Gamma', value: '18.0 PF', sub: 'Carry ≤ 1.00 + Base ≤ 45% · 77.9% win · −0.6% DD (n=68)' },
        { label: 'Pullback / Calm ≤1.05', value: '13.9–16.3 PF', sub: '73.4–79.4% win · −0.8% to −1.0% Max DD (n=68–109)' },
        { label: 'Core v2 Gate', value: '10.9 PF', sub: 'Base ≤ 50% + (<50-DMA | IV%≤30% | ≤1.05) · 71.5% win' },
        { label: 'Hedge & Exit', value: 'EOD Δ (≥0.15) · +40–50% TP', sub: 'Re-hedge only when |Δ| ≥ 0.15 · Bank +40–50% TP or close T−1 ER' }
      ],
      thesis: [
        'We decompose every stock’s historical earnings cycles by assigning 2 days of event variance to the release (t and t+1) and stripping out the remaining days as ex-event Base Vol, establishing what the ATM straddle historically trades for on T−1 before earnings.',
        'v2 factor research uncovered three decisive upgrades: (1) raising the take-profit to +40–50% TP (up from +25% TP, instead of blindly holding to T−1) lets winners clear realistic 2% entry / 5% exit option slippage—lifting realistic-friction PF from 3.66 to 4.75–5.05 (H1 4.03–4.20 / H2 5.17–5.57) while keeping Avg Loser at −13% to −14%; (2) adding a |Δ| ≥ 0.15 EOD hedge band cuts stock churn by ~50% with near-identical downside control; and (3) capping BaseVol ≤ 50% (≤ 45% for Calm Elite) removes high-vol theta-burners while Pullbacks Below 50-DMA delivered 87.8% win rate, 31.16 PF, and −0.6% Max DD at Carry ≤ 1.00.',
        'Every qualifying Strategy #3 v2 tier now clears >71% win rate, ≥10.9 PF (rock-solid across both H1 and H2), and ≤−1.6% Max DD—triggering the slow-flashing Gold alert automatically.'
      ],
      universe: [
        { filter: 'Stock Price', rule: '$7 – $500 (penny-quoted $0.01 chain required if < $20)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 1,000 contracts/day' },
        { filter: 'Days to Earnings Window', rule: '14 to 55 calendar days before next ER (E40: 30–55d; E20: 14–29d)' },
        { filter: 'v2 Calm / Pullback Cap', rule: 'Pullback (Carry ≤ 1.05 + Below 50-DMA) OR BaseVol ≤ 50% + (Carry ≤ 1.05 | Below 50-DMA | 1Y IV% ≤ 30%)' },
        { filter: 'Pre-Announcement & Liquidity', rule: 'Excludes unscheduled pre-announcements; combined OI ≥ 200, NBBO spread ≤ 8%, ≥ 3 clean ER cycles' }
      ],
      factors: [
        { factor: 'Carry Ratio (Entry vs Pre-ER Value)', rule: 'Core E40 ≤ 1.15–1.20× / E20 ≤ 1.00–1.40×; Elite ≤ 1.00–1.05×', weight: 'Up to +4 pts', contribution: 'Primary free-gamma gauge: Carry ≤ 1.00× lifts PF to 18.0–31.2 and cuts Max DD to −0.6%.' },
        { factor: 'Pullback (<50-DMA) & Calm BaseVol', rule: 'Below 50-DMA (+2) · BaseVol ≤ 45% (+2) · Hard cap BaseVol ≤ 50%', weight: 'Up to +4 pts', contribution: 'v2 breakthrough: eliminates >60% BaseVol drag and captures unpriced pre-ER pullback gamma.' },
        { factor: 'Lead-Time Window & ER Consistency', rule: 'E40 (30–55d: +2) / E20 (18–29d: +1) · Real/Imp ≥ 0.75 (+1)', weight: 'Up to +3 pts', contribution: 'Stocks that historically deliver on ER moves force market makers to bid up pre-ER straddles.' },
        { factor: 'Tight Straddle Spread', rule: 'Combined NBBO spread ≤ 3.5% (+1; max 8%)', weight: '+1 pt', contribution: 'Preserves hedged gamma edge across entry/exit (max score = 12 pts).' }
      ],
      backtest: {
        caption: '3-year v2 backtest across 500+ liquid $20–$500 stocks, holiday-adjusted IV, ex pre-announcements, MOC EOD Δ-hedged (daily or |Δ| ≥ 0.15 band), +40–50% TP (baseline tiers shown at +25% TP / −3% slip; realistic 2%/5% opt + $0.005 MOC sweep delivered 5.40–5.52 PF, H1 4.71–4.86 / H2 5.80–5.89, −13% Avg Loser).',
        columns: ['Tagged Setup Bucket (v2)', 'Trades (n)', 'Win Rate', 'Med ROI', 'Profit Factor', 'Max DD / H1–H2 PF'],
        rows: [
          ['Pullback Free-Gamma (Carry ≤ 1.00 + <50-DMA)', '41', '87.8%', '+29.4%', '31.16', '−0.6% DD · H1 121.0 / H2 28.0'],
          ['Calm Free-Gamma (Carry ≤ 1.00 + Base ≤ 45%)', '68', '77.9%', '+26.4%', '18.04', '−0.6% DD · H1 6.33 / H2 27.35'],
          ['Pullback Low-Carry (Carry ≤ 1.05 + <50-DMA)', '68', '79.4%', '+26.0%', '16.28', '−1.0% DD · H1 39.10 / H2 14.50'],
          ['Calm Low-Carry (Carry ≤ 1.05 + Base ≤ 45%)', '109', '73.4%', '+22.1%', '13.85', '−0.8% DD · H1 7.28 / H2 17.34'],
          ['Core v2 (Base ≤ 50% + <50-DMA | IV%≤30% | ≤1.05)', '144', '71.5%', '+10.4%', '10.89', '−1.6% DD · H1 5.40 / H2 13.70'],
          ['Old v1 Baseline (Hold T−1, no Base cap)', '410', '59.8%', '+4.1%', '2.74', '−4.0% DD · Replaced by v2']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ATM Straddle (same strike Call + Put) in the first expiration AFTER the earnings date. Verify combined NBBO spread ≤ 8% (ideally ≤ 4%) and combined OI ≥ 200.' },
        { step: 'MOC Primary-Exchange EOD Δ-Hedge', detail: 'Route EOD delta-hedges as MOC orders to the primary exchange (NYSE <3:50 PM / NASDAQ <3:55 PM ET) for official 4:00 PM close fills (~$0.00–$0.005/sh, zero spread slip). Re-hedge daily (5.52 PF) or use a |Δ| ≥ 0.15 band (5.40 PF) for fewer orders; keeps Avg Loser at −13%.' },
        { step: 'Take-Profit (+40–50% TP)', detail: 'Let winners run to +40–50% ROI before banking profit—clearing realistic 2% entry / 5% exit option slippage and lifting friction-adjusted PF from 3.66 → 5.40–5.52 with MOC hedging.' },
        { step: 'Mandatory Pre-ER Exit', detail: 'If +40–50% TP has not triggered, ALWAYS close the entire straddle + stock hedge 1 trading day BEFORE earnings (or morning of AMC print). Never hold through the release.' }
      ]
    },

    'intraday-vol-iv30': {
      title: 'Intraday Vol / IV30 Dislocation (v2)',
      badge: 'Gamma Dislocation',
      accent: 'amber',
      subtitle: 'Buying ~30-DTE ATM straddles in the v2 sweet spot (0.85–1.15× TrimPark20/IV30) where front vol is BOTH deeply depressed (1Y IV% ≤ 20%) AND in deep contango (IV30/90 ≤ 0.85, or ≤ 0.88 w/ IV30 ≤ 50%), with daily EOD Δ-hedging and a +25% take-profit.',
      kpis: [
        { label: 'Core v2 (AND Gate)', value: '10.84 PF', sub: '80.0% win · +22.8% med · −1.0% Max DD (n=50)' },
        { label: 'Elite (≥0.90× + ≤0.85)', value: '11.82 PF', sub: '79.4% win · +23.5% med · −0.6% Max DD (n=34)' },
        { label: 'Pullback (Below 50-DMA)', value: '60.82 PF', sub: '87.5% win · +30.9% med · −0.2% Max DD (n=16)' },
        { label: 'Hedge Rule', value: 'Daily EOD Δ-Hedge', sub: 'Monetize gamma + vega snap-back' },
        { label: 'Exit Timing', value: '≤15d (+25% TP)', sub: 'Take profit at +25% ROI or exit at 15 trading days' }
      ],
      thesis: [
        'v2 factor research uncovered two decisive edge drivers: (1) ratios ≥ 1.15× are a post-blowoff trap (0.77 PF) where realized range has already peaked and mean-reverts down, whereas the 0.85–1.15× sweet spot catches steady ongoing movement against cheap vol; and (2) replacing the old OR gate with a strict AND gate (1Y IV% ≤ 20% AND Deep Contango ≤ 0.85, or ≤ 0.88 when IV30 ≤ 50%) jumped PF from ~2.0 to 10.84 (H1: 5.13, H2: 39.70) and win rate to 80.0%.',
        'Stocks trading Below their 50-DMA in this cheap-vol regime (quiet pullbacks where IV hasn’t woken up yet) delivered 87.5% win rate, +30.9% median ROI, 60.82 PF, and just −0.2% Max DD.',
        'Adding a disciplined +25% take-profit (or 15-day time stop) locks in gamma/vega pops before late-cycle theta drag erodes gains, cutting Max DD to −0.6% to −1.0%.'
      ],
      universe: [
        { filter: 'Universe Scope', rule: 'Liquid Ex-Bio/MedTech optionable stocks (≥ $7, penny-quoted $0.01 if < $20, ≥ 1,000 avg daily option volume)' },
        { filter: 'Implied Volatility Range', rule: 'IV30 between 12% and 120% (IV30 ≤ 50% unlocks 0.88 contango tier)' },
        { filter: 'Clean Ex-Earnings', rule: 'Next ER ≥ 55 calendar days away (no ER contamination in 30-DTE expiry or IV90)' },
        { filter: 'OHLC Data Integrity', rule: 'Excludes today’s incomplete intraday bar; uses last 20 completed daily High–Low bars (cached daily)' },
        { filter: 'Straddle Liquidity', rule: 'Combined ATM Call+Put OI ≥ 200, combined NBBO spread ≤ 8%; favors 3rd-Friday monthly' }
      ],
      factors: [
        { factor: 'Trimmed Parkinson 20d / IV30 Sweet Spot', rule: 'Hard gate 0.85× to < 1.15× (strictly excludes ≥ 1.15× blowoff trap)', weight: 'Up to +3 pts', contribution: 'Avoids post-blowoff vol collapses (0.77 PF) while capturing steady intraday movement.' },
        { factor: 'Double-Cheap Front Vol (AND Gate)', rule: '1Y IV30% ≤ 20% AND (IV30/90 ≤ 0.85, or ≤ 0.88 w/ IV30 ≤ 50%)', weight: 'Up to +5 pts', contribution: 'The v2 breakthrough: requiring BOTH depressed 1Y IV rank and deep contango lifted PF from 2.08 to 10.84.' },
        { factor: 'Live Expiry ATM IV Verification', rule: 'TrimPark20 / Live Straddle IV in [0.82×, 1.20×)', weight: 'Hard Gate', contribution: 'Confirms the actual tradable ~30-DTE expiry is genuinely cheap and not post-blowoff.' },
        { factor: 'Pullback / Calm Vol & ⚡ VOL ACCEL', rule: 'Below 50-DMA (+2) · Park5/20 ≥ 1.05× (+1) · Park10/20 ≥ 1.00× (+1 ⚡)', weight: 'Up to +4 pts', contribution: 'Pullbacks posted 60.82 PF; accelerating 5d (80.0% Win, 7.81 PF) & 10d (81.1% Win, 7.71 PF) intraday vol lifts win rate +17 pts.' },
        { factor: 'Tight Straddle NBBO Spread', rule: 'Combined spread ≤ 4% (+2), ≤ 6% (+1)', weight: 'Up to +2 pts', contribution: 'Preserves gamma edge on ≤15-day holds (max score = 12 pts).' }
      ],
      backtest: {
        caption: 'Top-500 optionable stocks, 20d Trimmed Parkinson (drop 2 max days), daily EOD Δ-hedged ~30-DTE ATM Straddle, 15d hold + +25% TP, net −3% slippage, holiday-adjusted IV.',
        columns: ['Cohort / Test', 'Ratio / Gate', 'Win Rate', 'Med ROI', 'Profit Factor', 'Max DD / Notes'],
        rows: [
          ['Pullback Elite (Below 50-DMA)', '0.85–1.15× + IV%≤20% + Contango', '87.5%', '+30.9%', '60.82', '−0.2% Max DD (n=16) · Slow-flashing Gold'],
          ['Elite Dislocation (≥0.90× + ≤0.85)', 'Strict Deep Contango Tier', '79.4%', '+23.5%', '11.82', '−0.6% Max DD (n=34) · H1 9.23 / H2 13.69'],
          ['Core v2 (AND Gate)', '0.85–1.15× + IV%≤20% + ≤0.85/0.88', '80.0%', '+22.8%', '10.84', '−1.0% Max DD (n=50) · H1 5.13 / H2 39.70'],
          ['Old v1 OR-Gate (REPLACED)', '≥ 0.95× + (≤ 0.92 OR IV%≤25%)', '53.0%', '+2.9%', '2.08', '−14.2% Max DD · Diluted by ≥1.15× traps']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ~30-DTE (21–45 DTE) ATM Straddle (3rd-Friday monthly preferred). Verify live straddle IV leaves TrimPark20 / Straddle IV inside [0.82×, 1.20×).' },
        { step: 'Daily EOD Delta-Hedge', detail: 'Delta-hedge to neutral at each market close to monetize realized swings and keep drawdowns near −0.6% to −1.0%.' },
        { step: 'Take-Profit & Time Stop', detail: 'Take profit automatically at +25% ROI on the hedged position, or exit at 15 trading days—never hold into the final 7 DTE of expiration.' },
        { step: 'Liquidity Discipline', detail: 'Work limit orders near the midpoint; skip any straddle with combined spread > 8% or combined OI < 200.' }
      ]
    },

    'cheap-time-spread': {
      title: 'Cheap Time Spreads (M1/M2 & M2/M3 · v2)',
      badge: 'Calendar Edge',
      accent: 'teal',
      subtitle: 'Buying ultra-cheap primary-monthly ATM calendar spreads across v2 Ultra-Cheap (<13.5% / <28%), Quiet (HV/IV ≤ 0.85), and Calm-Stock (IV30 ≤ 45% & |20d Ret| ≤ 8%) tiers—with +35% TP on M1/M2 and zero dividend/ER-in-Front traps.',
      kpis: [
        { label: 'M2/M3 Ex-ER <13.5%', value: '45.0+ PF', sub: '97.8% win · +71.7% med · −0.1% DD (n=45)' },
        { label: 'M2/M3 ER-Back <13.5%', value: '41.9 PF', sub: '91.7% win · +69.3% med · −1.9% DD (n=72)' },
        { label: 'M2/M3 Ex-ER Quiet', value: '20.7 PF', sub: 'HV/IV ≤ 0.85 · 91.3% win · −1.1% DD (n=80)' },
        { label: 'M1/M2 <28% Quiet', value: '16.4 PF', sub: 'ER-Back <28% + Quiet · 87.0% win · −0.9% DD' },
        { label: 'M1/M2 ER-Back Calm', value: '6.0 PF', sub: 'IV30 ≤ 45% + |Ret20| ≤ 8% · −2.5% DD (+35% TP)' }
      ],
      thesis: [
        'v2 factor research across 495 stocks over 3 years revealed massive tier separation inside Cheap Time Spreads: tightening the calendar debit threshold to Ultra-Cheap (< 13.5% on M2/M3; < 28% on M1/M2) lifts M2/M3 Ex-ER to 97.8% win rate / +71.7% median ROI / −0.1% Max DD and M2/M3 ER-Back to 41.9 PF / −1.9% Max DD.',
        'Adding two realized-behavior overlays unlocks elite risk-adjusted setups: Quiet Realized Vol (20d HV / IV30 ≤ 0.85) prevents the stock from blowing through the calendar strike (20.7 PF on M2/M3 Ex-ER; 16.4 PF on M1/M2 ER-Back <28%), and Calm Stock (IV30 ≤ 45% + |20d Ret| ≤ 8%) slashes M1/M2 ER-Back Max DD from −24% down to −2.5% (6.0 PF with +35% TP).',
        'Because a long calendar spread is structurally short gamma (positive theta, positive vega), daily delta-hedging locks in losses on whipsaws. Trading UNHEDGED with a +35% take-profit on M1/M2 (or 5–7 DTE before M1) and ~15d exit on M2/M3 dominates hedged execution across every bucket.'
      ],
      universe: [
        { filter: 'Stock Price', rule: '$7 – $300 (penny-quoted $0.01 chain required if < $20)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 1,000 contracts/day' },
        { filter: 'Primary Monthlies Only', rule: 'Strictly standard 3rd-Friday monthly expirations (M1, M2, M3; 14–115 DTE)' },
        { filter: 'Leg Liquidity & Min Debit', rule: 'Each leg OI ≥ 200, each leg NBBO spread ≤ 25%, calendar mid ≥ $0.15' },
        { filter: 'ER-in-Front Exclusion', rule: 'Strictly excludes any pair where Next ER ≤ Front Expiration' },
        { filter: 'Zero-Dividend Gate', rule: 'Strictly excludes all dividend-paying stocks (screener dividend_yield / ttm_dividend / next_dividend_date, /info has_dividend, plus live Call vs Put parity guard)' }
      ],
      factors: [
        { factor: 'Ultra-Cheap Calendar % of Back', rule: 'M2/M3 < 13.5% (core < 16%); M1/M2 < 28% (core < 33%)', weight: 'Up to +4 pts', contribution: 'Primary v2 edge: ultra-cheap debits (<13.5% / <28%) jump PF to 10.9–45.0+ and cut Max DD under −1.9%.' },
        { factor: 'Quiet Realized Vol & Calm Stock', rule: 'Quiet: HV20/IV30 ≤ 0.85 · Calm: IV30 ≤ 45% & |20d Ret| ≤ 8%', weight: 'Tier Upgrade', contribution: 'Keeps underlying pinned near the ATM strike where calendar theta peaks; cuts M1/M2 Max DD from −24% to −2.5%.' },
        { factor: 'Back Leg IV vs 1Y Base Vol', rule: 'Required ≤ 1.15× for Ex-ER (≤ 1.00× = LowBase)', weight: 'Up to +3 pts', contribution: 'Ex-ER spreads with Back IV > 1.15× Base drop to 1.59 PF; ≤ 1.00× Base confirms back vol is not inflated.' },
        { factor: 'Tight Leg NBBO Spreads', rule: 'Max leg spread ≤ 10% (+2), ≤ 18% (+1)', weight: 'Up to +2 pts', contribution: 'Calendar spreads cross 2 legs; tight spreads protect entry/exit edge (max score = 12 pts).' }
      ],
      backtest: {
        caption: '3-year v2 backtest across 495 liquid $20–$300 stocks, primary monthlies, UNHEDGED, net of −5% round-trip slippage, holiday-adjusted IV.',
        columns: ['Tagged Setup Bucket (v2)', 'Trades (n)', 'Win Rate', 'Med ROI', 'Profit Factor', 'Max DD / Exit Rule'],
        rows: [
          ['M2/M3 Ex-ER <13.5% (Ultra-Cheap)', '45', '97.8%', '+71.7%', '45.0+', '−0.1% DD · Exit ~15d (Gold flash)'],
          ['M2/M3 ER-Back <13.5% (Ultra-Cheap)', '72', '91.7%', '+69.3%', '41.86', '−1.9% DD · Exit ~15d pre-ER (Gold flash)'],
          ['M2/M3 Ex-ER Quiet (HV/IV ≤ 0.85)', '80', '91.3%', '+37.5%', '20.74', '−1.1% DD · Exit ~15d (Gold flash)'],
          ['M1/M2 ER-Back <28% Quiet (HV/IV ≤ 0.85)', '23', '87.0%', '+52.0%', '16.38', '−0.9% DD · +35% TP or 5–7d pre-M1'],
          ['M2/M3 ER-Back / Ex-ER Core (<16%)', '451 / 254', '84–86%', '+28–31%', '11.1–11.8', '−1.7% to −3.2% DD · Exit ~15d'],
          ['M1/M2 Ex-ER <28% (Ultra-Cheap)', '16', '87.5%', '+62.6%', '10.86', '−1.2% DD · +35% TP or 5–7d pre-M1'],
          ['M1/M2 ER-Back Calm (IV≤45%, |Ret20|≤8%)', '326', '78.8%', '+39.3%', '6.04', '−2.5% DD · +35% TP (down from −24% DD)'],
          ['ER-in-Front Trap (EXCLUDED)', '540', '44.1%', '−11.8%', '0.80', 'Hard-excluded by scanner']
        ]
      },
      execution: [
        { step: 'Enter as Single Calendar Spread', detail: 'Buy the back monthly ATM call and sell the front monthly ATM call at the same strike as a single net-debit spread order. All dividend payers are pre-excluded.' },
        { step: 'Trade Unhedged', detail: 'Do NOT daily delta-hedge. Long calendars are short gamma—delta-hedging buys high and sells low. Your risk is strictly defined to the net debit paid.' },
        { step: 'M1/M2 Exit Rule (+35% TP)', detail: 'Take profit at +35% ROI or close 5–7 DTE before the M1 front leg expires—whichever comes first. Taking +35% TP boosts PF and avoids final-week pin risk.' },
        { step: 'M2/M3 Exit Rule', detail: 'Hold ~15 trading days (rolling out well before M2 approaches expiration or earnings). Close immediately if the stock gaps > 10% away from the strike.' }
      ]
    },

    'pre-er-calendar': {
      title: 'Pre-ER Earnings Calendar (Forward Vol)',
      badge: 'ER Forward Vol',
      accent: 'rose',
      subtitle: 'Selling the last pre-earnings monthly and buying the first post-earnings monthly when forward variance (2-day ER + base days) is underpriced (< 0.90× history)—harvesting front decay + pre-ER IV ramp without ever holding through the print.',
      kpis: [
        { label: 'M1/M2 ER 1–10d (<33%)', value: '11.87 PF', sub: '86.6% win · +50.9% med · −1.69% Max DD' },
        { label: 'M2/M3 DoubleCheap', value: '9.88 PF', sub: 'Cal < 16% + Base ≤ 1.00× · +53.2% med' },
        { label: 'M1/M2 ER 1–10d MidCal', value: '3.98 PF', sub: 'Cal 33–42% (n=943) · +28.4% med' },
        { label: 'Hedge Rule', value: 'UNHEDGED', sub: 'Defined-risk debit spread (do NOT Δ-hedge)' },
        { label: 'Exit Timing', value: 'Pre-M1 / Pre-ER', sub: 'M1/M2: 5–7 DTE before M1 · M2/M3: ~15d' }
      ],
      thesis: [
        'Using the same 2-day earnings variance decomposition as Strategy #3, we strip the front-month variance (Vf) out of the back-month variance (Vb) to isolate the exact Forward Variance (Vfwd = Vb − Vf) covering the earnings release and post-front base days, then compare it to the stock’s causal historical median (ex pre-announcements).',
        'Backtesting 495 stocks over 3 years revealed a massive timing edge on M1/M2: when earnings fall 1–10 days AFTER M1 expires and FwdVol < 0.90× history, closing ~7 DTE before M1 catches the steepest part of M2’s pre-ER IV ramp while M1 decays toward zero (11.87 PF on Cal < 33%; 3.98 PF even on MidCal 33–42%). Conversely, when ER is 21–35 days after M1, M2 barely ramps and the trade collapses to 0.53 PF—so we strictly gate M1/M2 to ER 1–10d after M1.',
        'On M2/M3, combining a cheap debit (< 16% of back) with Double Cheap vol (FwdVol < 0.90× AND Front Base ≤ 1.00× history) nearly doubles median ROI from +29.0% to +53.2% (9.88 PF, −1.88% Max DD, and 7.93 PF even at −10% slippage).'
      ],
      universe: [
        { filter: 'Stock Price & Zero Dividends', rule: '$7 – $300 (penny-quoted $0.01 chain required if < $20), strictly ZERO dividend-paying stocks (screener + /info + live Call/Put parity guard)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 1,000 contracts/day; leg OI ≥ 200; leg NBBO spread ≤ 25%; cal mid ≥ $0.15' },
        { filter: 'Primary Monthlies Only', rule: 'Standard 3rd-Friday monthly expirations (M1/M2 and M2/M3; 14–115 DTE)' },
        { filter: 'ER History & Pre-Announce Filter', rule: '≥ 3 clean historical earnings cycles (automatically excludes pre-announcement gaps/crushes)' },
        { filter: 'Strict ER Timing Gate', rule: 'M1/M2 requires ER 1–10 calendar days after M1 expiration (excludes >10d dead zone); M2/M3 requires ER in M3' }
      ],
      factors: [
        { factor: 'Forward Vol Ratio (Vfwd / Hist)', rule: 'Hard gate < 0.90× (< 0.80× strong; ≤ 0.72× max)', weight: 'Up to +4 pts', contribution: 'Measures whether the market is underpricing the forward ER + base variance between front and back month.' },
        { factor: 'ER Proximity & Bucket PF', rule: 'M1/M2 ER 1–10d (<33% PF 11.9; 33–42% PF 4.0) or M2/M3 DoubleCheap (PF 9.9)', weight: 'Up to +3 pts', contribution: 'ER 1–10d after M1 delivered 4.69 PF overall (11.87 PF on <33%) vs 0.53 PF when ER is 21–35d after M1.' },
        { factor: 'Calendar % of Back & Front Base Vol', rule: 'M1/M2 < 33% Gold (< 42% Mid) + bonus Base ≥ 1.00×; M2/M3 < 16% + Base ≤ 1.00×', weight: 'Up to +3 pts', contribution: 'On M1/M2 ER 1–10d, selling elevated front vol (Base ≥ 1.00×) lifted PF to 6.53; on M2/M3, low base vol (≤ 1.00×) lifted med ROI to +53.2%.' },
        { factor: 'Tight Leg NBBO Spreads', rule: 'Max leg spread ≤ 10% (+2), ≤ 18% (+1)', weight: 'Up to +2 pts', contribution: 'Protects entry/exit fill quality across both legs (max score = 12 pts).' }
      ],
      backtest: {
        caption: '3-year causal backtest across 495 liquid $20–$300 stocks, ex pre-announcements, UNHEDGED, net of 5% round-trip slippage.',
        columns: ['Tagged Setup Bucket', 'Trades (n)', 'Win Rate', 'Med ROI', 'Profit Factor', 'Max DD / Notes'],
        rows: [
          ['M1/M2 ER 1–10d + FwdVol < 0.90× + Cal < 33%', '201', '86.6%', '+50.9%', '11.87', '−1.69% Max DD · Gold highlight (elite tier)'],
          ['M2/M3 DoubleCheap (Fwd < 0.90×, Base ≤ 1.00×, <16%)', '24', '79.2%', '+53.2%', '9.88', '−1.88% Max DD · 7.93 PF at −10% slip · Gold'],
          ['M1/M2 ER 1–10d + FwdVol < 0.90× + Cal 33–42%', '943', '76.8%', '+28.4%', '3.98', '−6.89% Max DD · Unlocks MidCal setups skipped by Strat #5'],
          ['M1/M2 ER 1–10d + FwdVol < 0.90× (−10% Slip Stress)', '1,169', '75.8%', '+26.0%', '3.49', '−6.68% Max DD · Strongly positive even under 10% slippage'],
          ['M1/M2 ER 21–35d after M1 (EXCLUDED)', '1,636', '48.0%', '−1.1%', '0.53', '−91.49% Max DD · Hard-excluded by timing gate']
        ]
      },
      execution: [
        { step: 'Enter as Single Calendar Spread', detail: 'Sell the pre-ER front monthly ATM call and buy the post-ER back monthly ATM call at the same strike as a single net-debit spread order. Check for ⚠ BIO warnings (FDA/PDUFA dates) before sizing.' },
        { step: 'Trade Strictly Unhedged', detail: 'Do NOT daily delta-hedge. Your risk is strictly defined to the net debit paid, and unhedged calendars avoid whipsaw gamma losses.' },
        { step: 'Mandatory Pre-M1 / Pre-ER Exit', detail: 'On M1/M2, ALWAYS close 5–7 DTE before M1 expires (which is also strictly before earnings!). On M2/M3, hold ~15 trading days and close well before M2 expiry / earnings.' },
        { step: 'Profit-Taking Discipline', detail: 'If the calendar hits +45% to +65% early on a sharp pre-ER IV ramp in the back month, lock in profits rather than waiting for the final days of M1 pin risk.' }
      ]
    },
    'vol-spike-calendar': {
      title: 'Strategy #7 — Vol-Spike Backwardation Calendar (High-Vol)',
      badge: 'Hi-Vol Calendar · 6.14 PF / 18.0 PF Core-5',
      tagline: 'Defined-risk High-Vol engine: sell panicked front-month IV and own calmer back-month IV right after an acute 3-day non-ER vol spike.',
      thesis: [
        'In High-Vol regimes and single-stock headline shocks, front-month IV explodes far above back-month IV (backwardation ≥ 1.20×). Buying an ATM M1/M2 Call Calendar captures the rapid term-structure snap-back while keeping risk strictly defined to the small debit paid.',
        'Across 513 Ex-Biotech/Pharma/MedTech stocks (2024–2026, realistic 2%/5% option slippage), acute 3-day vol spikes (ΔIV30 ≥ +8 pts, IV30 ≥ 1.30× 1Y median, Back ≥ 1.20) delivered 6.14 PF standalone (74.0% Win, +25.5% Mean ROI in 9.0 cal days = 1,030% ann. velocity, −19% Avg Loser) and 18.05 PF inside the Core-5 portfolio.',
        'Works in BOTH ER-in-Back (3.97 PF) and pure Ex-ER (4.77 PF) — and when the calendar is also cheap (<28% of M2), PF jumps to 26.80 (87.1% Win).'
      ],
      universe: [
        { filter: 'Ex-Biotech / Pharma / MedTech', rule: 'All FDA binary-event stocks (Biotech, Drug Manufacturers, MedTech/Devices) are permanently excluded' },
        { filter: 'Price, Liquidity & Zero Dividends', rule: '$7 – $300 (penny-quoted $0.01 if < $20), zero dividends, avg opt vol ≥ 1,000/day, leg OI ≥ 200, leg NBBO spread ≤ 25%, cal mid ≥ $0.15' },
        { filter: 'Non-Earnings Acute Vol Spike', rule: '3-day ΔIV30 ≥ +8 vol pts, IV30 ≥ 1.30× 1Y median, Backwardation IV30/IV90 ≥ 1.20, >25d to ER and >5d post-ER' }
      ],
      factors: [
        { factor: 'Deep Backwardation (IV30/IV90 ≥ 1.20)', rule: 'Hard gate ≥ 1.20 (≥ 1.25 bonus)', weight: 'Primary Edge', contribution: 'Front-month panic overshoots back-month IV; mean-reversion lifts calendar value fast.' },
        { factor: 'Acute 3-Day Spike (ΔIV30 ≥ +8 pts)', rule: 'Hard gate ≥ +8 pts + ≥1.30× 1Y median', weight: 'Anti-Trap Filter', contribution: 'Separates acute panic shocks (6.14 PF) from chronic/stale backwardation traps (0.37–0.57 PF).' },
        { factor: 'Cheap Calendar (<28% of Back)', rule: 'Elite highlight when Cal < 28% of M2', weight: 'Elite Tier', contribution: 'Lifts standalone PF from 6.14 to 26.80 (87.1% Win, −1.9× Streak DD).' }
      ],
      backtest: {
        caption: '3-year causal backtest across 513 Ex-Biotech/Pharma/MedTech stocks (2024–2026), UNHEDGED, realistic 2% entry / 5% exit slippage.',
        columns: ['Setup Tier', 'Trades (n)', 'Win Rate', 'Mean / Med ROI', 'Profit Factor', 'Avg Loser / Streak DD'],
        rows: [
          ['Gold Filter (3d ΔIV≥+8, Back≥1.20, 7d)', '400', '74.0%', '+25.5% / +16.0%', '6.14', '−19% Avg Loser · −7.7× Streak DD'],
          ['Elite Subset (Cal < 28% of M2)', '85', '87.1%', '+91.3% / +28.4%', '26.80', '−27% Avg Loser · −1.9× Streak DD'],
          ['Base under −10% Stress Test', '612', '66.0%', '+14.4% / +9.5%', '3.31', '−18% Avg Loser · Robust to 10% slip'],
          ['Core-5 Portfolio Contribution (2%/$25k)', '213', '83.1%', '—', '18.05', '+$1.97M Net PnL (#2 profit engine)']
        ]
      },
      execution: [
        { step: 'Position Sizing (Full Size)', detail: '2% of equity, max $25,000 premium debit (defined-risk long time spread; never exceeds debit paid).' },
        { step: 'Enter as Single M1/M2 Call Calendar', detail: 'Sell front monthly (M1) ATM call, buy back monthly (M2) ATM call as one net-debit spread. Work limit order near Exec Mid (+2% max).' },
        { step: 'Short Hold — +35% TP or 7 Trading Days', detail: 'Trade strictly unhedged. Take +35% profit early on rapid front-IV crush, or exit at 7 trading days (~9 cal days).' }
      ]
    },
    'macro-panic-put-credit': {
      title: 'Strategy #8 — Macro-Panic Put Credit Spread (High-Vol)',
      badge: 'Hi-Vol Credit · 3.45 PF · ¼ Size',
      tagline: 'Macro-gated High-Vol bounce engine (ONLY active when SPY IV30 ≥ 18%): sell 21-DTE 30Δ/15Δ Put Credit Spreads on forced correlation washouts at ¼ size.',
      thesis: [
        'When a single stock drops −10% in a calm market, something is usually broken with that company. When it drops −10% during a macro volatility panic (SPY IV30 ≥ 18%, e.g. Aug 2024 or Apr 2025), it is forced correlation liquidation.',
        'Selling a defined-risk 2-leg 21-DTE 30Δ/15Δ Put Credit Spread on Ex-Biotech/MedTech names washed out −10%+ in 10 days (IV% ≥ 75%, Back ≥ 1.05, >25d to ER) delivered 88.5% Win, 3.45 PF (H1 3.08 / H2 4.14), and +13.6% Mean ROI in just 6.1 calendar days.',
        'Always sized at ¼ size (0.5% equity / $10,000 max risk) and prioritized BELOW #5/#6/#7 calendars so correlated short-gamma spreads never blow up or crowd out 2% calendar setups.'
      ],
      universe: [
        { filter: 'Hard Macro Gate (SPY IV30 ≥ 18%)', rule: 'Automatically dormant in calm markets (0 wasted API calls); arms ONLY when SPY IV30 ≥ 18%' },
        { filter: 'Ex-Biotech / Pharma / MedTech', rule: 'All FDA binary-event stocks permanently excluded; $7 – $300 (penny-quoted $0.01 if < $20), avg opt vol ≥ 1,000/day, >25d to ER' },
        { filter: 'Washout & Option Liquidity', rule: '10d return ≤ −10%, 1Y IV% ≥ 75%, Backwardation ≥ 1.05; 21-DTE 30Δ/15Δ puts with OI ≥ 200 & spread ≤ 25%' }
      ],
      factors: [
        { factor: 'Macro Gate (SPY IV30 ≥ 18%)', rule: '100% of signals fire in macro panics', weight: 'Primary Filter', contribution: 'Lifts PF from 1.93 (all markets) to 3.45 (88.5% Win) by isolating macro correlation selling.' },
        { factor: '2-Leg Defined Wing (30Δ / 15Δ)', rule: 'Width ≥ $0.50, Credit ≥ $0.15', weight: 'Tail Cap', contribution: 'Beats both stock-hedged short puts (0.47–1.68 PF) and naked 30Δ puts (3.10 PF, −593% worst loss).' },
        { factor: 'Strict ¼ Sizing & Low Priority', rule: '0.5% equity / $10k max risk, below calendars', weight: 'Risk Control', contribution: 'Prevents correlated crash drawdowns and avoids crowding out 2% #5/#6/#7 calendars.' }
      ],
      backtest: {
        caption: '3-year causal backtest across 513 Ex-Biotech/Pharma/MedTech stocks (2024–2026), realistic 2% entry / 5% exit slippage.',
        columns: ['Setup Variant', 'Trades (n)', 'Win Rate', 'Mean / Med ROI', 'Profit Factor', 'H1 / H2 · Downside'],
        rows: [
          ['Macro-Panic Gold (SPY IV30 ≥ 18%)', '522', '88.5%', '+13.6% / +18.7%', '3.45', 'H1 3.08 / H2 4.14 · −48% Avg Loser'],
          ['Base All Markets (−10% Stress)', '779', '81.6%', '+7.0% / +16.0%', '1.78', 'H1 2.11 / H2 1.53 · Survives 10% slip'],
          ['Core-5 Portfolio Contribution (0.5%/$10k)', '153', '87.6%', '—', '3.49', '+$136k Net PnL · Zero crash blowup']
        ]
      },
      execution: [
        { step: 'Position Sizing (Strictly ¼ Size)', detail: 'Size by MAX RISK (width − credit): 0.5% of equity, hard cap $10,000 max risk per ticker. Never take if a #5/#6/#7 calendar is available on the same ticker.' },
        { step: 'Enter as Single 2-Leg Put Credit Spread', detail: 'Sell 30Δ put, buy 15Δ put (~21 DTE) as one net-credit vertical order. Never delta-hedge with stock (reverse gamma-scalping destroys the edge).' },
        { step: 'Fast Exit — +40% of Credit or 10 Trading Days', detail: 'Close automatically at +40% of initial credit received (median hold ~6 calendar days) or hard time-stop at 10 trading days.' }
      ]
    }
  };
})();
