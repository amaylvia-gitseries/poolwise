"""Writes docs/index.html and docs/how.html. Run: python tools/build.py"""
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
REPO = "https://github.com/amaylvia-gitseries/poolwise"   # change after you create the repo

MARK = ('<rect width="32" height="32" rx="9" fill="#7c4dff"/>'
        '<circle cx="12.5" cy="16" r="6.3" fill="none" stroke="#fff" stroke-width="2.2"/>'
        '<circle cx="19.5" cy="16" r="6.3" fill="none" stroke="#fff" stroke-width="2.2" opacity=".7"/>')
LOGO = f'<svg viewBox="0 0 32 32" aria-hidden="true">{MARK}</svg>'
FAVICON = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">{MARK}</svg>'


def page(title, desc, current, body, scripts=""):
    def nav(href, text, key):
        cur = ' aria-current="page"' if current == key else ""
        return f'<a href="{href}"{cur}>{text}</a>'
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0918">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="preload" href="assets/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap bar">
    <a class="brand" href="./">{LOGO}Poolwise</a>
    <span class="net"><i></i>Solana</span>
    <nav aria-label="Main">
      {nav("./", "Planner", "planner")}
      {nav("how.html", "How it works", "how")}
      <a class="ext" href="{REPO}" rel="noopener">GitHub</a>
    </nav>
  </div>
</header>
{body}
<footer class="site-footer">
  <div class="wrap foot">
    <div>
      <p><strong>Data by <a href="https://www.coingecko.com/en/api" rel="noopener">CoinGecko API</a></strong>. Pool prices, volumes, fees and liquidity for Solana pools.</p>
      <p>Poolwise is a planning aid, not financial advice. Results are estimates built from past data.</p>
    </div>
    <div>
      <p><a href="how.html">How the numbers are worked out</a></p>
      <p><a href="{REPO}" rel="noopener">Source code on GitHub</a></p>
    </div>
  </div>
</footer>
{scripts}
</body>
</html>
"""


INDEX = """
<main id="main">
<div class="wrap">
  <div class="page-head">
    <h1>Would providing liquidity have paid?</h1>
    <p class="lede">Pick a Solana pool and an amount. See what you would have earned in fees, what price moves would have cost you, and how that compares with simply holding.</p>
  </div>

  <div id="nodata" hidden class="card"><p style="margin:0">Pool data could not be loaded. Try refreshing the page.</p></div>

  <div id="app" hidden>
    <div class="layout">
      <aside class="card panel" aria-label="Your position">
        <h2 class="panel-title">Your position</h2>
        <div class="field">
          <label for="filter">Pool</label>
          <input id="filter" type="search" placeholder="Search, for example SOL or BTC" autocomplete="off" aria-controls="pool">
          <p id="search-msg" class="hint" role="status" hidden></p>
          <div id="search-results" class="sr-list" hidden></div>
          <select id="pool" aria-label="Choose a pool"></select>
        </div>
        <div class="field">
          <label for="amount">Amount to put in</label>
          <div class="money"><span aria-hidden="true">$</span><input id="amount" type="text" inputmode="decimal" value="1000" autocomplete="off" aria-describedby="amount-err"></div>
          <p id="amount-err" class="hint" role="alert" hidden>Enter an amount between 10 and 10,000,000.</p>
        </div>
        <fieldset class="field">
          <legend>If you had started</legend>
          <div class="seg" id="period" role="radiogroup">
            <label><input type="radio" name="period" value="7">7 days</label>
            <label><input type="radio" name="period" value="30" checked>30 days</label>
            <label><input type="radio" name="period" value="90">90 days</label>
          </div>
        </fieldset>
        <div class="field feefix" id="feefix" hidden>
          <label for="fee">Pool fee (%)</label>
          <input id="fee" type="text" inputmode="decimal" placeholder="e.g. 0.25" aria-describedby="fee-help">
          <p class="hint" id="fee-help">CoinGecko does not publish this pool&rsquo;s fee. Find it on the exchange where the pool lives (often part of the pool&rsquo;s name, like 0.04%), or tap an option in the result.</p>
        </div>
      </aside>

      <div class="stack">
        <section class="card" aria-labelledby="res-h">
          <h2 id="res-h" class="sr-only">Your result</h2>
          <div id="too-short" hidden><p style="margin:0">This pool is too new to look back that far. Try a shorter period or another pool.</p></div>
          <div id="result-body">
            <div class="rs-top">
              <p class="kicker" id="rs-kicker">&nbsp;</p>
              <span class="status" id="live-status" data-state="saved" role="status" hidden><i aria-hidden="true"></i><span></span></span>
            </div>
            <p class="big" id="rs-big" aria-live="polite">&nbsp;</p>
            <p class="verdict-text" id="rs-text"></p>
            <dl class="figs">
              <div><dt id="f-fees-l">Fees you would have earned</dt><dd id="f-fees">&ndash;</dd></div>
              <div><dt>Effect of price moves</dt><dd id="f-price">&ndash;</dd></div>
              <div><dt id="f-lp-l">Your position would be worth</dt><dd id="f-lp">&ndash;</dd></div>
              <div><dt>Holding would be worth</dt><dd id="f-hold">&ndash;</dd></div>
            </dl>
            <p class="muted" id="f-apr-text"></p>
            <div class="scen" id="fee-scen" hidden>
              <p class="scen-h">What if the pool fee is&hellip;</p>
              <p class="hint">Result versus holding at common fee levels. Tap one to use it.</p>
              <div class="scen-row" id="scen-row" role="group" aria-label="Pool fee options"></div>
            </div>
          </div>
        </section>

        <section class="card" id="chart-card" aria-labelledby="chart-h">
          <div class="chart-head">
            <h2 id="chart-h">Value over time</h2>
            <ul class="legend" aria-label="Chart key">
              <li><span class="key s1"></span><span id="lg1">In the pool, with fees</span></li>
              <li><span class="key s2"></span>Just holding the two tokens</li>
            </ul>
          </div>
          <div id="chart"></div>
          <div class="notes" id="notes"></div>
          <p class="pool-links" id="pool-links"></p>
        </section>
      </div>
    </div>

    <section class="card rank" style="margin-top:1rem" aria-labelledby="rank-h">
      <div class="rank-head">
        <h2 id="rank-h">How did every pool do?</h2>
        <p>For each pool: the fee it would have needed to charge on every trade for fees to exactly cancel the cost of price moves. Lower is easier. Same amount and period as above, across the busiest Solana pools. Click a pool name to try it. <span id="asof"></span></p>
      </div>
      <div id="rank"></div>
    </section>
  </div>
