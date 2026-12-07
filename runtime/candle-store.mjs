import { mkdir, appendFile, readFile } from "node:fs/promises";
import { dirname } from "node:path";
export class CandleStore {
  constructor({filePath=process.env.CANDLE_STORE_PATH??"./data/candles.jsonl"}={}) { this.filePath=filePath; this.seen=new Set(); this.pending=new Set(); this.initialized=false; this.writeQueue=Promise.resolve(); }
  async init() {
    if(this.initialized)return; await mkdir(dirname(this.filePath),{recursive:true});
    try { const content=await readFile(this.filePath,"utf8"); for(const line of content.split("\n")){if(!line.trim())continue;try{const row=JSON.parse(line);this.seen.add(keyOf(row.symbol,row.timeframe,row.candle?.time));}catch{}} }
    catch(error){if(error.code!=="ENOENT")throw error;} this.initialized=true;
  }
  async append({symbol,timeframe,candle,source,deltaSource="PROXY"}) {
    await this.init(); const key=keyOf(symbol,timeframe,candle.time); if(this.seen.has(key)||this.pending.has(key))return false; this.pending.add(key);
    const row={symbol,timeframe,candle,source,deltaSource,storedAt:Date.now()}, line=`${JSON.stringify(row)}\n`;
    this.writeQueue=this.writeQueue.then(()=>appendFile(this.filePath,line,"utf8"));
    try{await this.writeQueue;this.seen.add(key);return true;}finally{this.pending.delete(key);}
  }
  async read({symbol,timeframe,limit=500}={}) {
    await this.init();let content;try{content=await readFile(this.filePath,"utf8");}catch(error){if(error.code==="ENOENT")return[];throw error;}
    const rows=[];for(const line of content.split("\n")){if(!line.trim())continue;try{const row=JSON.parse(line);if((!symbol||row.symbol===symbol)&&(!timeframe||row.timeframe===timeframe))rows.push(row);}catch{}}
    return rows.slice(-limit);
  }
}
function keyOf(symbol,timeframe,time){return `${symbol}|${timeframe}|${time}`;}
