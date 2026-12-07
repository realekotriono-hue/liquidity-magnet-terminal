export function trueRange(c,p){if(!p)return c.high-c.low;return Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close));}
export function wilderRma(v,n){if(v.length<n)return null;let x=v.slice(0,n).reduce((a,b)=>a+b,0)/n;for(let i=n;i<v.length;i++)x=(x*(n-1)+v[i])/n;return x;}
export function sma(v,n){if(v.length<n)return null;return v.slice(-n).reduce((a,b)=>a+b,0)/n;}
export function proxyDelta(c){const r=c.high-c.low;return r<=0?0:c.volume*(2*c.close-c.high-c.low)/r;}
export function niceStep(raw){if(!(raw>0)||!Number.isFinite(raw))return 1;const p=10**Math.floor(Math.log10(raw)),m=raw/p;return(m>=5?5:m>=2?2:1)*p;}
export function laplaceHitRate(w,l){return(w+1)/(w+l+2);}
export function clamp01(v){return Math.max(0,Math.min(1,v));}
export function scoreBounce(i){const r=i.volumeIn>0?(i.isSupport?i.deltaIn:-i.deltaIn)/i.volumeIn:0;return 10*Math.min(i.touches,6)/6+20*clamp01(r/0.2)+15*Math.min(i.absorptions,3)/3+20*Math.min(i.sweeps,3)/3+25*laplaceHitRate(i.wins,i.losses)+10*clamp01(i.pivotVolumeScore);}
export function nearestLiquidity(pools,isHigh,ref,atr,minGap,maxGap,step,useRound,manual=[],manualWeight=3){
 const min=atr*minGap,max=atr*maxGap,c=[];
 for(const p of pools){if(!p.active||(p.side==="BUY_SIDE")!==isHigh)continue;const d=isHigh?p.price-ref:ref-p.price;if(d>=min&&d<=max)c.push({price:p.price,count:p.count,source:p.source,distance:d,confluenceCount:p.count});}
 for(const price of manual){const d=isHigh?price-ref:ref-price;if(d>=min&&d<=max)c.push({price,count:manualWeight,source:"MANUAL",distance:d,confluenceCount:manualWeight});}
 if(useRound&&step>0){const first=isHigh?Math.ceil((ref+min)/step)*step:Math.floor((ref-min)/step)*step;for(let j=0;j<2;j++){const price=isHigh?first+j*step:first-j*step,d=isHigh?price-ref:ref-price;if(d>=min&&d<=max)c.push({price,count:1,source:"ROUND",distance:d,confluenceCount:1});}}
 c.sort((a,b)=>a.distance-b.distance);const first=c[0]??null;if(!first)return{first:null,second:null};let n=first.count,second=null;
 for(const x of c.slice(1)){if(Math.abs(x.price-first.price)<=atr*0.15)n+=x.count;else if(!second)second=x;}
 return{first:{...first,confluenceCount:n},second};
}
export function buildSetup(i){
 const sl=i.isLong?Math.min(i.zoneLow,i.candleLow)-i.slATR*i.atr:Math.max(i.zoneHigh,i.candleHigh)+i.slATR*i.atr;
 const risk=i.isLong?i.entry-sl:sl-i.entry;if(i.firstTarget===null||risk<=0)return{ok:false,sl,tp1:NaN,tp2:NaN,rr:0};
 const tp1=i.isLong?i.firstTarget-i.tpBuf*i.atr:i.firstTarget+i.tpBuf*i.atr,reward=i.isLong?tp1-i.entry:i.entry-tp1,rr=reward/risk;
 const fallback=i.isLong?i.entry+3*risk:i.entry-3*risk,target=i.secondTarget===null?fallback:(i.isLong?Math.max(tp1,i.secondTarget-i.tpBuf*i.atr):Math.min(tp1,i.secondTarget+i.tpBuf*i.atr));
 return{ok:reward>0&&rr>=i.minRR,sl,tp1,tp2:target,rr};
}