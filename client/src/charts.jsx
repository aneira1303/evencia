// Dependency-free SVG charts that follow the theme through CSS variables.
export function LineChart({ data, fmtY = (v) => v, height = 190 }) {
  if (!data.length) return <p className="empty">No data in this period.</p>;
  const W = 640, H = height, pad = { l: 8, r: 8, t: 14, b: 24 };
  const max = Math.max(1, ...data.map((d) => d.y)), x = (i) => pad.l + (data.length === 1 ? (W - pad.l - pad.r) / 2 : (i / (data.length - 1)) * (W - pad.l - pad.r));
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const pts = data.map((d, i) => `${x(i)},${y(d.y)}`), line = 'M' + pts.join('L'), area = `${line}L${x(data.length - 1)},${H - pad.b}L${x(0)},${H - pad.b}Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Trend chart">
      {[0, 0.5, 1].map((f) => <line key={f} x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} className="grid-line" />)}
      <path d={area} className="area" /><path d={line} className="line" />
      {data.map((d, i) => <circle key={i} cx={x(i)} cy={y(d.y)} r="3.5" className="dot"><title>{`${d.x}: ${fmtY(d.y)}`}</title></circle>)}
      <text x={pad.l} y={H - 6} className="axis">{data[0].x}</text><text x={W - pad.r} y={H - 6} textAnchor="end" className="axis">{data[data.length - 1].x}</text>
      <text x={W - pad.r} y={12} textAnchor="end" className="axis">{fmtY(max)}</text>
    </svg>
  );
}

export function Donut({ items }) {
  const total = items.reduce((n, i) => n + i.value, 0);
  if (!total) return <p className="empty">Nothing to show yet.</p>;
  const R = 52, C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label="Status breakdown">
        <g transform="rotate(-90 70 70)">{items.map((i) => { const len = (i.value / total) * C, el = <circle key={i.label} cx="70" cy="70" r={R} fill="none" stroke={i.color} strokeWidth="18" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} />; off += len; return el; })}</g>
        <text x="70" y="75" textAnchor="middle" className="donut-n">{total}</text>
      </svg>
      <ul className="legend">{items.map((i) => <li key={i.label}><span style={{ background: i.color }} />{i.label} <b>{i.value}</b></li>)}</ul>
    </div>
  );
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function Heatmap({ grid }) {
  const max = Math.max(1, ...grid.flat());
  const hours = [...Array(24).keys()].filter((h) => grid.some((r) => r[h]) || (h >= 8 && h <= 18));
  return (
    <div className="heat" style={{ gridTemplateColumns: `38px repeat(${hours.length}, 1fr)` }}>
      <span />{hours.map((h) => <span key={h} className="heat-h">{h % 3 === 0 ? h : ''}</span>)}
      {grid.map((row, d) => [<span key={'l' + d} className="heat-l">{DOW[d]}</span>, ...hours.map((h) => <span key={d + '-' + h} className="heat-c" title={`${DOW[d]} ${h}:00, ${row[h]} bookings`} style={{ '--a': row[h] / max }} />)])}
    </div>
  );
}

export const HBars = ({ items, fmt = (v) => v }) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return <div className="hbars">{items.map((i) => <div key={i.label} className="hb"><span>{i.label}</span><div><i style={{ width: `${(i.value / max) * 100}%` }} /></div><b>{fmt(i.value)}</b></div>)}</div>;
};
