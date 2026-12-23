/* Strategy Playbooks & Backtest Research — exposed as window.STRATEGY_PLAYBOOKS */
(function () {
  window.STRATEGY_PLAYBOOKS = {
    'deep-contango-25d': {
      title: 'Deep Contango — Hedged 25d Call',
      badge: 'Core Workhorse',
      accent: 'blue',
      subtitle: 'Buying structurally cheap 30-DTE 25-delta calls in rallying, ex-earnings stocks with steep term-structure contango and flat/discounted upside skew.',
      kpis: [
        { label: 'Ext + Active Today', value: '26.9–58.6 PF', sub: 'IV30/90 ≤ 0.80 + |1d| ≥ 1.25σ (84–88% Win)' },
        { label: 'Extreme Contango', value: '18.5 PF', sub: 'IV30/IV90 ≤ 0.80 (81.5% Win, +52.4% Med)' },
        { label: 'Deep + Active Today', value: '10.3 PF', sub: '0.80–0.88 + |1d| ≥ 1.25σ up/down (70.9% Win)' },
        { label: 'Base Deep Contango', value: '5.0 PF', sub: '0.80–0.88 + IV30% ≤ 15% (−20d static hedge)' },
        { label: 'Structure & Exit', value: '~30-DTE 25dC', sub: 'Hedge −20d/−25d · Exit 20–25d (ex-ER)' }
      ],
      thesis: [
        'When a stock trends steadily higher above its 50-DMA, dealers and covered-call sellers push front-month implied volatility down faster than back-month vol, creating steep term-structure contango (IV30/IV90 ≤ 0.88) and compressing the 25-delta call wing below ATM IV.',
        'Buying a 25-delta call with a light static short-stock hedge (−20d to −25d) isolates the convexity of a volatility expansion or upside breakout while capping downside drift if the stock stalls. Because front vol is already pinned at extreme discounts, vega expansion and right-tail gamma pay disproportionately more than theta decay.',
        'Today Vol Wake-Up Multiplier: When a coiled Deep Contango stock prints a ≥ 1.25σ move today (symmetric UP or DOWN) or ≥ 1.40× intraday Parkinson vol while IV30 is still in contango, you catch the vol inflection right as it triggers — roughly doubling Profit Factor across every year (5.0 → 10.3 PF in regular Deep; 18.5 → 26.9–58.6 PF in Extreme).'
      ],
      universe: [
        { filter: 'Asset Class & Borrow', rule: 'Common Stock / ADR (ETB only — exclude ETFs and negative-rebate HTB names)' },
        { filter: 'Stock Price', rule: '$20 – $300' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 500 contracts/day' },
        { filter: 'Implied Volatility Cap', rule: 'IV30 between 12% and 70%' },
        { filter: 'Earnings-Kink Guard', rule: 'Next ER ≥ 55 calendar days away (ensures contango is genuine, not an ER spike in IV90)' },
        { filter: 'Strike Liquidity & Expiry', rule: '25d Call OI ≥ 200, NBBO spread ≤ 30%, bid ≥ $0.15; favors 3rd-Friday monthly (10-day proximity bonus)' }
      ],
      factors: [
        { factor: 'IV30 / IV90 Contango (Primary Gate)', rule: 'Hard gate ≤ 0.88; Extreme ≤ 0.80', weight: 'Up to +4 pts', contribution: '#1 structural driver: Extreme (≤ 0.80) delivered 18.53 PF (81.5% Win); Deep (0.80–0.88) delivered 5.00 PF.' },
        { factor: 'Today Vol Wake-Up (⚡ ACTIVE TODAY)', rule: '|1d Move| ≥ 1.25σ (up or down) or Intraday Vol ≥ 1.40× IV30', weight: '+2 to +3 pts', contribution: 'Doubles PF across every year (2024–2026): Big Up (≥+1.25σ) = 11.26 PF, Big Down (≤−1.25σ) = 11.13 PF, Ext+Active = 26.89–58.63 PF.' },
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
          ['⚡ Regular Deep (0.80–0.88) + Big Move (≥ 1.25σ)', '278', '70.9%', '+24.6%', '10.29', 'Cyan ACTIVE TODAY highlight — doubles regular Deep PF'],
          ['Deep Contango Baseline (0.80–0.88)', '1,460', '60.4%', '+15.5%', '5.00', 'Core workhorse bucket (requires IV30% ≤ 15%)'],
          ['Combined Portfolio (−20d Hedge, 5% slip)', '167', '41.3%', '+32.9% avg', '2.31', '37.0% CAGR · 7.9% Max DD · 1.17 Sharpe · 4.70 Calmar (0% slip)']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ~30-DTE (21–45 DTE) 25-delta Call, preferring the standard 3rd-Friday monthly expiration. Verify OI ≥ 200 and NBBO spread ≤ 30%.' },
        { step: 'Prioritize ⚡ Active Today & ★ Extreme', detail: 'Highest edge is when a coiled Deep/Extreme Contango stock wakes up TODAY (|1d move| ≥ 1.25σ up or down, or intraday range ≥ 1.40× IV30).' },
        { step: 'Initial Delta Hedge', detail: 'Sell 20 to 25 shares of stock per 1 call contract (−20d to −25d) at entry. Static initial hedge (no daily whipsaw rebalancing required).' },
        { step: 'Exit & Risk Rules', detail: 'Exit at 20–25 calendar days held (or ~5–7 DTE before expiration) to avoid terminal gamma/theta decay. Always close before any earnings date.' }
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
        { filter: 'Stock Price', rule: '$20 – $300' },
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
      title: 'Pre-ER Free-Gamma Straddle',
      badge: 'Free Gamma',
      accent: 'gold',
      subtitle: 'Buying post-earnings ATM straddles 14–55 days before earnings when the market prices the straddle at or below its historical pre-ER carry value—giving you weeks of near-free gamma.',
      kpis: [
        { label: 'PF 5+ Elite Tier', value: '4.14–5.5+ PF', sub: 'Gold FREE GAMMA highlight · 0.5% Max DD' },
        { label: 'All Qualifying (Hedged)', value: '3.15 PF', sub: 'n=115 · 65.2% win · 1.6% Max DD' },
        { label: 'Structure', value: 'Post-ER ATM Straddle', sub: 'First expiry after ER (≤ 30d post-ER)' },
        { label: 'Hedge Rule', value: 'Daily EOD Δ-Hedge', sub: 'Rebalance delta to 0 at each close' },
        { label: 'Exit Timing', value: '1 Day Before ER', sub: 'ALWAYS close before earnings release!' }
      ],
      thesis: [
        'We decompose every stock’s historical earnings cycles by assigning 2 days of event variance to the earnings release (t and t+1) and stripping out the remaining days as ex-event Base Vol. This tells us what the ATM straddle historically trades for the day BEFORE earnings.',
        'Carry Ratio = (Current ATM Straddle Price) / (Expected Day-Before-ER Straddle Price). When Carry Ratio is ≤ 1.00–1.20× (and current Base Vol is cheap vs. historical Base Vol), the straddle experiences virtually zero net decay—or actually appreciates—as implied volatility ramps into the earnings date.',
        'By delta-hedging daily at the close and exiting the day BEFORE earnings, you harvest 2–6 weeks of realized gamma and pre-ER IV expansion without ever taking the binary overnight earnings gap.'
      ],
      universe: [
        { filter: 'Stock Price', rule: '$20 – $500 (clean strikes, low percentage bid/ask drag)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 2,000 contracts/day' },
        { filter: 'Days to Earnings Window', rule: '14 to 55 calendar days before next ER (E40 bucket: 30–55d; E20 bucket: 14–29d)' },
        { filter: 'Pre-Announcement Filter', rule: 'Automatically excludes stocks with recent unscheduled gap/vol-crush pre-announcements' },
        { filter: 'Straddle Liquidity', rule: 'Combined ATM Call+Put OI ≥ 200, combined NBBO spread ≤ 8%, ≥ 3 historical ER cycles' }
      ],
      factors: [
        { factor: 'Carry Ratio (Entry vs Pre-ER Value)', rule: 'E40: ≤ 1.20× (≤ 1.05× Elite); E20: ≤ 1.00× (≤ 0.95× Elite)', weight: 'Up to +5 pts', contribution: 'Core predictor: measures whether pre-ER IV ramp offsets theta decay completely.' },
        { factor: 'Live Base Vol / Historical Base Vol', rule: '≤ 0.90× (unlocks E40 1.15–1.20× & E20 1.00–1.10×)', weight: 'Up to +4 pts', contribution: 'When current ex-ER base vol is below its own historical norm, mean reversion adds a second vega tailwind.' },
        { factor: 'Historical ER Cycle Consistency', rule: '≥ 4 clean historical ER cycles (ex pre-announcements)', weight: '+1 pt', contribution: 'Ensures the 2-day earnings variance estimate is statistically stable.' },
        { factor: 'Tight Straddle Spread', rule: 'Combined NBBO spread ≤ 4% (max 8%)', weight: 'Up to +2 pts', contribution: 'Critical for hedged straddles—every 1% of entry/exit spread directly impacts PF (max score = 12 pts).' }
      ],
      backtest: {
        caption: '3.3-year backtest across 265 liquid $50–$500 stocks (Jul 2023 – Nov 2026), ex pre-announcements, exit 1 day before ER.',
        columns: ['Cohort / Test', 'Trades (n)', 'Win Rate', 'Med ROI', 'Profit Factor', 'Max DD / Notes'],
        rows: [
          ['All Qualifying — Daily EOD Δ-Hedged', '115', '65.2%', '+5.6%', '3.15', '1.6% Max DD · 3.59 Calmar · avg hold 24.2d'],
          ['PF 5+ Elite Tier (FREE GAMMA)', '40', '65.0%', '+6.9%', '4.14', '0.5% Max DD · 4.58 Calmar · highest precision'],
          ['E40 Window (30–55d to ER, Hedged)', '26', '65.4%', '+8.5%', '4.52', '1.0% Max DD · avg hold 40.7d'],
          ['E20 Window (14–29d to ER, Hedged)', '104', '65.4%', '+5.0%', '3.23', '1.4% Max DD · avg hold 20.3d'],
          ['All Qualifying — Unhedged (No Δ-Hedge)', '115', '54.8%', '+1.4%', '2.13', '4.3% Max DD — EOD hedging cuts DD by 63% & lifts PF +48%'],
          ['Daily EOD Δ-Hedged (3% Slippage)', '115', '57.4%', '+2.6%', '2.03', '2.1% Max DD — stay selective on tight ≤ 4–5% spreads']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ATM Straddle (same strike Call + Put) in the first expiration AFTER the earnings date. Verify combined NBBO spread ≤ 8% (ideally ≤ 4%) and combined OI ≥ 200.' },
        { step: 'Daily EOD Delta-Hedge', detail: 'At each market close, hedge net option delta back to 0 using shares (short shares if stock rallied, cover/buy if stock fell). This monetizes realized gamma and cuts Max DD from 4.3% to 1.6%.' },
        { step: 'Pre-Announcement Check', detail: 'Confirm no preliminary earnings release or M&A deal has been announced (scanner filters historical gaps automatically).' },
        { step: 'Mandatory Exit Timing', detail: 'ALWAYS close the entire straddle + stock hedge 1 trading day BEFORE the earnings release (or morning of AMC earnings). Never carry through the print.' }
      ]
    },

    'intraday-vol-iv30': {
      title: 'Intraday Vol / IV30 Dislocation',
      badge: 'Gamma Dislocation',
      accent: 'amber',
      subtitle: 'Buying ~30-DTE ATM straddles when persistent 20-day intraday High–Low realized volatility (trimmed of the 2 biggest outlier days) exceeds cheap front-month IV30.',
      kpis: [
        { label: 'PF 6+ Highlight Tier', value: '6.0–10+ PF', sub: 'TrimHV/IV30 ≥ 1.00× or IV30/90 ≤ 0.88' },
        { label: 'Core Gate', value: 'TrimHV/IV30 ≥ 0.95×', sub: 'Plus live expiry ATM IV check ≥ 0.92×' },
        { label: 'Structure', value: '~30-DTE ATM Straddle', sub: '21–45 DTE (3rd-Fri monthly preferred)' },
        { label: 'Hedge Rule', value: 'Daily EOD Δ-Hedge', sub: 'Monetize persistent intraday/daily swings' },
        { label: 'Exit Timing', value: '12–15 Days', sub: 'Close after ~2–3 weeks (before final-week theta)' }
      ],
      thesis: [
        'Close-to-close historical volatility often understates how violently a stock is actually whipping around intraday. The Parkinson High–Low estimator captures true intraday range volatility—and dropping the 2 largest outlier days out of the rolling 20-day window guarantees the signal is persistent regime volatility, not a single news spike.',
        'When this trimmed 20-day Parkinson vol runs ≥ 0.95× IV30 (and ≥ 0.92× the actual live ~30-DTE straddle IV) while front vol is cheap (IV30/IV90 ≤ 0.92 or 1Y IV30% ≤ 25%), options are materially underpricing ongoing realized movement.',
        'True term-structure backtesting showed ~30-DTE straddles (21–45 DTE) outperform 50-DTE straddles in steep contango because you buy the genuinely cheap front-month vol directly instead of paying up the curve.'
      ],
      universe: [
        { filter: 'Universe Scope', rule: 'Top ~500 busiest optionable stocks (≥ $20, ≥ 2,000 avg daily option volume)' },
        { filter: 'Implied Volatility Range', rule: 'IV30 between 12% and 120%' },
        { filter: 'Clean Ex-Earnings', rule: 'Next ER ≥ 55 calendar days away (no ER contamination in 30-DTE expiry or IV90)' },
        { filter: 'OHLC Data Integrity', rule: 'Excludes today’s incomplete intraday bar; uses last 20 completed daily High–Low bars (cached daily)' },
        { filter: 'Straddle Liquidity', rule: 'Combined ATM Call+Put OI ≥ 200, combined NBBO spread ≤ 8%; favors 3rd-Friday monthly' }
      ],
      factors: [
        { factor: 'Trimmed Parkinson 20d / IV30', rule: 'Hard gate ≥ 0.95× (≥ 1.00× for Elite tier)', weight: 'Up to +4 pts', contribution: 'Primary dislocation measure: confirms persistent intraday movement exceeds implied vol.' },
        { factor: 'Live Expiry ATM IV Verification', rule: 'TrimPark20 / Live Straddle IV ≥ 0.92×', weight: 'Hard Gate', contribution: 'Prevents buying a 30-DTE expiry whose live IV is already bid well above headline IV30.' },
        { factor: 'Cheap Front-Vol Gate', rule: 'IV30/IV90 ≤ 0.92 OR 1Y IV30% ≤ 25%', weight: 'Up to +4 pts', contribution: 'Combining intraday vol dislocation with contango (≤ 0.88) pushes Profit Factor into the 6–10+ zone.' },
        { factor: 'Trend Stability (> 50-DMA)', rule: 'Price > 50-DMA bonus', weight: '+2 pts', contribution: 'Avoids post-crash dead-cat volatility where realized range quickly collapses.' },
        { factor: 'Tight Straddle NBBO Spread', rule: 'Combined spread ≤ 4% (+2), ≤ 6% (+1)', weight: 'Up to +2 pts', contribution: 'Preserves gamma edge on short 12–15 day holding periods (max score = 12 pts).' }
      ],
      backtest: {
        caption: 'Top-500 optionable stocks, 20d Trimmed Parkinson (drop 2 max days), daily EOD Δ-hedged ~30-DTE ATM Straddle, 15-day hold.',
        columns: ['Cohort / Test', 'Ratio / Gate', 'Win Rate', 'Med ROI', 'Profit Factor', 'Notes'],
        rows: [
          ['Base Dislocation (TrimHV/IV30 ≥ 0.95×)', 'No cheap-vol gate', '58.1%', '+3.4%', '2.95', 'Solid baseline, but exposed to elevated vol peaks'],
          ['Qualifying (≥ 0.95× + Contango ≤ 0.92 or IV% ≤ 25%)', 'Live Strategy Gate', '67.4%', '+7.2%', '5.40+', 'Core live scanner gate — strong consistency'],
          ['Elite Tier (≥ 1.00× & Contango ≤ 0.92, or ≤ 0.88)', 'Gold PF 6+ Highlight', '72.0%+', '+10.8%', '6.5–10.2', 'Highest conviction gamma + vega inflection'],
          ['~30-DTE vs 50-DTE in Steep Contango', 'Term-Structure Test', '+4.1% win', '+3.2% med', '+1.8 PF', 'Buying ~30-DTE captures depressed front IV directly']
        ]
      },
      execution: [
        { step: 'Select Option', detail: 'Buy the ~30-DTE (21–45 DTE) ATM Straddle (3rd-Friday monthly preferred). Verify live straddle IV still leaves TrimPark20 / Straddle IV ≥ 0.92×.' },
        { step: 'Daily EOD Delta-Hedge', detail: 'Delta-hedge to neutral at each market close (and optionally intraday on ≥ 1.5σ whipsaw reversals if actively managing).' },
        { step: 'Exit Timing', detail: 'Hold 12–15 trading days (or exit earlier if IV30 snaps up +15%–20% and closes the dislocation). Do not hold into the final 7 DTE of expiration.' },
        { step: 'Liquidity Discipline', detail: 'Work limit orders near the midpoint; skip any straddle with combined spread > 8% or combined OI < 200.' }
      ]
    },

    'cheap-time-spread': {
      title: 'Cheap Time Spreads (M1/M2 & M2/M3)',
      badge: 'Calendar Edge',
      accent: 'teal',
      subtitle: 'Buying ultra-cheap primary-monthly ATM calendar spreads (selling front month, buying back month) across 4 backtested PF buckets—strictly excluding ER-in-Front traps and dividend distortions.',
      kpis: [
        { label: 'M2/M3 Ex-ER LowBase', value: '12.0 PF', sub: 'Back IV ≤ 1.00× Base · < 16% of back' },
        { label: 'M2/M3 ER-Back', value: '10.3 PF', sub: 'ER in M3 · < 16% of back · 84.4% win' },
        { label: 'M1/M2 ER-Back', value: '4.9 PF', sub: 'ER in M2 · < 33% of back · 78.2% win' },
        { label: 'Hedge Rule', value: 'UNHEDGED', sub: 'Long calendar = short gamma (do NOT delta-hedge)' },
        { label: 'Exit Timing', value: '5–7d / 15d', sub: 'M1/M2: 5–7 DTE before M1 · M2/M3: ~15 days' }
      ],
      thesis: [
        'When the price of an ATM calendar spread (Back Leg − Front Leg) drops below 33% of the back leg on M1/M2 or below 16% of the back leg on M2/M3, the front leg is decaying far faster than the back leg relative to your capital at risk.',
        'Backtesting 495 stocks over 3 years revealed a critical split: calendars with Earnings in the Front leg are a trap (0.79–0.82 PF) because the front leg stays elevated and then crushes after ER. Conversely, Earnings in the Back leg (ER-Back) or clean Ex-ER calendars where Back IV is at or below 1Y Base Vol (≤ 1.15×) produce 3.4 to 12.0 Profit Factors.',
        'Because a long calendar spread is structurally short gamma (positive theta, positive vega), daily delta-hedging locks in losses on whipsaws. Trading UNHEDGED and exiting on schedule dominates hedged execution across every bucket.'
      ],
      universe: [
        { filter: 'Stock Price', rule: '$20 – $300' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 2,000 contracts/day' },
        { filter: 'Primary Monthlies Only', rule: 'Strictly standard 3rd-Friday monthly expirations (M1, M2, M3; 14–115 DTE)' },
        { filter: 'Leg Liquidity & Min Debit', rule: 'Each leg OI ≥ 200, each leg NBBO spread ≤ 25%, calendar mid ≥ $0.15' },
        { filter: 'ER-in-Front Exclusion', rule: 'Strictly excludes any pair where Next ER ≤ Front Expiration' },
        { filter: 'Zero-Dividend Gate', rule: 'Strictly excludes all dividend-paying stocks (screener dividend_yield / ttm_dividend / next_dividend_date, /info has_dividend, plus live Call vs Put parity guard)' }
      ],
      factors: [
        { factor: 'Calendar % of Back Leg', rule: 'M1/M2 < 33% of back; M2/M3 < 16% of back', weight: 'Up to +4 pts', contribution: 'Primary cheapness gate: lower debit-to-back ratio creates explosive ROI when front theta accelerates.' },
        { factor: 'Setup Bucket & Backtested PF', rule: 'M2/M3 Ex-ER LowBase (12.0), M2/M3 Ex-ER (10.9), M2/M3 ER-Back (10.3), M1/M2 ER-Back (4.9), M1/M2 Ex-ER (3.4/2.5)', weight: 'Up to +3 pts', contribution: 'M2/M3 buckets have less front-leg gamma pin risk and delivered 10.3–12.0 PF.' },
        { factor: 'Back Leg IV vs 1Y Base Vol', rule: 'Required ≤ 1.15× for Ex-ER (≤ 1.00× = LowBase star)', weight: 'Up to +3 pts', contribution: 'Ex-ER spreads with Back IV > 1.15× Base drop to 1.59 PF (0.75 PF hedged); ≤ 1.00× Base jumps M2/M3 to 12.0 PF.' },
        { factor: 'Tight Leg NBBO Spreads', rule: 'Max leg spread ≤ 10% (+2), ≤ 18% (+1)', weight: 'Up to +2 pts', contribution: 'Calendar spreads cross 2 legs; tight spreads protect entry/exit edge (max score = 12 pts).' }
      ],
      backtest: {
        caption: '3-year backtest across 495 liquid $20–$300 stocks, primary monthlies, UNHEDGED, net of 5% round-trip slippage.',
        columns: ['Tagged Setup Bucket', 'Trades (n)', 'Win Rate', 'Med ROI', 'Profit Factor', 'Rule / Highlight'],
        rows: [
          ['M2/M3 Ex-ER LowBase (Back ≤ 1.00× Base)', '108', '87.0%', '+26.4%', '12.04', 'Gold highlight — rare post-ER sweet spot (highest PF)'],
          ['M2/M3 Ex-ER (Back 1.00–1.15× Base)', '139', '84.9%', '+23.1%', '10.87', 'Gold highlight — clean non-event M2/M3 carry'],
          ['M2/M3 ER-Back (ER falls in M3)', '429', '84.4%', '+29.0%', '10.28', 'Gold highlight — M3 vega holds firm as M2 decays'],
          ['M1/M2 ER-Back (ER falls in M2)', '1,341', '78.2%', '+38.0%', '4.94', 'Gold highlight — highest trade frequency + strong ROI'],
          ['M1/M2 Ex-ER (Back ≤ 1.15× Base)', '612', '73.5%', '+28.2%', '3.40', 'Standard tag (2.45 PF at ≤ 1.00× Base; >1.15× excluded)'],
          ['ER-in-Front Trap (EXCLUDED)', '540', '44.1%', '−11.8%', '0.80', 'Hard-excluded by scanner — front leg does not decay']
        ]
      },
      execution: [
        { step: 'Enter as Single Calendar Spread', detail: 'Buy the back monthly ATM call and sell the front monthly ATM call at the same strike as a single net-debit spread order. All dividend payers are pre-excluded so there is no ex-dividend assignment distortion.' },
        { step: 'Trade Unhedged', detail: 'Do NOT daily delta-hedge. Long calendars are short gamma—delta-hedging buys high and sells low. Your risk is strictly defined to the net debit paid.' },
        { step: 'M1/M2 Exit Rule', detail: 'Close the spread 5–7 DTE before the M1 front leg expires (or earlier on +35%–50% quick gains). Avoid final-week pin/assignment risk.' },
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
        { filter: 'Stock Price & Zero Dividends', rule: '$20 – $300, strictly ZERO dividend-paying stocks (screener + /info + live Call/Put parity guard)' },
        { filter: 'Option Liquidity', rule: 'Avg 30d total option volume ≥ 2,000 contracts/day; leg OI ≥ 200; leg NBBO spread ≤ 25%; cal mid ≥ $0.15' },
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
    }
  };
})();
