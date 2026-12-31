import test from 'node:test';
import assert from 'node:assert/strict';
import {linksFor} from '../../web/src/links.js';
test('known zip gets both sites, over https',()=>{const l=linksFor('30338');assert.equal(l.length,4);assert.ok(l.every(([,u])=>u.startsWith('https://')&&u.includes('30338')))});
test('other zips get Redfin only, and no zip gets nothing',()=>{assert.equal(linksFor('30360').length,2);assert.deepEqual(linksFor(''),[])});
