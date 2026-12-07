import { timeframeMs } from "./yahoo-finance.mjs";
const REST="https://api.binance.com/api/v3/klines", WS="wss://stream.binance.com:9443/ws";
export class BinanceProvider {
  constructor({fetchImpl=globalThis.fetch,WebSocketImpl=globalThis.WebSocket,now=()=>Date.now()}={}) { this.fetch=fetchImpl; this.WebSocketImpl=WebSocketImpl; this.now=now; this.source="BINANCE"; }
  async getClosedCandles({symbol="BTCUSDT",timeframe="5m",limit=500}={}) {
    if(!/^[A-Z0-9]{5,20}$/.test(symbol)) throw new Error("Invalid Binance symbol");
    if(!["5m","15m"].includes(timeframe)) throw new Error(`Unsupported Binance timeframe: ${timeframe}`);
    const url=new URL(REST); url.searchParams.set("symbol",symbol); url.searchParams.set("interval",timeframe); url.searchParams.set("limit",String(Math.min(Math.max(limit,1),1000)));
    const response=await this.fetch(url,{headers:{Accept:"application/json"}}); if(!response.ok) throw new Error(`Binance klines HTTP ${response.status}`);
    const rows=await response.json(), intervalMs=timeframeMs(timeframe), now=this.now();
    return rows.filter(row=>Number(row[6])<now).map(row=>({time:Number(row[0]),open:Number(row[1]),high:Number(row[2]),low:Number(row[3]),close:Number(row[4]),volume:Number(row[5])}))
      .filter(c=>[c.time,c.open,c.high,c.low,c.close,c.volume].every(Number.isFinite)&&c.time+intervalMs<=now);
  }
  connectAggTrade({symbol="BTCUSDT",onTrade,onStatus=()=>{}}={}) {
    if(!this.WebSocketImpl) throw new Error("This Node runtime has no built-in WebSocket; provide WebSocketImpl");
    const ws=new this.WebSocketImpl(`${WS}/${symbol.toLowerCase()}@aggTrade`);
    ws.addEventListener("open",()=>onStatus({state:"CONNECTED",source:"BINANCE_AGGTRADE"}));
    ws.addEventListener("close",()=>onStatus({state:"DISCONNECTED",source:"BINANCE_AGGTRADE"}));
    ws.addEventListener("error",()=>onStatus({state:"ERROR",source:"BINANCE_AGGTRADE"}));
    ws.addEventListener("message",event=>{try{const raw=JSON.parse(String(event.data)),quantity=Number(raw.q),price=Number(raw.p),time=Number(raw.T);if(![quantity,price,time].every(Number.isFinite))return;onTrade({time,price,quantity,delta:raw.m?-quantity:quantity,buyerIsMaker:Boolean(raw.m)});}catch{}});
    return {close:()=>ws.close(),socket:ws};
  }
}
export class AggTradeDeltaAggregator {
  constructor({timeframe="5m"}={}) { this.timeframe=timeframe; this.intervalMs=timeframeMs(timeframe); this.buckets=new Map(); }
  addTrade(trade) { const bucket=Math.floor(trade.time/this.intervalMs)*this.intervalMs, current=this.buckets.get(bucket)??{delta:0,volume:0,trades:0}; current.delta+=Number(trade.delta); current.volume+=Number(trade.quantity); current.trades++; this.buckets.set(bucket,current); return bucket; }
  takeClosedDelta(candleStartTime) { const value=this.buckets.get(candleStartTime); if(!value)return null; this.buckets.delete(candleStartTime); return {delta:value.delta,volume:value.volume,trades:value.trades}; }
  discardBefore(time) { for(const key of this.buckets.keys())if(key<time)this.buckets.delete(key); }
}