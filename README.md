# Poolwise

**Before you put money in a Solana liquidity pool, see whether the fees would have beaten just holding.**

- **Live app:** https://poolwise.vercel.app
- **Demo video:** https://youtu.be/8rGHt918R-I?si=obv7vpy16QZdnmgT
- **Track:** Trading & Financial Markets (CoinGecko API x Superteam "Long Tail" hackathon)

## The story

You have $1,000 and you find a Solana liquidity pool with a big yield number next to it. The number is the fees people earn from trading. What it does not show is what happens to your money while you wait.

A pool keeps its two tokens in balance. When one token's price falls, the pool quietly hands you more of the one that fell. At the end you can have less than if you had just kept your tokens and done nothing. Whether the fees made up for that depends on the pool, and nobody tells you before you deposit.

So we replayed the last 30 days with real data. Same $1,000, same month, two pools on Orca (data as of 11 December 2026):

| | Holding the two tokens | In the pool, with fees | Versus holding |
|---|---|---|---|
| **SOL / USDC** (0.04% fee) | $846 | $912 | **$66 ahead** |
| **KMNO / USDC** (0.01% fee) | $789 | $768 | **$22 behind** |

In the first, fees of about $80 more than covered a $14 cost from price moves. In the second, price moves cost about $28 and fees brought back only $7. (In both, the token fell, so neither beat the $1,000 you started with. Poolwise shows you that too.)

That is the whole idea. Poolwise lets you try any busy Solana pool, any amount, over 7, 30 or 90 days, and shows the answer in one number.

## Who it is for

Anyone deciding whether to put money into a Solana liquidity pool, especially people depositing a few hundred or a few thousand dollars who today only see an advertised yield. It is also for anyone who wants to understand why a pool can lose to simply holding.

## What you get

- One big number: how far ahead of, or behind, holding you would have ended.
- Fees earned, the effect of price moves, what your position would be worth and what holding would be worth.
- A chart of both over time (hover, touch, or use the arrow keys).
- A ranking of every pool by the fee it would have needed to match holding.
- **Live data:** each pool you pick is refreshed from CoinGecko on the spot, and a search box finds **any** Solana pool (by token, pair or pool address).
- Plain warnings when an estimate is weaker, such as pools where people choose a price range.

**Is it real?** Yes. Every number comes from real Solana pools and real CoinGecko data, worked out in your browser by open code you can read and run. There is no sample data. It is an estimate, not a forecast, and the limits are listed below.

## Screenshots

![The planner](screenshots/planner.png)

![Value over time, with the fee read from Solana](screenshots/chart.png)

![How every pool did](screenshots/ranking.png)

<img src="screenshots/phone.png" alt="Poolwise on a phone" width="300">

## How CoinGecko API is used

All numbers come from the CoinGecko API (onchain endpoints, `solana` network). Two pieces call it: a data script (`build_pools.py`, the saved snapshot behind the ranking) and a small live server (`api/`, deployed on Vercel). Between them they use:

| Endpoint | Used for |
|---|---|
| `/onchain/pools/megafilter` | Find the busiest Solana pools by 24-hour volume, above a minimum size |
| `/onchain/networks/solana/pools/{address}` | Pool fee, liquidity (size) and trading venue |
| `/onchain/networks/solana/pools/{address}/ohlcv/day` | About 100 days of daily prices for both tokens in USD, plus daily volume |
| `/onchain/search/pools` | The live search box: find any Solana pool by token, pair or address |

**Two ways the data reaches the page:**

1. **Live.** When you pick a pool, the page asks `api/pool`, a small serverless function that calls CoinGecko right then, builds the pool's price history and reads its fee from Solana. Searching calls `api/search`. The CoinGecko key lives only in the server's environment (`COINGECKO_API_KEY`) and is never sent to the browser, written to a file, or shown in an error. Answers are cached for a few minutes so repeat visits do not use up the API quota.
2. **Saved snapshot.** `build_pools.py` writes `docs/data/pools.json` (about 70 of the busiest pools). It powers the ranking and is the fallback: if the live service is down, the page says so and keeps working from the snapshot. A daily GitHub Actions job refreshes it.

Either way, the maths runs in the browser (`docs/assets/lpmath.js`).

It checks its own work: for every pool it compares the two USD price series against CoinGecko's own token-priced series, and leaves out pools that disagree by 5% or more (and pools with an impossible size).

"Data by CoinGecko API" appears on every page.

## How Solana is used

Every pool is a real Solana liquidity pool (for example on Raydium, Orca and Meteora), linked to Solscan and GeckoTerminal.

**Fees are read from the chain.** CoinGecko publishes a trading fee for very few Solana pools, so `chain_fees.py` reads the fee straight from each pool's account on Solana with `getMultipleAccounts`. The owner program decides how the account is read, and the layout comes from each exchange's own source code:

| Program | Where the fee is |
|---|---|
| Orca Whirlpool | `fee_rate` (u16) at byte 45, in hundredths of a basis point |
| Raydium CLMM | the pool points to an `AmmConfig` account (bytes 9..41); `trade_fee_rate` (u32) at byte 47 there |
| Meteora DLMM | `base_factor` x `bin_step` x 10 x 10^`base_fee_power_factor` / 1e9 (the base fee; the pool can charge more when prices move fast) |

Before a number is trusted the script checks the owner program, the account size and the 8-byte account type tag. If any check fails the fee stays unknown instead of being guessed. `tests/chain_fees_test.py` checks the reader against account bytes laid out the way the exchanges lay them out.

