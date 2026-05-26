import { useState, useRef, useCallback, useEffect, useMemo, memo } from "react";

// ═══════════════════════════════════════════════════════════════
// THEME ENGINE
// ═══════════════════════════════════════════════════════════════
const T = {
  bg0: "#070B14", bg1: "#0D1424", bg2: "#111C30", bg3: "#162038",
  border: "#1E2D45", borderHover: "#2A3F5E",
  amber: "#F59E0B", amberDim: "#B45309", amberGlow: "rgba(245,158,11,0.12)",
  teal: "#14B8A6", purple: "#8B5CF6", red: "#EF4444", green: "#10B981",
  blue: "#3B82F6", orange: "#F97316", pink: "#EC4899", cyan: "#06B6D4",
  text: "#E2E8F0", textDim: "#64748B", textMid: "#94A3B8",
};

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Syne:wght@400;500;700&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: ${T.bg0}; color: ${T.text}; font-family: 'Syne', sans-serif; }
  ::-webkit-scrollbar { width: 4px; height: 4px; }
  ::-webkit-scrollbar-track { background: ${T.bg1}; }
  ::-webkit-scrollbar-thumb { background: ${T.border}; border-radius: 2px; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }
  @keyframes slideIn { from { opacity: 0; transform: translateX(-12px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes glowPulse { 0%,100% { box-shadow: 0 0 8px ${T.amber}40; } 50% { box-shadow: 0 0 18px ${T.amber}80; } }
  .fade-in { animation: fadeIn 0.4s ease both; }
  .slide-in { animation: slideIn 0.3s ease both; }
  .mono { font-family: 'IBM Plex Mono', monospace; }
  input[type=file] { display: none; }
  .kpi-card { background: ${T.bg2}; border: 1px solid ${T.border}; border-radius: 12px; padding: 18px 20px; transition: all 0.2s; }
  .kpi-card:hover { border-color: ${T.borderHover}; transform: translateY(-1px); }
  .sidebar-item { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 8px; cursor: pointer; transition: all 0.15s; font-size: 13px; }
  .sidebar-item:hover { background: ${T.bg3}; }
  .sidebar-item.active { background: ${T.amberGlow}; color: ${T.amber}; border: 1px solid ${T.amber}30; }
  .chart-type-btn { padding: 6px 14px; border-radius: 20px; font-size: 12px; cursor: pointer; font-family: 'Syne', sans-serif; transition: all 0.15s; }
  textarea { background: ${T.bg2}; border: 1px solid ${T.border}; border-radius: 8px; color: ${T.text}; font-family: 'Syne', sans-serif; font-size: 13px; padding: 10px 14px; resize: none; outline: none; width: 100%; }
  textarea:focus { border-color: ${T.amber}50; }
  select { background: ${T.bg2}; border: 1px solid ${T.border}; border-radius: 6px; padding: 6px 10px; color: ${T.text}; font-size: 12px; font-family: 'Syne', sans-serif; cursor: pointer; outline: none; }
  select:focus { border-color: ${T.amber}50; }
  .alert-badge { animation: glowPulse 2s ease infinite; }
`;

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";

// ═══════════════════════════════════════════════════════════════
// UTILITY ENGINE
// ═══════════════════════════════════════════════════════════════
function parseCSV(text) {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return { headers: [], rows: [], error: "File appears empty." };
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const headers = lines[0].split(sep).map(h => h.replace(/^"|"$/g, "").trim());
  const rows = lines.slice(1).map(line => {
    const vals = line.split(sep).map(v => v.replace(/^"|"$/g, "").trim());
    const obj = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ""; });
    return obj;
  });
  return { headers, rows };
}

function analyzeDataFrame(headers, rows) {
  const n = rows.length;
  const report = { columns: {}, duplicates: 0, qualityScore: 0 };
  const seen = new Set();
  rows.forEach(r => { const key = JSON.stringify(r); if (seen.has(key)) report.duplicates++; else seen.add(key); });
  headers.forEach(col => {
    const vals = rows.map(r => r[col]);
    const missing = vals.filter(v => v === "" || v === null || v === undefined || v === "null" || v === "NA" || v === "N/A").length;
    const numeric = vals.filter(v => v !== "" && !isNaN(Number(v)));
    const isNumeric = numeric.length / n > 0.75;
    let stats = null;
    if (isNumeric) {
      const nums = numeric.map(Number).sort((a, b) => a - b);
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const q1 = nums[Math.floor(nums.length * 0.25)];
      const q3 = nums[Math.floor(nums.length * 0.75)];
      const iqr = q3 - q1;
      const outliers = nums.filter(v => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr).length;
      const std = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / nums.length);
      stats = { mean: +mean.toFixed(3), std: +std.toFixed(3), min: nums[0], max: nums[nums.length - 1], q1, q3, outliers };
    } else {
      const freq = {};
      vals.filter(v => v !== "").forEach(v => { freq[v] = (freq[v] || 0) + 1; });
      const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]);
      stats = { topCategories: sorted.slice(0, 5), unique: Object.keys(freq).length };
    }
    report.columns[col] = { missing, missingPct: +((missing / n) * 100).toFixed(1), isNumeric, stats, dtype: isNumeric ? "numeric" : "categorical" };
  });
  const totalCells = n * headers.length;
  const totalMissing = Object.values(report.columns).reduce((s, c) => s + c.missing, 0);
  const missingPenalty = Math.min(30, (totalMissing / totalCells) * 100);
  const dupPenalty = Math.min(20, (report.duplicates / n) * 100);
  report.qualityScore = Math.max(0, Math.round(100 - missingPenalty - dupPenalty));
  return report;
}

function computeCorrelation(rows, col1, col2) {
  const pairs = rows.map(r => [Number(r[col1]), Number(r[col2])]).filter(([a, b]) => !isNaN(a) && !isNaN(b));
  if (pairs.length < 3) return 0;
  const meanA = pairs.reduce((s, [a]) => s + a, 0) / pairs.length;
  const meanB = pairs.reduce((s, [, b]) => s + b, 0) / pairs.length;
  const num = pairs.reduce((s, [a, b]) => s + (a - meanA) * (b - meanB), 0);
  const den = Math.sqrt(pairs.reduce((s, [a]) => s + (a - meanA) ** 2, 0) * pairs.reduce((s, [, b]) => s + (b - meanB) ** 2, 0));
  return den === 0 ? 0 : +(num / den).toFixed(3);
}

// ═══════════════════════════════════════════════════════════════
// FINANCIAL ENGINE
// ═══════════════════════════════════════════════════════════════
function computeFinancialMetrics(headers, rows, report) {
  const numericCols = headers.filter(h => report.columns[h]?.isNumeric);
  const findCol = (keywords) => numericCols.find(h => keywords.some(k => h.toLowerCase().includes(k)));
  const salesCol = findCol(["sales", "revenue", "amount", "total", "price"]);
  const profitCol = findCol(["profit", "margin", "net", "income", "earning"]);
  const costCol = findCol(["cost", "expense", "cogs", "discount"]);
  const qtyCol = findCol(["qty", "quantity", "units", "count"]);
  const catCols = headers.filter(h => !report.columns[h]?.isNumeric);
  const regionCol = catCols.find(h => ["region", "state", "country", "city", "location", "geo"].some(k => h.toLowerCase().includes(k)));
  const categoryCol = catCols.find(h => ["category", "segment", "type", "group", "product"].some(k => h.toLowerCase().includes(k)));
  const dateCol = catCols.find(h => ["date", "month", "year", "period", "time"].some(k => h.toLowerCase().includes(k)));
  const sum = (col) => col ? rows.reduce((s, r) => s + (Number(r[col]) || 0), 0) : 0;
  const avg = (col) => col ? sum(col) / rows.length : 0;
  const totalRevenue = sum(salesCol);
  const totalProfit = sum(profitCol);
  const totalCost = sum(costCol);
  const totalQty = sum(qtyCol);
  const profitMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
  const grossMargin = totalRevenue > 0 ? ((totalRevenue - totalCost) / totalRevenue) * 100 : 0;
  const byCategory = {};
  if (categoryCol) {
    rows.forEach(r => {
      const cat = r[categoryCol] || "Unknown";
      if (!byCategory[cat]) byCategory[cat] = { revenue: 0, profit: 0, cost: 0, count: 0 };
      byCategory[cat].revenue += Number(r[salesCol]) || 0;
      byCategory[cat].profit += Number(r[profitCol]) || 0;
      byCategory[cat].cost += Number(r[costCol]) || 0;
      byCategory[cat].count++;
    });
  }
  const byRegion = {};
  if (regionCol) {
    rows.forEach(r => {
      const reg = r[regionCol] || "Unknown";
      if (!byRegion[reg]) byRegion[reg] = { revenue: 0, profit: 0, count: 0 };
      byRegion[reg].revenue += Number(r[salesCol]) || 0;
      byRegion[reg].profit += Number(r[profitCol]) || 0;
      byRegion[reg].count++;
    });
  }
  const byDate = {};
  if (dateCol) {
    rows.forEach(r => {
      const d = r[dateCol] || "Unknown";
      if (!byDate[d]) byDate[d] = { revenue: 0, profit: 0, count: 0 };
      byDate[d].revenue += Number(r[salesCol]) || 0;
      byDate[d].profit += Number(r[profitCol]) || 0;
      byDate[d].count++;
    });
  }
  const lossRows = profitCol ? rows.filter(r => Number(r[profitCol]) < 0).sort((a, b) => Number(a[profitCol]) - Number(b[profitCol])).slice(0, 10) : [];
  return {
    kpis: { totalRevenue, totalProfit, totalCost, totalQty, profitMargin, grossMargin, avgRevenue: avg(salesCol), avgProfit: avg(profitCol), transactionCount: rows.length, roiEstimate: totalCost > 0 ? (totalProfit / totalCost) * 100 : 0 },
    byCategory, byRegion, byDate, lossRows,
    cols: { salesCol, profitCol, costCol, qtyCol, regionCol, categoryCol, dateCol },
  };
}

// ═══════════════════════════════════════════════════════════════
// FORECASTING ENGINE
// ═══════════════════════════════════════════════════════════════
function computeForecasts(financial, rows) {
  const { byDate, cols } = financial;
  const dateEntries = Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0]));
  if (dateEntries.length < 3) return null;

  const revenueTs = dateEntries.map(([, v]) => v.revenue);
  const n = revenueTs.length;
  const xs = revenueTs.map((_, i) => i);
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = revenueTs.reduce((s, v) => s + v, 0) / n;
  const slope = xs.reduce((s, x, i) => s + (x - meanX) * (revenueTs[i] - meanY), 0) /
    xs.reduce((s, x) => s + (x - meanX) ** 2, 0);
  const intercept = meanY - slope * meanX;

  const forecastPeriods = 6;
  const historical = dateEntries.map(([label], i) => ({ label, actual: revenueTs[i], trend: intercept + slope * i }));
  const lastLabel = dateEntries[dateEntries.length - 1][0];
  const forecast = Array.from({ length: forecastPeriods }, (_, i) => ({
    label: `F+${i + 1}`,
    predicted: Math.max(0, intercept + slope * (n + i)),
    lower: Math.max(0, intercept + slope * (n + i) - Math.abs(slope) * (i + 1) * 0.5),
    upper: Math.max(0, intercept + slope * (n + i) + Math.abs(slope) * (i + 1) * 0.5),
  }));

  const growthRate = n > 1 ? ((revenueTs[n - 1] - revenueTs[0]) / (revenueTs[0] || 1)) * 100 : 0;
  const momentum = slope > 0 ? "Upward" : slope < 0 ? "Downward" : "Flat";
  const volatility = Math.sqrt(revenueTs.reduce((s, v) => s + (v - meanY) ** 2, 0) / n) / (meanY || 1) * 100;

  return { historical, forecast, slope, intercept, growthRate, momentum, volatility, meanRevenue: meanY };
}

// ═══════════════════════════════════════════════════════════════
// FRAUD DETECTION ENGINE
// ═══════════════════════════════════════════════════════════════
function computeFraudSignals(rows, report, financial) {
  const { cols } = financial;
  const signals = [];
  const riskScores = [];

  rows.forEach((row, idx) => {
    let score = 0;
    const flags = [];

    // Check for extreme outliers in numeric cols
    Object.entries(report.columns).forEach(([col, info]) => {
      if (!info.isNumeric || !info.stats) return;
      const val = Number(row[col]);
      if (isNaN(val)) return;
      const { mean, std } = info.stats;
      const zscore = std > 0 ? Math.abs((val - mean) / std) : 0;
      if (zscore > 3.5) { score += 30; flags.push(`${col}: extreme value (z=${zscore.toFixed(1)})`); }
      else if (zscore > 2.5) { score += 15; flags.push(`${col}: high z-score`); }
    });

    // Negative profit on high revenue
    if (cols.salesCol && cols.profitCol) {
      const rev = Number(row[cols.salesCol]);
      const profit = Number(row[cols.profitCol]);
      if (!isNaN(rev) && !isNaN(profit) && rev > 0 && profit < -rev * 0.5) {
        score += 40; flags.push("High revenue with large loss");
      }
    }

    // Zero quantity high revenue
    if (cols.qtyCol && cols.salesCol) {
      const qty = Number(row[cols.qtyCol]);
      const rev = Number(row[cols.salesCol]);
      if (!isNaN(qty) && !isNaN(rev) && qty === 0 && rev > 0) {
        score += 35; flags.push("Revenue with zero quantity");
      }
    }

    if (score > 20) riskScores.push({ idx, score, flags, row });
  });

  const highRisk = riskScores.filter(r => r.score >= 50).slice(0, 15);
  const medRisk = riskScores.filter(r => r.score >= 20 && r.score < 50).slice(0, 10);
  const totalFlagged = riskScores.length;
  const riskRate = (totalFlagged / rows.length) * 100;

  return { highRisk, medRisk, totalFlagged, riskRate, totalRows: rows.length };
}

// ═══════════════════════════════════════════════════════════════
// CHART COMPONENTS
// ═══════════════════════════════════════════════════════════════
const SVGBarChart = memo(function SVGBarChart({ data, xKey, yKey, color = T.amber, height = 200, horizontal = false }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const values = data.map(d => Number(d[yKey]) || 0);
    const max = Math.max(...values, 1);
    const pad = { top: 16, bottom: horizontal ? 20 : 40, left: horizontal ? 80 : 20, right: 16 };
    const chartW = w - pad.left - pad.right;
    const chartH = h - pad.top - pad.bottom;
    const n = data.length;
    if (horizontal) {
      const barH = Math.max(4, Math.floor((chartH - n * 4) / n));
      data.forEach((d, i) => {
        const v = Number(d[yKey]) || 0;
        const bw = (v / max) * chartW;
        const y = pad.top + i * (barH + 4);
        ctx.fillStyle = color + "22"; ctx.fillRect(pad.left, y, chartW, barH);
        ctx.fillStyle = color; ctx.fillRect(pad.left, y, bw, barH);
        ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono";
        ctx.textAlign = "right";
        ctx.fillText(String(d[xKey]).slice(0, 10), pad.left - 4, y + barH / 2 + 3);
        ctx.textAlign = "left";
        ctx.fillStyle = color;
        ctx.fillText(v >= 1e6 ? `${(v/1e6).toFixed(1)}M` : v >= 1e3 ? `${(v/1e3).toFixed(0)}K` : Math.round(v), pad.left + bw + 4, y + barH / 2 + 3);
      });
    } else {
      const barW = Math.max(4, Math.floor((chartW - n * 4) / n));
      data.forEach((d, i) => {
        const v = Number(d[yKey]) || 0;
        const bh = (v / max) * chartH;
        const x = pad.left + i * (barW + 4);
        ctx.fillStyle = color + "22"; ctx.fillRect(x, pad.top, barW, chartH);
        ctx.fillStyle = color; ctx.fillRect(x, pad.top + chartH - bh, barW, bh);
        ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono";
        ctx.textAlign = "center";
        ctx.fillText(String(d[xKey]).slice(0, 6), x + barW / 2, h - 6);
      });
    }
  }, [data, xKey, yKey, color, horizontal]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const SVGLineChart = memo(function SVGLineChart({ data, xKey, yKey, color = T.teal, height = 180, showForecast = false }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const values = data.map(d => Number(d[yKey]) || 0);
    const min = Math.min(...values);
    const max = Math.max(...values, min + 1);
    const pad = { top: 16, bottom: 30, left: 20, right: 16 };
    const chartW = w - pad.left - pad.right;
    const chartH = h - pad.top - pad.bottom;
    const n = data.length;
    const xs = data.map((_, i) => pad.left + (i / (n - 1 || 1)) * chartW);
    const ys = values.map(v => pad.top + chartH - ((v - min) / (max - min)) * chartH);
    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + chartH);
    grad.addColorStop(0, color + "44");
    grad.addColorStop(1, color + "00");
    ctx.beginPath();
    xs.forEach((x, i) => i === 0 ? ctx.moveTo(x, ys[i]) : ctx.lineTo(x, ys[i]));
    ctx.lineTo(xs[xs.length - 1], pad.top + chartH);
    ctx.lineTo(xs[0], pad.top + chartH);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath();
    xs.forEach((x, i) => i === 0 ? ctx.moveTo(x, ys[i]) : ctx.lineTo(x, ys[i]));
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
    xs.forEach((x, i) => {
      ctx.beginPath(); ctx.arc(x, ys[i], 3, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
    });
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "center";
    data.forEach((d, i) => { if (n <= 12 || i % Math.ceil(n / 8) === 0) ctx.fillText(String(d[xKey]).slice(0, 6), xs[i], h - 6); });
  }, [data, xKey, yKey, color]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const SVGPieChart = memo(function SVGPieChart({ data, nameKey, valueKey, colors, height = 200, donut = false }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const COLORS = colors || [T.amber, T.teal, T.purple, T.blue, T.pink, T.orange, T.cyan, T.green];
    const total = data.reduce((s, d) => s + (Number(d[valueKey]) || 0), 0);
    const cx = w * 0.38, cy = h / 2, r = Math.min(cx, cy) - 16;
    let angle = -Math.PI / 2;
    data.forEach((d, i) => {
      const v = Number(d[valueKey]) || 0;
      const slice = (v / total) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, angle, angle + slice); ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length]; ctx.fill();
      ctx.strokeStyle = T.bg1; ctx.lineWidth = 2; ctx.stroke();
      if (donut) {
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
        ctx.fillStyle = T.bg1; ctx.fill();
      }
      angle += slice;
    });
    const lx = w * 0.68, ly = 16;
    data.slice(0, 8).forEach((d, i) => {
      ctx.fillStyle = COLORS[i % COLORS.length];
      ctx.fillRect(lx, ly + i * 22, 10, 10);
      ctx.fillStyle = T.textMid; ctx.font = "10px IBM Plex Mono"; ctx.textAlign = "left";
      const pct = total > 0 ? ((Number(d[valueKey]) || 0) / total * 100).toFixed(0) : 0;
      ctx.fillText(`${String(d[nameKey]).slice(0, 10)} ${pct}%`, lx + 14, ly + i * 22 + 9);
    });
  }, [data, nameKey, valueKey, colors, donut]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const SVGScatterPlot = memo(function SVGScatterPlot({ rows, xCol, yCol, catCol, height = 240 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !xCol || !yCol) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const pairs = rows.map(r => ({ x: Number(r[xCol]), y: Number(r[yCol]), cat: r[catCol] })).filter(p => !isNaN(p.x) && !isNaN(p.y));
    if (!pairs.length) return;
    const minX = Math.min(...pairs.map(p => p.x)), maxX = Math.max(...pairs.map(p => p.x));
    const minY = Math.min(...pairs.map(p => p.y)), maxY = Math.max(...pairs.map(p => p.y));
    const pad = { top: 16, bottom: 30, left: 40, right: 16 };
    const chartW = w - pad.left - pad.right, chartH = h - pad.top - pad.bottom;
    const COLORS = [T.amber, T.teal, T.purple, T.blue, T.pink, T.orange];
    const cats = catCol ? [...new Set(pairs.map(p => p.cat))] : ["all"];
    pairs.forEach(p => {
      const cx = pad.left + ((p.x - minX) / (maxX - minX || 1)) * chartW;
      const cy = pad.top + chartH - ((p.y - minY) / (maxY - minY || 1)) * chartH;
      const ci = catCol ? cats.indexOf(p.cat) : 0;
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[ci % COLORS.length] + "99"; ctx.fill();
    });
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono";
    ctx.textAlign = "center"; ctx.fillText(xCol.slice(0, 12), pad.left + chartW / 2, h - 4);
    ctx.textAlign = "right"; ctx.fillText(yCol.slice(0, 10), pad.left - 4, pad.top + chartH / 2);
  }, [rows, xCol, yCol, catCol]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const SVGBoxPlot = memo(function SVGBoxPlot({ rows, col, catCol, height = 220 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !col) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const groups = {};
    if (catCol) {
      rows.forEach(r => { const k = r[catCol] || "?"; if (!groups[k]) groups[k] = []; const v = Number(r[col]); if (!isNaN(v)) groups[k].push(v); });
    } else {
      groups["all"] = rows.map(r => Number(r[col])).filter(v => !isNaN(v));
    }
    const entries = Object.entries(groups).slice(0, 8);
    if (!entries.length) return;
    const allVals = entries.flatMap(([, v]) => v);
    const globalMin = Math.min(...allVals), globalMax = Math.max(...allVals);
    const pad = { top: 16, bottom: 36, left: 10, right: 10 };
    const chartW = w - pad.left - pad.right, chartH = h - pad.top - pad.bottom;
    const bw = Math.floor((chartW - entries.length * 8) / entries.length);
    const COLORS = [T.amber, T.teal, T.purple, T.blue, T.pink, T.orange, T.cyan, T.green];
    entries.forEach(([name, vals], i) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q2 = sorted[Math.floor(sorted.length * 0.5)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqr = q3 - q1;
      const lo = Math.max(sorted[0], q1 - 1.5 * iqr);
      const hi = Math.min(sorted[sorted.length - 1], q3 + 1.5 * iqr);
      const toY = v => pad.top + chartH - ((v - globalMin) / (globalMax - globalMin || 1)) * chartH;
      const x = pad.left + i * (bw + 8);
      const cx = x + bw / 2;
      const color = COLORS[i % COLORS.length];
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, toY(lo)); ctx.lineTo(cx, toY(hi)); ctx.stroke();
      ctx.fillStyle = color + "33"; ctx.strokeStyle = color;
      ctx.fillRect(x, toY(q3), bw, toY(q1) - toY(q3)); ctx.strokeRect(x, toY(q3), bw, toY(q1) - toY(q3));
      ctx.beginPath(); ctx.moveTo(x, toY(q2)); ctx.lineTo(x + bw, toY(q2));
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "center";
      ctx.fillText(name.slice(0, 8), cx, h - 6);
    });
  }, [rows, col, catCol]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const GaugeChart = memo(function GaugeChart({ value, max = 100, label, color = T.amber, size = 120 }) {
  const pct = Math.min(1, value / max);
  const angle = pct * Math.PI;
  const r = size * 0.38;
  const cx = size / 2, cy = size * 0.58;
  const toPoint = (a, radius) => [cx + Math.cos(Math.PI + a) * radius, cy + Math.sin(Math.PI + a) * radius];
  const [x1, y1] = toPoint(angle, r);
  const large = angle > Math.PI ? 1 : 0;
  return (
    <svg width={size} height={size * 0.7} viewBox={`0 0 ${size} ${size * 0.7}`}>
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke={T.border} strokeWidth="6" strokeLinecap="round" />
      <path d={`M ${cx - r} ${cy} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" />
      <text x={cx} y={cy - 4} textAnchor="middle" fill={color} fontSize="16" fontWeight="700" fontFamily="IBM Plex Mono">{Math.round(value)}</text>
      <text x={cx} y={cy + 10} textAnchor="middle" fill={T.textDim} fontSize="9" fontFamily="Syne">{label}</text>
    </svg>
  );
});

