// Small pieces every section uses: elements, cards, legends, table views, theme colors.

import * as Plot from "@observablehq/plot";
import type { Row } from "./data";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  for (const child of children) if (child != null) node.append(child);
  return node;
}

export function section(id: string, title: string, lede: string): { root: HTMLElement; body: HTMLElement } {
  const body = el("div", { class: "grid" });
  const root = el("section", { id }, el("div", { class: "section-head" }, el("h2", {}, title), el("p", {}, lede)), body);
  return { root, body };
}

/** A view of the report: `id` names it for the warnings the build writes and for the viewer's choice of views. */
export function card(id: string, title: string, note?: string, wide = false): { root: HTMLElement; chart: HTMLElement } {
  const chart = el("div", { class: "chart" });
  const root = el("div", { class: wide ? "card wide" : "card", "data-view": id }, el("h3", {}, title), note ? el("p", { class: "note" }, note) : null, chart);
  return { root, chart };
}

/** Why a view is empty: these spans lack what it needs. The views panel offers to hide such views. */
export function lacking(text: string): HTMLElement {
  return el("p", { class: "empty lacking" }, text);
}

export function empty(text = "Nothing to show for these calls yet."): HTMLElement {
  return el("p", { class: "empty" }, text);
}

/** A CSS custom property of the current theme. */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function series(): string[] {
  return [1, 2, 3, 4, 5, 6].map((i) => token(`--series-${i}`));
}

export function sequential(): string[] {
  return [1, 2, 3, 4, 5, 6, 7, 8].map((i) => token(`--seq-${i}`));
}

export function legend(entries: [string, string][]): HTMLElement {
  return el(
    "div",
    { class: "legend" },
    ...entries.map(([label, color]) => {
      const swatch = el("i");
      swatch.style.background = color;
      return el("span", {}, swatch, label);
    }),
  );
}

export const percent = (value: number | null | undefined, digits = 0): string =>
  value == null || Number.isNaN(value) ? "–" : `${(value * 100).toFixed(digits)}%`;

export const count = (value: number | null | undefined): string =>
  value == null ? "–" : Math.round(value).toLocaleString("en");

export interface Column { key: string; label: string; numeric?: boolean; format?: (value: any, row: Row) => string }

/** A sortable table: every chart has one, so no value is read from color or a tooltip alone. */
export function table(rows: Row[], columns: Column[], limit = 500): HTMLElement {
  let sortKey: string | null = null;
  let descending = true;
  const tbody = el("tbody");
  const render = () => {
    const sorted = sortKey
      ? [...rows].sort((a, b) => {
          const x = a[sortKey!], y = b[sortKey!];
          const order = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""));
          return descending ? -order : order;
        })
      : rows;
    tbody.replaceChildren(
      ...sorted.slice(0, limit).map((row) =>
        el("tr", {}, ...columns.map((c) => el("td", c.numeric ? { class: "num" } : {}, c.format ? c.format(row[c.key], row) : String(row[c.key] ?? "–")))),
      ),
    );
  };
  const head = el(
    "tr",
    {},
    ...columns.map((c) => {
      const th = el("th", c.numeric ? { class: "num", scope: "col" } : { scope: "col" }, c.label);
      th.addEventListener("click", () => {
        descending = sortKey === c.key ? !descending : true;
        sortKey = c.key;
        render();
      });
      return th;
    }),
  );
  render();
  return el("div", { class: "table-wrap" }, el("table", { class: "data" }, el("thead", {}, head), tbody));
}

export function tableView(rows: Row[], columns: Column[], label = "Table view"): HTMLElement {
  return el("details", {}, el("summary", {}, label), table(rows, columns));
}

export function segmented(options: [string, string][], selected: string, onChange: (value: string) => void): HTMLElement {
  const root = el("div", { class: "segmented", role: "group" });
  for (const [value, label] of options) {
    const button = el("button", { type: "button", "aria-pressed": String(value === selected) }, label);
    button.addEventListener("click", () => {
      for (const other of root.querySelectorAll("button")) other.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      onChange(value);
    });
    root.append(button);
  }
  return root;
}

/** Sum a numeric column over rows grouped by a key. */
export function sumBy(rows: Row[], key: (row: Row) => string, value: (row: Row) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) out.set(key(row), (out.get(key(row)) ?? 0) + value(row));
  return out;
}

