// Counts what a page keeps on the graphics card, for tools/long-ride.mjs and the tests: page.addInitScript(countGpu), then window.gpu in the page.
// Chrome does not tell a page how much graphics memory it uses, so this adds up what the page asks for. That is the same on every machine. The
// screen itself is not in it, and the chip may round up.
// A buffer or picture should be deleted by the code that made it. One that is only forgotten stays until the browser cleans up, and the browser
// does not know how large it is, so that can take long: those are counted as forgotten.
export function countGpu() {
  const kept = new Set(),
    of = new WeakMap(),
    gpu = (window.gpu = {
      made: 0,
      deleted: 0,
      forgotten: 0,
      forgottenBytes: 0,
      forgottenKinds: {},
      get buffers() {
        return [...kept].filter((r) => r.kind === 'buffer').length;
      },
      get textures() {
        return [...kept].filter((r) => r.kind === 'texture').length;
      },
      get bytes() {
        let n = 0;
        for (const r of kept) n += r.bytes;
        return n;
      },
      get pictureBytes() {
        let n = 0;
        for (const r of kept) if (r.kind === 'texture') n += r.bytes;
        return n;
      },
      // The pictures that are kept, by size, to find out which ones pile up.
      get sizes() {
        const all = {};
        for (const r of kept) if (r.kind === 'texture') all[r.size] = (all[r.size] ?? 0) + 1;
        return all;
      },
    }),
    lost = new FinalizationRegistry((r) => {
      if (!kept.delete(r)) return;
      gpu.forgotten++;
      gpu.forgottenBytes += r.bytes;
      const what = r.size || `${r.kind} of ${r.bytes} bytes`;
      gpu.forgottenKinds[what] = (gpu.forgottenKinds[what] ?? 0) + 1;
    });
  const PIXEL = { 0x8229: 1, 0x822b: 2, 0x881a: 8, 0x8814: 16, 0x822d: 2, 0x822e: 4, 0x822f: 4, 0x8230: 8 }, // R8, RG8, RGBA16F, RGBA32F and so on
    pixel = (format) => PIXEL[format] ?? 4;
  const watch = (gl) => {
    const bound = {};
    let unit = 0;
    const wrap = (name, f) => {
      const was = gl[name];
      gl[name] = function (...a) {
        const out = was.apply(gl, a);
        f(out, ...a);
        return out;
      };
    };
    for (const [kind, name] of [
      ['buffer', 'Buffer'],
      ['texture', 'Texture'],
      ['renderbuffer', 'Renderbuffer'],
    ]) {
      wrap(`create${name}`, (o) => {
        if (!o) return;
        const r = { kind, bytes: 0, size: '' };
        kept.add(r);
        of.set(o, r);
        lost.register(o, r);
        gpu.made++;
      });
      wrap(`delete${name}`, (_, o) => {
        if (o && kept.delete(of.get(o))) gpu.deleted++;
      });
    }
    const textureAt = (target) => bound[`${unit} ${target >= 0x8515 && target <= 0x851a ? 0x8513 : target}`]; // the six sides of a cube are one
    wrap('bindBuffer', (_, target, o) => (bound[target] = o && of.get(o)));
    wrap('bindRenderbuffer', (_, target, o) => (bound[target] = o && of.get(o)));
    wrap('activeTexture', (_, u) => (unit = u));
    wrap('bindTexture', (_, target, o) => (bound[`${unit} ${target}`] = o && of.get(o)));
    wrap('bufferData', (_, target, data, use, from = 0, length = 0) => {
      const r = bound[target];
      if (!r) return;
      if (typeof data === 'number') r.bytes = data;
      else
        r.bytes = length
          ? length * (data.BYTES_PER_ELEMENT ?? 1)
          : data.byteLength - from * (data.BYTES_PER_ELEMENT ?? 1);
    });
    const storage = (_, target, levels, format, w, h, d = 1) => {
      const r = textureAt(target);
      if (!r) return;
      r.size = `${w} x ${h}`;
      r.bytes = 0;
      for (let l = 0; l < levels; l++) r.bytes += Math.max(1, w >> l) * Math.max(1, h >> l) * d * pixel(format);
    };
    wrap('texStorage2D', storage);
    wrap('texStorage3D', storage);
    wrap('texImage2D', (_, target, level, format, ...rest) => {
      const r = textureAt(target),
        [w, h] = rest.length > 3 ? rest : [rest[2]?.width ?? 0, rest[2]?.height ?? 0];
      if (!r || level) return;
      r.size = `${w} x ${h}`;
      r.bytes = w * h * pixel(format);
    });
    wrap('renderbufferStorage', (_, target, format, w, h) => {
      if (bound[target]) bound[target].bytes = w * h * pixel(format);
    });
    wrap('renderbufferStorageMultisample', (_, target, samples, format, w, h) => {
      if (bound[target]) bound[target].bytes = w * h * pixel(format) * Math.max(1, samples);
    });
    return gl;
  };
  const seen = new WeakSet(),
    get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
    const gl = get.call(this, kind, ...more);
    if (!gl || !/webgl/.test(kind) || seen.has(gl)) return gl;
    seen.add(gl);
    return watch(gl);
  };
}
