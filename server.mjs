import http from "node:http";
import { URL } from "node:url";

const PORT = Number(process.env.PORT || 3001);
const cache = new Map();
const TTL = 25000;
const intervalSeconds = { "5m": 300, "15m": 900 };

function json(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(value));
}
async function yahoo(symbol, tf) {
  const key = symbol + ":" + tf;
  const old = cache.get(key);
  if (old && Date.now() - old.at < TTL) return old.data;
  const period2 = Math.floor(Date.now() / 1000);
  const period1 = period2 - 7 * 86400;
  const u = new URL("https://query1.finance.yahoo.com/v8/finance/chart/XAUUSD=X");
  u.searchParams.set("period1", String(period1));
  u.searchParams.set("period2", String(period2));
  u.searchParams.set("interval", tf);
  u.searchParams.set("includePrePost", "true");
  const response = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 LiquidityMagnetTerminal/1.0" }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("Yahoo Finance HTTP " + response.status);
  const payload = await response.json();
  const result = payload.chart?.result?.[0];
  if (!result) throw new Error(payload.chart?.error?.description || "Yahoo Finance tidak mengembalikan data XAUUSD");
  const q = result.indicators?.quote?.[0] || {};
  const sec = intervalSeconds[tf];
  const candles = (result.timestamp || []).map((time, i) => ({
    time, open: q.open?.[i], high: q.high?.[i], low: q.low?.[i], close: q.close?.[i], volume: q.volume?.[i] ?? 0
  })).filter(c => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) && c.time + sec <= period2);
  const data = { symbol: "XAUUSD", timeframe: tf, source: "YAHOO_FINANCE_UNOFFICIAL", deltaSource: "PROXY", candles, fetchedAt: Date.now(), currency: result.meta?.currency || "USD" };
  cache.set(key, { at: Date.now(), data });
  return data;
}
async function binance(tf) {
  const key = "BTCUSDT:" + tf;
  const old = cache.get(key);
  if (old && Date.now() - old.at < TTL) return old.data;
  const u = new URL("https://api.binance.com/api/v3/klines");
  u.searchParams.set("symbol", "BTCUSDT");
  u.searchParams.set("interval", tf);
  u.searchParams.set("limit", "500");
  const response = await fetch(u, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("Binance HTTP " + response.status);
  const rows = await response.json();
  const sec = intervalSeconds[tf];
  const now = Math.floor(Date.now() / 1000);
  const candles = rows.map(r => ({ time: Math.floor(r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }))
    .filter(c => c.time + sec <= now);
  const data = { symbol: "BTCUSDT", timeframe: tf, source: "BINANCE_PUBLIC_REST", deltaSource: "PROXY", candles, fetchedAt: Date.now() };
  cache.set(key, { at: Date.now(), data });
  return data;
}
function analysis(candles) {
  if (candles.length < 30) return { supports: [], resistances: [], price: candles.at(-1)?.close ?? null };
  const last = candles.at(-1), tail = candles.slice(-120);
  const atr = tail.slice(-14).reduce((s, c) => s + c.high - c.low, 0) / Math.min(14, tail.length);
  const pivots = [];
  for (let i = 3; i < tail.length - 3; i++) {
    const c = tail[i], left = tail.slice(i - 3, i), right = tail.slice(i + 1, i + 4);
    if (left.every(x => c.low < x.low) && right.every(x => c.low <= x.low)) pivots.push({ price: c.low, kind: "support", time: c.time });
    if (left.every(x => c.high > x.high) && right.every(x => c.high >= x.high)) pivots.push({ price: c.high, kind: "resistance", time: c.time });
  }
  const merge = kind => {
    const levels = pivots.filter(p => p.kind === kind).sort((a,b) => Math.abs(a.price-last.close)-Math.abs(b.price-last.close));
    const out = [];
    for (const p of levels) if (!out.some(x => Math.abs(x.price-p.price) <= Math.max(atr*.35, last.close*.0004))) out.push(p);
    return out.slice(0, 8).sort((a,b) => a.price-b.price).map(p => ({ ...p, distance: Math.abs(p.price-last.close), score: Math.max(0, Math.min(100, Math.round(70 - 35*Math.abs(p.price-last.close)/Math.max(atr,1e-9)))) }));
  };
  return { price: last.close, atr, supports: merge("support"), resistances: merge("resistance"), lastCandleTime: last.time };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  if (url.pathname === "/health") return json(res, 200, { ok: true, service: "liquidity-magnet-terminal", time: Date.now() });
  if (url.pathname === "/api/market/status") return json(res, 200, { providers: { XAUUSD: "YAHOO_FINANCE_UNOFFICIAL", BTCUSDT: "BINANCE_PUBLIC_REST" }, timeframe: ["5m","15m"], updatedAt: Date.now() });
  const match = /^\/api\/market\/(XAUUSD|BTCUSDT)\/(candles|analysis)$/.exec(url.pathname);
  if (match) {
    const [, symbol, action] = match;
    const tf = url.searchParams.get("timeframe") || "5m";
    if (!intervalSeconds[tf]) return json(res, 400, { error: "timeframe must be 5m or 15m" });
    try {
      const data = symbol === "XAUUSD" ? await yahoo(symbol, tf) : await binance(tf);
      return json(res, 200, action === "candles" ? data : { ...data, analysis: analysis(data.candles) });
    } catch (e) { return json(res, 502, { symbol, timeframe: tf, error: e.message, source: symbol === "XAUUSD" ? "YAHOO_FINANCE_UNOFFICIAL" : "BINANCE_PUBLIC_REST" }); }
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
    return res.end(HTML);
  }
  return json(res, 404, { error: "Not found" });
});

const HTML = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Liquidity Magnet Terminal</title>
<script src="https://unpkg.com/lightweight-charts@4.2.2/dist/lightweight-charts.standalone.production.js"></script>
<style>
:root{color-scheme:dark;--bg:#080d16;--panel:#101a29;--line:#213249;--muted:#8ca0b8;--text:#e8f0fa;--green:#18c58b;--red:#f26c76;--blue:#5ba8ff}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px Inter,system-ui,Arial}header{display:flex;align-items:center;justify-content:space-between;padding:17px 22px;border-bottom:1px solid var(--line);gap:14px;flex-wrap:wrap}h1{font-size:18px;margin:0;letter-spacing:.3px}.sub{color:var(--muted);font-size:12px;margin-top:4px}.controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap}button,select{background:#17263a;border:1px solid #2a405c;color:var(--text);padding:9px 13px;border-radius:8px;cursor:pointer}button.active{background:#164b47;border-color:#1b947c}.wrap{padding:16px;max-width:1600px;margin:auto}.grid{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:14px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;min-width:0}.charthead{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:10px}.price{font-size:25px;font-weight:700}.muted{color:var(--muted)}#chart{height:520px}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px}.metric{background:#0c1421;border:1px solid var(--line);border-radius:9px;padding:12px}.metric strong{display:block;font-size:18px;margin-top:7px}.levels{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.level{display:flex;justify-content:space-between;border-bottom:1px solid var(--line);padding:8px 0;gap:8px}.tag{font-size:11px;padding:4px 7px;border-radius:5px;background:#173e38;color:#7be2bd}.tag.red{background:#48252d;color:#ff9ca5}.status{font-size:12px;color:var(--muted);line-height:1.8}.foot{margin-top:14px;color:var(--muted);font-size:11px;line-height:1.6}.error{color:#ff9ca5}.rightcol{display:flex;flex-direction:column;gap:14px}@media(max-width:950px){.grid{grid-template-columns:1fr}#chart{height:420px}}@media(max-width:560px){.wrap{padding:9px}.metrics{grid-template-columns:1fr 1fr}#chart{height:340px}.price{font-size:20px}}
</style></head><body>
<header><div><h1>◈ LIQUIDITY MAGNET TERMINAL</h1><div class="sub">Market structure · Support / Resistance · Liquidity map</div></div>
<div class="controls"><button id="xau" class="active">XAUUSD</button><button id="btc">BTCUSDT</button><select id="tf"><option value="5m">M5</option><option value="15m">M15</option></select><button id="refresh">Refresh</button></div></header>
<div class="wrap"><div class="grid"><main>
<div class="panel"><div class="charthead"><div><div class="muted" id="symbol">XAUUSD · M5</div><div class="price" id="price">—</div></div><div style="text-align:right"><span class="tag" id="connection">CONNECTING</span><div class="sub" id="updated">Menunggu data…</div></div></div><div id="chart"></div></div>
<div class="metrics" style="margin-top:14px"><div class="metric"><span class="muted">ATR (14)</span><strong id="atr">—</strong></div><div class="metric"><span class="muted">Support terdekat</span><strong id="nearestS">—</strong></div><div class="metric"><span class="muted">Resistance terdekat</span><strong id="nearestR">—</strong></div></div>
<div class="panel"><b>Zona Support & Resistance</b><div class="levels"><div><div class="tag">SUPPORT</div><div id="supports" class="muted" style="margin-top:8px">Belum ada data</div></div><div><div class="tag red">RESISTANCE</div><div id="resistances" class="muted" style="margin-top:8px">Belum ada data</div></div></div></div>
</main><aside class="rightcol">
<div class="panel"><b>Market Data</b><div class="status" id="status" style="margin-top:10px">Memuat status…</div></div>
<div class="panel"><b>Liquidity Map</b><div class="status" style="margin-top:10px">Swing high/low terkonfirmasi dari candle tertutup. Level merupakan estimasi teknikal, bukan order book atau likuidasi riil.</div><div id="liquidity" class="status" style="margin-top:10px">Menunggu analisis…</div></div>
<div class="panel"><b>System Notes</b><div class="status" style="margin-top:10px">• Candle berjalan tidak digunakan untuk analisis.<br>• XAUUSD: Yahoo Finance public chart endpoint.<br>• BTCUSDT: Binance public REST API.<br>• Delta transaksi belum tersedia; tidak ditampilkan sebagai delta riil.<br>• Refresh otomatis setiap 30 detik.</div></div>
</aside></div>
<div class="foot">Alat analisis teknikal, bukan nasihat keuangan. Data Yahoo Finance dapat tertunda, indikatif, dibatasi, atau berubah. Level pivot adalah estimasi dari OHLC dan bukan bukti likuiditas aktual. Hasil historis tidak menjamin hasil mendatang.</div></div>
<script>
const chartEl=document.getElementById('chart');
const chart=LightweightCharts.createChart(chartEl,{layout:{background:{color:'#101a29'},textColor:'#9db0c7'},grid:{vertLines:{color:'#1b2a3d'},horzLines:{color:'#1b2a3d'}},rightPriceScale:{borderColor:'#2a405c'},timeScale:{borderColor:'#2a405c',timeVisible:true,secondsVisible:false},crosshair:{mode:0}});
const candles=chart.addCandlestickSeries({upColor:'#18c58b',downColor:'#f26c76',borderUpColor:'#18c58b',borderDownColor:'#f26c76',wickUpColor:'#18c58b',wickDownColor:'#f26c76'});
let symbol='XAUUSD',tf='5m',busy=false,lines=[];
const fmt=n=>Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits: symbol==='XAUUSD'?3:2});
function setSymbol(s){symbol=s;document.getElementById('xau').classList.toggle('active',s==='XAUUSD');document.getElementById('btc').classList.toggle('active',s==='BTCUSDT');load()}
async function load(){if(busy)return;busy=true;document.getElementById('connection').textContent='LOADING';document.getElementById('symbol').textContent=symbol+' · '+tf.toUpperCase();try{const r=await fetch('/api/market/'+symbol+'/analysis?timeframe='+tf);const d=await r.json();if(!r.ok)throw Error(d.error||'Market data unavailable');const data=d.candles||[];if(!data.length)throw Error('No completed candles returned');candles.setData(data.map(c=>({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close})));chart.timeScale().fitContent();const a=d.analysis||{};document.getElementById('price').textContent=fmt(data.at(-1).close);document.getElementById('atr').textContent=a.atr?fmt(a.atr):'—';const s=a.supports||[],rr=a.resistances||[];document.getElementById('nearestS').textContent=s.length?fmt(s.at(-1).price):'—';document.getElementById('nearestR').textContent=rr.length?fmt(rr[0].price):'—';document.getElementById('supports').innerHTML=s.map(x=>'<div class="level"><span>'+fmt(x.price)+'</span><span>'+x.score+'%</span></div>').join('')||'Belum ada level';document.getElementById('resistances').innerHTML=rr.map(x=>'<div class="level"><span>'+fmt(x.price)+'</span><span>'+x.score+'%</span></div>').join('')||'Belum ada level';lines.forEach(x=>candles.removePriceLine(x));lines=[];for(const x of s)lines.push(candles.createPriceLine({price:x.price,color:'#18c58b',lineWidth:1,lineStyle:2,axisLabelVisible:true,title:'S'}));for(const x of rr)lines.push(candles.createPriceLine({price:x.price,color:'#f26c76',lineWidth:1,lineStyle:2,axisLabelVisible:true,title:'R'}));document.getElementById('connection').textContent='LIVE DATA';document.getElementById('connection').className='tag';document.getElementById('updated').textContent='Updated '+new Date(d.fetchedAt).toLocaleTimeString();document.getElementById('liquidity').textContent='Support '+s.length+' level · Resistance '+rr.length+' level · '+data.length+' closed candles';}catch(e){document.getElementById('connection').textContent='DATA ERROR';document.getElementById('connection').className='tag red';document.getElementById('price').textContent='—';document.getElementById('updated').textContent=e.message;document.getElementById('liquidity').textContent='Analisis belum tersedia.';}finally{busy=false}}
async function status(){try{const r=await fetch('/api/market/status');const d=await r.json();document.getElementById('status').innerHTML='XAUUSD: <b>Yahoo Finance</b><br>BTCUSDT: <b>Binance REST</b><br>Timeframe: M5 / M15<br>Polling server: 30 detik';}catch{document.getElementById('status').textContent='Status unavailable'}}
document.getElementById('xau').onclick=()=>setSymbol('XAUUSD');document.getElementById('btc').onclick=()=>setSymbol('BTCUSDT');document.getElementById('tf').onchange=e=>{tf=e.target.value;load()};document.getElementById('refresh').onclick=load;new ResizeObserver(()=>chart.applyOptions({width:chartEl.clientWidth,height:chartEl.clientHeight})).observe(chartEl);status();load();setInterval(load,30000);setInterval(status,60000);
</script></body></html>`;
server.listen(PORT, "0.0.0.0", () => console.log("Liquidity Magnet Terminal listening on " + PORT));
