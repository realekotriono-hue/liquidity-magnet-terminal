import { timeframeMs } from "./yahoo-finance.mjs";
export class MarketDataService {
  constructor({providers,store,onClosedCandle=()=>{},enrichCandle=async({candle})=>candle,now=()=>Date.now()}) { this.providers=providers;this.store=store;this.onClosedCandle=onClosedCandle;this.enrichCandle=enrichCandle;this.now=now;this.status=new Map(); }
  async poll({symbol,timeframe,limit=500}) {
    const provider=this.providers[symbol];if(!provider)throw new Error(`No data provider configured for ${symbol}`);
    const key=`${symbol}:${timeframe}`;this.status.set(key,{state:"FETCHING",source:provider.source,updatedAt:this.now()});
    try {
      const response=await provider.getClosedCandles({symbol,timeframe,limit}), intervalMs=timeframeMs(timeframe);let inserted=0;
      for(const original of response.candles??response) {
        if(original.time+intervalMs>this.now())continue;
        const candle=await this.enrichCandle({symbol,timeframe,candle:original}),deltaSource=candle.delta===undefined?"PROXY":"REAL";
        const stored=await this.store.append({symbol,timeframe,candle,source:response.source??provider.source,deltaSource});
        if(stored){inserted++;await this.onClosedCandle({symbol,timeframe,candle,source:response.source??provider.source,deltaSource});}
      }
      this.status.set(key,{state:"CONNECTED",source:response.source??provider.source,fetchedAt:response.fetchedAt??this.now(),inserted,lastError:null});return {...response,inserted};
    } catch(error){this.status.set(key,{state:"ERROR",source:provider.source,updatedAt:this.now(),lastError:error.message});throw error;}
  }
  getStatus(){return Object.fromEntries(this.status.entries());}
}