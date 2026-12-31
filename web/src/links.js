// Links out to listing sites for the zip code the rider is in. We only link: nothing is read from those sites.
// Zillow names its pages by city as well as zip, so only zips whose page we have checked are listed.
const ZILLOW={30338:'dunwoody-ga-30338',30346:'dunwoody-ga-30346'};
export function linksFor(zip){if(!/^\d{5}$/.test(zip))return[];const r='https://www.redfin.com/zipcode/'+zip,z=ZILLOW[zip]&&'https://www.zillow.com/'+ZILLOW[zip];
 return[...(z?[['Zillow: buy',z+'/'],['Zillow: rent',z+'/apartments/']]:[]),['Redfin: buy',r],['Redfin: rent',r+'/apartments-for-rent']]}
// Look one address up. A web search finds its page on whichever listing site has it.
export const lookUp=(address,zip)=>'https://www.google.com/search?q='+encodeURIComponent(`"${address}" Dunwoody GA ${zip||''} for sale or rent`.replace('  ',' '));
let shown;
export function showLinks(box,zip){if(zip===shown)return;shown=zip;box.replaceChildren(...linksFor(zip).map(([text,href])=>Object.assign(document.createElement('a'),{textContent:text,href,target:'_blank',rel:'noopener noreferrer'})))}
