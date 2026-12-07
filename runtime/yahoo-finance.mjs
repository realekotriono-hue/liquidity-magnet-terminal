const BASE_URLS = ["https://query1.finance.yahoo.com/v8/finance/chart/","https://query2.finance.yahoo.com/v8/finance/chart/"];
export const YAHOO_SYMBOLS = Object.freeze({ XAUUSD: "XAUUSD=X" });
export class YahooFinanceProvider {
  constructor({ fetchImpl = globalThis.fetch, now = () => Date.now(), timeoutMs = 12000 } = {}) {
    if (typeof fetchImpl !== "function") throw new Error("A Fetch API implementation is required");
    this.fetch=fetchImpl; this.now=now; this.timeoutMs=timeoutMs; this.source="YAHOO_FINANCE_UNOFFICIAL";
  }
  async getClosedCandles({symbol="XAUUSD",timeframe="5m",limit=500}={}) {
    if(symbol!=="XAUUSD") throw new Error(`Yahoo adapter only supports XAUUSD, received ${symbol}`);
    if(!["5m","15m"].includes(timeframe)) throw new Error(`Unsupported Yahoo timeframe: ${timeframe}`);
    const range=timeframe==="5m"?"1d":"5d"; let lastError;
    for(const base of BASE_URLS) {
      const url=new URL(encodeURIComponent(YAHOO_SYMBOLS[symbol]),base);
      url.searchParams.set("range",range); url.searchParams.set("interval",timeframe); url.searchParams.set("includePrePost","true");
      const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),this.timeoutMs);
      try {
        const response=await this.fetch(url,{headers:{Accept:"application/json","User-Agent":"LiquidityMagnetTerminal/0.3"},signal:controller.signal});
        if(!response.ok) throw new Error(`Yahoo Finance HTTP ${response.status}`);
        const payload=await response.json(), result=payload?.chart?.result?.[0];
        if(!result) throw new Error(payload?.chart?.error?.description??"Yahoo returned no chart data");
        return normalizeYahooChart(result,{timeframe,limit,now:this.now()});
      } catch(error) { lastError=error; } finally { clearTimeout(timer); }
    }
    throw new Error(`Yahoo Finance XAUUSD fetch failed: ${lastError?.message??"unknown error"}`);
  }
}
export function normalizeYahooChart(result,{timeframe,limit=500,now=Date.now()}) {
  const intervalMs=timeframeMs(timeframe), timestamps=result.timestamp??[], quote=result.indicators?.quote?.[0];
  if(!quote) throw new Error("Yahoo chart response has no OHLCV quote arrays");
  const candles=[];
  for(let i=0;i<timestamps.length;i++) {
    const time=Number(timestamps[i])*1000, open=quote.open?.[i], high=quote.high?.[i], low=quote.low?.[i], close=quote.close?.[i], volume=quote.volume?.[i]??0;
    if(![time,open,high,low,close].every(Number.isFinite)) continue;
    if(time+intervalMs>now) continue;
    if(high<low||high<Math.max(open,close)||low>Math.min(open,close)) continue;
    candles.push({time,open,high,low,close,volume:Number.isFinite(volume)?volume:0});
  }
  candles.sort((a,b)=>a.time-b.time);
  return {symbol:"XAUUSD",providerSymbol:result.meta?.symbol??"XAUUSD=X",timeframe,source:"YAHOO_FINANCE_UNOFFICIAL",currency:result.meta?.currency??"USD",exchangeTimezone:result.meta?.exchangeTimezoneName??null,fetchedAt:now,candles:candles.slice(-limit)};
}
export function timeframeMs(timeframe) {
  const match=/^(\d+)(m|h|d)$/.exec(timeframe); if(!match) throw new Error(`Invalid timeframe: ${timeframe}`);
  const amount=Number(match[1]), unit=match[2]==="m"?60000:match[2]==="h"?3600000:86400000; return amount*unit;
}