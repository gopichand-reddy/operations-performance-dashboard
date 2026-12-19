// Business logic for the dashboard. No DOM access, so it can be tested in Node.

export const REASONS = {
  carrier_delay: "Carrier delay",
  production_delay: "Production delay",
  stock_shortage: "Stock shortage",
  order_error: "Order error",
};
const COSTS = ["material", "conversion", "freight"];

/** Turn the coded rows in data.json into objects. */
export function decode({ dimensions, measures, rows }) {
  const names = Object.keys(dimensions);
  return rows.map((row) => {
    const out = {};
    names.forEach((name, i) => { out[name] = dimensions[name][row[i]]; });
    measures.forEach((name, i) => { out[name] = row[names.length + i]; });
    return out;
  });
}

/** The latest `length` months, and the same months one year earlier. */
export function periods(months, length) {
  const end = months.length;
  return {
    current: months.slice(end - length),
    previous: months.slice(end - 12 - length, end - 12),
  };
}

export function select(rows, { plant, product_line, region, months } = {}) {
  const wanted = months && new Set(months);
  return rows.filter((r) =>
    (!plant || r.plant === plant) &&
    (!product_line || r.product_line === product_line) &&
    (!region || r.region === region) &&
    (!wanted || wanted.has(r.month)));
}

/** Sum the additive measures first, then calculate ratios from the sums. */
export function summarise(rows) {
  const t = { orders: 0, otif_orders: 0, units: 0, revenue: 0, material: 0, conversion: 0, freight: 0 };
  for (const key of Object.keys(REASONS)) t[key] = 0;
  for (const row of rows) for (const key in t) t[key] += row[key];
  t.profit = t.revenue - t.material - t.conversion - t.freight;
  t.margin = t.revenue ? t.profit / t.revenue : null;
  t.otif = t.orders ? t.otif_orders / t.orders : null;
  t.freight_per_unit = t.units ? t.freight / t.units : null;
  return t;
}

export function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const name = typeof key === "function" ? key(row) : row[key];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  }
  return groups;
}

export function change(now, before) {
  return before ? now / before - 1 : null;
}

/**
 * Split the change in profit into volume and mix, price, and each cost.
 * Calculated for each plant and product line, so the parts always add up to the total.
 */
export function profitDrivers(current, previous) {
  const key = (r) => `${r.plant}|${r.product_line}`;
  const now = groupBy(current, key);
  const then = groupBy(previous, key);
  const out = { volume: 0, price: 0, material: 0, conversion: 0, freight: 0 };
  for (const name of new Set([...now.keys(), ...then.keys()])) {
    const a = summarise(then.get(name) ?? []);
    const b = summarise(now.get(name) ?? []);
    if (!a.units || !b.units) {
      out.volume += b.profit - a.profit; // started or stopped: all of it is volume
      continue;
    }
    out.volume += (b.units - a.units) * (a.profit / a.units);
    out.price += (b.revenue / b.units - a.revenue / a.units) * b.units;
    for (const cost of COSTS) out[cost] -= (b[cost] / b.units - a[cost] / a.units) * b.units;
  }
  return out;
}

/** The member of a dimension with the largest fall in a metric, or null if none fell. */
export function worstDecline(current, previous, dimension, metric) {
  const before = groupBy(previous, dimension);
  let worst = null;
  for (const [name, rows] of groupBy(current, dimension)) {
    if (!before.has(name)) continue;
    const now = summarise(rows)[metric];
    const then = summarise(before.get(name))[metric];
    if (now < then && (!worst || now - then < worst.delta)) {
      worst = { name, now, then, delta: now - then };
    }
  }
  return worst;
}

/** One sentence that states how revenue and profit moved. */
export function headline(current, previous) {
  const revenue = change(current.revenue, previous.revenue);
  const profit = change(current.profit, previous.profit);
  if (revenue === null || profit === null) return "No orders match these filters";
  const pct = (v) => `${Math.abs(v * 100).toFixed(1)}%`;
  const verb = (v) => (Math.abs(v) < 0.0005 ? "held steady" : `${v > 0 ? "rose" : "fell"} ${pct(v)}`);
  const joiner = Math.sign(revenue) === Math.sign(profit) ? "and" : "but";
  return `Revenue ${verb(revenue)}, ${joiner} profit ${verb(profit)}`;
}

/** Build CSV text, quoting any value that needs it. */
export function toCsv(records) {
  if (!records.length) return "";
  const quote = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const columns = Object.keys(records[0]);
  return [columns, ...records.map((r) => columns.map((c) => r[c]))]
    .map((line) => line.map(quote).join(",")).join("\n") + "\n";
}
