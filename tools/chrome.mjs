// Which browser the tests and tools start: chromium.launch({ channel: CHANNEL, ... }).
// On your own computer that is Chrome for Testing, a browser of their own. With the installed Chrome, a Mac takes our invisible copies for
// yours, and a click on its icon opens no window. Get it with: make browser. Without it, and on GitHub, it is the installed Chrome.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
export const choose = (github, own) => (!github && own ? 'chromium' : 'chrome');
export const CHANNEL = choose(!!process.env.CI, existsSync(chromium.executablePath()));
