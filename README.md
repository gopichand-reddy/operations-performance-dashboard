# Operations performance dashboard

**[Open the live dashboard](https://gopichand-reddy.github.io/operations-performance-dashboard/)**

Interactive dashboard that shows how a manufacturer's revenue, profit and delivery performance changed, and why. SQL and Python prepare the data; plain JavaScript draws the charts in the browser.

> All data is synthetic and describes a fictional company with 60,000 orders over 24 months.

![Dashboard](images/dashboard.jpg)

## Questions it answers

| Question | Where to look |
|---|---|
| Are we growing, and is the growth profitable? | Headline and key figures |
| What should I look at first? | Needs attention |
| Did profit move because of price, volume or cost? | What changed profit |
| Which plant is missing its delivery target, and since when? | Orders delivered on time and in full |
| Which plant and product line should we fix? | Detail table, sortable and downloadable as CSV |

Filters for period, plant, product line and region update every figure. The current view is stored in the address, so it can be shared, for example [Tulsa over the last 12 months](https://gopichand-reddy.github.io/operations-performance-dashboard/#plant=Tulsa&months=12).

## What it finds

Figures compare June to November 2026 with the same months a year earlier.

- **Profit grew more slowly than revenue** (7.4% against 9.2%). Price increases added $2.9M, but higher material costs took back $1.9M.
- **Tulsa's on-time delivery fell from 93.4% to 80.9%.** Carrier delays cause most of its missed orders.
- **Resins profit fell by $730K**, mainly because of material cost.

The simulation includes the Tulsa and Resins problems on purpose, and a test checks that the dashboard surfaces both.

## How it works

```mermaid
flowchart LR
    A[60,000 simulated orders] --> B[SQL monthly summary]
    B --> C[data.json, 103 KB]
    C --> D[metrics.js calculations]
    D --> E[app.js charts and filters]
```

| Path | Purpose |
|---|---|
| `pipeline/monthly_cube.sql` | Summarises orders by month, plant, product line and region |
| `pipeline/build.py` | Writes the dashboard data and the expected test results |
| `docs/metrics.js` | Business calculations, separate from the page so they can be tested |
| `docs/app.js` | Charts, filters, table and CSV download |

## Design choices

- **Ratios are calculated after filtering.** The data file stores only totals, because averaging percentages across plants of different sizes gives wrong answers.
- **The profit breakdown always adds up.** It is calculated for each plant and product line, then summed.
- **JavaScript totals are tested against SQL** run on the raw orders.
- **No libraries or tracking.** The page works on phones, in dark mode and with a keyboard.

## Run it

```bash
python -m http.server --directory docs   # then open http://localhost:8000
npm test                                 # dashboard calculations
pip install -r requirements.txt
python -m pipeline.build                 # rebuild the data
python -m pytest                         # pipeline tests
```