</div>
</main>
"""

HOW = """
<main id="main">
<div class="wrap">
<div class="page-head">
  <h1>How it works</h1>
  <p class="lede">Poolwise replays the past. It takes a pool&rsquo;s real daily prices and trading volume and works out what your money would have done.</p>
</div>
<div class="prose">
<h2>The question it answers</h2>
<p>When you put money into a Solana liquidity pool, you earn a small fee on every trade. But the pool also rebalances your tokens as prices move, and that can leave you with less than if you had just kept the tokens. Poolwise puts the two side by side so you can see which one won, for a pool and period you choose.</p>

<h2>Two things are added up</h2>
<ul>
<li><strong>Fees earned.</strong> For each day: the pool&rsquo;s trading volume &times; its fee &times; your share of the pool. Your share is your amount divided by the pool&rsquo;s size plus your amount.</li>
<li><strong>Effect of price moves.</strong> The pool keeps a 50/50 split by value. When one token rises against the other, you end up with more of the one that fell. Compared with holding, that is the cost of price moves (often called impermanent loss).</li>
</ul>
<p>The big number is fees plus the effect of price moves. Positive means providing liquidity beat holding. Negative means holding would have been better.</p>
<p><strong>When a pool&rsquo;s fee is not published</strong> (this is common on Solana), Poolwise shows what price moves cost you and the <strong>fee needed</strong>: the fee per trade at which fees would exactly cancel that cost. If the pool charges more than that, providing liquidity would have beaten holding. You can also type the pool&rsquo;s fee in to see the full result.</p>

<h2>How much price moves cost</h2>
<p>Relative to holding, for a 50/50 pool, when one token&rsquo;s price changes against the other:</p>
<table class="il-table">
<thead><tr><th>Price change</th><th>Cost versus holding</th></tr></thead>
<tbody>
<tr><td>+25% or &minus;20%</td><td>&minus;0.6%</td></tr>
<tr><td>+50%</td><td>&minus;2.0%</td></tr>
<tr><td>2&times; (+100%)</td><td>&minus;5.7%</td></tr>
<tr><td>3&times; (+200%)</td><td>&minus;13.4%</td></tr>
<tr><td>5&times; (+400%)</td><td>&minus;25.5%</td></tr>
</tbody></table>
<p>The formula is <code>2&times;&radic;r / (1 + r) &minus; 1</code>, where <code>r</code> is the price change. Poolwise does not use this shortcut on its own: it replays each day&rsquo;s actual prices, which gives the same answer at the end.</p>

