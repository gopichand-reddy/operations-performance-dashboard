"""Simulate 24 months of orders for a fictional four-plant manufacturer.

All data is synthetic. Three events are planted for the dashboard to surface: carrier
problems at one plant, a rise in raw material cost for one product line, and a price
increase across the company.
"""
import numpy as np
import pandas as pd

MONTHS = pd.date_range("2024-12-01", periods=24, freq="MS")
PLANTS = {"Macon": 0.31, "Reno": 0.19, "Toledo": 0.27, "Tulsa": 0.23}
REGIONS = {"Midwest": 0.28, "Northeast": 0.22, "South": 0.31, "West": 0.19}
# line: share of orders, price, material, conversion (all per unit), typical units per order
LINES = {
    "Adhesives": (0.17, 41.0, 19.5, 8.2, 130),
    "Fibers": (0.20, 27.0, 13.0, 6.1, 210),
    "Insulation": (0.22, 33.0, 14.2, 8.6, 180),
    "Packaging": (0.26, 18.0, 8.4, 4.0, 320),
    "Resins": (0.15, 52.0, 27.0, 9.5, 110),
}
REASONS = ["Carrier delay", "Production delay", "Stock shortage", "Order error"]


def generate_orders(n=60_000, seed=42):
    rng = np.random.default_rng(seed)
    t = np.arange(len(MONTHS))
    weight = (1 + 0.004 * t) * (1 + 0.07 * np.sin(2 * np.pi * (t - 2) / 12))
    month = rng.choice(len(MONTHS), n, p=weight / weight.sum())
    plant = rng.choice(list(PLANTS), n, p=list(PLANTS.values()))
    region = rng.choice(list(REGIONS), n, p=list(REGIONS.values()))
    line = rng.choice(list(LINES), n, p=[v[0] for v in LINES.values()])
    _, price, material, conversion, size = (
        np.array([LINES[name][i] for name in line]) for i in range(5))

    days = MONTHS.days_in_month.to_numpy()[month]
    order_date = MONTHS[month] + pd.to_timedelta((rng.random(n) * days).astype(int), unit="D")
    units = np.maximum(1, rng.lognormal(np.log(size), 0.45)).astype(int)

    price = price * np.where(month >= 13, 1.03, 1.0) * rng.normal(1, 0.02, n)
    resin_inflation = np.where((line == "Resins") & (month >= 12), 1 + 0.018 * (month - 11), 1.0)
    material = material * resin_inflation * (1 + 0.001 * month) * rng.normal(1, 0.015, n)
    conversion = conversion * (1 + 0.0015 * month) * rng.normal(1, 0.02, n)
    tulsa_trouble = (plant == "Tulsa") & (month >= 17)
    freight = units * np.where(region == "West", 2.3, 1.7) * np.where(tulsa_trouble, 1.22, 1.0)

    # At most one reason per missed order. Carrier misses rise sharply during the planted event.
    carrier = np.where(tulsa_trouble, 0.155, 0.026)
    chance = np.column_stack([carrier, np.full(n, 0.019), np.full(n, 0.014), np.full(n, 0.005)])
    draw = rng.random(n)[:, None]
    reason_index = (draw > chance.cumsum(axis=1)).sum(axis=1)
    reason = np.array([*REASONS, ""])[reason_index]

    promised = order_date + pd.to_timedelta(rng.integers(5, 15, n), unit="D")
    late = np.isin(reason, ["Carrier delay", "Production delay"])
    slip = np.where(late, rng.integers(1, 12, n), -rng.integers(0, 3, n))
    short = np.isin(reason, ["Stock shortage", "Order error"])
    delivered = np.where(short, np.floor(units * rng.uniform(0.4, 0.95, n)), units).astype(int)
    delivered = np.where(short, np.minimum(delivered, units - 1).clip(min=0), delivered)

    return pd.DataFrame({
        "order_id": np.arange(1, n + 1), "order_date": order_date, "plant": plant,
        "product_line": line, "region": region, "units_ordered": units,
        "units_delivered": delivered, "promised_date": promised,
        "delivered_date": promised + pd.to_timedelta(slip, unit="D"), "miss_reason": reason,
        "revenue": (units * price).round(2), "material_cost": (units * material).round(2),
        "conversion_cost": (units * conversion).round(2), "freight_cost": freight.round(2),
    })