Poolwise does not connect a wallet or send transactions. It is a backtester: it replays real market data to show how a position would have performed, so you can test a pool before putting money in.

## How the maths works

For a 50/50 constant-product pool, replaying each day:

- **Position value** on day t is `2 * sqrt(k * p_t) * Pquote_t`, with `k = nBase * nQuote` set on the first day and `p_t = Pbase_t / Pquote_t`.
- **Holding value** is `nBase * Pbase_t + nQuote * Pquote_t`.
- **Effect of price moves** is position minus holding. At the end this equals `2*sqrt(r)/(1+r) - 1` (the usual impermanent loss formula) times holding value.
- **Fees** each day are `fee * volume_t * deposit / (pool size today + deposit)`.
- **Fee needed** is the fee at which fees exactly cancel the price-move cost: `cost / sum(volume_t * deposit / (pool size today + deposit))`.
- **Net versus holding** is fees plus the effect of price moves.

The tests in `tests/lpmath.test.js` check these against known values (for example a 4x price move costs exactly 20%).

## Limits, stated plainly

- It is an **estimate from daily data**, not a record of every trade.
- Fees assume the pool held **about today's size** throughout. A pool that was smaller or larger earlier would have paid more or less.
- Most of the busiest Solana pools let people choose a price range (concentrated liquidity: Orca Whirlpools, Raydium CLMM, Meteora). Their fees are shared among money placed near the current price, so a position spread across all prices usually earns **less** than this model shows: read the fee numbers there as a best case. Poolwise warns on every pool except plain ones (Raydium standard, PumpSwap).
- CoinGecko does not publish a fee for most Solana pools. Poolwise reads it from the pool's Solana account where it can (Orca Whirlpool, Raydium CLMM, Meteora DLMM). For the rest, it shows the **fee needed to match holding** (worked out from the data, no assumptions) and lets you type the real fee in. The ranking uses fee needed, so it covers every pool.
- Network fees and the cost of getting in and out are not included.
- Past results do not predict future results. This is not financial advice.

## Run it yourself

You need Python 3 and a CoinGecko API key (a Pro/Analyst key; the onchain endpoints are used).

```bash
git clone https://github.com/amaylvia-gitseries/poolwise
cd poolwise
pip install -r requirements.txt

cp .env.example .env          # then put your key in .env
python build_pools.py         # builds docs/data/pools.json (about 120 pools, a few minutes)
python chain_fees.py          # (optional) re-read fees from Solana into the existing pools.json
python tools/build.py         # writes the HTML pages (already included in the repo)

cd docs && python -m http.server 8000
# open http://localhost:8000
```

Useful options: `python build_pools.py --pools 12` for a quick test run.

Run the tests: `node tests/lpmath.test.js`, `node tests/api.test.js` (Node 20 or newer; the live API against fake CoinGecko and Solana answers) and `python tests/chain_fees_test.py`

**Run the live version.** Deploy to [Vercel](https://vercel.com) (free): import the repo, set Framework Preset to *Other*, leave the build command empty, and add the environment variable `COINGECKO_API_KEY` (optional: `SOLANA_RPC_URL`). `vercel.json` already points the output at `docs/`, and everything in `api/` becomes a function. Locally: `npm i -g vercel`, then `vercel dev`. Without the `api/` folder (for example on GitHub Pages) the site still works from the saved snapshot.

Optional: set `SOLANA_RPC_URL` in `.env` to a private RPC address if the public one is rate limited.

**Keys.** `.env` is in `.gitignore` and the key is never written to any file the site serves. The optional daily refresh (`.github/workflows/refresh.yml`) reads the key from a repository secret named `COINGECKO_API_KEY`.

## Beyond the hackathon

Poolwise is built to keep running, not just to demo:

- **Cheap to run.** Three small serverless functions and a static front end, which fit on a free Vercel plan, plus one script that refreshes the saved snapshot daily (a ready-made GitHub Actions job is included). Live answers are cached, so quota use stays low.
- **Next steps.** A price-range mode for concentrated pools, which is where most Solana volume is; pool size history instead of today's size; pasting a wallet address to see how your own positions did; more pools and exchanges.
- **Why the fee reading matters.** Reading fees from the chain means the data is not limited to what any one provider publishes.

## Project layout

```
build_pools.py            fetches pools, fees and daily history from CoinGecko -> docs/data/pools.json
cg.py                     small CoinGecko client (retries, key from .env)
chain_fees.py             reads pool fees from Solana accounts (Orca, Raydium CLMM, Meteora DLMM)
tools/build.py            writes docs/index.html and docs/how.html
api/                      live serverless functions (Vercel): pool, search, health
  _lib/                   CoinGecko client, Solana fee reader, pool builder
vercel.json, package.json deploy settings
docs/                     the website (served by Vercel; also works alone from the snapshot on GitHub Pages)
  assets/lpmath.js        the maths (also used by the tests)
  assets/planner.js       the page logic
  assets/linechart.js     the chart (hover, touch, keyboard)
tests/lpmath.test.js      maths tests
tests/api.test.js         live API tests (fake CoinGecko and Solana)
.github/workflows/        optional daily data refresh
```

Data by CoinGecko API.

## Built during the hackathon

Poolwise was built in December 2026 for the CoinGecko API x Superteam Long Tail hackathon, as a new project.
