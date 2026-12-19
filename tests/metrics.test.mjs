import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as m from "../docs/metrics.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const data = read("../docs/data.json");
const expected = read("./expected.json");
const rows = m.decode(data);
const months = data.dimensions.month;
const close = (a, b, tolerance) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

const filters = {
  everything: {},
  tulsa: { plant: "Tulsa" },
  resins_in_the_west: { product_line: "Resins", region: "West" },
  last_three_months: { months: m.periods(months, 3).current },
};

for (const [name, filter] of Object.entries(filters)) {
  test(`dashboard totals match the raw orders: ${name}`, () => {
    const selected = m.select(rows, filter);
    const got = m.summarise(selected);
    const want = expected[name];
    assert.equal(got.orders, want.orders);
    close(got.otif, want.otif, 1e-9);
    // Each cube row is rounded to whole dollars, so allow half a dollar for each amount.
    close(got.revenue, want.revenue, selected.length * 0.5);
    close(got.profit, want.profit, selected.length * 2);
    close(got.freight_per_unit, want.freight_per_unit, 0.001);
  });
}

test("every missed order has exactly one reason", () => {
  const t = m.summarise(rows);
  const reasons = Object.keys(m.REASONS).reduce((sum, key) => sum + t[key], 0);
  assert.equal(reasons, t.orders - t.otif_orders);
});

test("comparison period is the same months one year earlier", () => {
  for (const length of [3, 6, 12]) {
    const { current, previous } = m.periods(months, length);
    assert.equal(current.length, length);
    assert.deepEqual(previous, current.map((x) => `${Number(x.slice(0, 4)) - 1}${x.slice(4)}`));
  }
});

test("profit drivers add up to the total change for every plant and line", () => {
  const { current, previous } = m.periods(months, 12);
  for (const plant of [null, ...data.dimensions.plant]) {
    for (const product_line of [null, ...data.dimensions.product_line]) {
      const now = m.select(rows, { plant, product_line, months: current });
      const then = m.select(rows, { plant, product_line, months: previous });
      const parts = Object.values(m.profitDrivers(now, then)).reduce((a, b) => a + b, 0);
      close(parts, m.summarise(now).profit - m.summarise(then).profit, 0.01);
    }
  }
});

test("profit drivers on a hand-worked example", () => {
  const row = (units, revenue, material) => ({
    plant: "A", product_line: "B", orders: 1, otif_orders: 1, units, revenue, material,
    conversion: 0, freight: 0, carrier_delay: 0, production_delay: 0, stock_shortage: 0, order_error: 0,
  });
  // 100 units at $10 costing $6, then 120 units at $11 costing $8.
  const drivers = m.profitDrivers([row(120, 1320, 960)], [row(100, 1000, 600)]);
  close(drivers.volume, 80, 1e-9);
  close(drivers.price, 120, 1e-9);
  close(drivers.material, -240, 1e-9);
});

test("the planted problems are the ones surfaced", () => {
  const { current, previous } = m.periods(months, 12);
  const now = m.select(rows, { months: current });
  const then = m.select(rows, { months: previous });
  assert.equal(m.worstDecline(now, then, "plant", "otif").name, "Tulsa");
  assert.equal(m.worstDecline(now, then, "product_line", "profit").name, "Resins");
});

test("empty selections do not produce NaN", () => {
  const empty = m.summarise([]);
  assert.equal(empty.margin, null);
  assert.equal(empty.otif, null);
  assert.equal(m.headline(empty, empty), "No orders match these filters");
});

test("headline wording follows the direction of both figures", () => {
  const h = (a, b) => m.headline({ revenue: a, profit: b }, { revenue: 100, profit: 100 });
  assert.equal(h(110, 95), "Revenue rose 10.0%, but profit fell 5.0%");
  assert.equal(h(90, 80), "Revenue fell 10.0%, and profit fell 20.0%");
});

test("CSV values with commas and quotes are escaped", () => {
  assert.equal(m.toCsv([{ a: 'x, "y"', b: 1 }]), 'a,b\n"x, ""y""",1\n');
});
