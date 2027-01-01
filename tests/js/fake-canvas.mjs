// geo.ts imports world.ts, which draws its textures on canvases as it loads. Node has no canvas, so accept any drawing.
const context = new Proxy({}, { get: (o, k) => o[k] ?? (() => ({ width: 0 })), set: (o, k, v) => ((o[k] = v), true) });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context }) };
globalThis.addEventListener ??= () => {}; // rider.ts listens for keys
