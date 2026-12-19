import {
  REASONS, change, decode, groupBy, headline, periods, profitDrivers, select, summarise, toCsv,
  worstDecline,
} from "./metrics.js";

const $ = (id) => document.getElementById(id);
const DIMENSIONS = ["plant", "product_line", "region"];
const TARGET = 0.95;
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

const money = (v) => {
  const size = Math.abs(v);
  const text = size >= 1e6 ? `${(size / 1e6).toFixed(1)}M` : size >= 1e3 ? `${Math.round(size / 1e3)}K` : size.toFixed(0);
  return `${v < 0 ? "-" : ""}$${text}`;
};
const signed = (v) => (v > 0 ? "+" : "") + money(v);
const percent = (v, digits = 1) => (v === null ? "n/a" : `${(v * 100).toFixed(digits)}%`);
const points = (v) => `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)} pts`;
const monthName = (m) => MONTH.format(new Date(`${m}-01T00:00:00Z`));

/** Create an element. Text is always set as text, never as markup. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}
function table(columns, rows) {
  return el("table", {},
    el("thead", {}, el("tr", {}, ...columns.map((c, i) =>
      el("th", { scope: "col", className: i ? "" : "text", textContent: c })))),
    el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map((v, i) =>
      el("td", { className: i ? "" : "text", textContent: v })))))
  );
}

/* Tooltip ------------------------------------------------------------------ */
const tip = $("tip");
function showTip(x, y, title, lines) {
  tip.replaceChildren(el("p", { textContent: title }), ...lines.map(([label, value, color]) => {
    const row = el("div", {});
    if (color) {
      const key = el("span", { className: "key" });
      key.style.borderColor = color;
      row.append(key);
    }
    row.append(el("strong", { textContent: value }), label);
    return row;
  }));
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - box.width - 8))}px`;
  tip.style.top = `${y - box.height - 14 > 0 ? y - box.height - 14 : y + 18}px`;
}
const hideTip = () => { tip.hidden = true; };
addEventListener("scroll", hideTip, { passive: true });

/* Line chart --------------------------------------------------------------- */
function niceTicks(low, high, count) {
  const raw = (high - low) / count;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * base).find((s) => s >= raw);
  const ticks = [];
  for (let v = Math.ceil(low / step - 1e-9) * step; v <= high + step * 1e-6; v += step) ticks.push(v);
  return ticks;
}

const drawn = new Map();
const resizer = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const chart = drawn.get(target);
    if (chart && chart.width !== target.clientWidth) lineChart(target, chart.options);
  }
});

/** Draw lines with a crosshair that also works with the arrow keys. Redraws when resized. */
function lineChart(box, options) {
  const { labels, series, format, low = 0, high, target, name } = options;
  const width = box.clientWidth;
  drawn.set(box, { options, width });
  resizer.observe(box);
  const height = box.clientHeight;
  const pad = { left: 46, right: 8, top: 8, bottom: 26 };
  const top = high ?? Math.max(...series.flatMap((s) => s.values)) * 1.05;
  const x = (i) => pad.left + (labels.length > 1 ? i / (labels.length - 1) : 0.5) * (width - pad.left - pad.right);
  const y = (v) => pad.top + (1 - (v - low) / (top - low)) * (height - pad.top - pad.bottom);
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, height, tabindex: 0, role: "img", "aria-label": name });

  for (const v of niceTicks(low, top, 4)) {
    root.append(svg("line", { class: "grid", x1: pad.left, x2: width - pad.right, y1: y(v), y2: y(v) }));
    const label = svg("text", { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end" });
    label.textContent = format(v, true);
    root.append(label);
  }
  // Keep only as many month labels as fit, always including the first and last.
  const shown = Math.max(2, Math.min(labels.length, Math.floor((width - pad.left) / 90)));
  const picks = new Set(Array.from({ length: shown }, (_, k) => Math.round(k * (labels.length - 1) / (shown - 1))));
  for (const i of picks) {
    const anchor = i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle";
    const label = svg("text", { x: x(i), y: height - 6, "text-anchor": anchor });
    label.textContent = labels[i];
    root.append(label);
  }
  if (target) root.append(svg("line", { class: "target", x1: pad.left, x2: width - pad.right, y1: y(target), y2: y(target) }));
  for (const s of series) {
    root.append(svg("path", {
      class: "series", style: `stroke:${s.color}`,
      d: s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(""),
    }));
  }

  const cursor = svg("g", { visibility: "hidden" });
  const rule = svg("line", { class: "cursor", y1: pad.top, y2: height - pad.bottom });
  const dots = series.map((s) => svg("circle", { r: 4.5, style: `fill:${s.color};stroke:var(--page);stroke-width:2` }));
  cursor.append(rule, ...dots);
  root.append(cursor);
  let active = labels.length - 1;
  const point = (i) => {
    active = Math.max(0, Math.min(labels.length - 1, i));
    cursor.setAttribute("visibility", "visible");
    rule.setAttribute("x1", x(active));
    rule.setAttribute("x2", x(active));
    dots.forEach((dot, k) => {
      dot.setAttribute("cx", x(active));
      dot.setAttribute("cy", y(series[k].values[active]));
    });
    const area = root.getBoundingClientRect();
    const lines = series.map((s) => [s.label, format(s.values[active]), s.color]);
    if (target) lines.push(["target", format(target)]);
    showTip(area.left + x(active), area.top + y(Math.max(...series.map((s) => s.values[active]))), labels[active], lines);
  };
  const leave = () => { cursor.setAttribute("visibility", "hidden"); hideTip(); };
  root.addEventListener("pointermove", (e) => {
    const inside = e.clientX - root.getBoundingClientRect().left - pad.left;
    point(Math.round(inside / (width - pad.left - pad.right) * (labels.length - 1)));
  });
  root.addEventListener("pointerleave", leave);
  root.addEventListener("focus", () => { if (root.matches(":focus-visible")) point(active); });
  root.addEventListener("blur", leave);
  root.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); point(active + step); }
  });
  box.replaceChildren(root);
}

/* Sections ----------------------------------------------------------------- */
function drawKpis(now, then) {
  const ratio = (key) => now[key] === null || then[key] === null ? null : now[key] - then[key];
  const items = [
    ["Revenue", money(now.revenue), change(now.revenue, then.revenue), (v) => percent(Math.abs(v)), true],
    ["Profit margin", percent(now.margin), ratio("margin"), (v) => `${Math.abs(v * 100).toFixed(1)} pts`, true],
    ["On time and in full", percent(now.otif), ratio("otif"), (v) => `${Math.abs(v * 100).toFixed(1)} pts`, true],
    ["Freight per unit", now.freight_per_unit === null ? "n/a" : `$${now.freight_per_unit.toFixed(2)}`,
      change(now.freight_per_unit, then.freight_per_unit), (v) => percent(Math.abs(v)), false],
  ];
  $("kpis").replaceChildren(...items.map(([label, value, delta, format, upIsGood]) => {
    const dd = el("dd", {}, value);
    if (delta !== null) {
      const flat = Math.abs(delta) < 0.0005;
      const good = delta > 0 === upIsGood;
      dd.append(el("span", {
        className: `delta ${flat ? "" : good ? "good" : "bad"}`,
        textContent: flat ? "No change" : `${delta > 0 ? "▲ Up" : "▼ Down"} ${format(delta)}`,
      }));
    }
    return el("div", {}, el("dt", { textContent: label }), dd);
  }));
}

function drawAttention(current, previous, now) {
  const items = [];
  const plant = worstDecline(current, previous, "plant", "otif");
  if (plant) {
    items.push([`${plant.name}: on-time delivery down to ${percent(plant.now)}`,
      `It was ${percent(plant.then)} in the same months last year, against a ${percent(TARGET, 0)} target.`,
      "plant", plant.name]);
  }
  const line = worstDecline(current, previous, "product_line", "profit");
  if (line) {
    const only = (rows) => rows.filter((r) => r.product_line === line.name);
    const [cause, effect] = Object.entries(profitDrivers(only(current), only(previous))).sort((a, b) => a[1] - b[1])[0];
    items.push([`${line.name}: profit down ${money(-line.delta)}`,
      `The largest drag is ${DRIVER_NAMES[cause].toLowerCase()}, worth ${money(effect)}.`,
      "product_line", line.name]);
  }
  const missed = now.orders - now.otif_orders;
  if (missed) {
    const [key] = Object.keys(REASONS).map((k) => [k, now[k]]).sort((a, b) => b[1] - a[1])[0];
    const worst = [...groupBy(current, "plant")].map(([name, rows]) => [name, summarise(rows)[key]]).sort((a, b) => b[1] - a[1])[0];
    items.push([`${REASONS[key]} causes ${percent(now[key] / missed, 0)} of missed orders`,
      `${worst[0]} has the most, with ${worst[1].toLocaleString("en-US")} of ${now[key].toLocaleString("en-US")}.`,
      "plant", worst[0]]);
  }
  $("attention").replaceChildren(...items.map(([title, text, dimension, value]) => {
    const item = el("li", {}, el("strong", { textContent: title }), el("p", { textContent: text }));
    if ($(dimension).value !== value) {
      item.append(el("button", {
        type: "button", textContent: `Show ${value} only`,
        onclick: () => { $(dimension).value = value; update(); $("headline").scrollIntoView({ block: "center" }); },
      }));
    }
    return item;
  }));
  if (!items.length) $("attention").append(el("li", { textContent: "Nothing fell compared with last year." }));
}

const DRIVER_NAMES = { volume: "Volume and mix", price: "Price", material: "Material cost", conversion: "Conversion cost", freight: "Freight cost" };
function drawDrivers(current, previous) {
  const parts = Object.entries(profitDrivers(current, previous));
  const low = Math.min(0, ...parts.map(([, v]) => v));
  const span = Math.max(0, ...parts.map(([, v]) => v)) - low || 1;
  const zero = -low / span * 100;
  const rows = parts.map(([key, value]) => {
    const fill = el("i", { className: value < 0 ? "left" : "right" });
    const size = Math.abs(value) / span * 100;
    fill.style.left = `${value < 0 ? zero - size : zero}%`;
    fill.style.width = `${size}%`;
    const track = el("span", { className: "track" }, fill);
    track.style.setProperty("--zero", `${zero}%`);
    return el("div", { className: "bar" }, el("span", { textContent: DRIVER_NAMES[key] }), track, el("b", { textContent: signed(value) }));
  });
  const total = parts.reduce((sum, [, v]) => sum + v, 0);
  rows.push(el("div", { className: "bar total" }, el("strong", { textContent: "Total change" }),
    el("span", { className: "track" }), el("b", { textContent: signed(total) })));
  $("drivers").replaceChildren(...rows);
}

function drawReasons(now) {
  const missed = now.orders - now.otif_orders;
  $("reasons-note").textContent = `${missed.toLocaleString("en-US")} of ${now.orders.toLocaleString("en-US")} orders were late or short`;
  const counts = Object.entries(REASONS).map(([key, label]) => [label, now[key]]).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...counts.map(([, n]) => n));
  $("reasons").replaceChildren(...counts.map(([label, n]) => {
    const fill = el("i", { className: "right" });
    fill.style.width = `${n / top * 100}%`;
    const row = el("div", { className: "bar" }, el("span", { textContent: label }),
      el("span", { className: "track" }, fill), el("b", { textContent: n.toLocaleString("en-US") }));
    row.addEventListener("pointermove", (e) => showTip(e.clientX, e.clientY, label, [["of missed orders", percent(missed ? n / missed : 0)]]));
    row.addEventListener("pointerleave", hideTip);
    return row;
  }));
}

function drawRevenue(current, previous, range) {
  const monthly = (rows, months) => {
    const groups = groupBy(rows, "month");
    return months.map((m) => summarise(groups.get(m) ?? []).revenue);
  };
  const labels = range.current.map(monthName);
  const series = [
    { label: "last year", values: monthly(previous, range.previous), color: "var(--then)" },
    { label: "this period", values: monthly(current, range.current), color: "var(--now)" },
  ];
  lineChart($("revenue"), { labels, series, format: money, name: "Monthly revenue compared with last year. Use the arrow keys to read values." });
  $("revenue-table").replaceChildren(table(["Month", "Revenue", "Same month last year"],
    labels.map((m, i) => [m, money(series[1].values[i]), money(series[0].values[i])])));
}

function drawOtif(filter) {
  const labels = months.map(monthName);
  const plants = [...groupBy(select(rows, { ...filter, months: null }), "plant")];
  const values = plants.map(([, plantRows]) => {
    const groups = groupBy(plantRows, "month");
    return months.map((m) => summarise(groups.get(m) ?? []).otif ?? 0);
  });
  const low = Math.max(0, Math.floor(Math.min(...values.flat()) * 10 - 0.2) / 10);
  const boxes = plants.map(([name], i) => {
    const plot = el("div", { className: "plot" });
    return [plot, el("div", {}, el("h3", {}, name, el("span", { textContent: `${percent(values[i].at(-1), 0)} latest month` })), plot)];
  });
  for (const old of $("otif").querySelectorAll(".plot")) {
    resizer.unobserve(old);
    drawn.delete(old);
  }
  $("otif").replaceChildren(...boxes.map(([, panel]) => panel));
  boxes.forEach(([plot], i) => lineChart(plot, {
    labels, low, high: 1, target: TARGET, format: (v, axis) => percent(v, axis ? 0 : 1),
    series: [{ label: "on time and in full", values: values[i], color: "var(--now)" }],
    name: `${plants[i][0]} on time and in full by month. Use the arrow keys to read values.`,
  }));
  $("otif-table").replaceChildren(table(["Month", ...plants.map(([name]) => name)],
    labels.map((m, i) => [m, ...values.map((v) => percent(v[i]))])));
}

const COLUMNS = [
  ["plant", "Plant"], ["product_line", "Product line"], ["revenue", "Revenue", money],
  ["revenue_change", "Revenue vs last year", (v) => (v === null ? "n/a" : `${v > 0 ? "+" : ""}${percent(v)}`)],
  ["margin", "Margin", percent], ["profit_change", "Profit vs last year", signed],
  ["otif", "On time, in full", percent], ["otif_change", "Delivery vs last year", (v) => (v === null ? "n/a" : points(v))],
];
let sort = { key: "profit_change", down: false };
let detail = [];
function drawDetail() {
  const order = sort.down ? -1 : 1;
  detail.sort((a, b) => order * (typeof a[sort.key] === "string" ? a[sort.key].localeCompare(b[sort.key]) : a[sort.key] - b[sort.key]));
  const head = el("tr", {}, ...COLUMNS.map(([key, label], i) => {
    const active = sort.key === key;
    const th = el("th", { scope: "col", className: i < 2 ? "text" : "" }, el("button", {
      type: "button", textContent: label + (active ? (sort.down ? " ▼" : " ▲") : ""),
      onclick: () => {
        sort = { key, down: active ? !sort.down : i >= 2 };
        drawDetail();
        $("detail").querySelectorAll("th button")[i].focus();
      },
    }));
    if (active) th.setAttribute("aria-sort", sort.down ? "descending" : "ascending");
    return th;
  }));
  $("detail").replaceChildren(el("thead", {}, head), el("tbody", {}, ...detail.map((r) =>
    el("tr", {}, ...COLUMNS.map(([key, , format], i) =>
      el("td", { className: i < 2 ? "text" : "", textContent: format ? format(r[key]) : r[key] }))))));
}
function buildDetail(current, previous) {
  const key = (r) => `${r.plant}|${r.product_line}`;
  const before = groupBy(previous, key);
  detail = [...groupBy(current, key)].map(([name, group]) => {
    const [plant, product_line] = name.split("|");
    const now = summarise(group);
    const then = summarise(before.get(name) ?? []);
    return {
      plant, product_line, revenue: now.revenue, revenue_change: change(now.revenue, then.revenue),
      margin: now.margin, profit_change: now.profit - then.profit, otif: now.otif,
      otif_change: then.otif === null ? null : now.otif - then.otif,
    };
  });
  drawDetail();
}

/* State -------------------------------------------------------------------- */
let rows = [];
let months = [];

function update() {
  hideTip();
  const filter = Object.fromEntries(DIMENSIONS.map((d) => [d, $(d).value]));
  const range = periods(months, Number($("months").value));
  const current = select(rows, { ...filter, months: range.current });
  const previous = select(rows, { ...filter, months: range.previous });
  const now = summarise(current);
  const then = summarise(previous);

  const scope = DIMENSIONS.map((d) => filter[d]).filter(Boolean).join(", ");
  $("headline").textContent = headline(now, then);
  $("compare").textContent = `${scope ? `${scope}: ` : ""}${monthName(range.current[0])} to ${monthName(range.current.at(-1))}, compared with the same months last year`;
  drawKpis(now, then);
  drawAttention(current, previous, now);
  drawDrivers(current, previous);
  drawRevenue(current, previous, range);
  drawOtif(filter);
  drawReasons(now);
  buildDetail(current, previous);

  // Keep the view in the address so it can be bookmarked or shared.
  const state = new URLSearchParams(Object.entries({ ...filter, months: $("months").value })
    .filter(([key, value]) => value && !(key === "months" && value === "6")));
  history.replaceState(null, "", state.size ? `#${state}` : location.pathname + location.search);
}

