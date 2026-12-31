// Links about the project itself, at the bottom of the menu. An empty one is not shown.
export const LINKS={
 source:'',      // 'https://github.com/cityhop-org/cityhop' once that page is public
 donate:''       // the Open Collective or GitHub Sponsors page
};
const NAME={source:'Code on GitHub',donate:'Donate'};
export function projectLinks(root,links=LINKS){for(const k in NAME)if(links[k])root.append(Object.assign(document.createElement('a'),{href:links[k],textContent:NAME[k],target:'_blank',rel:'noopener noreferrer'}))}