/** The error kinds, in their fixed color order: a kind keeps its color whatever the facet. */
export const ERROR_KINDS = ["input_schema", "domain", "tool_result", "exception", "refused by PLexus", "other"] as const;
export const ERROR_LABELS: Record<string, string> = {
  input_schema: "input schema",
  domain: "domain",
  tool_result: "tool result",
  exception: "exception",
  "refused by PLexus": "refused by PLexus",
  other: "other",
};
export function errorKind(kind: string | null | undefined): string {
  return kind && (ERROR_KINDS as readonly string[]).includes(kind) ? kind : "other";
}
export function errorColor(kind: string): string {
  return series()[ERROR_KINDS.indexOf(errorKind(kind) as (typeof ERROR_KINDS)[number])];
}

/** The Wilson score interval of k in n, at 95 %. */
export function wilson(k: number, n: number): { low: number; high: number } {
  if (!n) return { low: 0, high: 1 };
  const p = k / n, z = 1.96, z2 = z * z;
  const center = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

/** A chart that shrinks to its card down to a readable width, and scrolls
 * inside the card below it, never wider than the card. */
export function fit<T extends Element>(node: T): T {
  const svg = node instanceof SVGSVGElement ? node : node.querySelector("svg");
  if (svg) {
    svg.style.maxWidth = "100%";
    svg.style.height = "auto";
    svg.style.minWidth = "420px";
  }
  return node;
}

/** An Observable Plot chart in the report's style, fitted to its card. */
export function chart(options: Plot.PlotOptions): Element {
  return fit(Plot.plot({
    style: { background: "transparent", color: token("--ink-2"), fontFamily: "system-ui, sans-serif", fontSize: "11px", overflow: "visible" },
    marginLeft: 48,
    ...options,
  }));
}

/**
 * A text mark's render transform that keeps labels apart: from the top down,
 * a label that would overlap one placed before it moves below that one, and
 * a thin line ties it back to its point, so the names of points that sit
 * close stay readable. A label's width is estimated from its length; `dx` is
 * the text mark's own.
 */
export function apart(dx = 0, fontSize = 11): Plot.RenderFunction {
  return (index, scales, values, dimensions, context, next) => {
    const x = values.x as number[], text = values.text as string[];
    const y0 = values.y as number[], y = Array.from(y0);
    const line = fontSize * 1.25;
    const width = (i: number) => String(text[i]).length * fontSize * 0.62;
    const placed: number[] = [];
    for (const i of [...index].sort((a, b) => y[a] - y[b])) {
      for (let moved = true; moved; ) {
        moved = false;
        for (const j of placed) {
          if (Math.abs(y[i] - y[j]) < line && x[i] < x[j] + width(j) && x[j] < x[i] + width(i)) {
            y[i] = y[j] + line;
            moved = true;
          }
        }
      }
      placed.push(i);
    }
    const svg = "http://www.w3.org/2000/svg";
    const g = document.createElementNS(svg, "g");
    for (const i of index) {
      if (y[i] === y0[i]) continue;
      const leader = document.createElementNS(svg, "line");
      for (const [k, v] of [["x1", x[i]], ["y1", y0[i]], ["x2", x[i] + dx - 2], ["y2", y[i]]] as const) leader.setAttribute(k, String(v));
      leader.setAttribute("stroke", "currentColor");
      leader.setAttribute("stroke-opacity", "0.5");
      g.append(leader);
    }
    // Plot's own type for the values does not admit a copy of them.
    const labels = next!(index, scales, { ...values, y } as unknown as Plot.ChannelValues, dimensions, context);
    if (labels) g.append(labels);
    return g;
  };
}

export function tile(value: string, label: string, sub: string): HTMLElement {
  return el("div", { class: "tile" }, el("div", { class: "value" }, value), el("div", { class: "label" }, label), el("div", { class: "sub" }, sub));
}

/** A duration in milliseconds, as people read it. */
export function duration(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return "–";
  const a = Math.abs(ms);
  if (a < 1000) return `${Math.round(ms)} ms`;
  if (a < 60_000) return `${(ms / 1000).toFixed(a < 10_000 ? 1 : 0)} s`;
  if (a < 3_600_000) return `${(ms / 60_000).toFixed(a < 600_000 ? 1 : 0)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}
