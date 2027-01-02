// A part of the page, and what kind of element it has to be.
export const must = <E extends Element>(e: Element | null, kind: new () => E, name: string): E => {
    if (e instanceof kind) return e;
    throw Error(`The page has no ${name}`);
  },
  $ = (id: string) => must(document.getElementById(id), HTMLElement, id);