const WaterfallChart = memo(function WaterfallChart({ data, height = 200 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const pad = { top: 20, bottom: 40, left: 40, right: 10 };
    const chartW = w - pad.left - pad.right, chartH = h - pad.top - pad.bottom;
    let running = 0;
    const bars = data.map(d => { const start = running; running += d.value; return { ...d, start, end: running }; });
    const allVals = bars.flatMap(b => [b.start, b.end]);
    const minV = Math.min(...allVals, 0), maxV = Math.max(...allVals);
    const toY = v => pad.top + chartH - ((v - minV) / (maxV - minV || 1)) * chartH;
    const bw = Math.floor((chartW - bars.length * 4) / bars.length);
    bars.forEach((b, i) => {
      const x = pad.left + i * (bw + 4);
      const y1 = toY(Math.max(b.start, b.end)), y2 = toY(Math.min(b.start, b.end));
      const color = b.value >= 0 ? T.green : T.red;
      ctx.fillStyle = color + "44"; ctx.fillRect(x, y1, bw, y2 - y1 || 2);
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(x, y1, bw, y2 - y1 || 2);
      ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "center";
      ctx.fillText(b.label?.slice(0, 6), x + bw / 2, h - 6);
    });
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "right";
    [minV, (minV + maxV) / 2, maxV].forEach(v => ctx.fillText(Math.round(v).toLocaleString(), pad.left - 4, toY(v) + 3));
  }, [data]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const RadarChart = memo(function RadarChart({ data, keys, labels, size = 200 }) {
  const cx = size / 2, cy = size / 2, r = size * 0.38;
  const n = keys.length;
  const angles = keys.map((_, i) => (i / n) * Math.PI * 2 - Math.PI / 2);
  const maxVals = keys.map(k => Math.max(...data.map(d => Number(d[k]) || 0), 1));
  const toPoint = (angle, radius) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  const COLORS = [T.amber, T.teal, T.purple];
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {[0.25, 0.5, 0.75, 1].map(f => (
        <polygon key={f} points={angles.map(a => toPoint(a, r * f).join(",")).join(" ")} fill="none" stroke={T.border} strokeWidth="0.5" />
      ))}
      {angles.map((a, i) => { const [x, y] = toPoint(a, r); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={T.border} strokeWidth="0.5" />; })}
      {data.slice(0, 3).map((d, di) => {
        const pts = keys.map((k, i) => toPoint(angles[i], r * (Number(d[k]) || 0) / maxVals[i]));
        return <polygon key={di} points={pts.map(p => p.join(",")).join(" ")} fill={COLORS[di % COLORS.length] + "33"} stroke={COLORS[di % COLORS.length]} strokeWidth="1.5" />;
      })}
      {angles.map((a, i) => { const [x, y] = toPoint(a, r + 14); return <text key={i} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fill={T.textMid} fontSize="8" fontFamily="Syne">{(labels?.[i] || keys[i]).slice(0, 8)}</text>; })}
    </svg>
  );
});

const FunnelChart = memo(function FunnelChart({ data, height = 200 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(...data.map(d => d.value), 1);
    const rowH = (h - 20) / data.length;
    const COLORS = [T.amber, T.orange, T.teal, T.purple, T.blue];
    data.forEach((d, i) => {
      const ratio = d.value / max;
      const topW = (i === 0 ? 1 : (data[i - 1]?.value || max) / max) * w * 0.8;
      const botW = ratio * w * 0.8;
      const y = 10 + i * rowH;
      const xl = w / 2 - topW / 2, xr = w / 2 + topW / 2;
      const xbl = w / 2 - botW / 2, xbr = w / 2 + botW / 2;
      ctx.beginPath();
      ctx.moveTo(xl, y); ctx.lineTo(xr, y); ctx.lineTo(xbr, y + rowH - 2); ctx.lineTo(xbl, y + rowH - 2);
      ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length] + "66"; ctx.fill();
      ctx.strokeStyle = COLORS[i % COLORS.length]; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = T.text; ctx.font = "10px IBM Plex Mono"; ctx.textAlign = "center";
      ctx.fillText(`${d.label?.slice(0, 12)} (${d.value.toLocaleString()})`, w / 2, y + rowH / 2 + 3);
    });
  }, [data]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

const TreemapChart = memo(function TreemapChart({ data, height = 220 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const total = data.reduce((s, d) => s + Math.abs(d.value), 0);
    const COLORS = [T.amber, T.teal, T.purple, T.blue, T.pink, T.orange, T.cyan, T.green];
    const sorted = [...data].sort((a, b) => b.value - a.value);
    const rects = [];
    let rx = 0, ry = 0, rw = w, rh = h;
    sorted.forEach((d, i) => {
      const frac = d.value / total;
      if (rw > rh) { const bw = frac * rw; rects.push({ x: rx, y: ry, w: bw, h: rh, ...d, color: COLORS[i % COLORS.length] }); rx += bw; rw -= bw; }
      else { const bh = frac * rh; rects.push({ x: rx, y: ry, w: rw, h: bh, ...d, color: COLORS[i % COLORS.length] }); ry += bh; rh -= bh; }
    });
    rects.forEach(rect => {
      ctx.fillStyle = rect.color + "55"; ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
      ctx.strokeStyle = rect.color; ctx.lineWidth = 1; ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
      if (rect.w > 40 && rect.h > 24) {
        ctx.fillStyle = T.text; ctx.font = `${Math.min(11, rect.w / 8)}px IBM Plex Mono`; ctx.textAlign = "center";
        ctx.fillText(String(rect.label || rect.name).slice(0, Math.floor(rect.w / 7)), rect.x + rect.w / 2, rect.y + rect.h / 2 + 4);
      }
    });
  }, [data]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

// Forecast Chart
const ForecastLineChart = memo(function ForecastLineChart({ historical, forecast, height = 260 }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const allVals = [...historical.map(d => d.actual), ...forecast.map(d => d.upper || d.predicted)];
    const min = Math.min(...allVals, 0), max = Math.max(...allVals, 1);
    const pad = { top: 20, bottom: 40, left: 50, right: 20 };
    const chartW = w - pad.left - pad.right, chartH = h - pad.top - pad.bottom;
    const totalPoints = historical.length + forecast.length;
    const toX = (i) => pad.left + (i / (totalPoints - 1 || 1)) * chartW;
    const toY = (v) => pad.top + chartH - ((v - min) / (max - min || 1)) * chartH;

    // Confidence band
    if (forecast.length > 0) {
      const fi0 = historical.length - 1;
      ctx.beginPath();
      ctx.moveTo(toX(fi0), toY(historical[fi0].actual));
      forecast.forEach((f, i) => ctx.lineTo(toX(fi0 + 1 + i), toY(f.upper || f.predicted)));
      forecast.slice().reverse().forEach((f, i) => ctx.lineTo(toX(fi0 + forecast.length - i), toY(f.lower || f.predicted)));
      ctx.closePath();
      ctx.fillStyle = T.purple + "20"; ctx.fill();
    }

    // Historical area
    const histGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top + chartH);
    histGrad.addColorStop(0, T.amber + "44"); histGrad.addColorStop(1, T.amber + "00");
    ctx.beginPath();
    historical.forEach((d, i) => i === 0 ? ctx.moveTo(toX(i), toY(d.actual)) : ctx.lineTo(toX(i), toY(d.actual)));
    ctx.lineTo(toX(historical.length - 1), pad.top + chartH); ctx.lineTo(toX(0), pad.top + chartH);
    ctx.closePath(); ctx.fillStyle = histGrad; ctx.fill();

    // Historical line
    ctx.beginPath();
    historical.forEach((d, i) => i === 0 ? ctx.moveTo(toX(i), toY(d.actual)) : ctx.lineTo(toX(i), toY(d.actual)));
    ctx.strokeStyle = T.amber; ctx.lineWidth = 2; ctx.stroke();

    // Forecast line
    const fi0 = historical.length - 1;
    ctx.setLineDash([6, 3]);
    ctx.beginPath();
    ctx.moveTo(toX(fi0), toY(historical[fi0].actual));
    forecast.forEach((f, i) => ctx.lineTo(toX(fi0 + 1 + i), toY(f.predicted)));
    ctx.strokeStyle = T.purple; ctx.lineWidth = 2; ctx.stroke();
    ctx.setLineDash([]);

    // Divider
    ctx.beginPath(); ctx.moveTo(toX(fi0), pad.top); ctx.lineTo(toX(fi0), pad.top + chartH);
    ctx.strokeStyle = T.border; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);

    // Labels
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "center";
    historical.forEach((d, i) => { if (historical.length <= 10 || i % Math.ceil(historical.length / 6) === 0) ctx.fillText(String(d.label).slice(0, 6), toX(i), h - 6); });
    forecast.forEach((f, i) => { ctx.fillStyle = T.purple; ctx.fillText(f.label, toX(fi0 + 1 + i), h - 6); });

    // Y axis
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "right";
    [min, (min + max) / 2, max].forEach(v => ctx.fillText(v >= 1e6 ? `${(v/1e6).toFixed(1)}M` : v >= 1e3 ? `${(v/1e3).toFixed(0)}K` : Math.round(v), pad.left - 4, toY(v) + 3));

    // Legend
    ctx.fillStyle = T.amber; ctx.fillRect(w - 140, 8, 10, 8);
    ctx.fillStyle = T.textDim; ctx.font = "9px IBM Plex Mono"; ctx.textAlign = "left";
    ctx.fillText("Historical", w - 126, 15);
    ctx.setLineDash([4, 2]); ctx.beginPath(); ctx.moveTo(w - 140, 26); ctx.lineTo(w - 130, 26);
    ctx.strokeStyle = T.purple; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = T.purple; ctx.fillText("Forecast", w - 126, 29);
  }, [historical, forecast]);
  return <canvas ref={ref} width={520} height={height} style={{ width: "100%", height }} />;
});

