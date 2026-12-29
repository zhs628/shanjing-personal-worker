import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PersonalRelay} from '../worker.mjs';
const RealResponse=globalThis.Response;
globalThis.Response=class extends RealResponse {constructor(body,init={}){if(init.status===101){super(null,{status:200});this.client=init.webSocket}else super(body,init)}};
const peers=[];
globalThis.WebSocketPair=class {constructor(){const client={};const server={readyState:1,sent:[],closed:false,serializeAttachment(v){this.attachment=v},deserializeAttachment(){return this.attachment},send(v){this.sent.push(JSON.parse(v))},close(){this.closed=true;this.readyState=3}};peers.push(server);return [client,server]}};
test('shared device keeps both sockets; each RPC goes to newest, then falls back',async()=>{
 let hash;const sockets=[];
 const sql={exec(q,v){if(q.startsWith('SELECT'))return {toArray:()=>hash?[{code_hash:hash}]:[]};if(q.startsWith('INSERT'))hash=v;return {toArray:()=>[]}}};
 const ctx={storage:{sql,transactionSync:fn=>fn()},getWebSockets:()=>sockets,acceptWebSocket:s=>sockets.push(s)};
 const relay=new PersonalRelay(ctx);
 const url='https://example.test/browser?id=12345678-1234-4123-8123-123456789abc&code=ABCDEFGH';
 const request=()=>new Request(url,{headers:{Upgrade:'websocket',Origin:'https://shan-jing-trails-6f27.zhanghaosheng628.chatgpt.site'}});
 await relay.fetch(request());await relay.fetch(request());
 assert.equal(sockets.length,2);assert.equal(sockets[0].closed,false);
 async function call(id,index){const pending=relay.fetch(new Request('https://example.test/mcp/test',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id,method:'ping'})}));await new Promise(r=>setTimeout(r,0));const msg=sockets[index].sent.at(-1);assert(msg);relay.webSocketMessage(sockets[index],JSON.stringify({request:msg.request,reply:{jsonrpc:'2.0',id,result:{ok:true}}}));assert.equal((await (await pending).json()).result.ok,true)}
 await call(1,1);assert.equal(sockets[0].sent.length,0);
 sockets[1].readyState=3;relay.webSocketClose(sockets[1]);await call(2,0);
});
