# Poolwise

**Would providing liquidity have paid?** Pick a Solana pool and an amount. Poolwise replays the pool's real daily prices and trading volume and shows what you would have earned in fees, what price moves would have cost you, and how that compares with simply holding the two tokens.

Built for the CoinGecko API x Superteam "Long Tail" hackathon, **Trading & Financial Markets** track.

- Live app: _add your GitHub Pages link here_
- Demo video: _add your video link here_

## The problem and who it is for

Anyone thinking about putting money into a Solana liquidity pool is told about the fees they will earn. Few are shown what happens to their tokens when prices move. Pools rebalance your holdings as prices change, and that can leave you with less than if you had just kept the tokens. Whether the fees make up for it depends on the pool.

Poolwise answers one question, in plain language, before you deposit: **for this pool and this amount, would it have been better than holding?**

It also shows every pool side by side (the busiest Solana pools), so you can see how common it is for fees to beat the cost of price moves.

## What you see

- A big number: how much ahead of, or behind, holding your money would have ended. (If a pool's fee is not published, it shows what price moves cost you and the fee needed to break even instead, and lets you type the fee in.)
- Four figures: fees earned, effect of price moves, what the position would be worth, what holding would be worth.
- A chart of both over time (hover, touch, or use the arrow keys to read each day).
- Plain warnings when the estimate is weaker: unknown fee, short history, or pools where people choose a price range.
- A ranking of every pool by the fee it would have needed to match holding, for the same amount and period. Click a pool to try it.

<!-- Add 2-4 screenshots of the live site here once pools.json is built, for example:
![Planner](screenshots/planner.png)
-->

## How CoinGecko API is used

All numbers come from the CoinGecko API (onchain endpoints, `solana` network). The script `build_pools.py` calls:

| Endpoint | Used for |
|---|---|
| `/onchain/pools/megafilter` | Find the busiest Solana pools by 24-hour volume, above a minimum size |
| `/onchain/networks/solana/pools/{address}` | Pool fee, liquidity (size) and trading venue |
| `/onchain/networks/solana/pools/{address}/ohlcv/day` | About 100 days of daily prices for both tokens in USD, plus daily volume |

It writes one file, `docs/data/pools.json`. The website reads that file and does all the maths in the browser (`docs/assets/lpmath.js`). There is no server and no API key on the website.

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

Poolwise does not connect a wallet or send transactions. It is a planning tool you use before you deposit.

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

Run the tests: `node tests/lpmath.test.js` (Node 16 or newer) and `python tests/chain_fees_test.py`

Optional: set `SOLANA_RPC_URL` in `.env` to a private RPC address if the public one is rate limited.

**Keys.** `.env` is in `.gitignore` and the key is never written to any file the site serves. The optional daily refresh (`.github/workflows/refresh.yml`) reads the key from a repository secret named `COINGECKO_API_KEY`.

## Project layout

```
build_pools.py            fetches pools, fees and daily history from CoinGecko -> docs/data/pools.json
cg.py                     small CoinGecko client (retries, key from .env)
chain_fees.py             reads pool fees from Solana accounts (Orca, Raydium CLMM, Meteora DLMM)
tools/build.py            writes docs/index.html and docs/how.html
docs/                     the static website (served by GitHub Pages)
  assets/lpmath.js        the maths (also used by the tests)
  assets/planner.js       the page logic
  assets/linechart.js     the chart (hover, touch, keyboard)
tests/lpmath.test.js      maths tests
.github/workflows/        optional daily data refresh
```

Data by CoinGecko API.
