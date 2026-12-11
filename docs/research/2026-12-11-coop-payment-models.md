# Research: how real co-ops pay farmers

Collected 2026-12-11 while designing Farmgate Escrow. These are for the
pitch, the roadmap (Option B) and future design work. The sources are mostly
summaries and abstracts, and some are dated. Re-check a figure against its
source before quoting it publicly.

## 1. The dominant model: an advance on delivery, a final payment after sale ("pooling")

- Farmers get an **advance payment** when they deliver to the pool, then
  **progress payments** as the produce is marketed, then a final
  **"equalization payment"** once the pool is sold and costs are settled.
  Farmers receive an average price, adjusted for quality.
  [USDA RR168](https://rd.usda.gov/sites/default/files/rr168.pdf)
- Canada's Price Pooling Program has the government guarantee prices so that
  marketing agencies can make an **initial payment** to producers.
  [AAFC](https://agriculture.canada.ca/en/node/10)
- **Dairy** follows the same pattern:
  - US federal milk orders require a mid-month partial payment and a final
    payment. Florida adds a second partial payment, which is argued to reduce
    the risk of non-payment if a processor fails.
    [Farm Bureau](https://www.fb.org/files/Background_on_FMMO_Payment_Frequency.pdf)
  - Open Country Dairy (New Zealand) pays monthly advances and settles in full
    quarterly.
    [Rural News](https://ruralnewsgroup.co.nz/dairy-news/dairy-general-news/ocd-eyes-full-monthly-milk-payments)
  - Glanbia (Ireland) piloted twice-monthly payments because farmers
    complained of waiting up to six weeks to be paid.
    [Tirlán](https://www.tirlanfarmlife.com/news/prepare-now-for-twice-monthly-milk-payments)

**Takeaway:** "Advance on delivery, final payment after sale" is the
real-world norm. Farmgate Escrow's `advance_pct` setting models this directly.

## 2. Pay-only-after-sale exists, but it drives farmers away

- **Nicaragua:** fair trade coffee co-ops paid growers in full after about
  **41 days**; local middlemen paid within about **9 days**.
  [UMass PERI WP357](https://peri.umass.edu/images/publication/WP357.pdf)
- **Ethiopia:** larger co-ops and **late payment favoured more side-selling**.
  Trust in co-op leadership reduced side-selling.
  [Springer 2023](https://link.springer.com/doi/10.1186/s40100-023-00256-9)
- **Rwanda/Burundi:** without pre-financing, farmers sell to middlemen who pay
  up front; "the lack of pre-financing and thus the lack of upfront payments
  reduces the benefits of cooperative membership."
  [MSU backgrounder](https://www.canr.msu.edu/fsp/countries/aglc-rwanda-and-burundi/Backgrounder_5.pdf)
- **Kenya (Meru co-op):** **35%** of farmers borrowed money while waiting for
  payment. [60 Decibels](https://60decibels.com/?p=5381)
- **A counterpoint:** one study of Fairtrade coffee co-ops found that co-op
  membership had no impact on farmers being short of cash. The link between
  slow payment and side-selling is common but not universal.
  [Springer 2023](https://link.springer.com/doi/10.1186/s40100-023-00256-9)
- **Peru:** side-selling persists even in specialty co-ops that pay premiums.
  [WUR](https://wur.nl/en/show/liquidity-scale-economies-and-shocks-theoretical-and-empirical-determinants-of-side-selling-in-peruvian-specialty-coffee-cooperatives.htm)

**Takeaway:** speed of payment and trust in co-op leadership both matter.
Farmgate Escrow targets both: advances from escrow, and transparent books
with no skimming.

## 3. Pre-finance: who funds the advance today

- **Fair trade buyers** are required to pre-pay **at least 50%** of the order
  value if the producer group asks (as summarised by Shared Interest).
- **Shared Interest** (a fair trade lender) pre-finances up to **80%** of a
  confirmed order, usually **60%** for commodity orders.
  [Shared Interest products](https://www.shared-interest.com/media/uploaded-files/Appendix%205%20Description%20of%20our%20lending%20products.pdf)
  · [Types of finance](https://shared-interest.com/borrow/types-finance)
- **Default risk:** if a co-op fixes prices before harvest and market prices
  rise, it may default to buyers and lenders and lose its market and its
  finance. [Fairtrade PRM guidance](https://fairtrade.net/content/dam/fairtrade/fairtrade-international/Guidance-document_PRM-Strategy_EN.pdf)
- Fairtrade standards **encourage** traders to offer pre-finance.
  [Fairtrade Trader Standard](https://fairtrade.net/content/dam/fairtrade/fairtrade-international/standards/trader-standards/TS-INT_EN.pdf)
- **Correction to an earlier claim:** we had said Fairtrade lets groups ask for
  "up to 60%". The 60% figure is lender practice (Shared Interest). The buyer
  rule is a 50% *minimum* on request. We have not checked this against the
  Fairtrade standard text itself.

**Takeaway for Option B:** lending against confirmed orders is an existing,
working business (Shared Interest). An on-chain version, with escrowed orders
as the collateral signal and a co-op repayment history, is a credible
later-stage product.

## 4. Open threads to research later

- Shortfall handling: how real pre-finance contracts treat quality rejections
  and partial delivery (co-op debt? deduction from the next contract?).
- Default and repayment rates on order-backed pre-finance (Shared Interest,
  Root Capital, Rabobank Foundation reports).
- Which commodities and regions have the worst payment delays (target market
  for launch).
- How co-ops register members and verify identity today (ghost farmers).
