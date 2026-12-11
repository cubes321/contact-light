// Strip-chart recorder: draws one telemetry trace panel onto a canvas.

const GREEN = '#6dff9a';
const GREEN_DIM = '#1f6b3a';
const GRID = '#12301d';
const LABEL = '#4fae72';
const FONT = "16px 'VT323', monospace";

/**
 * @param canvas
 * @param cfg {
 *   label, value,            header text, left and right
 *   time, count,             Float32Array of sample times and number of samples
 *   duration, playT,         full time span and current playhead (seconds)
 *   yMin, yMax,
 *   traces: [{ data, color?, dim?, dots?, scale? }],
 *   gaps: Float32Array,      optional; spans where it is NaN are shaded, to
 *                            show when a sensor was reporting nothing
 *   refLines: [{ y, color, label }],
 * }
 */
export function drawChart(canvas, cfg) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssW === 0 || cssH === 0) return;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const pad = { left: 46, right: 8, top: 20, bottom: 6 };
  const w = cssW - pad.left - pad.right;
  const h = cssH - pad.top - pad.bottom;
  const span = cfg.yMax - cfg.yMin || 1;
  const xOf = (t) => pad.left + (cfg.duration > 0 ? (t / cfg.duration) * w : 0);
  const yOf = (v) => pad.top + (1 - (v - cfg.yMin) / span) * h;

  // Grid and axis labels.
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.fillStyle = LABEL;
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const v = cfg.yMin + (span * i) / 4;
    const y = Math.round(yOf(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + w, y);
    ctx.stroke();
    // Short charts only have room for the top and bottom labels.
    if (i % 4 === 0 || (i === 2 && h >= 56)) ctx.fillText(formatTick(v), pad.left - 6, y);
  }
  for (let i = 0; i <= 8; i++) {
    const x = Math.round(pad.left + (w * i) / 8) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, pad.top + h);
    ctx.stroke();
  }

  // Header.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffb454';
  ctx.fillText(cfg.label, pad.left, 9);
  ctx.textAlign = 'right';
  ctx.fillStyle = GREEN;
  ctx.fillText(cfg.value ?? '', pad.left + w, 9);

  for (const line of cfg.refLines ?? []) {
    const y = Math.round(yOf(line.y)) + 0.5;
    ctx.strokeStyle = line.color;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = line.color;
    ctx.textAlign = 'right';
    ctx.fillText(line.label, pad.left + w - 2, y - 8);
  }

  if (!cfg.time || cfg.count < 2) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(pad.left, pad.top - 1, w, h + 2);
  ctx.clip();

  // Shade the stretches where the sensor had nothing to report.
  if (cfg.gaps) {
    ctx.fillStyle = 'rgba(255, 107, 90, 0.22)';
    let from = -1;
    for (let i = 0; i <= cfg.count; i++) {
      const out = i < cfg.count - 1 && Number.isNaN(cfg.gaps[i]);
      if (out && from < 0) from = i;
      if (!out && from >= 0) {
        const x0 = xOf(cfg.time[from]);
        ctx.fillRect(x0, pad.top, Math.max(1.5, xOf(cfg.time[Math.min(i, cfg.count - 1)]) - x0), h);
        from = -1;
      }
    }
  }

  // Lines first, then raw sensor readings on top so they are not hidden.
  const ordered = [...cfg.traces.filter((t) => !t.dots), ...cfg.traces.filter((t) => t.dots)];
  for (const trace of ordered) {
    const scale = trace.scale ?? 1;
    const color = trace.color ?? GREEN;
    if (trace.dots) {
      // Every other sample, up to the playhead. NaN readings draw nothing.
      ctx.fillStyle = color;
      for (let i = 0; i < cfg.count && cfg.time[i] <= cfg.playT; i += 2) {
        ctx.fillRect(xOf(cfg.time[i]) - 1, yOf(trace.data[i] * scale) - 1, 2, 2);
      }
      continue;
    }
    // The whole flight, dim, then the part already played, bright.
    strokeTrace(ctx, cfg, trace.data, scale, xOf, yOf, Infinity, trace.dim ?? GREEN_DIM, 1);
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    strokeTrace(ctx, cfg, trace.data, scale, xOf, yOf, cfg.playT, color, 1.6);
    ctx.shadowBlur = 0;
  }

  // Playhead.
  const px = Math.round(xOf(cfg.playT)) + 0.5;
  ctx.strokeStyle = '#eafff0';
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(px, pad.top);
  ctx.lineTo(px, pad.top + h);
  ctx.stroke();
  ctx.restore();
}

function strokeTrace(ctx, cfg, data, scale, xOf, yOf, untilT, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (let i = 0; i < cfg.count; i++) {
    if (cfg.time[i] > untilT) break;
    const x = xOf(cfg.time[i]);
    const y = yOf(data[i] * scale);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function formatTick(v) {
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(0);
  if (a === 0) return '0';
  return v.toFixed(1);
}

/** Map a pointer x position on a chart canvas to a time on the tape. */
export function chartTimeAt(canvas, clientX, duration) {
  const rect = canvas.getBoundingClientRect();
  const left = 46;
  const w = rect.width - left - 8;
  const fraction = (clientX - rect.left - left) / w;
  return Math.min(1, Math.max(0, fraction)) * duration;
}
