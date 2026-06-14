import { useEffect, useMemo, useRef } from "react";
import JXG from "jsxgraph";
import { compile } from "mathjs";
import "./MathVisual.css";

const VISUAL_TYPES = new Set([
  "function_graph", "slope_field", "geometry_diagram", "number_line",
  "statistical_chart", "network_diagram",
]);
const STATIC_VISUAL_TYPES = new Set(["geometry_diagram", "number_line", "statistical_chart", "network_diagram"]);
const SAFE_IDENTIFIERS = new Set([
  "x", "y", "pi", "e",
  "abs", "acos", "asin", "atan", "ceil", "cos", "exp", "floor",
  "log", "max", "min", "mod", "pow", "round", "sin", "sqrt", "tan",
]);
const CURVE_COLORS = ["#4338ca", "#db2777", "#059669", "#d97706"];
let visualId = 0;

function asFiniteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolveNumber(value, values, fallback = 0) {
  return asFiniteNumber(substituteValues(value, values), fallback);
}

function normaliseBounds(parsed, defaults = [-5, 5, -5, 5]) {
  const [defaultXMin, defaultXMax, defaultYMin, defaultYMax] = defaults;
  const xMin = asFiniteNumber(parsed.xMin, defaultXMin);
  const xMax = asFiniteNumber(parsed.xMax, defaultXMax);
  const yMin = asFiniteNumber(parsed.yMin, defaultYMin);
  const yMax = asFiniteNumber(parsed.yMax, defaultYMax);
  return xMin < xMax && yMin < yMax ? { xMin, xMax, yMin, yMax } : null;
}

function substituteValues(expression, values) {
  return String(expression ?? "").replace(/\{\{([a-z])\}\}/g, (_, name) => {
    const value = Number(values?.[name]);
    return Number.isFinite(value) ? String(value) : "0";
  });
}

function compileExpression(expression, values) {
  const resolved = substituteValues(expression, values).replace(/\bln\b/g, "log");
  if (!resolved || !/^[0-9A-Za-z_+\-*/^().,\s]+$/.test(resolved)) {
    throw new Error("Graph expression contains unsupported characters.");
  }
  const identifiers = resolved.match(/[A-Za-z_]+/g) ?? [];
  if (identifiers.some((identifier) => !SAFE_IDENTIFIERS.has(identifier))) {
    throw new Error("Graph expression contains an unsupported identifier.");
  }
  const compiled = compile(resolved);
  return (x, y = 0) => {
    const result = Number(compiled.evaluate({ x, y, pi: Math.PI, e: Math.E }));
    return Number.isFinite(result) ? result : NaN;
  };
}

