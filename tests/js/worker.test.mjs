import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{wanted} from '../../worker/index.js';
const pack='map/13089/0123456789.pack',env={MAPS:{get:async(key,o)=>key===pack?{size:1000,body:'x'.repeat(o.range.length)}:key==='versions/13.json'?{body:'{}'}:null}};
const ask=(path,headers={},method='GET')=>worker.fetch(new Request('https://x.test/us/'+path,{headers,method}),env);
test('a piece of a pack comes back with the right headers',async()=>{const r=await ask(pack,{range:'bytes=100-199'});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 100-199/1000');assert.equal((await r.text()).length,100);assert.match(r.headers.get('cache-control'),/immutable/)});
test('a whole pack, or too much of one, is refused',async()=>{for(const h of[{},{range:'bytes=0-'},{range:'bytes=0-99999999'},{range:'bytes=9-2'}])assert.equal((await ask(pack,h)).status,416)});
test('only map files can be asked for',async()=>{for(const p of['','history/13/2027.json','versions/','../secret','map/13089/','versions/13.json/x','map/1/0123456789.pack'])assert.equal((await ask(p)).status,404);assert.equal((await ask('versions/13.json')).status,200);assert.equal((await ask('versions/13.json',{},'DELETE')).status,405)});
test('ranges',()=>{assert.deepEqual(wanted('bytes=0-9',Infinity),{offset:0,length:10});assert.equal(wanted('items=0-9',99),null)});
