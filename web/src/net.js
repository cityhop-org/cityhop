// Fetching files, and counting every byte for the on-screen meter.
import * as T from '../vendor/three.module.min.js';
// Which town: ?town=dunwoody reads data/. With no name, or one we do not know, it is New York.
export const TOWNS={nyc:{name:'New York (Manhattan, part)',data:'data/nyc/'},dunwoody:{name:'Dunwoody, GA',data:'data/'}};
export const FIRST='nyc';
const asked=new URLSearchParams(globalThis.location?.search||'').get('town');
// A five digit Census code opens that county, from one packed file: data/us/13157.pack, with its index beside it.
export const COUNTIES='data/us/',county=/^\d{5}$/.test(asked||'')?asked:null;if(county)TOWNS[county]={name:'County '+county,data:COUNTIES+county+'/',county:true};
export const town=Object.hasOwn(TOWNS,asked||'')?asked:FIRST,DATA=TOWNS[town].data;
export const net={bytes:0,files:0,log:[]};
const note=(u,bytes,t0)=>{net.bytes+=bytes;net.files++;net.log.push({name:u.replace(DATA,''),bytes,ms:performance.now()-t0});if(net.log.length>40)net.log.shift()};
const unzip=async b=>JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
export async function gz(u){const t0=performance.now(),r=await fetch(u);if(!r.ok)throw Error(u+' '+r.status);const b=await r.arrayBuffer();note(u,b.byteLength,t0);return unzip(b)}
export async function pic(u){const t0=performance.now(),r=await fetch(u);if(!r.ok)throw Error(u);const b=await r.blob();note(u,b.size,t0);return texture(b)}
async function texture(b){const t=new T.Texture(await createImageBitmap(b,{imageOrientation:'flipY'}));t.flipY=false;t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;t.generateMipmaps=true;t.minFilter=T.LinearMipmapLinearFilter;t.needsUpdate=true;return t}
// One square of a town: its shapes and its ground picture. In a county both sit side by side in the pack, so one request
// for a range of bytes brings them. A server without ranges sends the whole pack, which is then kept.
let whole=null;const part=async(u,at,n)=>{if(whole)return(await whole).slice(at,at+n);const r=await fetch(u,{headers:{Range:`bytes=${at}-${at+n-1}`}});if(!r.ok)throw Error(u+' '+r.status);if(r.status===206)return r.arrayBuffer();whole=r.arrayBuffer();return(await whole).slice(at,at+n)};
export async function square(k,where){if(!where)return Promise.all([gz(`${DATA}${k}.json.gz`),pic(`${DATA}${k}.webp`)]);
 const[at,shapes,photo]=where,t0=performance.now(),b=await part(`${COUNTIES}${county}.pack`,at,shapes+photo);note(`${county}.pack ${k}`,b.byteLength,t0);return Promise.all([unzip(b.slice(0,shapes)),texture(new Blob([b.slice(shapes)],{type:'image/webp'}))])}
export async function openIndex(){if(!county)return gz(DATA+'index.json.gz');const i=await gz(`${COUNTIES}${county}.json.gz`);TOWNS[county].name=`${i.name}, ${i.state}`;return{...i,tiles:Object.keys(i.squares),streets:{},zips:{},bytes:{shapes:i.bytes}}}
// What the search box can find in a town: {places, streets}.
export async function findable(id){if(TOWNS[id].county)return gz(`${COUNTIES}${id}.find.json.gz`);const d=TOWNS[id].data,[places,index]=await Promise.all([gz(d+'destinations.json.gz').catch(()=>({})),gz(d+'index.json.gz')]);return{places,streets:index.streets,index}}
// Zip borders, typical prices and the small map of a county, from national data. {} when there is none.
let near=null;export const around=()=>near??=gz(`${COUNTIES}${county}.around.json.gz`).catch(()=>({}));
