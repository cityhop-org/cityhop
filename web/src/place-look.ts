// How the line of places and the large message look and move. Here and not in style.css, so that the start does not wait for it.
// Only transforms and opacity move: the graphics chip does that alone. Whoever asked for less motion gets the same words, standing still.
export const CSS = `
#places{position:fixed;left:0;bottom:24px;display:flex;height:26px;zoom:var(--k,1);font:12px/26px var(--data);color:var(--text)}
#places[hidden],.bare>#places,.bare>#arrival{display:none!important}
#places span{position:relative;flex:none;height:26px;overflow:hidden;background:var(--panel);border-left:1px solid var(--line-strong)}
#places .city{border-left:2px solid var(--brand)}#places .no{display:none}
#places b{position:absolute;inset:0 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}#places .city b{font-weight:700}#places :is(.zip,.school) b{color:var(--muted)}
#places b::after{content:attr(data-t) / "";position:absolute;inset:0;overflow:hidden;text-overflow:ellipsis;color:var(--brand);background:var(--bg);opacity:0}
#places .in{animation:place-in .42s cubic-bezier(.2,.8,.2,1) var(--wait,0ms) backwards}#places .out{animation:place-out .42s cubic-bezier(.2,.8,.2,1) var(--wait,0ms) forwards}
#places .in::after{animation:place-lit 1.9s ease-in var(--wait,0ms) backwards}#places .first{animation:place-fade .5s ease-out}
@keyframes place-in{from{transform:translateY(100%)}}@keyframes place-out{to{transform:translateY(-100%)}}@keyframes place-lit{0%,45%{opacity:1}to{opacity:0}}@keyframes place-fade{from{opacity:0}}
@media(max-width:1090px){#places{bottom:70px}}@media(max-width:700px){#places{bottom:112px}}
#arrival{position:fixed;left:0;top:0;width:max-content;min-width:min(300px,calc(100vw - 32px));max-width:min(560px,calc(100vw - 32px));padding:16px 30px 17px;text-align:center;text-wrap:balance;pointer-events:none}
#arrival div{position:relative}#arrival .name{font:700 34px/1.15 var(--ui);letter-spacing:-.02em;color:var(--text)}#arrival .place{margin-top:5px;font:500 14px/1.4 var(--ui);color:var(--muted)}#arrival .fact{margin-top:7px;font:500 13px/1.4 var(--data);color:var(--brand)}
#arrival i{position:absolute;inset:0}#arrival .back{background:var(--panel);opacity:.86}
#arrival :is(.left,.right){--t:linear-gradient(var(--text),var(--text));background:var(--t) 0 0/16px 2px,var(--t) 0 0/2px 16px,var(--t) 0 100%/16px 2px,var(--t) 0 100%/2px 16px;background-repeat:no-repeat}#arrival .right{scale:-1 1}
#arrival .left,#arrival .right{animation:arrive-side 3.6s both}#arrival .back{animation:arrive-back 3.6s both}#arrival div{animation:arrive-up 3.6s both}#arrival .place{animation-delay:.12s}#arrival .fact{animation-delay:.24s}
@keyframes arrive-side{0%{transform:translateX(50%);opacity:0;animation-timing-function:cubic-bezier(.16,1,.3,1)}3%{opacity:1}16%,88%{transform:none;opacity:1;animation-timing-function:cubic-bezier(.7,0,.84,0)}to{transform:translateX(50%);opacity:0}}
@keyframes arrive-back{0%{transform:scaleX(0);animation-timing-function:cubic-bezier(.16,1,.3,1)}16%,88%{transform:none;animation-timing-function:cubic-bezier(.7,0,.84,0)}to{transform:scaleX(0)}}
@keyframes arrive-up{0%,7%{transform:translateY(12px);opacity:0;animation-timing-function:cubic-bezier(.16,1,.3,1)}20%,74%{transform:none;opacity:1;animation-timing-function:ease-in}82%,to{transform:translateY(-6px);opacity:0}}
@media(max-width:700px){#arrival{padding:13px 22px 14px}#arrival .name{font-size:25px}#arrival .place{font-size:13px}#arrival .fact{font-size:12px}}
#heard{position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(prefers-reduced-motion:reduce){#places b,#arrival *{animation:none!important}#places .out{display:none}#places .in::after{animation:place-still 1.5s step-end!important}}
@keyframes place-still{from{opacity:1}to{opacity:0}}
`;
