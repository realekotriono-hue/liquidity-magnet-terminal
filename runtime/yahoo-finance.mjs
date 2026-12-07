const BASE_URLS=["https://query1.finance.yahoo.com/v8/finance/chart/","https://query2.finance.yahoo.com/v8/finance/chart/"];
export const YAHOO_INSTRUMENTS=Object.freeze({
 XAUUSD:[
  {symbol:"XAUUSD=X",source:"YAHOO_FINANCE_UNOFFICIAL",marketType:"SPOT"},
  {symbol:"GC=F",source:"YAHOO_GC_FUTURES_PROXY",marketType:"COMEX_GOLD_FUTURES_PROXY"}
 ]
});
export class YahooFinanceProvider{
 constructor({fetchImpl=globalThis.fetch,now=()=>Date.now(),timeoutMs=12000}={}){if(typeof fetchImpl!=="function")throw Error("Fetch API required");this.fetch=fetchImpl;this.now=now;this.timeoutMs=timeoutMs;this.source="YAHOO_FINANCE_UNOFFICIAL";}
 async getClosedCandles({symbol="XAUUSD",timeframe="5m",limit=500}={}){
  if(symbol!=="XAUUSD")throw Error("Yahoo adapter only supports XAUUSD");if(!["5m","15m"].includes(timeframe))throw Error("Unsupported Yahoo timeframe");
  const range=timeframe==="5m"?"1d":"5d";let last;
  for(const instrument of YAHOO_INSTRUMENTS[symbol]){
   let symbolMissing=false;
   for(const base of BASE_URLS){
    const url=new URL(encodeURIComponent(instrument.symbol),base);url.searchParams.set("range",range);url.searchParams.set("interval",timeframe);url.searchParams.set("includePrePost","true");
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),this.timeoutMs);
    try{
     const response=await this.fetch(url,{headers:{Accept:"application/json","User-Agent":"Mozilla/5.0 (compatible; LiquidityMagnetTerminal/0.4)"},signal:controller.signal});
     if(response.status===404){last=Error("Yahoo Finance HTTP 404 for "+instrument.symbol);symbolMissing=true;break;}
     if(!response.ok)throw Error("Yahoo Finance HTTP "+response.status);
     const payload=await response.json(),result=payload?.chart?.result?.[0];
     if(!result)throw Error(payload?.chart?.error?.description??"Yahoo returned no chart data");
     return normalizeYahooChart(result,{timeframe,limit,now:this.now(),source:instrument.source,marketType:instrument.marketType});
    }catch(e){last=e;}finally{clearTimeout(timer);}
   }
   if(!symbolMissing&&last)continue;
  }
  throw Error("Yahoo Finance XAUUSD and gold-futures fallback failed: "+(last?.message??"unknown error"));
 }
}
export function normalizeYahooChart(result,{timeframe,limit=500,now=Date.now(),source="YAHOO_FINANCE_UNOFFICIAL",marketType="SPOT"}={}){
 const interval=timeframeMs(timeframe),timestamps=result.timestamp??[],quote=result.indicators?.quote?.[0];if(!quote)throw Error("Yahoo chart response has no OHLCV quote arrays");const candles=[];
 for(let i=0;i<timestamps.length;i++){const time=Number(timestamps[i])*1000,open=quote.open?.[i],high=quote.high?.[i],low=quote.low?.[i],close=quote.close?.[i],volume=quote.volume?.[i]??0;if(![time,open,high,low,close].every(Number.isFinite)||time+interval>now||high<low||high<Math.max(open,close)||low>Math.min(open,close))continue;candles.push({time,open,high,low,close,volume:Number.isFinite(volume)?volume:0});}
 candles.sort((a,b)=>a.time-b.time);return{symbol:"XAUUSD",providerSymbol:result.meta?.symbol??"XAUUSD=X",timeframe,source,marketType,currency:result.meta?.currency??"USD",exchangeTimezone:result.meta?.exchangeTimezoneName??null,fetchedAt:now,candles:candles.slice(-limit)};
}
export function timeframeMs(tf){const m=/^(\\d+)(m|h|d)$/.exec(tf);if(!m)throw Error("Invalid timeframe: "+tf);return Number(m[1])*(m[2]==="m"?60000:m[2]==="h"?3600000:86400000);}
export function timeframeMs(tf){const m=/^([0-9]+)(m|h|d)$/.exec(tf);if(!m)throw Error("Invalid timeframe: "+tf);return Number(m[1])*(m[2]==="m"?60000:m[2]==="h"?3600000:86400000);}