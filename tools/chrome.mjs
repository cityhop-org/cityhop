// Which browser the tests and tools start: chromium.launch({ channel: CHANNEL, ... }).
// On your own computer that is Chrome for Testing, a browser of their own. With the installed Chrome, a Mac takes our invisible copies for
// yours, and a click on its icon opens no window. Get it with: make browser. Without it, and on GitHub, it is the installed Chrome.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
export const choose = (github, own) => (!github && own ? 'chromium' : 'chrome');
export const CHANNEL = choose(!!process.env.CI, existsSync(chromium.executablePath()));
// How it draws. A Mac has a graphics chip, also at GitHub. Linux there has none: Mesa's lavapipe (DRAW=lavapipe, package mesa-vulkan-drivers)
// draws two to three times as many pictures a second as SwiftShader, which comes with Chrome.
export const drawing = (platform, way) => {
  if (platform === 'darwin') return ['--use-angle=metal'];
  if (way === 'lavapipe')
    return ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--disable-vulkan-surface'];
  return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
};
export const DRAW = drawing(process.platform, process.env.DRAW);