// ═══════════════════════════════════════════════════════════════
// UI PRIMITIVES
// ═══════════════════════════════════════════════════════════════
const QualityBadge = memo(function QualityBadge({ score }) {
  const color = score >= 80 ? T.green : score >= 60 ? T.amber : T.red;
  const label = score >= 80 ? "Excellent" : score >= 60 ? "Good" : score >= 40 ? "Fair" : "Poor";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ position: "relative", width: 56, height: 56 }}>
        <svg viewBox="0 0 56 56" width="56" height="56">
          <circle cx="28" cy="28" r="22" fill="none" stroke={T.border} strokeWidth="4" />
          <circle cx="28" cy="28" r="22" fill="none" stroke={color} strokeWidth="4" strokeDasharray={`${(score / 100) * 138} 138`} strokeLinecap="round" transform="rotate(-90 28 28)" style={{ transition: "stroke-dasharray 1s ease" }} />
        </svg>
        <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color, fontFamily: "'IBM Plex Mono', monospace" }}>{score}</span>
      </div>
      <div><div style={{ fontSize: 13, fontWeight: 700, color }}>{label}</div><div style={{ fontSize: 11, color: T.textDim }}>Quality Score</div></div>
    </div>
  );
});

const StatCard = memo(function StatCard({ label, value, sub, color = T.amber }) {
  return (
    <div style={{ background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 10, padding: "14px 18px" }}>
      <div style={{ fontSize: 11, color: T.textDim, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.08em" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color, fontFamily: "'IBM Plex Mono', monospace", lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: T.textMid, marginTop: 3 }}>{sub}</div>}
    </div>
  );
});

const Loader = memo(function Loader({ text = "Processing…" }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, color: T.textMid, fontSize: 13 }}>
      <div style={{ width: 16, height: 16, border: `2px solid ${T.border}`, borderTopColor: T.amber, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      {text}
    </div>
  );
});

const MiniBarChart = memo(function MiniBarChart({ data, color = T.amber }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !data?.length) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    const max = Math.max(...data.map(d => d.value), 1);
    ctx.clearRect(0, 0, w, h);
    const barW = Math.max(3, Math.floor((w - data.length * 2) / data.length));
    data.forEach((d, i) => {
      const bh = Math.floor((d.value / max) * (h - 20));
      const x = i * (barW + 2);
      ctx.fillStyle = color + "33"; ctx.fillRect(x, 0, barW, h - 20);
      ctx.fillStyle = color; ctx.fillRect(x, h - 20 - bh, barW, bh);
    });
  }, [data, color]);
  return <canvas ref={ref} width={200} height={80} style={{ width: "100%", height: 80 }} />;
});