export function normaliseMathVisual(visual) {
  if (!visual) return null;
  let parsed = visual;
  if (typeof visual === "string") {
    try {
      parsed = JSON.parse(visual);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || !VISUAL_TYPES.has(parsed.type)) return null;

  if (parsed.type === "number_line") {
    const min = asFiniteNumber(parsed.min, -5);
    const max = asFiniteNumber(parsed.max, 5);
    if (min >= max) return null;
    const step = Math.max(0.1, asFiniteNumber(parsed.step, 1));
    const intervals = Array.isArray(parsed.intervals)
      ? parsed.intervals.slice(0, 4).map((interval) => ({
          from: interval?.from ?? min,
          to: interval?.to ?? max,
          fromClosed: Boolean(interval?.fromClosed),
          toClosed: Boolean(interval?.toClosed),
        }))
      : [];
    return { type: parsed.type, min, max, step, intervals };
  }

  if (parsed.type === "statistical_chart") {
    const chart = ["bar", "line", "histogram", "frequency_polygon", "box_plot"].includes(parsed.chart)
      ? parsed.chart : "bar";
    const labels = Array.isArray(parsed.labels) ? parsed.labels.slice(0, 16).map((label) => String(label).slice(0, 24)) : [];
    const values = Array.isArray(parsed.values) ? parsed.values.slice(0, 16) : [];
    const fiveNumber = Array.isArray(parsed.fiveNumber) ? parsed.fiveNumber.slice(0, 5) : [];
    if (chart === "box_plot" ? fiveNumber.length !== 5 : !values.length) return null;
    return { type: parsed.type, chart, labels, values, fiveNumber, yLabel: String(parsed.yLabel ?? "").slice(0, 48) };
  }

  if (parsed.type === "network_diagram") {
    const nodes = Array.isArray(parsed.nodes)
      ? parsed.nodes.slice(0, 16).map((node, index) => ({
          id: String(node?.id ?? index).slice(0, 16),
          label: String(node?.label ?? node?.id ?? index).slice(0, 24),
          x: node?.x ?? 0,
          y: node?.y ?? 0,
        }))
      : [];
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = Array.isArray(parsed.edges)
      ? parsed.edges.slice(0, 32).map((edge) => ({
          from: String(edge?.from ?? ""),
          to: String(edge?.to ?? ""),
          weight: edge?.weight == null ? "" : String(edge.weight).slice(0, 16),
          directed: Boolean(edge?.directed),
        })).filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to))
      : [];
    if (!nodes.length) return null;
    return { type: parsed.type, nodes, edges };
  }

  const bounds = normaliseBounds(parsed);
  if (!bounds) return null;
  const { xMin, xMax, yMin, yMax } = bounds;

  const points = Array.isArray(parsed.points)
    ? parsed.points
        .map((point) => ({
          id: String(point?.id ?? point?.label ?? "").slice(0, 16),
          x: point?.x,
          y: point?.y,
          label: String(point?.label ?? "").slice(0, 32),
        }))
        .filter((point) => point.x != null && point.y != null)
        .slice(0, 12)
    : [];

  if (parsed.type === "geometry_diagram") {
    const pointIds = new Set(points.map((point) => point.id));
    const segments = Array.isArray(parsed.segments)
      ? parsed.segments.slice(0, 24).map((segment) => ({
          from: String(segment?.from ?? ""),
          to: String(segment?.to ?? ""),
        })).filter((segment) => pointIds.has(segment.from) && pointIds.has(segment.to))
      : [];
    const circles = Array.isArray(parsed.circles)
      ? parsed.circles.slice(0, 8).map((circle) => ({
          center: String(circle?.center ?? ""),
          radius: circle?.radius ?? 1,
        })).filter((circle) => pointIds.has(circle.center))
      : [];
    if (!points.length) return null;
    return { type: parsed.type, xMin, xMax, yMin, yMax, points, segments, circles };
  }

  if (parsed.type === "function_graph") {
    const expressions = (Array.isArray(parsed.expressions) ? parsed.expressions : [parsed.expression])
      .map((expression) => String(expression ?? "").trim())
      .filter(Boolean)
      .slice(0, 4);
    if (!expressions.length) return null;
    return { type: parsed.type, expressions, xMin, xMax, yMin, yMax, points };
  }

  const expression = String(parsed.expression ?? "").trim();
  if (!expression) return null;
  const steps = Math.max(4, Math.min(30, Math.round(asFiniteNumber(parsed.steps, 16))));
  return { type: parsed.type, expression, xMin, xMax, yMin, yMax, steps, points };
}

