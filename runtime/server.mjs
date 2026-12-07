import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname,join,normalize} from "node:path";
import {LiquidityMagnetEngine} from "../dist/index.js";
import {YahooFinanceProvider} from "./yahoo-finance.mjs";
import {BinanceProvider,AggTradeDeltaAggregator} from "./binance.mjs";
import {CandleStore} from "./candle-store.mjs";
import {MarketDataService} from "./market-data-service.mjs";
const symbols=["XAUUSD","BTCUSDT"],timeframes=["5m","15m"],engines=new Map();
for(const symbol of symbols)for(const timeframe of timeframes)engines.set(symbol+":"+timeframe,new LiquidityMagnetEngine({symbol,timeframe}));
const store=new CandleStore(),yahoo=new YahooFinanceProvider(),binance=new BinanceProvider();
const deltas=new Map(timeframes.map(tf=>[tf,new AggTradeDeltaAggregator({timeframe:tf})]));
let tradeSocket=null,tradeStatus={state:"NOT_STARTED",source:"BINANCE_AGGTRADE"};
async function warmEngines(){await store.init();for(const [key,engine] of engines){const [symbol,timeframe]=key.split(":");const rows=await store.read({symbol,timeframe,limit:1500});for(const row of rows){try{engine.processClosedCandle(row.candle);}catch(e){console.warn("Warm replay skipped",key,e.message);}}}}
const service=new MarketDataService({providers:{XAUUSD:yahoo,BTCUSDT:binance},store,
 enrichCandle:async({symbol,timeframe,candle})=>{if(symbol!=="BTCUSDT")return candle;const d=deltas.get(timeframe)?.takeClosedDelta(candle.time);return d?{...candle,delta:d.delta}:candle;},
 onClosedCandle:({symbol,timeframe,candle})=>{try{engines.get(symbol+":"+timeframe)?.processClosedCandle(candle);}catch(e){console.error("Engine rejected candle",symbol,timeframe,e.message);}}
});
async function pollAll(){await Promise.all(symbols.flatMap(symbol=>timeframes.map(timeframe=>service.poll({symbol,timeframe,limit:500}).catch(e=>console.error("Market data poll failed",symbol,timeframe,e.message)))));}
function startAggTrade(){try{tradeSocket=binance.connectAggTrade({symbol:"BTCUSDT",onTrade:t=>{for(const a of deltas.values())a.addTrade(t);},onStatus:s=>{tradeStatus={...s,updatedAt:Date.now()};}});}catch(e){tradeStatus={state:"UNAVAILABLE",source:"BINANCE_AGGTRADE",error:e.message};}}
function json(res,status,data){res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(data));}
const server=createServer(async(req,res)=>{const u=new URL(req.url??"/","http://localhost");if(req.method!=="GET")return json(res,405,{error:"Method not allowed"});
 if(u.pathname==="/health")return json(res,200,{ok:true,service:"liquidity-magnet-terminal",time:Date.now()});
 if(u.pathname==="/api/market/status")return json(res,200,{providers:service.getStatus(),streams:{binanceAggTrade:tradeStatus},dataSources:{XAUUSD:"YAHOO_FINANCE_UNOFFICIAL",BTCUSDT:"BINANCE"}});
 const a=/^\/api\/market\/(XAUUSD|BTCUSDT)\/analysis$/.exec(u.pathname);
 if(a){const tf=u.searchParams.get("timeframe")??"5m";if(!timeframes.includes(tf))return json(res,400,{error:"timeframe must be 5m or 15m"});return json(res,200,{snapshot:engines.get(a[1]+":"+tf)?.snapshot()??null});}
 const m=/^\/api\/market\/(XAUUSD|BTCUSDT)\/candles$/.exec(u.pathname);
 if(m){const tf=u.searchParams.get("timeframe")??"5m";if(!timeframes.includes(tf))return json(res,400,{error:"timeframe must be 5m or 15m"});const limit=Math.min(Math.max(Number(u.searchParams.get("limit")??500),1),1500),rows=await store.read({symbol:m[1],timeframe:tf,limit});return json(res,200,{symbol:m[1],timeframe:tf,source:rows.at(-1)?.source??(m[1]==="XAUUSD"?"YAHOO_FINANCE_UNOFFICIAL":"BINANCE"),marketType:rows.at(-1)?.marketType??null,count:rows.length,candles:rows});}
 const requested=u.pathname==="/"?"/index.html":u.pathname,safe=normalize(requested).replace(/^([.][.][/\\])+/, "").replace(/^[/\\]+/,"");
 try{const body=await readFile(join(process.cwd(),"public",safe)),type=({".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".svg":"image/svg+xml"})[extname(safe)]??"application/octet-stream";res.writeHead(200,{"content-type":type,"cache-control":"no-cache"});res.end(body);}catch{return json(res,404,{error:"Not found"});}
});
const port=Number(process.env.PORT??8080);await warmEngines();startAggTrade();await pollAll();const poller=setInterval(()=>void pollAll(),Number(process.env.POLL_INTERVAL_MS??30000));
server.listen(port,"0.0.0.0",()=>console.log("Liquidity Magnet Terminal listening on",port));
function shutdown(){clearInterval(poller);tradeSocket?.close();server.close(()=>process.exit(0));}
process.on("SIGTERM",shutdown);process.on("SIGINT",shutdown);
