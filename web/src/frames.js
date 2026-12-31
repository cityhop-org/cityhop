// Keeps an eye on smoothness: how long each frame took, how much of that was our own work, and what caused a stall.
// A browser does not tell a page how busy the processor is. The share of each frame we use up ourselves is the next best thing.
const N=240,STALL=50;export const frames={gap:new Float32Array(N),work:new Float32Array(N),at:0,stalls:[],total:0};
let jobs=[],last=0;
// Time a piece of work, so a stall can be blamed on it.
export function timed(what,fn){const t=performance.now();try{return fn()}finally{jobs.push([what,performance.now()-t])}}
export function begin(now){const gap=last?now-last:16;last=now;const i=frames.at=(frames.at+1)%N;frames.gap[i]=gap;if(gap>STALL&&gap<2000){const worst=jobs.sort((a,b)=>b[1]-a[1])[0];frames.total++;frames.stalls.unshift({ms:Math.round(gap),why:worst&&worst[1]>gap*.3?worst[0]:'cause not pinned down',at:now});frames.stalls.length=Math.min(6,frames.stalls.length)}jobs=[]}
export function end(from){frames.work[frames.at]=performance.now()-from}
export function health(){const used=[...frames.gap].filter(g=>g>0&&g<2000).sort((a,b)=>a-b),w=[...frames.work].filter(x=>x>0).sort((a,b)=>a-b),q=(a,p)=>a.length?a[Math.min(a.length-1,Math.floor(a.length*p))]:0;return{typical:q(used,.5),slow:q(used,.99),load:Math.min(100,Math.round(q(w,.5)/16.7*100)),stalls:frames.total}}
