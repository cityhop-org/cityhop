// Leaves move a little in the wind: each tree in its own time, its top more than its foot. Trunks stand still: their place on the leaf picture is
// its plain corner.
import { swap } from '../light.ts';
export const wind = (vertex: string) =>
  swap(
    swap(vertex, '#include <common>', '#include <common>\nuniform float uWind;'),
    '#include <begin_vertex>',
    `#include <begin_vertex>
#ifdef USE_INSTANCING
{float leaf=step(.05,max(uv.x,uv.y)),big=max(length(instanceMatrix[0].xyz),.01),t=uWind*1.25+instanceMatrix[3].x*.31+instanceMatrix[3].z*.17;
vec3 sway=vec3(sin(t)+.45*sin(t*2.7+position.y*3.),.3*sin(t*3.1+position.x*9.),cos(t*.8)+.45*sin(t*3.3+position.x*4.))*.035+vec3(sin(t*5.+position.z*23.),sin(t*6.+position.x*19.),0.)*.012;
transformed+=sway*leaf/big*vec3(1.,.6,1.)*smoothstep(0.,1.,position.y+.4);}
#endif`,
  );
