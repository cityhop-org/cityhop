// The picture before this one: where light that bounces, and reflections, take their colours from.
import * as T from '../../../vendor/three.module.min.js';
export function past() {
  const size = new T.Vector2(),
    last = new T.Vector2(),
    seen = new T.Matrix4(); // from a place in the city to its place on that picture
  let picture: T.FramebufferTexture | null = null;
  return {
    seen,
    get texture() {
      return picture;
    },
    // Right after the city is drawn.
    take(R: T.WebGLRenderer, cam: T.Camera) {
      R.getDrawingBufferSize(size);
      if (!picture || !last.equals(size)) {
        picture?.dispose();
        picture = new T.FramebufferTexture(size.x, size.y);
        picture.minFilter = picture.magFilter = T.LinearFilter;
        last.copy(size);
      }
      R.copyFramebufferToTexture(picture);
      seen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    },
    dispose() {
      picture?.dispose();
      picture = null;
    },
  };
}
