import test from 'node:test';
import assert from 'node:assert/strict';
import {handle,PersonalSync,PersonalRelay} from '../worker.mjs';
const id='44b04959-3c68-4228-b495-94ccf566db00';
const root='https://worker.example';
const request=(path,init={})=>new Request(root+path,init);
const env={PERSONAL_SYNC:{idFromName:n=>n,get:()=>({fetch:async()=>new Response(null,{status:204})})}, PERSONAL_RELAY:{idFromName:n=>n,get:()=>({fetch:async()=>new Response('routed')})}};
test('sync and browser routing do not require credentials or enrollment',async()=>{
 assert.equal((await handle(request('/sync/v1/any-space'),env)).status,204);
 assert.equal((await handle(request('/browser?id='+id),env)).status,200);
 assert.equal((await handle(request('/browser'),env)).status,200);
 assert.equal((await handle(request('/mcp'),env)).status,200);
 assert.equal((await handle(request('/mcp/'+id),env)).status,200);
 const pre=await handle(request('/sync/v1/any-space',{method:'OPTIONS',headers:{origin:'https://other.example'}}),env);
 assert.equal(pre.headers.get('Access-Control-Allow-Origin'),'*');
});
test('sync allows reads despite previous owner identity',async()=>{
 const ctx={storage:{sql:{exec(sql){if(sql.startsWith('CREATE TABLE'))return {};if(sql.includes('SELECT rev,size'))return {toArray:()=>[]};throw Error('unexpected SQL '+sql)}}}};
 const sync=new PersonalSync(ctx);
 assert.equal((await sync.fetch(request('/sync/v1/new-space'))).status,204);
});
test('relay still checks protocol framing but not device code or origin',async()=>{
 const ctx={storage:{sql:{exec(){}}},getWebSockets:()=>[]};const relay=new PersonalRelay(ctx);
 const r=await relay.fetch(request('/browser?id='+id,{headers:{Origin:'https://different.example'}}));
 assert.equal(r.status,400);
});
test('tiny relay accepts cross-origin preflight without credentials',async()=>{
 const r=await handle(request('/tiny/v1/fetch',{method:'OPTIONS',headers:{Origin:'https://different.example'}}),env);
 assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'*');
});