<h2>What to keep in mind</h2>
<ul>
<li><strong>It is an estimate.</strong> It uses daily data, not every trade.</li>
<li><strong>Pool size is held at today&rsquo;s level.</strong> If a pool was much smaller or larger earlier, real fees would have been higher or lower.</li>
<li><strong>Most Solana pools let people pick a price range</strong> (concentrated liquidity, as on Orca, Raydium CLMM and Meteora). Their fees are shared among money placed near the current price, so a position spread across all prices usually earns less than Poolwise shows. Read the fees on those pools as a best case. Poolwise warns you on every pool except plain ones.</li>
<li><strong>Past results do not predict the future.</strong> A pool that paid last month may not next month.</li>
<li><strong>Costs are left out</strong>: network fees, and anything you would pay to get in and out.</li>
</ul>

<h2 id="coingecko">How CoinGecko API is used</h2>
<p>All of the numbers come from the CoinGecko API (onchain endpoints, Solana network). A build script, <code>build_pools.py</code>, calls:</p>
<ul>
<li><code>/onchain/pools/megafilter</code> to find the busiest Solana pools by 24-hour volume, above a minimum size.</li>
<li><code>/onchain/networks/solana/pools/{address}</code> for each pool&rsquo;s fee (when CoinGecko has it), size (liquidity) and trading venue.</li>
<li><code>/onchain/networks/solana/pools/{address}/ohlcv/day</code> for about 100 days of daily prices (both tokens, in US dollars) and daily volume.</li>
</ul>
<p>It also checks every pool&rsquo;s prices against CoinGecko&rsquo;s own token-priced series and leaves out any that disagree.</p>
<p>The script saves the result as one file, <code>data/pools.json</code>: a saved snapshot of the busiest pools, used for the ranking and as a fallback.</p>
<p>The live site also has a small server (a Vercel function in the <code>api/</code> folder) that calls the same CoinGecko endpoints on demand. When you pick a pool it is refreshed from CoinGecko, and the search box uses <code>/onchain/search/pools</code> so you can look up <strong>any</strong> Solana pool, not just the saved ones. The CoinGecko API key stays on that server and is never sent to your browser. The arithmetic still runs in your browser. If the live service is unreachable, the page says so and keeps working from the snapshot.</p>

<h2 id="solana">How Solana is used</h2>
<p>Every pool shown is a real liquidity pool on Solana (for example on Raydium, Orca or Meteora), linked to Solscan and GeckoTerminal so you can check it yourself.</p>
<p>CoinGecko does not publish a trading fee for most Solana pools, so Poolwise reads the fee <strong>directly from the pool&rsquo;s account on Solana</strong>. The build script and the live server ask a Solana RPC node for the pool accounts (<code>getMultipleAccounts</code>) and reads the fee setting stored in each one: Orca Whirlpools, Raydium CLMM (through the pool&rsquo;s fee-config account) and Meteora DLMM. Before any number is trusted, the script checks the account&rsquo;s owner program, its size and its type tag. If a check fails, the fee is left unknown rather than guessed.</p>
<p>Poolwise does not connect a wallet or send transactions. It is a backtester: it replays real market data to show how a position would have performed, so you can test a pool before putting money in.</p>

<h2>Data and source</h2>
<p>Data by <a href="https://www.coingecko.com/en/api" rel="noopener">CoinGecko API</a>. The code is open: <a href="{REPO}" rel="noopener">{REPO}</a>.</p>
</div>
</div>
</main>
"""


def main():
    scripts = ('<script src="assets/config.js"></script>\n<script src="assets/lpmath.js"></script>\n<script src="assets/linechart.js"></script>\n<script src="assets/planner.js"></script>')
    (DOCS / "index.html").write_text(page(
        "Poolwise: would providing liquidity have paid?",
        "Pick a Solana liquidity pool and an amount. See the fees you would have earned, what price moves would have cost, and how that compares with holding.",
        "planner", INDEX, scripts), encoding="utf-8")
    (DOCS / "how.html").write_text(page(
        "How Poolwise works",
        "How Poolwise estimates fees and the cost of price moves for Solana liquidity pools, using CoinGecko API data.",
        "how", HOW.replace("{REPO}", REPO)), encoding="utf-8")
    (DOCS / "favicon.svg").write_text(FAVICON, encoding="utf-8")
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")
    print("wrote index.html, how.html, favicon.svg")


if __name__ == "__main__":
    main()
