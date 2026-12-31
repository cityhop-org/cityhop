// The screen between cities. index.html shows it from the first moment; it leaves when the first squares are drawn.
import {TOWNS,town} from './net.js';
import {world} from './world.js';
const box=globalThis.document?.getElementById?.('hop'),line=box?.querySelector('p'),city=n=>n.split(/[,(]/)[0].trim(),MOST=15000;
const say=n=>{if(line)line.textContent='Hopping to '+city(n)};
export function arriveIn(){say(TOWNS[town].name);const t0=performance.now(),look=()=>{if(world.firstMs||performance.now()-t0>MOST)box?.classList.add('gone');else setTimeout(look,120)};look();
 addEventListener('pageshow',e=>{if(e.persisted)box?.classList.add('gone')})} // coming back with the Back button
// Fade out, then load the other city. Its page opens on this same screen, so it reads as one move.
export function hopTo(href){const id=new URL(href,location.href).searchParams.get('town'),to=TOWNS[id]||Object.values(TOWNS)[0];say(to.name);box?.classList.remove('gone');setTimeout(()=>{location.href=href},matchMedia('(prefers-reduced-motion: reduce)').matches?0:380)}