function staticVisualSvg(visual, values = {}) {
  const spec = normaliseMathVisual(visual);
  if (!spec || !STATIC_VISUAL_TYPES.has(spec.type)) return "";
  const width = 560;
  const height = 300;
  const pad = 34;

  if (spec.type === "number_line") {
    const x = (value) => pad + (resolveNumber(value, values) - spec.min) / (spec.max - spec.min) * (width - pad * 2);
    const ticks = [];
    for (let value = spec.min; value <= spec.max + 1e-9; value += spec.step) {
      ticks.push(`<line x1="${x(value)}" y1="142" x2="${x(value)}" y2="158" stroke="#64748b"/><text x="${x(value)}" y="180" text-anchor="middle">${escapeXml(Number(value.toFixed(4)))}</text>`);
    }
    const intervals = spec.intervals.map((interval, index) => {
      const from = x(interval.from);
      const to = x(interval.to);
      const y = 120 - index * 18;
      return `<line x1="${from}" y1="${y}" x2="${to}" y2="${y}" stroke="#4338ca" stroke-width="4"/>
        <circle cx="${from}" cy="${y}" r="6" fill="${interval.fromClosed ? "#4338ca" : "#fff"}" stroke="#4338ca" stroke-width="2"/>
        <circle cx="${to}" cy="${y}" r="6" fill="${interval.toClosed ? "#4338ca" : "#fff"}" stroke="#4338ca" stroke-width="2"/>`;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/><line x1="${pad}" y1="150" x2="${width - pad}" y2="150" stroke="#334155" stroke-width="2"/>${ticks.join("")}${intervals}</svg>`;
  }

  if (spec.type === "statistical_chart") {
    const chartValues = (spec.chart === "box_plot" ? spec.fiveNumber : spec.values).map((value) => resolveNumber(value, values));
    const max = Math.max(1, ...chartValues.map(Math.abs)) * 1.12;
    const graphWidth = width - pad * 2;
    const graphHeight = height - pad * 2;
    const y = (value) => height - pad - resolveNumber(value, values) / max * graphHeight;
    const x = (index, length = chartValues.length) => pad + (index + 0.5) * graphWidth / Math.max(1, length);
    let content = "";
    if (spec.chart === "box_plot") {
      const [min, q1, median, q3, maxValue] = chartValues;
      const scaleX = (value) => pad + (value - min) / Math.max(1e-9, maxValue - min) * graphWidth;
      content = `<line x1="${scaleX(min)}" y1="150" x2="${scaleX(maxValue)}" y2="150" stroke="#334155" stroke-width="2"/>
        <rect x="${scaleX(q1)}" y="115" width="${scaleX(q3) - scaleX(q1)}" height="70" fill="#ddd6fe" stroke="#4338ca" stroke-width="2"/>
        <line x1="${scaleX(median)}" y1="115" x2="${scaleX(median)}" y2="185" stroke="#be123c" stroke-width="3"/>
        <line x1="${scaleX(min)}" y1="132" x2="${scaleX(min)}" y2="168" stroke="#334155" stroke-width="2"/>
        <line x1="${scaleX(maxValue)}" y1="132" x2="${scaleX(maxValue)}" y2="168" stroke="#334155" stroke-width="2"/>`;
    } else if (spec.chart === "bar" || spec.chart === "histogram") {
      content = chartValues.map((value, index) => {
        const barWidth = graphWidth / chartValues.length * (spec.chart === "histogram" ? 1 : 0.72);
        return `<rect x="${x(index) - barWidth / 2}" y="${y(value)}" width="${barWidth}" height="${height - pad - y(value)}" fill="#c4b5fd" stroke="#4338ca"/>`;
      }).join("");
    } else {
      const points = chartValues.map((value, index) => `${x(index)},${y(value)}`).join(" ");
      content = `<polyline points="${points}" fill="none" stroke="#4338ca" stroke-width="3"/>` +
        chartValues.map((value, index) => `<circle cx="${x(index)}" cy="${y(value)}" r="4" fill="#4338ca"/>`).join("");
    }
    const labels = spec.labels.map((label, index) => `<text x="${x(index, spec.labels.length)}" y="${height - 10}" text-anchor="middle">${escapeXml(label)}</text>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fff"/><line x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}" stroke="#64748b"/><line x1="${pad}" y1="${pad}" x2="${pad}" y2="${height - pad}" stroke="#64748b"/>${content}${labels}<text x="12" y="18">${escapeXml(spec.yLabel)}</text></svg>`;
  }

  const sourcePoints = spec.type === "network_diagram" ? spec.nodes : spec.points;
  const xValues = sourcePoints.map((point) => resolveNumber(point.x, values));
  const yValues = sourcePoints.map((point) => resolveNumber(point.y, values));
  const bounds = spec.type === "network_diagram"
    ? { xMin: Math.min(...xValues) - 1, xMax: Math.max(...xValues) + 1, yMin: Math.min(...yValues) - 1, yMax: Math.max(...yValues) + 1 }
    : spec;
  const x = (value) => pad + (resolveNumber(value, values) - bounds.xMin) / Math.max(1e-9, bounds.xMax - bounds.xMin) * (width - pad * 2);
  const y = (value) => height - pad - (resolveNumber(value, values) - bounds.yMin) / Math.max(1e-9, bounds.yMax - bounds.yMin) * (height - pad * 2);
  const pointMap = new Map(sourcePoints.map((point) => [point.id, point]));
  const edges = (spec.type === "network_diagram" ? spec.edges : spec.segments).map((edge) => {
    const from = pointMap.get(edge.from);
    const to = pointMap.get(edge.to);
    const midX = (x(from.x) + x(to.x)) / 2;
    const midY = (y(from.y) + y(to.y)) / 2;
    return `<line x1="${x(from.x)}" y1="${y(from.y)}" x2="${x(to.x)}" y2="${y(to.y)}" stroke="#475569" stroke-width="2" ${edge.directed ? 'marker-end="url(#arrow)"' : ""}/>` +
      (edge.weight ? `<text x="${midX + 6}" y="${midY - 6}" fill="#be123c">${escapeXml(edge.weight)}</text>` : "");
  }).join("");
  const circles = spec.type === "geometry_diagram" ? spec.circles.map((circle) => {
    const center = pointMap.get(circle.center);
    const radius = resolveNumber(circle.radius, values);
    const scaledRadius = radius / Math.max(1e-9, bounds.xMax - bounds.xMin) * (width - pad * 2);
    return `<circle cx="${x(center.x)}" cy="${y(center.y)}" r="${scaledRadius}" fill="none" stroke="#4338ca" stroke-width="2"/>`;
  }).join("") : "";
  const points = sourcePoints.map((point) => `<circle cx="${x(point.x)}" cy="${y(point.y)}" r="${spec.type === "network_diagram" ? 15 : 5}" fill="${spec.type === "network_diagram" ? "#ddd6fe" : "#fb7185"}" stroke="#4338ca" stroke-width="2"/><text x="${x(point.x)}" y="${y(point.y) + (spec.type === "network_diagram" ? 4 : -10)}" text-anchor="middle">${escapeXml(point.label)}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z" fill="#475569"/></marker></defs><rect width="100%" height="100%" fill="#fff"/>${edges}${circles}${points}</svg>`;
}

function makeBoard(container, visual, values = {}) {
  const spec = normaliseMathVisual(visual);
  if (!spec) throw new Error("This question has an invalid graph specification.");

  const board = JXG.JSXGraph.initBoard(container, {
    axis: true,
    boundingbox: [spec.xMin, spec.yMax, spec.xMax, spec.yMin],
    grid: true,
    keepaspectratio: false,
    pan: { enabled: false },
    showCopyright: false,
    showNavigation: false,
    zoom: { enabled: false },
  });

  if (spec.type === "function_graph") {
    spec.expressions.forEach((expression, index) => {
      board.create("functiongraph", [compileExpression(expression, values), spec.xMin, spec.xMax], {
        fixed: true,
        highlight: false,
        strokeColor: CURVE_COLORS[index % CURVE_COLORS.length],
        strokeWidth: 2.5,
      });
    });
  } else if (spec.type === "slope_field") {
    board.create("slopefield", [
      compileExpression(spec.expression, values),
      [spec.xMin, spec.steps, spec.xMax],
      [spec.yMin, spec.steps, spec.yMax],
    ], {
      fixed: true,
      highlight: false,
      scale: 0.7,
      strokeColor: "#4338ca",
      strokeWidth: 1.25,
    });
  }

  spec.points.forEach((point) => {
    board.create("point", [resolveNumber(point.x, values), resolveNumber(point.y, values)], {
      fixed: true,
      highlight: false,
      name: point.label,
      size: 2.5,
      strokeColor: "#be123c",
      fillColor: "#fb7185",
    });
  });

  board.fullUpdate();
  return board;
}

export function renderMathVisualToSvg(visual, values = {}) {
  if (typeof document === "undefined") return "";
  const staticSvg = staticVisualSvg(visual, values);
  if (staticSvg) return staticSvg;
  const host = document.createElement("div");
  host.id = `math-visual-print-${visualId++}`;
  host.style.cssText = "position:fixed;left:-9999px;top:0;width:560px;height:340px;background:#fff;";
  document.body.appendChild(host);

  let board;
  try {
    board = makeBoard(host.id, visual, values);
    return host.querySelector("svg")?.outerHTML ?? "";
  } catch {
    return "";
  } finally {
    if (board) JXG.JSXGraph.freeBoard(board);
    host.remove();
  }
}

export default function MathVisual({ visual, values = {}, className = "" }) {
  const ref = useRef(null);
  const boardRef = useRef(null);
  const serialised = useMemo(() => JSON.stringify({ visual, values }), [visual, values]);

  useEffect(() => {
    if (!ref.current) return undefined;
    if (boardRef.current) JXG.JSXGraph.freeBoard(boardRef.current);
    boardRef.current = null;
    ref.current.textContent = "";
    ref.current.classList.remove("math-visual-error");

    try {
      const staticSvg = staticVisualSvg(visual, values);
      if (staticSvg) {
        ref.current.innerHTML = staticSvg;
      } else {
        boardRef.current = makeBoard(ref.current, visual, values);
      }
    } catch (err) {
      ref.current.textContent = err instanceof Error ? err.message : "Unable to render graph.";
      ref.current.classList.add("math-visual-error");
    }

    return () => {
      if (boardRef.current) JXG.JSXGraph.freeBoard(boardRef.current);
      boardRef.current = null;
    };
  }, [serialised]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!normaliseMathVisual(visual)) return null;
  return (
    <div className={`my-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 ${className}`}>
      <div ref={ref} className="jxgbox h-[260px] w-full bg-white" />
    </div>
  );
}
