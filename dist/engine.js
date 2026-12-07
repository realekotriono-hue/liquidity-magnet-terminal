import {mergeConfig} from "./config.js";
import {buildSetup,clamp01,nearestLiquidity,niceStep,proxyDelta,scoreBounce,sma,trueRange,wilderRma} from "./math.js";
export class LiquidityMagnetEngine{
 constructor(options){this.symbol=options.symbol;this.timeframe=options.timeframe;this.config=mergeConfig(options.config);this.candles=[];this.zones=[];this.pools=[];this.idCounter=0;this.lastResult=null;this.previousHTF={};}
 processClosedCandle(candle,options={}){
  const c=this.candles,prev=c[c.length-1],events=[];
  if(prev&&candle.time<=prev.time)throw Error("Candles must be strictly chronological and unique");
  if(!(candle.high>=candle.low&&candle.high>=candle.open&&candle.high>=candle.close&&candle.low<=candle.open&&candle.low<=candle.close&&candle.volume>=0))throw Error("Invalid OHLCV candle");
  c.push({...candle});const atr=wilderRma(c.map((x,i)=>trueRange(x,c[i-1])),this.config.atrLen),volSma=sma(c.map(x=>x.volume),this.config.volLen);
  const deltaSource=candle.delta!==undefined?"REAL":"PROXY",delta=candle.delta??(this.config.useProxyDelta?proxyDelta(candle):0);
  if(atr!==null&&c.length>=this.config.pivotLen*2+1){
   const pi=c.length-1-this.config.pivotLen,p=c[pi],left=pi-this.config.pivotLen,right=pi+this.config.pivotLen,window=c.slice(left,right+1),high=window.every((x,i)=>i===this.config.pivotLen||x.high<p.high),low=window.every((x,i)=>i===this.config.pivotLen||x.low>p.low);
   const vs=sma(c.slice(0,pi+1).map(x=>x.volume),this.config.volLen),pv=Math.min((vs&&vs>0?p.volume/vs:1)/2,1);
   if(low){this.addPool(p.low,"SELL_SIDE","SWING",1,atr);if(this.config.showSR)this.addZone(p.low,"SUPPORT",atr,pv);events.push("PIVOT_LOW_CONFIRMED");}
   if(high){this.addPool(p.high,"BUY_SIDE","SWING",1,atr);if(this.config.showSR)this.addZone(p.high,"RESISTANCE",atr,pv);events.push("PIVOT_HIGH_CONFIRMED");}
  }
  if(this.config.useHTF&&options.previousPeriodLevels)this.addChangedHtfLevels(options.previousPeriodLevels,atr??0,events);
  for(const p of this.pools){if(p.active&&((p.side==="BUY_SIDE"&&candle.high>p.price)||(p.side==="SELL_SIDE"&&candle.low<p.price))){p.active=false;events.push("LIQUIDITY_SWEPT:"+p.id);}}
  const manual=options.isLiveLastBar?(options.manualHeatmapLevels??[]):[];let setup=null;
  if(atr!==null&&volSma!==null)setup=this.evaluateZones(candle,atr,delta,volSma,deltaSource,events,manual);
  const step=this.config.roundStep>0?this.config.roundStep:niceStep(candle.close/80);
  const above=atr===null?null:nearestLiquidity(this.pools,true,candle.close,atr,this.config.minGapATR,this.config.maxLiqATR,step,this.config.useRound,manual,this.config.hmCnt).first;
  const below=atr===null?null:nearestLiquidity(this.pools,false,candle.close,atr,this.config.minGapATR,this.config.maxLiqATR,step,this.config.useRound,manual,this.config.hmCnt).first;
  const result={candle,atr,delta,deltaSource,zones:this.zones.map(z=>({...z})),pools:this.pools.map(p=>({...p})),nearestLiquidityAbove:above,nearestLiquidityBelow:below,setup,status:setup?"SIGNAL":"WAIT",events};
  this.lastResult=result;return result;
 }
 snapshot(){return{symbol:this.symbol,timeframe:this.timeframe,zones:this.zones.map(z=>({...z})),pools:this.pools.map(p=>({...p})),lastResult:this.lastResult};}
 evaluateLiveManualLiquidity(levels){const last=this.candles.at(-1),atr=this.lastResult?.atr;if(!last||atr==null)return{above:null,below:null};const step=this.config.roundStep>0?this.config.roundStep:niceStep(last.close/80);return{above:nearestLiquidity(this.pools,true,last.close,atr,this.config.minGapATR,this.config.maxLiqATR,step,this.config.useRound,levels,this.config.hmCnt).first,below:nearestLiquidity(this.pools,false,last.close,atr,this.config.minGapATR,this.config.maxLiqATR,step,this.config.useRound,levels,this.config.hmCnt).first};}
 addPool(price,side,source,weight,atr){const old=this.pools.find(p=>p.active&&p.side===side&&Math.abs(p.price-price)<=atr*this.config.poolTol);if(old){const n=old.count+weight;old.price=(old.price*old.count+price*weight)/n;old.count=n;if(source==="HTF")old.source=source;return;}this.pools.push({id:"pool-"+(++this.idCounter),price,side,count:weight,source,active:true});if(this.pools.length>80)this.pools.shift();}
 addChangedHtfLevels(levels,atr,events){for(const [k,s] of [["pdh","BUY_SIDE"],["pdl","SELL_SIDE"],["pwh","BUY_SIDE"],["pwl","SELL_SIDE"],["pmh","BUY_SIDE"],["pml","SELL_SIDE"]]){const v=levels[k];if(Number.isFinite(v)&&this.previousHTF[k]!==v){this.addPool(v,s,"HTF",2,atr);events.push("HTF_LEVEL_ADDED:"+k.toUpperCase());}}this.previousHTF={...levels};}
 addZone(price,type,atr,pv){const width=atr*this.config.atrMult,old=this.zones.find(z=>z.active&&z.type===type&&Math.abs(z.level-price)<=atr*this.config.touchTolerance);if(old){const n=old.touches++;old.level=(old.level*n+price)/(n+1);old.upper=old.level+width;old.lower=old.level-width;old.pivotVolumeScore=Math.max(old.pivotVolumeScore,pv);old.confirmed=old.touches>=this.config.minTouches;return;}if(this.zones.some(z=>z.active&&z.type===type&&Math.abs(z.level-price)<atr*this.config.minDistATR))return;this.zones.push({id:"zone-"+(++this.idCounter),type,level:price,upper:price+width,lower:price-width,touches:1,confirmed:this.config.minTouches<=1,active:true,deltaIn:0,volumeIn:0,tests:0,wins:0,losses:0,sweeps:0,absorptions:0,wasInside:false,pendingBounce:false,pendingBounceBar:0,pivotVolumeScore:pv,bounceScore:0,breakScore:0,breakoutBar:-1});if(this.zones.length>this.config.maxLevels)this.zones.shift();}
 evaluateZones(c,atr,delta,volSma,deltaSource,events,manual){
  let best=null;
  for(const z of this.zones){if(!z.active||!z.confirmed)continue;const support=z.type==="SUPPORT"||z.type==="RBS",touch=c.low<=z.upper&&c.high>=z.lower;
   if(z.pendingBounce){const win=support?c.high>=z.upper+this.config.bounceATR*atr&&c.close>z.lower:c.low<=z.lower-this.config.bounceATR*atr&&c.close<z.upper,lose=support?c.close<z.lower:c.close>z.upper,timeout=this.candles.length-1-z.pendingBounceBar>this.config.evalBars;if(win){z.wins++;z.pendingBounce=false;events.push("BOUNCE_WIN:"+z.id);}else if(lose||timeout){z.losses++;z.pendingBounce=false;events.push("BOUNCE_LOSS:"+z.id);}}
   if(touch){z.deltaIn+=delta;z.volumeIn+=c.volume;if(!z.wasInside&&!z.pendingBounce){z.tests++;z.pendingBounce=true;z.pendingBounceBar=this.candles.length-1;}const heavy=c.volume>volSma*this.config.absMult;if((support&&heavy&&delta<0&&c.close>z.lower)||(!support&&heavy&&delta>0&&c.close<z.upper))z.absorptions++;if((support&&c.low<z.lower&&c.close>z.lower)||(!support&&c.high>z.upper&&c.close<z.upper))z.sweeps++;}
   z.wasInside=touch;z.bounceScore=scoreBounce({touches:z.touches,deltaIn:z.deltaIn,volumeIn:z.volumeIn,isSupport:support,absorptions:z.absorptions,sweeps:z.sweeps,wins:z.wins,losses:z.losses,pivotVolumeScore:z.pivotVolumeScore});
   const up=c.close>z.upper,down=c.close<z.lower;
   if(((z.type==="RESISTANCE"||z.type==="SBR")&&up)||((z.type==="SUPPORT"||z.type==="RBS")&&down)){
    const buy=up,ev=this.breakEval(z,buy,c,atr,delta,volSma,manual);z.breakScore=ev.score;
    if(ev.score>=this.config.minBreakScore&&ev.first){const valid=buy?c.close>c.open&&delta>0&&c.close-z.upper<=this.config.maxExtATR*atr:c.close<c.open&&delta<0&&z.lower-c.close<=this.config.maxExtATR*atr;if(valid&&this.config.entryMode!=="Retest"){const s=this.createSetup(buy,"BREAKOUT",z,c,atr,ev,ev.score,deltaSource);if(s&&(!best||s.score>best.score))best=s;}}
   }
   if(z.type==="SUPPORT"&&down){z.type="SBR";this.resetZoneStats(z);events.push("ZONE_CONVERTED_SBR:"+z.id);}else if(z.type==="RESISTANCE"&&up){z.type="RBS";this.resetZoneStats(z);events.push("ZONE_CONVERTED_RBS:"+z.id);}else if((z.type==="SBR"&&up)||(z.type==="RBS"&&down)){z.active=false;events.push("ZONE_INVALIDATED:"+z.id);}
  }
  return best;
 }
 breakEval(z,buy,c,atr,delta,volSma,manual=[]){const hits=Math.max(z.touches,z.tests),edge=buy?z.upper:z.lower,t=nearestLiquidity(this.pools,buy,edge,atr,this.config.minGapATR,this.config.maxLiqATR,this.config.roundStep>0?this.config.roundStep:niceStep(c.close/80),this.config.useRound,manual,this.config.hmCnt);if(hits<this.config.minHits||!t.first)return{score:0,first:null,second:null};const ratio=z.volumeIn>0?(buy?z.deltaIn:-z.deltaIn)/z.volumeIn:0,flow=clamp01(ratio/0.15),fail=(z.losses+1)/(z.wins+z.losses+2),touch=Math.min(hits,6)/6,equal=Math.min(t.first.confluenceCount,3)/3,prox=1-Math.min(1,Math.abs(t.first.price-edge)/(atr*this.config.maxLiqATR)),liq=.6*equal+.4*prox,rb=c.volume>0?(buy?delta:-delta)/c.volume:0,bar=clamp01(rb/.3),vol=volSma>0?clamp01((c.volume/volSma-.8)/.7):0;return{score:20*touch+20*fail+20*flow+25*liq+15*(.5*bar+.5*vol),first:t.first,second:t.second};}
 createSetup(buy,kind,z,c,atr,t,score,deltaSource){if(!t.first)return null;const x=buildSetup({isLong:buy,entry:c.close,zoneLow:z.lower,zoneHigh:z.upper,candleLow:c.low,candleHigh:c.high,atr,firstTarget:t.first.price,secondTarget:t.second?.price??null,slATR:this.config.slATR,tpBuf:this.config.tpBuf,minRR:this.config.minRR});if(!x.ok)return null;const riskAmount=this.config.accountSz*this.config.riskPct/100,distance=Math.abs(c.close-x.sl);return{direction:buy?"LONG":"SHORT",kind,symbol:this.symbol,timeframe:this.timeframe,signalTime:c.time,entry:c.close,stopLoss:x.sl,takeProfit1:x.tp1,takeProfit2:x.tp2,rr:x.rr,score,quantity:distance>0?riskAmount/(distance*this.config.contractMultiplier):0,riskAmount,deltaSource,zoneId:z.id,liquiditySource:t.first.source};}
 resetZoneStats(z){for(const k of ["deltaIn","volumeIn","tests","wins","losses","sweeps","absorptions","bounceScore","breakScore"])z[k]=0;z.wasInside=false;z.pendingBounce=false;}
}