const CorrelationHeatmap = memo(function CorrelationHeatmap({ headers, rows, report }) {
  const numCols = useMemo(() => headers.filter(h => report.columns[h]?.isNumeric).slice(0, 10), [headers, report]);
  const matrix = useMemo(() => numCols.map(c1 => numCols.map(c2 => c1 === c2 ? 1 : computeCorrelation(rows, c1, c2))), [numCols, rows]);
  if (!numCols.length) return <div style={{ color: T.textDim, fontSize: 13 }}>No numeric columns for correlation analysis.</div>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ width: 80 }} />
            {numCols.map(c => <th key={c} style={{ width: 52, padding: "4px 2px", fontSize: 9, color: T.textMid, fontFamily: "'IBM Plex Mono', monospace", textAlign: "center", transform: "rotate(-45deg)", whiteSpace: "nowrap" }}>{c.slice(0, 8)}</th>)}
          </tr>
        </thead>
        <tbody>
          {numCols.map((c1, i) => (
            <tr key={c1}>
              <td style={{ fontSize: 10, color: T.textMid, paddingRight: 8, fontFamily: "'IBM Plex Mono', monospace", whiteSpace: "nowrap" }}>{c1.slice(0, 10)}</td>
              {numCols.map((c2, j) => {
                const v = matrix[i][j];
                const abs = Math.abs(v);
                const bg = v > 0 ? `rgba(20,184,166,${abs * 0.7})` : `rgba(239,68,68,${abs * 0.7})`;
                return <td key={c2} style={{ width: 52, height: 52, background: bg, border: `1px solid ${T.bg1}`, textAlign: "center", fontSize: 10, color: abs > 0.4 ? "#fff" : T.textMid, fontFamily: "'IBM Plex Mono', monospace", verticalAlign: "middle" }}>{v.toFixed(2)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

const DistributionChart = memo(function DistributionChart({ col, rows }) {
  const ref = useRef();
  useEffect(() => {
    if (!ref.current || !col) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const vals = rows.map(r => Number(r[col])).filter(v => !isNaN(v));
    if (!vals.length) return;
    const min = Math.min(...vals), max = Math.max(...vals);
    const bins = 20, binSize = (max - min) / bins || 1;
    const counts = new Array(bins).fill(0);
    vals.forEach(v => { const i = Math.min(bins - 1, Math.floor((v - min) / binSize)); counts[i]++; });
    const maxCount = Math.max(...counts);
    const w = canvas.width, h = canvas.height;
    const pad = { top: 10, bottom: 30, left: 10, right: 10 };
    const chartW = w - pad.left - pad.right, chartH = h - pad.top - pad.bottom;
    const barW = chartW / bins;
    ctx.clearRect(0, 0, w, h);
    counts.forEach((count, i) => {
      const bh = (count / maxCount) * chartH;
      const x = pad.left + i * barW;
      const t = i / bins;
      ctx.fillStyle = `rgba(245,158,11,${0.3 + t * 0.5})`;
      ctx.fillRect(x + 1, pad.top + chartH - bh, barW - 2, bh);
    });
    ctx.fillStyle = "#64748B"; ctx.font = "9px IBM Plex Mono, monospace"; ctx.textAlign = "center";
    [min, (min + max) / 2, max].forEach((v, i) => {
      const x = pad.left + (i === 0 ? 0 : i === 1 ? chartW / 2 : chartW);
      ctx.fillText(v.toFixed(1), x, h - 8);
    });
  }, [col, rows]);
  return <canvas ref={ref} width={320} height={120} style={{ width: "100%", height: 120 }} />;
});

const DataTable = memo(function DataTable({ headers, rows }) {
  return (
    <div style={{ overflowX: "auto", borderRadius: 8, border: `1px solid ${T.border}` }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 400 }}>
        <thead>
          <tr style={{ background: T.bg3 }}>
            {headers.slice(0, 8).map(h => <th key={h} style={{ padding: "10px 14px", textAlign: "left", color: T.textMid, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${T.border}`, whiteSpace: "nowrap" }}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 8).map((row, i) => (
            <tr key={i} style={{ background: i % 2 ? T.bg2 : "transparent" }}>
              {headers.slice(0, 8).map(h => (
                <td key={h} style={{ padding: "8px 14px", color: row[h] === "" ? T.red : T.text, borderBottom: `1px solid ${T.border}30`, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, whiteSpace: "nowrap", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {row[h] === "" ? <span style={{ color: T.red, fontSize: 10 }}>null</span> : row[h]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

const UploadZone = memo(function UploadZone({ onFile }) {
  const [drag, setDrag] = useState(false);
  const inputRef = useRef();
  const handle = useCallback(file => {
    if (!file) return;
    if (!["csv"].includes(file.name.split(".").pop().toLowerCase())) { alert("Only CSV files are supported."); return; }
    onFile(file);
  }, [onFile]);
  return (
    <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files[0]); }}
      onClick={() => inputRef.current?.click()}
      style={{ border: `2px dashed ${drag ? T.amber : T.border}`, borderRadius: 16, padding: "64px 40px", textAlign: "center", cursor: "pointer", background: drag ? T.amberGlow : T.bg1, transition: "all 0.2s ease" }}>
      <input ref={inputRef} type="file" accept=".csv" onChange={e => handle(e.target.files[0])} />
      <div style={{ fontSize: 40, marginBottom: 16 }}>⬆</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: T.text, marginBottom: 8 }}>Drop your CSV file here</div>
      <div style={{ fontSize: 13, color: T.textDim, marginBottom: 20 }}>or click to browse · CSV supported · Max 50 MB</div>
      <div style={{ display: "inline-flex", gap: 8 }}>
        {[".csv", ".xlsx*", ".xls*"].map(f => (<span key={f} style={{ padding: "4px 12px", background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 20, fontSize: 12, color: T.textMid }}>{f}</span>))}
      </div>
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════
// DASHBOARD SECTIONS
// ═══════════════════════════════════════════════════════════════

// ─── Financial Dashboard ───────────────────────────────────────
const FinancialDashboard = memo(function FinancialDashboard({ headers, rows, report, financial }) {
  const { kpis, byCategory, byRegion, byDate, cols } = financial;
  const fmt = (v) => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}K` : `$${Math.round(v).toLocaleString()}`;
  const fmtPct = (v) => `${v.toFixed(1)}%`;
  const catData = useMemo(() => Object.entries(byCategory).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 8).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byCategory]);
  const regionData = useMemo(() => Object.entries(byRegion).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 8).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byRegion]);
  const dateData = useMemo(() => Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0])).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byDate]);
  const waterfallData = [{ label: "Revenue", value: kpis.totalRevenue }, { label: "COGS", value: -kpis.totalCost }, { label: "Profit", value: kpis.totalProfit }].filter(d => d.value !== 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        {[
          { label: "Total Revenue", value: fmt(kpis.totalRevenue), color: T.teal },
          { label: "Total Profit", value: fmt(kpis.totalProfit), color: kpis.totalProfit >= 0 ? T.green : T.red },
          { label: "Profit Margin", value: fmtPct(kpis.profitMargin), color: kpis.profitMargin >= 20 ? T.green : T.amber },
          { label: "Gross Margin", value: fmtPct(kpis.grossMargin), color: T.purple },
          { label: "Total Cost", value: fmt(kpis.totalCost), color: T.orange },
          { label: "Transactions", value: kpis.transactionCount.toLocaleString(), color: T.amber },
          { label: "Avg Revenue", value: fmt(kpis.avgRevenue), color: T.cyan },
          { label: "Est. ROI", value: fmtPct(kpis.roiEstimate), color: kpis.roiEstimate >= 20 ? T.green : T.amber },
        ].map(k => (<div key={k.label} className="kpi-card"><div style={{ fontSize: 10, color: T.textDim, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>{k.label}</div><div style={{ fontSize: 22, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div></div>))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
        {[["Profit Margin", kpis.profitMargin, 50, "%", kpis.profitMargin >= 20 ? T.green : T.amber], ["Quality Score", report.qualityScore, 100, "/100", report.qualityScore >= 80 ? T.green : T.amber], ["Est. ROI", Math.min(100, kpis.roiEstimate), 100, "%", T.teal]].map(([label, val, max, suffix, color]) => (
          <div key={label} style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, textAlign: "center" }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{label}</div>
            <GaugeChart value={Math.max(0, val)} max={max} label={suffix} color={color} size={140} />
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>P&L Waterfall</div>
          <WaterfallChart data={waterfallData} height={180} />
        </div>
        {catData.length > 0 ? (
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Revenue by {cols.categoryCol || "Category"}</div>
            <SVGBarChart data={catData} xKey="name" yKey="revenue" color={T.teal} height={180} horizontal={catData.length > 5} />
          </div>
        ) : <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, display: "flex", alignItems: "center", justifyContent: "center", color: T.textDim }}>No category column detected</div>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {regionData.length > 0 ? (
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Revenue by {cols.regionCol || "Region"}</div>
            <SVGBarChart data={regionData} xKey="name" yKey="revenue" color={T.purple} height={200} horizontal />
          </div>
        ) : <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, display: "flex", alignItems: "center", justifyContent: "center", color: T.textDim }}>No region column detected</div>}
        {dateData.length > 1 ? (
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Revenue Trend — {cols.dateCol}</div>
            <SVGLineChart data={dateData} xKey="name" yKey="revenue" color={T.amber} height={200} />
          </div>
        ) : <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, display: "flex", alignItems: "center", justifyContent: "center", color: T.textDim }}>No date column detected</div>}
      </div>
      {catData.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Revenue Share (Donut)</div>
            <SVGPieChart data={catData} nameKey="name" valueKey="revenue" donut height={200} />
          </div>
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Revenue Treemap</div>
            <TreemapChart data={catData.map(d => ({ label: d.name, value: d.revenue }))} height={200} />
          </div>
        </div>
      )}
      {financial.lossRows.length > 0 && cols.profitCol && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4, color: T.red }}>⚠ Loss Analysis — High Loss Transactions</div>
          <div style={{ overflowX: "auto", marginTop: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead><tr style={{ background: T.bg3 }}>{headers.slice(0, 6).map(h => <th key={h} style={{ padding: "8px 12px", textAlign: "left", color: T.textMid, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${T.border}` }}>{h}</th>)}</tr></thead>
              <tbody>{financial.lossRows.slice(0, 5).map((row, i) => (<tr key={i} style={{ background: i % 2 ? T.bg2 : "transparent" }}>{headers.slice(0, 6).map(h => <td key={h} style={{ padding: "7px 12px", color: h === cols.profitCol ? T.red : T.text, borderBottom: `1px solid ${T.border}30`, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11 }}>{row[h]}</td>)}</tr>))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
});

// ─── Business Dashboard ────────────────────────────────────────
const BusinessDashboard = memo(function BusinessDashboard({ headers, rows, report, financial }) {
  const { byCategory, byRegion, byDate, cols } = financial;
  const numericCols = useMemo(() => headers.filter(h => report.columns[h]?.isNumeric), [headers, report]);
  const catCols = useMemo(() => headers.filter(h => !report.columns[h]?.isNumeric), [headers, report]);
  const catData = useMemo(() => Object.entries(byCategory).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byCategory]);
  const regionData = useMemo(() => Object.entries(byRegion).sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byRegion]);
  const dateData = useMemo(() => Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0])).map(([name, v]) => ({ name, revenue: v.revenue, profit: v.profit })), [byDate]);
  const firstCat = catCols[0];
  const topItems = useMemo(() => {
    const m = {};
    if (firstCat && cols.salesCol) rows.forEach(r => { const k = r[firstCat] || "?"; if (!m[k]) m[k] = 0; m[k] += Number(r[cols.salesCol]) || 0; });
    return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, value]) => ({ name, value }));
  }, [rows, firstCat, cols.salesCol]);
  const correlationPairs = useMemo(() => numericCols.slice(0, 6).flatMap((c1, i) => numericCols.slice(i + 1, 6).map(c2 => ({ c1, c2, r: computeCorrelation(rows, c1, c2) }))).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 5), [rows, numericCols]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
        {[{ label: "Total Records", value: rows.length.toLocaleString(), color: T.teal }, { label: "Unique Categories", value: Object.keys(byCategory).length, color: T.purple }, { label: "Unique Regions", value: Object.keys(byRegion).length, color: T.amber }, { label: "Time Periods", value: Object.keys(byDate).length, color: T.blue }, { label: "Numeric Columns", value: numericCols.length, color: T.teal }, { label: "Duplicate Rows", value: report.duplicates, color: report.duplicates > 0 ? T.red : T.green }].map(k => (
          <div key={k.label} className="kpi-card"><div style={{ fontSize: 10, color: T.textDim, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>{k.label}</div><div style={{ fontSize: 22, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div></div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {topItems.length > 0 ? (<div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Top Items — {firstCat}</div><SVGBarChart data={topItems} xKey="name" yKey="value" color={T.orange} height={220} horizontal={topItems.length > 5} /></div>) : <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, display: "flex", alignItems: "center", justifyContent: "center", color: T.textDim }}>No item data</div>}
        {dateData.length > 1 ? (<div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Sales Trend</div><SVGLineChart data={dateData} xKey="name" yKey="revenue" color={T.cyan} height={220} /></div>) : <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20, display: "flex", alignItems: "center", justifyContent: "center", color: T.textDim }}>No time series data</div>}
      </div>
      {catData.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Category Analysis</div><SVGPieChart data={catData} nameKey="name" valueKey="revenue" height={220} /></div>
          {regionData.length > 0 && <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Regional Distribution</div><SVGPieChart data={regionData} nameKey="name" valueKey="revenue" donut height={220} /></div>}
        </div>
      )}
      {correlationPairs.length > 0 && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Top Correlations</div>
          <div style={{ fontSize: 11, color: T.textDim, marginBottom: 16 }}>Strongest relationships between numeric columns</div>
          {correlationPairs.map(({ c1, c2, r }) => {
            const abs = Math.abs(r);
            const color = abs >= 0.7 ? T.green : abs >= 0.4 ? T.amber : T.textDim;
            return (
              <div key={`${c1}-${c2}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${T.border}30` }}>
                <span style={{ fontSize: 12, color: T.text, flex: 1 }}>{c1} ↔ {c2}</span>
                <div style={{ width: 120, height: 6, background: T.border, borderRadius: 3 }}><div style={{ width: `${abs * 100}%`, height: "100%", background: color, borderRadius: 3 }} /></div>
                <span style={{ fontSize: 12, fontFamily: "'IBM Plex Mono', monospace", color, minWidth: 36 }}>{r.toFixed(2)}</span>
                <span style={{ fontSize: 11, color: T.textDim, minWidth: 60 }}>{abs >= 0.7 ? "Strong" : abs >= 0.4 ? "Moderate" : "Weak"} {r >= 0 ? "+" : "−"}</span>
              </div>
            );
          })}
        </div>
      )}
      {numericCols.length >= 2 && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Scatter Analysis — {numericCols[0]} vs {numericCols[1]}</div>
          <SVGScatterPlot rows={rows.slice(0, 500)} xCol={numericCols[0]} yCol={numericCols[1]} catCol={catCols[0]} height={260} />
        </div>
      )}
    </div>
  );
});

// ─── Chart Studio ──────────────────────────────────────────────
const ChartStudio = memo(function ChartStudio({ headers, rows, report }) {
  const numericCols = useMemo(() => headers.filter(h => report.columns[h]?.isNumeric), [headers, report]);
  const catCols = useMemo(() => headers.filter(h => !report.columns[h]?.isNumeric), [headers, report]);
  const [chartType, setChartType] = useState("bar");
  const [xCol, setXCol] = useState(catCols[0] || headers[0]);
  const [yCol, setYCol] = useState(numericCols[0] || headers[1]);
  const [catCol, setCatCol] = useState(catCols[0] || "");
  const chartTypes = [
    { id: "bar", label: "Bar" }, { id: "hbar", label: "H-Bar" }, { id: "line", label: "Line" },
    { id: "pie", label: "Pie" }, { id: "donut", label: "Donut" }, { id: "scatter", label: "Scatter" },
    { id: "box", label: "Box Plot" }, { id: "funnel", label: "Funnel" }, { id: "radar", label: "Radar" },
    { id: "treemap", label: "Treemap" },
  ];
  const getAggData = useCallback((x, y, limit = 20) => {
    const agg = {};
    rows.forEach(r => { const k = r[x] || "?"; if (!agg[k]) agg[k] = 0; agg[k] += Number(r[y]) || 0; });
    return Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name, value]) => ({ name, value, [x]: name, [y]: value }));
  }, [rows]);
  const data = useMemo(() => (xCol && yCol) ? getAggData(xCol, yCol) : [], [xCol, yCol, getAggData]);
  const renderChart = () => {
    if (!data.length) return <div style={{ color: T.textDim, fontSize: 13, padding: 20 }}>Select columns to build chart</div>;
    switch (chartType) {
      case "bar": return <SVGBarChart data={data} xKey={xCol} yKey={yCol} color={T.amber} height={280} />;
      case "hbar": return <SVGBarChart data={data.slice(0, 12)} xKey={xCol} yKey={yCol} color={T.teal} height={Math.max(220, data.slice(0, 12).length * 28)} horizontal />;
      case "line": return <SVGLineChart data={data} xKey={xCol} yKey={yCol} color={T.purple} height={280} />;
      case "pie": return <SVGPieChart data={data} nameKey={xCol} valueKey={yCol} height={280} />;
      case "donut": return <SVGPieChart data={data} nameKey={xCol} valueKey={yCol} donut height={280} />;
      case "scatter": return <SVGScatterPlot rows={rows} xCol={numericCols[0]} yCol={numericCols[1] || numericCols[0]} catCol={catCol} height={280} />;
      case "box": return <SVGBoxPlot rows={rows} col={yCol} catCol={catCol || xCol} height={280} />;
      case "funnel": return <FunnelChart data={data.slice(0, 6).map(d => ({ label: d[xCol], value: d[yCol] }))} height={280} />;
      case "radar": return numericCols.length >= 3 ? <RadarChart data={rows.slice(0, 3)} keys={numericCols.slice(0, 6)} size={260} /> : <div style={{ color: T.textDim, fontSize: 13, padding: 20 }}>Need 3+ numeric columns</div>;
      case "treemap": return <TreemapChart data={data.slice(0, 16).map(d => ({ label: d[xCol], value: d[yCol] }))} height={280} />;
      default: return null;
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }} className="fade-in">
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Chart Type</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {chartTypes.map(t => (<button key={t.id} className="chart-type-btn" onClick={() => setChartType(t.id)} style={{ border: `1px solid ${chartType === t.id ? T.amber : T.border}`, background: chartType === t.id ? T.amberGlow : "transparent", color: chartType === t.id ? T.amber : T.textMid }}>{t.label}</button>))}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        {[["X-Axis / Group", xCol, setXCol, headers], ["Y-Axis (Numeric)", yCol, setYCol, numericCols.length ? numericCols : headers], ["Color / Category", catCol, setCatCol, ["(none)", ...catCols]]].map(([label, val, setter, opts]) => (
          <div key={label} style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11, color: T.textDim, marginBottom: 8 }}>{label}</div>
            <select value={val} onChange={e => setter(e.target.value)} style={{ width: "100%" }}>
              {opts.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        ))}
      </div>
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>{chartTypes.find(t => t.id === chartType)?.label} — {yCol} by {xCol}</div>
        <div style={{ fontSize: 11, color: T.textDim, marginBottom: 16 }}>{data.length} data points · aggregated by {xCol}</div>
        {renderChart()}
      </div>
    </div>
  );
});

// ─── Forecasting Dashboard ─────────────────────────────────────
const ForecastDashboard = memo(function ForecastDashboard({ financial, rows }) {
  const forecasts = useMemo(() => computeForecasts(financial, rows), [financial, rows]);
  const fmt = (v) => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}K` : `$${Math.round(v).toLocaleString()}`;

  if (!forecasts) {
    return (
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 40, textAlign: "center" }} className="fade-in">
        <div style={{ fontSize: 32, marginBottom: 16 }}>📅</div>
        <div style={{ fontSize: 16, fontWeight: 700, color: T.text, marginBottom: 8 }}>Date Column Required</div>
        <div style={{ fontSize: 13, color: T.textDim }}>Forecasting requires a date/time column with 3+ periods. Make sure your CSV has a column named "date", "month", "year", or "period".</div>
      </div>
    );
  }

  const { historical, forecast, slope, growthRate, momentum, volatility, meanRevenue } = forecasts;
  const trendColor = slope > 0 ? T.green : slope < 0 ? T.red : T.amber;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        {[
          { label: "Trend Direction", value: momentum, color: trendColor },
          { label: "Total Growth Rate", value: `${growthRate.toFixed(1)}%`, color: growthRate >= 0 ? T.green : T.red },
          { label: "Revenue Volatility", value: `${volatility.toFixed(1)}%`, color: volatility > 30 ? T.red : volatility > 15 ? T.amber : T.green },
          { label: "Avg Period Revenue", value: fmt(meanRevenue), color: T.teal },
          { label: "Slope (per period)", value: fmt(Math.abs(slope)), color: T.purple },
          { label: "Periods Analyzed", value: historical.length, color: T.amber },
        ].map(k => (<div key={k.label} className="kpi-card"><div style={{ fontSize: 10, color: T.textDim, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>{k.label}</div><div style={{ fontSize: 20, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div></div>))}
      </div>

      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 24 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Revenue Forecast — 6 Period Projection</div>
        <div style={{ fontSize: 12, color: T.textDim, marginBottom: 20 }}>Historical trend (amber) with linear regression forecast (purple). Shaded area = confidence interval.</div>
        <ForecastLineChart historical={historical} forecast={forecast} height={280} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 16 }}>Forecast Periods</div>
          {forecast.map((f, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderBottom: `1px solid ${T.border}30` }}>
              <span style={{ fontSize: 13, color: T.purple, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>{f.label}</span>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 14, color: T.text, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>{fmt(f.predicted)}</div>
                <div style={{ fontSize: 10, color: T.textDim }}>Range: {fmt(f.lower)} – {fmt(f.upper)}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 16 }}>Forecast Insights</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ padding: "14px 16px", background: `${trendColor}10`, border: `1px solid ${trendColor}30`, borderRadius: 10 }}>
              <div style={{ fontSize: 11, color: trendColor, fontWeight: 700, marginBottom: 4 }}>MOMENTUM</div>
              <div style={{ fontSize: 13, color: T.text }}>{momentum} trend with {Math.abs(growthRate).toFixed(1)}% total growth over {historical.length} periods.</div>
            </div>
            <div style={{ padding: "14px 16px", background: `${T.purple}10`, border: `1px solid ${T.purple}30`, borderRadius: 10 }}>
              <div style={{ fontSize: 11, color: T.purple, fontWeight: 700, marginBottom: 4 }}>VOLATILITY</div>
              <div style={{ fontSize: 13, color: T.text }}>Revenue volatility is {volatility.toFixed(1)}% — {volatility > 30 ? "high risk, wide confidence bands" : volatility > 15 ? "moderate, watch seasonal patterns" : "low, forecasts are reliable"}.</div>
            </div>
            <div style={{ padding: "14px 16px", background: `${T.teal}10`, border: `1px solid ${T.teal}30`, borderRadius: 10 }}>
              <div style={{ fontSize: 11, color: T.teal, fontWeight: 700, marginBottom: 4 }}>NEXT PERIOD</div>
              <div style={{ fontSize: 13, color: T.text }}>Predicted next period: {fmt(forecast[0]?.predicted || 0)} (range {fmt(forecast[0]?.lower || 0)} – {fmt(forecast[0]?.upper || 0)}).</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

// ─── Fraud Detection Dashboard ─────────────────────────────────
const FraudDashboard = memo(function FraudDashboard({ rows, report, financial }) {
  const fraud = useMemo(() => computeFraudSignals(rows, report, financial), [rows, report, financial]);
  const riskColor = fraud.riskRate > 10 ? T.red : fraud.riskRate > 5 ? T.amber : T.green;
  const { cols } = financial;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        {[
          { label: "Flagged Records", value: fraud.totalFlagged, color: fraud.totalFlagged > 0 ? T.red : T.green },
          { label: "Risk Rate", value: `${fraud.riskRate.toFixed(1)}%`, color: riskColor },
          { label: "High Risk", value: fraud.highRisk.length, color: fraud.highRisk.length > 0 ? T.red : T.green },
          { label: "Medium Risk", value: fraud.medRisk.length, color: fraud.medRisk.length > 0 ? T.amber : T.green },
          { label: "Total Records", value: fraud.totalRows.toLocaleString(), color: T.teal },
          { label: "Clean Records", value: (fraud.totalRows - fraud.totalFlagged).toLocaleString(), color: T.green },
        ].map(k => (<div key={k.label} className="kpi-card"><div style={{ fontSize: 10, color: T.textDim, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>{k.label}</div><div style={{ fontSize: 22, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div></div>))}
      </div>

      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Risk Overview</div>
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 16 }}>
          <GaugeChart value={Math.min(100, fraud.riskRate * 5)} max={100} label="Risk" color={riskColor} size={140} />
          <div style={{ flex: 1 }}>
            {[["High Risk", fraud.highRisk.length, T.red], ["Medium Risk", fraud.medRisk.length, T.amber], ["Clean", fraud.totalRows - fraud.totalFlagged, T.green]].map(([label, count, color]) => (
              <div key={label} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: T.textMid }}>{label}</span>
                  <span style={{ fontSize: 12, color, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>{count.toLocaleString()}</span>
                </div>
                <div style={{ height: 6, background: T.border, borderRadius: 3 }}>
                  <div style={{ height: "100%", width: `${(count / fraud.totalRows) * 100}%`, background: color, borderRadius: 3, transition: "width 0.8s ease" }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {fraud.highRisk.length > 0 && (
        <div style={{ background: T.bg1, border: `1px solid ${T.red}40`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: T.red, marginBottom: 4 }}>🚨 High Risk Transactions</div>
          <div style={{ fontSize: 11, color: T.textDim, marginBottom: 16 }}>Records with anomaly scores ≥ 50 — recommend manual review</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {fraud.highRisk.slice(0, 8).map((item, i) => (
              <div key={i} style={{ padding: "12px 16px", background: `${T.red}08`, border: `1px solid ${T.red}25`, borderRadius: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontFamily: "'IBM Plex Mono', monospace", color: T.textMid }}>Row #{item.idx + 1}</span>
                  <span style={{ fontSize: 12, color: T.red, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>Risk Score: {item.score}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {item.flags.map((flag, fi) => (<span key={fi} style={{ fontSize: 11, padding: "2px 8px", background: `${T.red}15`, border: `1px solid ${T.red}30`, borderRadius: 8, color: T.red }}>{flag}</span>))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {fraud.totalFlagged === 0 && (
        <div style={{ background: `${T.green}10`, border: `1px solid ${T.green}30`, borderRadius: 14, padding: 32, textAlign: "center" }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>✅</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.green, marginBottom: 8 }}>No Fraud Signals Detected</div>
          <div style={{ fontSize: 13, color: T.textDim }}>All {rows.length.toLocaleString()} records passed anomaly checks. Continue monitoring as new data arrives.</div>
        </div>
      )}
    </div>
  );
});

// ─── AI Insights Panel ─────────────────────────────────────────
function AIInsightsPanel({ headers, rows, report }) {
  const [state, setState] = useState("idle");
  const [result, setResult] = useState(null);
  const [streaming, setStreaming] = useState("");

  const run = async () => {
    setState("loading"); setStreaming(""); setResult(null);
    const numericCols = Object.entries(report.columns).filter(([, c]) => c.isNumeric).map(([k]) => k);
    const catCols = Object.entries(report.columns).filter(([, c]) => !c.isNumeric).map(([k]) => k);
    const statsSnippet = numericCols.slice(0, 6).map(col => { const s = report.columns[col].stats; return `${col}: mean=${s.mean}, std=${s.std}, min=${s.min}, max=${s.max}, outliers=${s.outliers}`; }).join("\n");
    const catSnippet = catCols.slice(0, 4).map(col => { const top = report.columns[col].stats.topCategories?.slice(0, 3).map(([v, c]) => `${v}(${c})`).join(", ") || ""; return `${col}: top values — ${top}`; }).join("\n");
    const prompt = `You are a senior data analyst. Analyse this dataset and produce a structured JSON report.\n\nDATASET SUMMARY:\n- Rows: ${rows.length} | Columns: ${headers.length}\n- Numeric: ${numericCols.join(", ") || "none"}\n- Categorical: ${catCols.join(", ") || "none"}\n- Missing rate: ${Object.values(report.columns).reduce((s, c) => s + c.missingPct, 0).toFixed(1)}% avg\n- Duplicates: ${report.duplicates}\n- Quality: ${report.qualityScore}/100\n\nNUMERIC STATS:\n${statsSnippet || "None"}\n\nCATEGORICAL:\n${catSnippet || "None"}\n\nRespond with ONLY valid JSON:\n{"executive_summary":"...","quality_assessment":"...","key_findings":["..."],"anomalies":["..."],"recommendations":["..."],"business_narrative":"..."}`;
    try {
      const resp = await fetch(ANTHROPIC_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1000, stream: true, messages: [{ role: "user", content: prompt }] }) });
      const reader = resp.body.getReader(); const decoder = new TextDecoder(); let full = "";
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        const chunk = decoder.decode(value);
        chunk.split("\n").filter(l => l.startsWith("data: ")).forEach(line => {
          const d = line.slice(6); if (d === "[DONE]") return;
          try { const evt = JSON.parse(d); if (evt.type === "content_block_delta" && evt.delta?.text) { full += evt.delta.text; setStreaming(full); } } catch {}
        });
      }
      const clean = full.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      setResult(JSON.parse(clean)); setState("done");
    } catch { setState("error"); }
  };

  return (
    <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, overflow: "hidden" }} className="fade-in">
      <div style={{ padding: "18px 24px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: T.purple, boxShadow: `0 0 8px ${T.purple}` }} />
          <span style={{ fontWeight: 700, fontSize: 15 }}>AI Insights</span>
          <span style={{ fontSize: 11, color: T.textDim, background: T.bg2, padding: "2px 8px", borderRadius: 20 }}>claude-sonnet</span>
        </div>
        {state === "idle" && <button onClick={run} style={{ background: T.amber, color: "#000", border: "none", borderRadius: 8, padding: "8px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Generate Insights</button>}
        {state === "loading" && <Loader text="Analysing with Claude…" />}
        {(state === "done" || state === "error") && <button onClick={run} style={{ background: T.bg2, color: T.textMid, border: `1px solid ${T.border}`, borderRadius: 8, padding: "6px 14px", fontSize: 12, cursor: "pointer" }}>Regenerate</button>}
      </div>
      <div style={{ padding: "20px 24px" }}>
        {state === "idle" && <div style={{ textAlign: "center", padding: "32px 0", color: T.textDim, fontSize: 14 }}><div style={{ fontSize: 32, marginBottom: 12 }}>✦</div>Click "Generate Insights" to get AI-powered analysis.</div>}
        {state === "loading" && streaming && <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: T.textMid, whiteSpace: "pre-wrap", lineHeight: 1.6, opacity: 0.7 }}>{streaming}</div>}
        {state === "error" && <div style={{ color: T.red, fontSize: 13 }}>Failed to connect. Please check your API key configuration.</div>}
        {state === "done" && result && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ padding: "16px 20px", background: `${T.purple}15`, border: `1px solid ${T.purple}40`, borderRadius: 10 }}>
              <div style={{ fontSize: 11, color: T.purple, fontWeight: 700, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.1em" }}>Executive Summary</div>
              <p style={{ fontSize: 14, lineHeight: 1.7, color: T.text }}>{result.executive_summary}</p>
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.textMid, marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Key Findings</div>
              {result.key_findings?.map((f, i) => (
                <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 8 }}>
                  <div style={{ minWidth: 20, height: 20, background: T.amberGlow, border: `1px solid ${T.amber}50`, borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: T.amber, fontWeight: 700 }}>{i + 1}</div>
                  <p style={{ fontSize: 13, lineHeight: 1.6, color: T.text }}>{f}</p>
                </div>
              ))}
            </div>
            {result.anomalies?.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.textMid, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.08em" }}>Anomalies</div>
                {result.anomalies.map((a, i) => <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}><span style={{ color: T.red }}>⚠</span><span style={{ fontSize: 13, color: T.textMid }}>{a}</span></div>)}
              </div>
            )}
            <div style={{ padding: "16px 20px", background: `${T.teal}10`, border: `1px solid ${T.teal}30`, borderRadius: 10 }}>
              <div style={{ fontSize: 11, color: T.teal, fontWeight: 700, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.1em" }}>Recommendations</div>
              {result.recommendations?.map((r, i) => <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}><span style={{ color: T.teal, marginTop: 1 }}>→</span><span style={{ fontSize: 13, lineHeight: 1.6, color: T.text }}>{r}</span></div>)}
            </div>
            <p style={{ fontSize: 13, lineHeight: 1.8, color: T.textMid, fontStyle: "italic" }}>{result.business_narrative}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AI Chat Panel ─────────────────────────────────────────────
function AIChatPanel({ headers, rows, report, financial }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef();

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const systemContext = `You are an expert data analyst AI assistant embedded in VickysAI Analytics, an enterprise-grade AI-powered BI platform. You have full context of the loaded dataset:
- Rows: ${rows.length}, Columns: ${headers.length}
- Columns: ${headers.join(", ")}
- Numeric: ${Object.entries(report.columns).filter(([,c])=>c.isNumeric).map(([k])=>k).join(", ")||"none"}
- Categorical: ${Object.entries(report.columns).filter(([,c])=>!c.isNumeric).map(([k])=>k).join(", ")||"none"}
- Quality Score: ${report.qualityScore}/100, Duplicates: ${report.duplicates}
- Total Revenue: ${financial?.kpis?.totalRevenue ? "$"+Math.round(financial.kpis.totalRevenue).toLocaleString() : "N/A"}
- Total Profit: ${financial?.kpis?.totalProfit ? "$"+Math.round(financial.kpis.totalProfit).toLocaleString() : "N/A"}
- Profit Margin: ${financial?.kpis?.profitMargin ? financial.kpis.profitMargin.toFixed(1)+"%" : "N/A"}
Answer questions concisely and analytically. Be specific with numbers when possible.`;

  const send = async () => {
    if (!input.trim() || loading) return;
    const userMsg = { role: "user", content: input };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages); setInput(""); setLoading(true);
    try {
      const resp = await fetch(ANTHROPIC_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1000, system: systemContext, messages: newMessages }) });
      const data = await resp.json();
      setMessages(prev => [...prev, { role: "assistant", content: data.content?.[0]?.text || "Sorry, I couldn't process that." }]);
    } catch { setMessages(prev => [...prev, { role: "assistant", content: "Connection error. Please try again." }]); }
    setLoading(false);
  };

  const SUGGESTIONS = ["What are the top performing categories?", "Identify data quality issues", "What drives profit in this dataset?", "Summarize key trends", "Which region has highest revenue?", "What anomalies do you see?"];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: 540, background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, overflow: "hidden" }} className="fade-in">
      <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: T.green, animation: "pulse 2s infinite" }} />
        <span style={{ fontWeight: 700, fontSize: 15 }}>AI Data Assistant</span>
        <span style={{ fontSize: 11, color: T.textDim, background: T.bg2, padding: "2px 8px", borderRadius: 20 }}>claude-sonnet · context-aware</span>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
        {messages.length === 0 && (
          <div>
            <div style={{ fontSize: 13, color: T.textDim, marginBottom: 12 }}>Ask anything about your dataset:</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {SUGGESTIONS.map(s => (<button key={s} onClick={() => setInput(s)} style={{ padding: "6px 12px", background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 20, fontSize: 12, color: T.textMid, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>{s}</button>))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start" }}>
            <div style={{ maxWidth: "80%", padding: "10px 14px", borderRadius: m.role === "user" ? "12px 12px 4px 12px" : "12px 12px 12px 4px", background: m.role === "user" ? T.amberGlow : T.bg2, border: `1px solid ${m.role === "user" ? T.amber + "40" : T.border}`, fontSize: 13, lineHeight: 1.6, color: T.text, whiteSpace: "pre-wrap" }}>{m.content}</div>
          </div>
        ))}
        {loading && <div style={{ display: "flex" }}><div style={{ padding: "10px 14px", borderRadius: "12px 12px 12px 4px", background: T.bg2, border: `1px solid ${T.border}` }}><Loader text="Thinking…" /></div></div>}
        <div ref={bottomRef} />
      </div>
      <div style={{ padding: "12px 16px", borderTop: `1px solid ${T.border}`, display: "flex", gap: 8 }}>
        <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="Ask about your data… (Enter to send)" rows={2} />
        <button onClick={send} disabled={loading || !input.trim()} style={{ padding: "0 20px", background: input.trim() ? T.amber : T.bg3, color: input.trim() ? "#000" : T.textDim, border: "none", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: input.trim() ? "pointer" : "default", transition: "all 0.15s", flexShrink: 0 }}>↑</button>
      </div>
    </div>
  );
}

// ─── Operations Dashboard ──────────────────────────────────────
const OperationsDashboard = memo(function OperationsDashboard({ headers, rows, report, financial }) {
  const numericCols = useMemo(() => headers.filter(h => report.columns[h]?.isNumeric), [headers, report]);
  const catCols = useMemo(() => headers.filter(h => !report.columns[h]?.isNumeric), [headers, report]);
  const { cols } = financial;

  const efficiency = useMemo(() => {
    const r = {};
    catCols.slice(0, 3).forEach(cat => {
      const groups = {};
      rows.forEach(row => {
        const k = row[cat] || "?";
        if (!groups[k]) groups[k] = { total: 0, count: 0 };
        if (cols.salesCol) groups[k].total += Number(row[cols.salesCol]) || 0;
        groups[k].count++;
      });
      r[cat] = Object.entries(groups).sort((a, b) => b[1].total - a[1].total).slice(0, 8).map(([name, v]) => ({ name, avg: v.count > 0 ? v.total / v.count : 0, count: v.count, total: v.total }));
    });
    return r;
  }, [rows, catCols, cols.salesCol]);

  const columnHealthData = useMemo(() => numericCols.map(col => {
    const info = report.columns[col];
    const healthScore = Math.max(0, 100 - info.missingPct * 2 - (info.stats?.outliers || 0) * 2);
    return { name: col, healthScore, missing: info.missingPct, outliers: info.stats?.outliers || 0 };
  }), [numericCols, report]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        {[
          { label: "Total Columns", value: headers.length, color: T.teal },
          { label: "Numeric Cols", value: numericCols.length, color: T.blue },
          { label: "Categorical Cols", value: catCols.length, color: T.purple },
          { label: "Missing Cells", value: Object.values(report.columns).reduce((s, c) => s + c.missing, 0).toLocaleString(), color: T.amber },
          { label: "Outlier Columns", value: Object.values(report.columns).filter(c => c.isNumeric && (c.stats?.outliers || 0) > 0).length, color: T.orange },
          { label: "Data Completeness", value: `${(100 - Object.values(report.columns).reduce((s, c) => s + c.missingPct, 0) / Math.max(1, headers.length)).toFixed(1)}%`, color: T.green },
        ].map(k => (<div key={k.label} className="kpi-card"><div style={{ fontSize: 10, color: T.textDim, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.1em" }}>{k.label}</div><div style={{ fontSize: 22, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div></div>))}
      </div>

      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 24 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 16 }}>Column Health Monitor</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {columnHealthData.map(col => (
            <div key={col.name} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${T.border}30` }}>
              <div style={{ minWidth: 130, fontSize: 12, color: T.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{col.name}</div>
              <div style={{ flex: 1, height: 8, background: T.border, borderRadius: 4 }}>
                <div style={{ height: "100%", width: `${col.healthScore}%`, background: col.healthScore >= 80 ? T.green : col.healthScore >= 60 ? T.amber : T.red, borderRadius: 4, transition: "width 0.8s ease" }} />
              </div>
              <span style={{ fontSize: 11, fontFamily: "'IBM Plex Mono', monospace", color: col.healthScore >= 80 ? T.green : col.healthScore >= 60 ? T.amber : T.red, minWidth: 30 }}>{col.healthScore.toFixed(0)}</span>
              {col.missing > 0 && <span style={{ fontSize: 10, color: T.textDim }}>{col.missing}% null</span>}
              {col.outliers > 0 && <span style={{ fontSize: 10, padding: "1px 6px", background: `${T.orange}15`, color: T.orange, borderRadius: 8 }}>{col.outliers} outliers</span>}
            </div>
          ))}
        </div>
      </div>

      {Object.entries(efficiency).slice(0, 2).map(([cat, data]) => data.length > 0 && (
        <div key={cat} style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Performance by {cat}</div>
          <div style={{ fontSize: 11, color: T.textDim, marginBottom: 16 }}>Average revenue per transaction</div>
          <SVGBarChart data={data.map(d => ({ name: d.name, avg: Math.round(d.avg) }))} xKey="name" yKey="avg" color={T.cyan} height={200} horizontal={data.length > 5} />
        </div>
      ))}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════
// TOAST NOTIFICATION SYSTEM
// ═══════════════════════════════════════════════════════════════
const ToastContext = { listeners: [] };
function toast(msg, type = "success") {
  ToastContext.listeners.forEach(fn => fn({ msg, type, id: Date.now() + Math.random() }));
}
function ToastContainer() {
  const [toasts, setToasts] = useState([]);
  useEffect(() => {
    const fn = (t) => { setToasts(prev => [...prev, t]); setTimeout(() => setToasts(prev => prev.filter(x => x.id !== t.id)), 3500); };
    ToastContext.listeners.push(fn);
    return () => { ToastContext.listeners = ToastContext.listeners.filter(f => f !== fn); };
  }, []);
  const icons = { success: "✅", error: "❌", warning: "⚠", info: "ℹ" };
  const colors = { success: T.green, error: T.red, warning: T.amber, info: T.teal };
  if (!toasts.length) return null;
  return (
    <div style={{ position: "fixed", top: 68, right: 20, zIndex: 9999, display: "flex", flexDirection: "column", gap: 8 }}>
      {toasts.map(t => (
        <div key={t.id} className="fade-in" style={{ background: T.bg1, border: `1px solid ${colors[t.type] || T.border}`, borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10, minWidth: 260, boxShadow: `0 4px 20px ${colors[t.type] || T.border}30`, maxWidth: 360 }}>
          <span style={{ fontSize: 16 }}>{icons[t.type] || "ℹ"}</span>
          <span style={{ fontSize: 13, color: T.text, flex: 1 }}>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// DOWNLOAD MANAGER (blob-based, handles large files)
// ═══════════════════════════════════════════════════════════════
const DownloadManager = {
  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async exportCSV(headers, rows, filename = "export.csv") {
    try {
      const CHUNK = 5000;
      let csvParts = [headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(",")];
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        chunk.forEach(r => { csvParts.push(headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(",")); });
        await new Promise(r => setTimeout(r, 0)); // yield to UI
      }
      const blob = new Blob([csvParts.join("\n")], { type: "text/csv;charset=utf-8;" });
      this.downloadBlob(blob, filename);
      toast(`✅ CSV exported — ${rows.length.toLocaleString()} rows`, "success");
      return true;
    } catch (e) {
      toast("CSV export failed: " + e.message, "error");
      return false;
    }
  },
  async exportJSON(obj, filename = "export.json") {
    try {
      const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
      this.downloadBlob(blob, filename);
      toast("JSON exported successfully", "success");
      return true;
    } catch (e) {
      toast("JSON export failed: " + e.message, "error");
      return false;
    }
  },
  async exportExcel(headers, rows, filename = "export.csv") {
    // Pure CSV with Excel-compatible encoding (BOM for Excel on Windows)
    try {
      const CHUNK = 5000;
      let parts = ["\uFEFF" + headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(",")];
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        chunk.forEach(r => { parts.push(headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(",")); });
        await new Promise(r => setTimeout(r, 0));
      }
      const blob = new Blob([parts.join("\n")], { type: "text/csv;charset=utf-8;" });
      this.downloadBlob(blob, filename.replace(".csv", ".csv")); // Opens in Excel
      toast("Excel-compatible CSV exported (opens in Excel)", "success");
      return true;
    } catch (e) {
      toast("Excel export failed: " + e.message, "error");
      return false;
    }
  },
  async exportPDFReport(headers, rows, report, financial, kpis, aiSummary = null) {
    try {
      toast("Generating PDF report…", "info");
      const fmt = (v) => v >= 1e6 ? `$${(v/1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v/1e3).toFixed(1)}K` : `$${Math.round(v||0).toLocaleString()}`;
      const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
      const htmlContent = `<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<style>
  body{font-family:Arial,sans-serif;margin:0;padding:40px;background:#fff;color:#111;font-size:13px}
  h1{font-size:28px;margin-bottom:4px;color:#0D1424}
  .sub{color:#666;font-size:12px;margin-bottom:32px}
  h2{font-size:16px;margin:28px 0 12px;color:#111;border-bottom:2px solid #F59E0B;padding-bottom:6px}
  .kpi-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:24px}
  .kpi{background:#f8f8f8;border:1px solid #ddd;border-radius:8px;padding:14px 16px}
  .kpi-label{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px}
  .kpi-val{font-size:22px;font-weight:700;color:#0D1424;font-family:monospace}
  .insight{background:#fffbeb;border:1px solid #F59E0B40;border-radius:8px;padding:14px 16px;margin-bottom:12px}
  .insight-label{font-size:10px;font-weight:700;text-transform:uppercase;color:#B45309;margin-bottom:4px}
  .risk{background:#fff5f5;border:1px solid #EF444440;border-radius:8px;padding:12px 16px;margin-bottom:8px}
  .finding{padding:6px 0;border-bottom:1px solid #f0f0f0;font-size:12px}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th{background:#f4f4f4;border:1px solid #ddd;padding:7px 10px;text-align:left;font-weight:700}
  td{border:1px solid #eee;padding:6px 10px}
  tr:nth-child(even){background:#fafafa}
  .footer{margin-top:40px;padding-top:16px;border-top:1px solid #eee;font-size:10px;color:#aaa;text-align:center}
  @media print{body{margin:0}}
</style></head><body>
<h1>VickysAI Analytics — Enterprise Report</h1>
<div class="sub">Generated ${date} · Dataset: ${rows.length.toLocaleString()} rows, ${headers.length} columns · Quality Score: ${report.qualityScore}/100</div>
<h2>Executive KPIs</h2>
<div class="kpi-grid">
  ${kpis.map(k => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-val">${k.value}</div></div>`).join("")}
</div>
${aiSummary ? `<h2>AI Executive Summary</h2><div class="insight"><div class="insight-label">AI Analysis</div><p style="margin:0;line-height:1.7">${aiSummary}</p></div>` : ""}
<h2>Financial Overview</h2>
<div class="kpi-grid">
  <div class="kpi"><div class="kpi-label">Total Revenue</div><div class="kpi-val">${fmt(financial?.kpis?.totalRevenue||0)}</div></div>
  <div class="kpi"><div class="kpi-label">Total Profit</div><div class="kpi-val">${fmt(financial?.kpis?.totalProfit||0)}</div></div>
  <div class="kpi"><div class="kpi-label">Profit Margin</div><div class="kpi-val">${(financial?.kpis?.profitMargin||0).toFixed(1)}%</div></div>
  <div class="kpi"><div class="kpi-label">Gross Margin</div><div class="kpi-val">${(financial?.kpis?.grossMargin||0).toFixed(1)}%</div></div>
  <div class="kpi"><div class="kpi-label">ROI Estimate</div><div class="kpi-val">${(financial?.kpis?.roiEstimate||0).toFixed(1)}%</div></div>
  <div class="kpi"><div class="kpi-label">Transactions</div><div class="kpi-val">${(financial?.kpis?.transactionCount||0).toLocaleString()}</div></div>
</div>
<h2>Top Categories</h2>
<table><tr><th>Category</th><th>Revenue</th><th>Profit</th><th>Transactions</th></tr>
${Object.entries(financial?.byCategory||{}).sort((a,b)=>b[1].revenue-a[1].revenue).slice(0,10).map(([cat,v])=>`<tr><td>${cat}</td><td>${fmt(v.revenue)}</td><td>${fmt(v.profit)}</td><td>${v.count.toLocaleString()}</td></tr>`).join("")}
</table>
<h2>Top Regions</h2>
<table><tr><th>Region</th><th>Revenue</th><th>Profit</th><th>Transactions</th></tr>
${Object.entries(financial?.byRegion||{}).sort((a,b)=>b[1].revenue-a[1].revenue).slice(0,8).map(([reg,v])=>`<tr><td>${reg}</td><td>${fmt(v.revenue)}</td><td>${fmt(v.profit)}</td><td>${v.count.toLocaleString()}</td></tr>`).join("")}
</table>
<h2>Data Quality Report</h2>
<table><tr><th>Column</th><th>Type</th><th>Missing %</th><th>Outliers</th></tr>
${headers.map(h=>{const c=report.columns[h];return `<tr><td>${h}</td><td>${c.dtype}</td><td>${c.missingPct}%</td><td>${c.stats?.outliers||0}</td></tr>`;}).join("")}
</table>
<div class="footer">VickysAI Analytics · Enterprise AI-Powered Business Intelligence · Confidential</div>
</body></html>`;
      const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
      this.downloadBlob(blob, `VickysAI_Report_${date.replace(/,/g,"").replace(/ /g,"_")}.html`);
      toast("PDF Report downloaded as HTML (open in browser → Print → Save as PDF)", "success");
      return true;
    } catch (e) {
      toast("Report generation failed: " + e.message, "error");
      return false;
    }
  },
  async exportAISummary(summaryText, filename = "ai_summary.txt") {
    try {
      const blob = new Blob([summaryText], { type: "text/plain;charset=utf-8" });
      this.downloadBlob(blob, filename);
      toast("AI Summary exported", "success");
      return true;
    } catch (e) {
      toast("AI Summary export failed", "error");
      return false;
    }
  }
};

// ═══════════════════════════════════════════════════════════════
// AI EXECUTIVE SUMMARY PANEL
// ═══════════════════════════════════════════════════════════════
function AIExecutiveSummaryPanel({ headers, rows, report, financial, file }) {
  const [state, setState] = useState("idle");
  const [result, setResult] = useState(null);
  const [streaming, setStreaming] = useState("");
  const [exportingPDF, setExportingPDF] = useState(false);

  const forecasts = useMemo(() => {
    try { return computeForecasts(financial, rows); } catch { return null; }
  }, [financial, rows]);
  const fraud = useMemo(() => {
    try { return computeFraudSignals(rows, report, financial); } catch { return null; }
  }, [rows, report, financial]);

  const fmt = (v) => v >= 1e6 ? `$${(v/1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v/1e3).toFixed(1)}K` : `$${Math.round(v||0).toLocaleString()}`;

  const run = async () => {
    setState("loading"); setStreaming(""); setResult(null);
    const { kpis, byCategory, byRegion, cols } = financial;
    const topCats = Object.entries(byCategory).sort((a,b)=>b[1].revenue-a[1].revenue).slice(0,5).map(([c,v])=>`${c}: ${fmt(v.revenue)} revenue, ${fmt(v.profit)} profit`).join("; ");
    const topRegs = Object.entries(byRegion).sort((a,b)=>b[1].revenue-a[1].revenue).slice(0,4).map(([r,v])=>`${r}: ${fmt(v.revenue)}`).join("; ");
    const prompt = `You are a senior enterprise business intelligence analyst generating an executive briefing for the C-suite. Analyze this dataset and produce a comprehensive JSON executive summary.

DATASET: ${file?.name || "uploaded file"} | ${rows.length.toLocaleString()} rows | ${headers.length} columns | Quality: ${report.qualityScore}/100

FINANCIAL KPIs:
- Total Revenue: ${fmt(kpis.totalRevenue)}
- Total Profit: ${fmt(kpis.totalProfit)}
- Profit Margin: ${kpis.profitMargin.toFixed(2)}%
- Gross Margin: ${kpis.grossMargin.toFixed(2)}%
- Total Cost: ${fmt(kpis.totalCost)}
- Total Quantity: ${kpis.totalQty.toLocaleString()}
- ROI Estimate: ${kpis.roiEstimate.toFixed(1)}%
- Transactions: ${kpis.transactionCount.toLocaleString()}

TOP CATEGORIES: ${topCats || "N/A"}
TOP REGIONS: ${topRegs || "N/A"}
FRAUD SIGNALS: ${fraud?.totalFlagged || 0} flagged records (${(fraud?.riskRate||0).toFixed(1)}% risk rate)
FORECAST: ${forecasts ? `${forecasts.momentum} trend, ${forecasts.growthRate.toFixed(1)}% growth, volatility ${forecasts.volatility.toFixed(1)}%` : "No time-series data"}
DATA QUALITY: ${report.duplicates} duplicates, ${Object.values(report.columns).filter(c=>c.missingPct>10).length} columns with >10% missing

Respond ONLY with valid JSON (no markdown):
{
  "executive_headline": "one bold sentence summary",
  "business_narrative": "2-3 paragraph executive narrative covering revenue health, profitability drivers, key risks, and strategic outlook",
  "kpi_insights": [{"metric":"...", "value":"...", "insight":"..."}],
  "top_opportunities": ["..."],
  "risk_alerts": ["..."],
  "fraud_assessment": "...",
  "forecast_outlook": "...",
  "strategic_recommendations": ["..."],
  "overall_health": "Excellent|Good|Fair|Needs Attention",
  "confidence_score": 85
}`;

    try {
      const resp = await fetch(ANTHROPIC_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1500, stream: true, messages: [{ role: "user", content: prompt }] }) });
      const reader = resp.body.getReader(); const decoder = new TextDecoder(); let full = "";
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        const chunk = decoder.decode(value);
        chunk.split("\n").filter(l => l.startsWith("data: ")).forEach(line => {
          const d = line.slice(6); if (d === "[DONE]") return;
          try { const evt = JSON.parse(d); if (evt.type === "content_block_delta" && evt.delta?.text) { full += evt.delta.text; setStreaming(full); } } catch {}
        });
      }
      const clean = full.replace(/```json\n?/g,"").replace(/```\n?/g,"").trim();
      const parsed = JSON.parse(clean);
      setResult(parsed); setState("done");
    } catch(e) {
      console.error(e); setState("error");
    }
  };

  const healthColor = (h) => ({ "Excellent": T.green, "Good": T.teal, "Fair": T.amber, "Needs Attention": T.red }[h] || T.textMid);

  const exportPDF = async () => {
    if (!result) return;
    setExportingPDF(true);
    const kpis = [
      { label: "Total Revenue", value: fmt(financial.kpis.totalRevenue) },
      { label: "Total Profit", value: fmt(financial.kpis.totalProfit) },
      { label: "Profit Margin", value: `${financial.kpis.profitMargin.toFixed(1)}%` },
      { label: "Transactions", value: financial.kpis.transactionCount.toLocaleString() },
      { label: "Data Quality", value: `${report.qualityScore}/100` },
      { label: "Overall Health", value: result.overall_health || "—" },
    ];
    const summaryText = `${result.executive_headline}\n\n${result.business_narrative}`;
    await DownloadManager.exportPDFReport(headers, rows, report, financial, kpis, summaryText);
    setExportingPDF(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      {/* Header */}
      <div style={{ background: `linear-gradient(135deg, ${T.bg1}, ${T.bg2})`, border: `1px solid ${T.amber}30`, borderRadius: 16, padding: "24px 28px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: T.amber, boxShadow: `0 0 10px ${T.amber}` }} />
            <span style={{ fontWeight: 700, fontSize: 18, letterSpacing: "-0.02em" }}>AI Executive Summary</span>
            <span style={{ fontSize: 11, color: T.textDim, background: T.bg0, padding: "2px 10px", borderRadius: 20, border: `1px solid ${T.border}` }}>claude-sonnet · enterprise</span>
          </div>
          <div style={{ fontSize: 13, color: T.textDim }}>Automated C-suite intelligence: revenue health, risks, opportunities, and strategic recommendations.</div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {state === "done" && (
            <button onClick={exportPDF} disabled={exportingPDF} style={{ padding: "8px 16px", background: T.bg2, color: T.amber, border: `1px solid ${T.amber}40`, borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>
              {exportingPDF ? "Generating…" : "↓ Export Report"}
            </button>
          )}
          {state !== "loading" ? (
            <button onClick={run} style={{ background: T.amber, color: "#000", border: "none", borderRadius: 8, padding: "10px 22px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              {state === "done" ? "↻ Regenerate" : "✦ Generate Executive Summary"}
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: T.textMid, fontSize: 13 }}>
              <div style={{ width: 16, height: 16, border: `2px solid ${T.border}`, borderTopColor: T.amber, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
              Generating with Claude…
            </div>
          )}
        </div>
      </div>

      {/* Quick KPI Snapshot */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
        {[
          { label: "Revenue", value: (() => { const v=financial.kpis.totalRevenue; return v>=1e6?`$${(v/1e6).toFixed(1)}M`:v>=1e3?`$${(v/1e3).toFixed(0)}K`:v?"$"+Math.round(v).toLocaleString():"—"; })(), color: T.teal },
          { label: "Profit", value: (() => { const v=financial.kpis.totalProfit; return v>=1e6?`$${(v/1e6).toFixed(1)}M`:v>=1e3?`$${(v/1e3).toFixed(0)}K`:v?"$"+Math.round(v).toLocaleString():"—"; })(), color: financial.kpis.totalProfit >= 0 ? T.green : T.red },
          { label: "Profit Margin", value: financial.kpis.profitMargin ? `${financial.kpis.profitMargin.toFixed(1)}%` : "—", color: financial.kpis.profitMargin >= 15 ? T.green : financial.kpis.profitMargin >= 5 ? T.amber : T.red },
          { label: "Transactions", value: financial.kpis.transactionCount.toLocaleString(), color: T.purple },
          { label: "Fraud Risk", value: fraud?.totalFlagged ? `${fraud.totalFlagged} flags` : "Clean", color: fraud?.totalFlagged ? T.red : T.green },
          { label: "Data Quality", value: `${report.qualityScore}/100`, color: report.qualityScore >= 80 ? T.green : report.qualityScore >= 60 ? T.amber : T.red },
          { label: "Trend", value: forecasts?.momentum || "N/A", color: forecasts?.slope > 0 ? T.green : forecasts?.slope < 0 ? T.red : T.amber },
          { label: "Growth", value: forecasts ? `${forecasts.growthRate.toFixed(1)}%` : "N/A", color: forecasts?.growthRate >= 0 ? T.green : T.red },
        ].map(k => (
          <div key={k.label} className="kpi-card">
            <div style={{ fontSize: 10, color: T.textDim, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.08em" }}>{k.label}</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: k.color, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Idle State */}
      {state === "idle" && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "48px 32px", textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 16 }}>✦</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>AI Executive Briefing</div>
          <div style={{ fontSize: 13, color: T.textDim, maxWidth: 460, margin: "0 auto 24px" }}>Click "Generate Executive Summary" to get a complete business intelligence briefing — including revenue analysis, profitability drivers, fraud assessment, forecast outlook, and strategic recommendations.</div>
          <button onClick={run} style={{ background: T.amber, color: "#000", border: "none", borderRadius: 10, padding: "12px 28px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>✦ Generate Now</button>
        </div>
      )}

      {/* Loading */}
      {state === "loading" && streaming && (
        <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "24px 28px" }}>
          <div style={{ fontSize: 11, color: T.textDim, marginBottom: 12, textTransform: "uppercase", letterSpacing: "0.1em" }}>Generating…</div>
          <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 12, color: T.textMid, whiteSpace: "pre-wrap", lineHeight: 1.7, opacity: 0.75, maxHeight: 200, overflow: "hidden" }}>{streaming.slice(-400)}</div>
        </div>
      )}

      {/* Error */}
      {state === "error" && (
        <div style={{ background: `${T.red}10`, border: `1px solid ${T.red}40`, borderRadius: 14, padding: 24, color: T.red, fontSize: 13 }}>
          ❌ Failed to generate executive summary. Please check API configuration and try again.
        </div>
      )}

      {/* Results */}
      {state === "done" && result && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Headline */}
          <div style={{ background: `linear-gradient(135deg, ${T.amberGlow}, ${T.bg2})`, border: `1px solid ${T.amber}40`, borderRadius: 14, padding: "22px 28px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: T.amber, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8 }}>Executive Headline</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: T.text, lineHeight: 1.4 }}>{result.executive_headline}</div>
            </div>
            {result.overall_health && (
              <div style={{ padding: "10px 20px", borderRadius: 10, background: `${healthColor(result.overall_health)}20`, border: `1px solid ${healthColor(result.overall_health)}40`, textAlign: "center" }}>
                <div style={{ fontSize: 10, color: T.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 4 }}>Business Health</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: healthColor(result.overall_health) }}>{result.overall_health}</div>
                {result.confidence_score && <div style={{ fontSize: 10, color: T.textDim }}>{result.confidence_score}% confidence</div>}
              </div>
            )}
          </div>

          {/* Narrative */}
          <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "22px 28px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: T.textMid, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 }}>Business Narrative</div>
            <p style={{ fontSize: 14, lineHeight: 1.85, color: T.text, whiteSpace: "pre-line" }}>{result.business_narrative}</p>
          </div>

          {/* Three-column: Opportunities, Risks, Recommendations */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
            {result.top_opportunities?.length > 0 && (
              <div style={{ background: `${T.green}0A`, border: `1px solid ${T.green}30`, borderRadius: 14, padding: "18px 20px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.green, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12 }}>📈 Growth Opportunities</div>
                {result.top_opportunities.map((o,i) => (
                  <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
                    <span style={{ color: T.green, fontSize: 14, lineHeight: 1.4 }}>→</span>
                    <span style={{ fontSize: 13, lineHeight: 1.5, color: T.text }}>{o}</span>
                  </div>
                ))}
              </div>
            )}
            {result.risk_alerts?.length > 0 && (
              <div style={{ background: `${T.red}0A`, border: `1px solid ${T.red}30`, borderRadius: 14, padding: "18px 20px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.red, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12 }}>⚠ Risk Alerts</div>
                {result.risk_alerts.map((r,i) => (
                  <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
                    <span style={{ color: T.red, fontSize: 14, lineHeight: 1.4 }}>!</span>
                    <span style={{ fontSize: 13, lineHeight: 1.5, color: T.text }}>{r}</span>
                  </div>
                ))}
              </div>
            )}
            {result.strategic_recommendations?.length > 0 && (
              <div style={{ background: `${T.purple}0A`, border: `1px solid ${T.purple}30`, borderRadius: 14, padding: "18px 20px" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: T.purple, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 12 }}>🎯 Recommendations</div>
                {result.strategic_recommendations.map((r,i) => (
                  <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
                    <span style={{ color: T.purple, fontWeight: 700, minWidth: 16 }}>{i+1}.</span>
                    <span style={{ fontSize: 13, lineHeight: 1.5, color: T.text }}>{r}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Forecast + Fraud Row */}
          {(result.forecast_outlook || result.fraud_assessment) && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              {result.forecast_outlook && (
                <div style={{ background: `${T.teal}0A`, border: `1px solid ${T.teal}30`, borderRadius: 14, padding: "18px 20px" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.teal, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>📡 Forecast Outlook</div>
                  <p style={{ fontSize: 13, lineHeight: 1.7, color: T.text, margin: 0 }}>{result.forecast_outlook}</p>
                </div>
              )}
              {result.fraud_assessment && (
                <div style={{ background: `${T.amber}0A`, border: `1px solid ${T.amber}30`, borderRadius: 14, padding: "18px 20px" }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T.amber, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 10 }}>🛡 Fraud Assessment</div>
                  <p style={{ fontSize: 13, lineHeight: 1.7, color: T.text, margin: 0 }}>{result.fraud_assessment}</p>
                </div>
              )}
            </div>
          )}

          {/* KPI Insights */}
          {result.kpi_insights?.length > 0 && (
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "20px 24px" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.textMid, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 14 }}>KPI Deep Dive</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
                {result.kpi_insights.map((k,i) => (
                  <div key={i} style={{ background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 10, padding: "12px 14px" }}>
                    <div style={{ fontSize: 11, color: T.textDim, marginBottom: 3 }}>{k.metric}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: T.amber, fontFamily: "'IBM Plex Mono', monospace", marginBottom: 4 }}>{k.value}</div>
                    <div style={{ fontSize: 12, color: T.textMid, lineHeight: 1.4 }}>{k.insight}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Export row */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button onClick={exportPDF} disabled={exportingPDF} style={{ padding: "9px 20px", background: T.bg2, border: `1px solid ${T.amber}40`, borderRadius: 8, color: T.amber, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>
              {exportingPDF ? "⏳ Generating…" : "↓ Export Full Report (HTML/PDF)"}
            </button>
            <button onClick={() => DownloadManager.exportAISummary(`VICKYSAI ANALYTICS — EXECUTIVE SUMMARY\n${"=".repeat(50)}\n\n${result.executive_headline}\n\n${result.business_narrative}\n\nGROWTH OPPORTUNITIES:\n${result.top_opportunities?.map((o,i)=>`${i+1}. ${o}`).join("\n")}\n\nRISK ALERTS:\n${result.risk_alerts?.join("\n")}\n\nSTRATEGIC RECOMMENDATIONS:\n${result.strategic_recommendations?.map((r,i)=>`${i+1}. ${r}`).join("\n")}\n\nFORECAST: ${result.forecast_outlook}\nFRAUD: ${result.fraud_assessment}\n\nGenerated by VickysAI Analytics on ${new Date().toLocaleDateString()}`, "ai_executive_summary.txt")} style={{ padding: "9px 20px", background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 8, color: T.textMid, fontSize: 12, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>
              ↓ Export Summary (TXT)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Enhanced Export Panel ──────────────────────────────────────
const ExportPanel = memo(function ExportPanel({ headers, rows, report, financial, file }) {
  const [loading, setLoading] = useState({});
  const setLoad = (id, v) => setLoading(prev => ({ ...prev, [id]: v }));
  const fname = (file?.name?.replace(/\.csv$/i, "") || "data");

  const run = async (id, fn) => {
    setLoad(id, true);
    await fn();
    setLoad(id, false);
  };

  const kpis = [
    { label: "Total Revenue", value: (() => { const v=financial.kpis.totalRevenue; return v>=1e6?`$${(v/1e6).toFixed(2)}M`:v>=1e3?`$${(v/1e3).toFixed(1)}K`:v?"$"+Math.round(v).toLocaleString():"N/A"; })() },
    { label: "Total Profit", value: (() => { const v=financial.kpis.totalProfit; return v>=1e6?`$${(v/1e6).toFixed(2)}M`:v>=1e3?`$${(v/1e3).toFixed(1)}K`:v?"$"+Math.round(v).toLocaleString():"N/A"; })() },
    { label: "Profit Margin", value: `${(financial.kpis.profitMargin||0).toFixed(2)}%` },
    { label: "Transactions", value: financial.kpis.transactionCount.toLocaleString() },
    { label: "Data Quality", value: `${report.qualityScore}/100` },
  ];

  const exports = [
    { id: "full_csv", icon: "📄", label: "Full Dataset (CSV)", desc: `All ${rows.length.toLocaleString()} rows`, action: () => DownloadManager.exportCSV(headers, rows, `${fname}_full.csv`) },
    { id: "clean_csv", icon: "✨", label: "Cleaned Dataset (CSV)", desc: "Duplicates removed", action: () => {
      const seen = new Set();
      const clean = rows.filter(r => { const k = JSON.stringify(r); return seen.has(k) ? false : !!seen.add(k); });
      return DownloadManager.exportCSV(headers, clean, `${fname}_cleaned.csv`);
    }},
    { id: "excel", icon: "📊", label: "Excel Export (CSV)", desc: "UTF-8 BOM for Excel compatibility", action: () => DownloadManager.exportExcel(headers, rows, `${fname}_excel.csv`) },
    { id: "numeric_csv", icon: "🔢", label: "Numeric Columns (CSV)", desc: "Numeric data only", action: () => {
      const numCols = headers.filter(h => report.columns[h]?.isNumeric);
      return DownloadManager.exportCSV(numCols, rows.map(r => Object.fromEntries(numCols.map(h => [h, r[h]]))), `${fname}_numeric.csv`);
    }},
    { id: "filtered_csv", icon: "🔍", label: "Filtered Data (CSV)", desc: "No missing values, de-duplicated", action: () => {
      const seen = new Set();
      const filtered = rows.filter(r => {
        const hasMissing = headers.some(h => r[h] === "" || r[h] === null || r[h] === undefined || r[h] === "NA" || r[h] === "N/A");
        if (hasMissing) return false;
        const k = JSON.stringify(r);
        return seen.has(k) ? false : !!seen.add(k);
      });
      return DownloadManager.exportCSV(headers, filtered, `${fname}_filtered.csv`);
    }},
    { id: "kpi_json", icon: "💰", label: "Financial KPIs (JSON)", desc: "Revenue, profit, margins", action: () => DownloadManager.exportJSON(financial.kpis, `${fname}_kpis.json`) },
    { id: "quality_json", icon: "🏥", label: "Quality Report (JSON)", desc: "Full data quality analysis", action: () => DownloadManager.exportJSON({ qualityScore: report.qualityScore, duplicates: report.duplicates, columns: report.columns }, `${fname}_quality.json`) },
    { id: "category_json", icon: "📦", label: "Category Summary (JSON)", desc: "Group-level aggregations", action: () => DownloadManager.exportJSON({ byCategory: financial.byCategory, byRegion: financial.byRegion, byDate: financial.byDate }, `${fname}_categories.json`) },
    { id: "pdf_report", icon: "📋", label: "Full PDF Report (HTML)", desc: "Open in browser → Print → PDF", action: () => DownloadManager.exportPDFReport(headers, rows, report, financial, kpis) },
    { id: "full_report_json", icon: "🗃", label: "Complete Report (JSON)", desc: "All analytics data combined", action: () => DownloadManager.exportJSON({ dataset: { filename: file?.name, rows: rows.length, columns: headers.length }, quality: { score: report.qualityScore, duplicates: report.duplicates }, financialKPIs: financial.kpis, byCategory: financial.byCategory, byRegion: financial.byRegion, columns: report.columns }, `${fname}_full_report.json`) },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }} className="fade-in">
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "20px 24px" }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Enterprise Export Center</div>
        <div style={{ fontSize: 12, color: T.textDim, marginBottom: 20 }}>All exports use chunked async processing for large datasets. CSV exports open in Excel automatically.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
          {exports.map(e => (
            <button key={e.id} onClick={() => run(e.id, e.action)} disabled={!!loading[e.id]} style={{ display: "flex", alignItems: "center", gap: 14, padding: "16px 18px", background: loading[e.id] ? `${T.amber}10` : T.bg2, border: `1px solid ${loading[e.id] ? T.amber + "50" : T.border}`, borderRadius: 10, cursor: loading[e.id] ? "wait" : "pointer", textAlign: "left", transition: "all 0.15s", fontFamily: "'Syne', sans-serif", opacity: loading[e.id] ? 0.8 : 1 }} onMouseOver={ev => { if (!loading[e.id]) ev.currentTarget.style.borderColor = T.amber; }} onMouseOut={ev => { if (!loading[e.id]) ev.currentTarget.style.borderColor = T.border; }}>
              <span style={{ fontSize: 22 }}>{loading[e.id] ? "⏳" : e.icon}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: T.text }}>{e.label}</div>
                <div style={{ fontSize: 11, color: T.textDim }}>{loading[e.id] ? "Preparing download…" : e.desc}</div>
              </div>
              <span style={{ color: loading[e.id] ? T.amber : T.textDim, fontSize: 16 }}>{loading[e.id] ? "…" : "↓"}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Dataset summary */}
      <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: "20px 24px" }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Export Summary</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10 }}>
          {[
            { label: "Total Rows", value: rows.length.toLocaleString() },
            { label: "Columns", value: headers.length },
            { label: "File", value: file?.name || "upload" },
            { label: "Quality Score", value: `${report.qualityScore}/100` },
            { label: "Duplicates", value: report.duplicates },
            { label: "Missing Cells", value: Object.values(report.columns).reduce((s,c)=>s+c.missing,0).toLocaleString() },
          ].map(k => (
            <div key={k.label} style={{ background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 14px" }}>
              <div style={{ fontSize: 10, color: T.textDim, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 3 }}>{k.label}</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: T.text, fontFamily: "'IBM Plex Mono', monospace" }}>{k.value}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

// ─── Column Card & Distribution ────────────────────────────────
const ColumnCard = memo(function ColumnCard({ col, info }) {
  const barData = !info.isNumeric ? info.stats.topCategories?.map(([label, value]) => ({ label, value })) : null;
  const severityColor = info.missingPct > 40 ? T.red : info.missingPct > 15 ? T.amber : T.green;
  return (
    <div style={{ background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 10, padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: T.text, marginBottom: 3 }}>{col}</div>
          <span style={{ fontSize: 10, padding: "2px 8px", borderRadius: 12, background: info.isNumeric ? `${T.teal}20` : `${T.purple}20`, color: info.isNumeric ? T.teal : T.purple, fontFamily: "'IBM Plex Mono', monospace" }}>{info.dtype}</span>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 12, color: severityColor, fontFamily: "'IBM Plex Mono', monospace" }}>{info.missingPct}% missing</div>
          <div style={{ fontSize: 10, color: T.textDim }}>{info.missing} nulls</div>
        </div>
      </div>
      {info.isNumeric && info.stats && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {[["mean", info.stats.mean], ["std", info.stats.std], ["min", info.stats.min], ["max", info.stats.max]].map(([k, v]) => (
            <div key={k} style={{ background: T.bg3, borderRadius: 6, padding: "6px 10px" }}>
              <div style={{ fontSize: 10, color: T.textDim }}>{k}</div>
              <div style={{ fontSize: 13, color: T.text, fontFamily: "'IBM Plex Mono', monospace" }}>{v != null ? Number(v).toLocaleString() : "—"}</div>
            </div>
          ))}
          {info.stats.outliers > 0 && (
            <div style={{ gridColumn: "1/-1", background: `${T.red}10`, border: `1px solid ${T.red}30`, borderRadius: 6, padding: "6px 10px", display: "flex", justifyContent: "space-between" }}>
              <span style={{ fontSize: 11, color: T.red }}>Outliers detected</span>
              <span style={{ fontSize: 12, color: T.red, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>{info.stats.outliers}</span>
            </div>
          )}
        </div>
      )}
      {!info.isNumeric && barData && (
        <div style={{ marginTop: 8 }}>
          <MiniBarChart data={barData} color={T.purple} />
          <div style={{ marginTop: 6 }}>
            {info.stats.topCategories?.slice(0, 3).map(([v, c]) => (
              <div key={v} style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: T.textDim, padding: "2px 0" }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 120 }}>{v}</span>
                <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: T.textMid }}>{c}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

// ═══════════════════════════════════════════════════════════════
// SIDEBAR NAVIGATION
// ═══════════════════════════════════════════════════════════════
const NAV = [
  { id: "overview", icon: "⬡", label: "Overview" },
  { id: "financial", icon: "💰", label: "Financial" },
  { id: "business", icon: "📈", label: "Business" },
  { id: "executive", icon: "✦", label: "AI Executive Summary" },
  { id: "forecasting", icon: "📡", label: "Forecasting" },
  { id: "fraud", icon: "🛡", label: "Fraud Detection" },
  { id: "operations", icon: "⚙", label: "Operations" },
  { id: "charts", icon: "🎨", label: "Chart Studio" },
  { id: "columns", icon: "⬛", label: "Columns" },
  { id: "correlation", icon: "⊕", label: "Correlation" },
  { id: "distribution", icon: "∿", label: "Distributions" },
  { id: "ai_insights", icon: "🔬", label: "AI Insights" },
  { id: "ai_chat", icon: "💬", label: "AI Copilot" },
  { id: "preview", icon: "⊞", label: "Data Preview" },
  { id: "export", icon: "↓", label: "Export" },
];

// ═══════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════
export default function DataLytics() {
  const [file, setFile] = useState(null);
  const [data, setData] = useState(null);
  const [report, setReport] = useState(null);
  const [financial, setFinancial] = useState(null);
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(false);
  const [selectedCol, setSelectedCol] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const processFile = useCallback(async (f) => {
    setLoading(true); setFile(f);
    await new Promise(r => setTimeout(r, 600));
    const text = await f.text();
    const parsed = parseCSV(text);
    if (parsed.error) { alert(parsed.error); setLoading(false); return; }
    const rep = analyzeDataFrame(parsed.headers, parsed.rows);
    const fin = computeFinancialMetrics(parsed.headers, parsed.rows, rep);
    setData(parsed); setReport(rep); setFinancial(fin);
    setSelectedCol(parsed.headers[0]);
    setLoading(false);
  }, []);

  const resetApp = () => { setFile(null); setData(null); setReport(null); setFinancial(null); setTab("overview"); };

  const fraudAlert = useMemo(() => {
    if (!data || !report || !financial) return null;
    const fraud = computeFraudSignals(data.rows, report, financial);
    return fraud.highRisk.length > 0 ? fraud.highRisk.length : null;
  }, [data, report, financial]);

  const renderContent = () => {
    if (!data || !report || !financial) return null;
    switch (tab) {
      case "overview": return (
        <div className="fade-in">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10, marginBottom: 24 }}>
            <StatCard label="Total Rows" value={data.rows.length.toLocaleString()} color={T.teal} />
            <StatCard label="Columns" value={data.headers.length} color={T.purple} />
            <StatCard label="Missing Cells" value={Object.values(report.columns).reduce((s, c) => s + c.missing, 0).toLocaleString()} color={T.amber} sub={`${(Object.values(report.columns).reduce((s, c) => s + c.missingPct, 0) / data.headers.length).toFixed(1)}% avg`} />
            <StatCard label="Duplicates" value={report.duplicates} color={report.duplicates > 0 ? T.red : T.green} />
            <StatCard label="Numeric" value={Object.values(report.columns).filter(c => c.isNumeric).length} color={T.teal} />
            <StatCard label="Outlier Cols" value={Object.values(report.columns).filter(c => c.isNumeric && c.stats?.outliers > 0).length} color={T.amber} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 16 }}>Data Quality Issues</div>
              {Object.entries(report.columns).filter(([, c]) => c.missingPct > 0 || (c.isNumeric && c.stats?.outliers > 0)).length === 0 ? (
                <div style={{ color: T.green, fontSize: 13 }}>✓ No significant issues detected</div>
              ) : Object.entries(report.columns).filter(([, c]) => c.missingPct > 0 || (c.isNumeric && c.stats?.outliers > 0)).slice(0, 8).map(([col, c]) => (
                <div key={col} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${T.border}30` }}>
                  <div><span style={{ fontSize: 12, color: T.text }}>{col}</span>{c.isNumeric && c.stats?.outliers > 0 && <span style={{ marginLeft: 8, fontSize: 10, color: T.red, background: `${T.red}15`, padding: "1px 6px", borderRadius: 8 }}>outliers</span>}</div>
                  <span style={{ fontSize: 11, color: c.missingPct > 20 ? T.red : T.amber, fontFamily: "'IBM Plex Mono', monospace" }}>{c.missingPct}% null</span>
                </div>
              ))}
            </div>
            <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 16 }}>Column Types</div>
              {[["Numeric", T.teal, Object.values(report.columns).filter(c => c.isNumeric).length], ["Categorical", T.purple, Object.values(report.columns).filter(c => !c.isNumeric).length]].map(([label, color, count]) => (
                <div key={label} style={{ marginBottom: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                    <span style={{ fontSize: 12, color: T.textMid }}>{label}</span>
                    <span style={{ fontSize: 12, color, fontFamily: "'IBM Plex Mono', monospace", fontWeight: 700 }}>{count} / {data.headers.length}</span>
                  </div>
                  <div style={{ height: 6, background: T.border, borderRadius: 3 }}>
                    <div style={{ height: "100%", width: `${(count / data.headers.length) * 100}%`, background: color, borderRadius: 3, transition: "width 1s ease" }} />
                  </div>
                </div>
              ))}
              <div style={{ marginTop: 20, fontSize: 13, fontWeight: 700, marginBottom: 12 }}>Detected Columns</div>
              <div style={{ fontSize: 12, color: T.textDim }}>
                {financial.cols.salesCol && <div style={{ marginBottom: 6, padding: "6px 10px", background: `${T.teal}10`, borderRadius: 6 }}>💰 Revenue: <strong style={{ color: T.teal }}>{financial.cols.salesCol}</strong></div>}
                {financial.cols.profitCol && <div style={{ marginBottom: 6, padding: "6px 10px", background: `${T.green}10`, borderRadius: 6 }}>📊 Profit: <strong style={{ color: T.green }}>{financial.cols.profitCol}</strong></div>}
                {financial.cols.categoryCol && <div style={{ marginBottom: 6, padding: "6px 10px", background: `${T.purple}10`, borderRadius: 6 }}>📦 Category: <strong style={{ color: T.purple }}>{financial.cols.categoryCol}</strong></div>}
                {financial.cols.regionCol && <div style={{ marginBottom: 6, padding: "6px 10px", background: `${T.amber}10`, borderRadius: 6 }}>🗺 Region: <strong style={{ color: T.amber }}>{financial.cols.regionCol}</strong></div>}
                {financial.cols.dateCol && <div style={{ padding: "6px 10px", background: `${T.blue}10`, borderRadius: 6 }}>📅 Date: <strong style={{ color: T.blue }}>{financial.cols.dateCol}</strong></div>}
              </div>
            </div>
          </div>
        </div>
      );
      case "financial": return <FinancialDashboard headers={data.headers} rows={data.rows} report={report} financial={financial} />;
      case "business": return <BusinessDashboard headers={data.headers} rows={data.rows} report={report} financial={financial} />;
      case "forecasting": return <ForecastDashboard financial={financial} rows={data.rows} />;
      case "fraud": return <FraudDashboard rows={data.rows} report={report} financial={financial} />;
      case "operations": return <OperationsDashboard headers={data.headers} rows={data.rows} report={report} financial={financial} />;
      case "charts": return <ChartStudio headers={data.headers} rows={data.rows} report={report} />;
      case "columns": return <div className="fade-in" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 }}>{data.headers.map(col => <ColumnCard key={col} col={col} info={report.columns[col]} rows={data.rows} />)}</div>;
      case "correlation": return (
        <div className="fade-in" style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 24 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Correlation Matrix (Pearson)</div>
          <div style={{ fontSize: 12, color: T.textDim, marginBottom: 20 }}>Teal = positive, Red = negative. Values range from -1 to +1.</div>
          <CorrelationHeatmap headers={data.headers} rows={data.rows} report={report} />
        </div>
      );
      case "distribution": return (
        <div className="fade-in">
          <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
            {data.headers.filter(h => report.columns[h]?.isNumeric).map(col => (
              <button key={col} onClick={() => setSelectedCol(col)} style={{ padding: "6px 14px", borderRadius: 20, border: `1px solid ${selectedCol === col ? T.amber : T.border}`, background: selectedCol === col ? T.amberGlow : "transparent", color: selectedCol === col ? T.amber : T.textMid, fontSize: 12, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>{col}</button>
            ))}
          </div>
          {selectedCol && report.columns[selectedCol]?.isNumeric ? (
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16 }}>
              <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{selectedCol} — Distribution</div>
                <div style={{ fontSize: 11, color: T.textDim, marginBottom: 16 }}>Histogram of {data.rows.filter(r => r[selectedCol] !== "").length.toLocaleString()} values</div>
                <DistributionChart col={selectedCol} rows={data.rows} />
              </div>
              <div style={{ background: T.bg1, border: `1px solid ${T.border}`, borderRadius: 14, padding: 20 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 14 }}>Statistics</div>
                {Object.entries(report.columns[selectedCol]?.stats || {}).filter(([k]) => !["topCategories", "unique"].includes(k)).map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: `1px solid ${T.border}30` }}>
                    <span style={{ fontSize: 12, color: T.textDim }}>{k}</span>
                    <span style={{ fontSize: 12, color: k === "outliers" && v > 0 ? T.red : T.text, fontFamily: "'IBM Plex Mono', monospace" }}>{typeof v === "number" ? v.toLocaleString() : v}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : <div style={{ color: T.textDim, fontSize: 13 }}>Select a numeric column to view distribution.</div>}
        </div>
      );
      case "ai_insights": return <AIInsightsPanel headers={data.headers} rows={data.rows} report={report} />;
      case "ai_chat": return <AIChatPanel headers={data.headers} rows={data.rows} report={report} financial={financial} />;
      case "preview": return (
        <div className="fade-in">
          <div style={{ fontSize: 12, color: T.textDim, marginBottom: 12 }}>Showing first 8 rows · {data.rows.length.toLocaleString()} total · {data.headers.length} columns</div>
          <DataTable headers={data.headers} rows={data.rows} />
        </div>
      );
      case "export": return <ExportPanel headers={data.headers} rows={data.rows} report={report} financial={financial} file={file} />;
      default: return null;
    }
  };

  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", background: T.bg0, fontFamily: "'Syne', sans-serif" }}>
        {/* Header */}
        <div style={{ background: T.bg1, borderBottom: `1px solid ${T.border}`, padding: "0 20px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 52, position: "sticky", top: 0, zIndex: 100 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {data && <button onClick={() => setSidebarOpen(v => !v)} style={{ background: "transparent", border: "none", color: T.textMid, cursor: "pointer", fontSize: 16, padding: "4px 6px" }}>☰</button>}
            <div style={{ width: 26, height: 26, background: `linear-gradient(135deg, ${T.amber}, ${T.orange})`, borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 900, color: "#000" }}>V</div>
            <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: "-0.02em" }}>VickysAI</span>
            <span style={{ fontSize: 10, color: T.amber, background: T.amberGlow, padding: "2px 8px", borderRadius: 12, border: `1px solid ${T.amber}30` }}>Analytics · v3.0</span>
            {data && <span style={{ fontSize: 10, color: T.green, background: `${T.green}15`, padding: "2px 8px", borderRadius: 12 }}>● {data.rows.length.toLocaleString()} rows</span>}
            {fraudAlert && <span className="alert-badge" style={{ fontSize: 10, color: T.red, background: `${T.red}15`, padding: "2px 8px", borderRadius: 12, cursor: "pointer" }} onClick={() => setTab("fraud")}>⚠ {fraudAlert} fraud alerts</span>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {data && <button onClick={resetApp} style={{ background: "transparent", border: `1px solid ${T.border}`, borderRadius: 8, padding: "5px 12px", fontSize: 12, color: T.textMid, cursor: "pointer", fontFamily: "'Syne', sans-serif" }}>← New File</button>}
            <div style={{ width: 28, height: 28, borderRadius: "50%", background: T.amberGlow, border: `1px solid ${T.amber}50`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: T.amber }}>U</div>
          </div>
        </div>

        {/* Upload */}
        {!data && !loading && (
          <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 24px" }} className="fade-in">
            <div style={{ textAlign: "center", marginBottom: 48 }}>
              <h1 style={{ fontSize: 48, fontWeight: 700, letterSpacing: "-0.04em", marginBottom: 16, background: `linear-gradient(135deg, ${T.text} 0%, ${T.amber} 60%, ${T.orange} 100%)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>VickysAI Analytics</h1>
              <p style={{ fontSize: 16, color: T.textDim, maxWidth: 540, margin: "0 auto 8px" }}>Upload a CSV and get instant financial analytics, AI executive summaries, forecasting, fraud detection, AI insights, 10+ chart types, and enterprise exports.</p>
              <p style={{ fontSize: 13, color: T.amber, opacity: 0.8 }}>Powered by Claude AI · Enterprise Intelligence Platform</p>
            </div>
            <UploadZone onFile={processFile} />
            <div style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 32, flexWrap: "wrap" }}>
              {["🔍 Auto data cleaning", "💰 Financial analytics", "🤖 AI Executive Summary", "📡 Forecasting engine", "🛡 Fraud detection", "📊 10+ Chart types", "💬 AI chat assistant", "📄 Enterprise exports"].map(f => (
                <span key={f} style={{ padding: "6px 14px", background: T.bg2, border: `1px solid ${T.border}`, borderRadius: 20, fontSize: 12, color: T.textMid }}>{f}</span>
              ))}
            </div>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="fade-in" style={{ textAlign: "center", padding: "120px 0" }}>
            <div style={{ width: 48, height: 48, border: `3px solid ${T.border}`, borderTopColor: T.amber, borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 24px" }} />
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Analysing your data…</div>
            <div style={{ fontSize: 13, color: T.textDim }}>Running financial engine · computing correlations · detecting anomalies</div>
          </div>
        )}

        {/* Main Dashboard */}
        {data && report && financial && !loading && (
          <div style={{ display: "flex", minHeight: "calc(100vh - 52px)" }}>
            {/* Sidebar */}
            {sidebarOpen && (
              <div style={{ width: 220, background: T.bg1, borderRight: `1px solid ${T.border}`, padding: "20px 12px", flexShrink: 0, position: "sticky", top: 52, height: "calc(100vh - 52px)", overflowY: "auto" }} className="slide-in">
                <div style={{ fontSize: 10, color: T.textDim, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 8, padding: "0 4px" }}>Navigation</div>
                {NAV.map(n => (
                  <div key={n.id} className={`sidebar-item ${tab === n.id ? "active" : ""}`} onClick={() => setTab(n.id)} style={{ position: "relative" }}>
                    <span style={{ fontSize: 14 }}>{n.icon}</span>
                    <span>{n.label}</span>
                    {n.id === "fraud" && fraudAlert && <span style={{ marginLeft: "auto", fontSize: 10, background: T.red, color: "#fff", borderRadius: 10, padding: "1px 6px" }}>{fraudAlert}</span>}
                  </div>
                ))}
                <div style={{ marginTop: 24, padding: "14px", background: T.bg2, borderRadius: 10, border: `1px solid ${T.border}` }}>
                  <div style={{ fontSize: 10, color: T.textDim, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em" }}>Dataset</div>
                  <div style={{ fontSize: 11, color: T.text, fontFamily: "'IBM Plex Mono', monospace", wordBreak: "break-all" }}>{file?.name}</div>
                  <div style={{ marginTop: 8, fontSize: 11, color: T.textMid }}>{data.rows.length.toLocaleString()} rows · {data.headers.length} cols</div>
                  <div style={{ marginTop: 12 }}><QualityBadge score={report.qualityScore} /></div>
                </div>
              </div>
            )}

            {/* Main Content */}
            <div style={{ flex: 1, padding: "28px 24px", minWidth: 0, overflowX: "hidden" }}>
              <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4, letterSpacing: "-0.02em" }}>
                {NAV.find(n => n.id === tab)?.icon} {NAV.find(n => n.id === tab)?.label}
              </div>
              <div style={{ fontSize: 12, color: T.textDim, marginBottom: 24 }}>
                {file?.name} · {data.rows.length.toLocaleString()} rows · {data.headers.length} columns · Quality {report.qualityScore}/100
              </div>
              {renderContent()}
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ borderTop: `1px solid ${T.border}`, padding: "14px 24px", textAlign: "center", fontSize: 11, color: T.textDim }}>
          VickysAI Analytics v3.0 · Enterprise AI-Powered BI Platform · Financial · Forecasting · Fraud Detection · Executive Summaries · AI Copilot
        </div>
      </div>
    </>
  );
}
