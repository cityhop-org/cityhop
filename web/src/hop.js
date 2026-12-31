// Moving between cities: the view you leave blurs and melts into the one you arrive in. The last picture of the old city
// travels in sessionStorage, and index.html puts it on screen before anything else loads.
import {world} from './world.js';
const box=globalThis.document?.getElementById?.('hop'),KEY='city-ride-view',MOST=15000;let snap=null;
const clear=()=>{box?.classList.add('gone');setTimeout(()=>{if(box)box.style.backgroundImage=''},900)};
// takePicture() returns a JPEG data URL of the current view.
export function arriveIn(takePicture){snap=takePicture;const t0=performance.now(),look=()=>{if(world.firstMs||performance.now()-t0>MOST)requestAnimationFrame(()=>requestAnimationFrame(clear));else setTimeout(look,60)};look();
 addEventListener('pageshow',e=>{if(e.persisted)clear()})} // coming back with the Back button
export function hopTo(href){let view='';try{view=snap?.()||'';sessionStorage.setItem(KEY,view)}catch{}
 if(box&&view){box.style.backgroundImage=`url(${view})`;box.classList.remove('gone','soft');void box.offsetWidth;box.classList.add('soft')}
 setTimeout(()=>{location.href=href},view&&!matchMedia('(prefers-reduced-motion: reduce)').matches?320:0)}