function readAddress() {
  const state = new URLSearchParams(location.hash.slice(1));
  for (const id of ["months", ...DIMENSIONS]) {
    const wanted = state.get(id);
    const valid = [...$(id).options].some((o) => o.value === wanted);
    $(id).value = valid ? wanted : id === "months" ? "6" : "";
  }
}

async function start() {
  const response = await fetch("data.json");
  if (!response.ok) throw new Error(`data.json returned ${response.status}`);
  const data = await response.json();
  rows = decode(data);
  months = data.dimensions.month;
  for (const d of DIMENSIONS) $(d).append(...data.dimensions[d].map((name) => new Option(name, name)));
  readAddress();
  update();

  $("filters").addEventListener("change", update);
  $("filters").addEventListener("submit", (e) => e.preventDefault());
  $("filters").addEventListener("reset", () => setTimeout(update));
  addEventListener("hashchange", () => { readAddress(); update(); });
  $("download").addEventListener("click", () => {
    const records = detail.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) =>
      [k, typeof v === "number" ? Number(v.toFixed(4)) : v ?? ""])));
    const link = el("a", { href: URL.createObjectURL(new Blob([toCsv(records)], { type: "text/csv" })), download: "plant-product-detail.csv" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}

start().catch((error) => {
  console.error(error);
  $("headline").textContent = "The data could not be loaded";
  $("compare").textContent = "Refresh the page to try again.";
});
