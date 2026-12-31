// Fetching files, and counting every byte for the on-screen meter.
import * as T from '../vendor/three.module.min.js';
// Which town: ?town=dunwoody reads data/. With no name, or one we do not know, it is New York.
export const TOWNS={nyc:{name:'New York (Manhattan, part)',data:'data/nyc/'},dunwoody:{name:'Dunwoody, GA',data:'data/'}};
export const FIRST='nyc';
const asked=new URLSearchParams(globalThis.location?.search||'').get('town');
export const town=Object.hasOwn(TOWNS,asked||'')?asked:FIRST,DATA=TOWNS[town].data;
export const net={bytes:0,files:0,log:[]};
const note=(u,bytes,t0)=>{net.bytes+=bytes;net.files++;net.log.push({name:u.replace(DATA,''),bytes,ms:performance.now()-t0});if(net.log.length>40)net.log.shift()};
export async function gz(u){const t0=performance.now(),r=await fetch(u);if(!r.ok)throw Error(u+' '+r.status);const b=await r.arrayBuffer();note(u,b.byteLength,t0);return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text())}
export async function pic(u){const t0=performance.now(),r=await fetch(u);if(!r.ok)throw Error(u);const b=await r.blob();note(u,b.size,t0);const t=new T.Texture(await createImageBitmap(b,{imageOrientation:'flipY'}));t.flipY=false;t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.needsUpdate=true;return t}
