import {timeframeMs} from "./yahoo-finance.mjs";
const REST="https://data-api.binance.vision/api/v3/klines",WS="wss://data-stream.binance.vision:443/ws";
export class BinanceProvider{
 constructor({fetchImpl=globalThis.fetch,WebSocketImpl=globalThis.WebSocket,now=()=>Date.now()}={}){this.fetch=fetchImpl;this.WebSocketImpl=WebSocketImpl;this.now=now;this.source="BINANCE_PUBLIC_MARKET_DATA";}
 async getClosedCandles({symbol="BTCUSDT",timeframe="5m",limit=500}={}){
  if(!/^[A-Z0-9]{5,20}$/.test(symbol))throw Error("Invalid Binance symbol");if(!["5m","15m"].includes(timeframe))throw Error("Unsupported Binance timeframe: "+timeframe);
  const url=new URL(REST);url.searchParams.set("symbol",symbol);url.searchParams.set("interval",timeframe);url.searchParams.set("limit",String(Math.min(Math.max(limit,1),1000)));
  const response=await this.fetch(url,{headers:{Accept:"application/json"}});if(!response.ok)throw Error("Binance public market data HTTP "+response.status);
  const rows=await response.json(),interval=timeframeMs(timeframe),now=this.now();
  return rows.filter(r=>Number(r[6])<now).map(r=>({time:Number(r[0]),open:Number(r[1]),high:Number(r[2]),low:Number(r[3]),close:Number(r[4]),volume:Number(r[5])})).filter(c=>[c.time,c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)&&c.time+interval<=now);
 }
 connectAggTrade({symbol="BTCUSDT",onTrade,onStatus=()=>{}}={}){
  if(!this.WebSocketImpl)throw Error("Node runtime has no WebSocket; provide WebSocketImpl");
  const ws=new this.WebSocketImpl(WS+"/"+symbol.toLowerCase()+"@aggTrade");
  ws.addEventListener("open",()=>onStatus({state:"CONNECTED",source:"BINANCE_AGGTRADE"}));ws.addEventListener("close",()=>onStatus({state:"DISCONNECTED",source:"BINANCE_AGGTRADE"}));ws.addEventListener("error",()=>onStatus({state:"ERROR",source:"BINANCE_AGGTRADE"}));
  ws.addEventListener("message",e=>{try{const r=JSON.parse(String(e.data)),q=Number(r.q),p=Number(r.p),t=Number(r.T);if(![q,p,t].every(Number.isFinite))return;onTrade({time:t,price:p,quantity:q,delta:r.m?-q:q,buyerIsMaker:Boolean(r.m)});}catch{}});
  return{close:()=>ws.close(),socket:ws};
 }
}
export class AggTradeDeltaAggregator{
 constructor({timeframe="5m"}={}){this.timeframe=timeframe;this.intervalMs=timeframeMs(timeframe);this.buckets=new Map();}
 addTrade(t){const k=Math.floor(t.time/this.intervalMs)*this.intervalMs,v=this.buckets.get(k)??{delta:0,volume:0,trades:0};v.delta+=Number(t.delta);v.volume+=Number(t.quantity);v.trades++;this.buckets.set(k,v);return k;}
 takeClosedDelta(t){const v=this.buckets.get(t);if(!v)return null;this.buckets.delete(t);return{delta:v.delta,volume:v.volume,trades:v.trades};}
 discardBefore(t){for(const k of this.buckets.keys())if(k<t)this.buckets.delete(k);}
}