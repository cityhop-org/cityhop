// What homes usually look like in each part of the country, as chances. Not what a certain house looks like: that needs photos.
// brick, stucco: share of homes with those walls, the rest have boards. hip: roofs that slope on all sides. pitch: lowest and
// range of the slope. shutters: share with them. tile: clay tile roofs, used where no aerial photo gives the colour.
import {county} from '../net.js';
const AREAS={
 southwest:{states:['04','06','32','35'],brick:.03,stucco:.85,hip:.5,pitch:[.27,.14],shutters:.07,tile:.4},
 florida:{states:['12'],brick:.06,stucco:.76,hip:.7,pitch:[.33,.15],shutters:.2,tile:.3},
 hawaii:{states:['15'],brick:.01,stucco:.25,hip:.65,pitch:[.3,.18],shutters:.03,tile:0},
 texas:{states:['48','40'],brick:.72,stucco:.08,hip:.55,pitch:[.42,.2],shutters:.25,tile:.02},
 northwest:{states:['41','53','16','30','02'],brick:.06,stucco:.06,hip:.28,pitch:[.4,.2],shutters:.12,tile:0},
 mountain:{states:['08','49','56'],brick:.38,stucco:.24,hip:.3,pitch:[.4,.18],shutters:.18,tile:.02},
 midwest:{states:['17','18','19','20','26','27','29','31','38','39','46','55'],brick:.38,stucco:.04,hip:.36,pitch:[.45,.22],shutters:.35,tile:0},
 northeast:{states:['09','10','23','24','25','33','34','36','42','44','50'],brick:.24,stucco:.04,hip:.25,pitch:[.52,.26],shutters:.5,tile:0}};
export const regionOf=code=>Object.values(AREAS).find(a=>a.states.includes((code||'').slice(0,2)))||null; // null: the South, which the first town was made for
export const here=regionOf(county);
// The number house.js reads its walls from: brick below .62, boards around .7, stucco above .88.
export const wallsFrom=(a,v)=>v<a.brick?v/a.brick*.6:v<a.brick+a.stucco?.95:.7;
export const TILES=['#a8583a','#b46a48','#9c5236','#b9825f','#8f6a55'];
// Clay tile is redder than any shingle. Such roofs keep their colour, others are greyed.
export const isTile=c=>c.r>c.b*1.7&&c.r>c.g*1.25;
