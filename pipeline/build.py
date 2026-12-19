"""Build docs/data.json for the dashboard and tests/expected.json for its tests."""
import json
from pathlib import Path

import duckdb

from pipeline.generate_orders import generate_orders

ROOT = Path(__file__).resolve().parents[1]
DIMENSIONS = ["month", "plant", "product_line", "region"]
CHECKS = {
    "everything": "TRUE",
    "tulsa": "plant = 'Tulsa'",
    "resins_in_the_west": "product_line = 'Resins' AND region = 'West'",
    "last_three_months": "order_date >= DATE '2026-09-01'",
}


def build_cube(orders):
    con = duckdb.connect()
    con.register("orders", orders)
    cube = con.execute((Path(__file__).parent / "monthly_cube.sql").read_text()).df()
    return con, cube


def to_payload(cube):
    """Encode dimensions as list positions so the file stays small."""
    cube = cube.assign(month=cube["month"].dt.strftime("%Y-%m"))
    members = {d: sorted(cube[d].unique().tolist()) for d in DIMENSIONS}
    measures = [c for c in cube.columns if c not in DIMENSIONS]
    coded = cube.copy()
    for d in DIMENSIONS:
        coded[d] = cube[d].map({name: i for i, name in enumerate(members[d])})
    return {"dimensions": members, "measures": measures,
            "rows": coded[DIMENSIONS + measures].astype(int).to_numpy().tolist()}


def expected_totals(con):
    """Totals straight from the raw orders, for checking the JavaScript against."""
    out = {}
    for name, condition in CHECKS.items():
        row = con.execute(f"""
            SELECT COUNT(*), SUM(revenue),
                   SUM(revenue - material_cost - conversion_cost - freight_cost),
                   AVG((delivered_date <= promised_date
                        AND units_delivered >= units_ordered)::INT),
                   SUM(freight_cost) / SUM(units_ordered)
            FROM orders WHERE {condition}""").fetchone()
        out[name] = dict(zip(["orders", "revenue", "profit", "otif", "freight_per_unit"],
                             [float(v) for v in row]))
    return out


def main():
    con, cube = build_cube(generate_orders())
    data = ROOT / "docs" / "data.json"
    data.write_text(json.dumps(to_payload(cube), separators=(",", ":")) + "\n")
    (ROOT / "tests" / "expected.json").write_text(json.dumps(expected_totals(con), indent=2) + "\n")
    print(f"{len(cube):,} rows, {data.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
