// Dedicated, single-owner 山径 service. Isolated Tiny Browser transport.
const APP_ORIGIN='https://shan-jing-trails-6f27.zhanghaosheng628.chatgpt.site';
const MAX=32*1024*1024, CHUNK=1024*1024, PREFIX='/sync/v1/';
const encoder=new TextEncoder();
const isHex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return !x};
export const syncSpace=async token=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode('shanjing-sync-space-v1:'+token))),x=>x.toString(16).padStart(2,'0')).join('');
const cors={'Access-Control-Allow-Origin':APP_ORIGIN,'Access-Control-Allow-Methods':'GET, PUT, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, If-Match, If-None-Match','Access-Control-Expose-Headers':'X-Trail-Revision','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
const headers=(rev,extra={})=>({...cors,...(rev===undefined?{}:{'X-Trail-Revision':String(rev)}),...extra});
const json=(value,status=200,rev)=>new Response(JSON.stringify(value),{status,headers:headers(rev,{'Content-Type':'application/json; charset=utf-8'})});
const empty=(status,rev)=>new Response(null,{status,headers:headers(rev)});
const fail=(status,error,rev)=>json({error},status,rev);
async function body(request){
  let len=request.headers.get('Content-Length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>MAX))throw Error('size');
  if(!request.body)throw Error('size');
  let size=0;const chunks=[];const reader=request.body.getReader();
  try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();throw Error('size')}chunks.push(value)}}finally{reader.releaseLock()}
  if(size<28)throw Error('size');
  const bytes=new Uint8Array(size);let n=0;for(const b of chunks){bytes.set(b,n);n+=b.byteLength}return bytes;
}
export class PersonalSync {
  constructor(ctx){this.ctx=ctx;this.sql=ctx.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS snapshot_meta (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, size INTEGER NOT NULL)');this.sql.exec('CREATE TABLE IF NOT EXISTS snapshot_parts (idx INTEGER PRIMARY KEY, data BLOB NOT NULL)');this.sql.exec('CREATE TABLE IF NOT EXISTS owner_identity (id INTEGER PRIMARY KEY CHECK(id=1), space TEXT NOT NULL)')}
  async fetch(request){
    const url=new URL(request.url);const tail=url.pathname.slice(PREFIX.length);
    if(tail==='health'&&request.method==='GET')return json({service:'shanjing-sync',protocol:1,storage:'durable',scope:'single-user',maxBytes:MAX});
    if(request.method==='GET'){
      const identity=this.sql.exec('SELECT space FROM owner_identity WHERE id=1').toArray()[0];if(identity&&!same(identity.space,tail))return fail(403,'worker belongs to another owner');
      const m=this.sql.exec('SELECT rev,size FROM snapshot_meta WHERE id=1').toArray()[0];if(!m)return empty(204,0);
      if(request.headers.get('If-None-Match')===String(m.rev))return empty(304,m.rev);
      const parts=this.sql.exec('SELECT data FROM snapshot_parts ORDER BY idx').toArray();
      const result=new Uint8Array(m.size);let pos=0;for(const row of parts){const b=new Uint8Array(row.data);if(pos+b.length>result.length)return fail(503,'snapshot unavailable');result.set(b,pos);pos+=b.length}
      if(pos!==m.size)return fail(503,'snapshot unavailable');
      return new Response(result,{headers:headers(m.rev,{'Content-Type':'application/octet-stream','Content-Length':String(m.size)})});
    }
    if(request.method!=='PUT')return fail(405,'method not allowed');
    const raw=request.headers.get('If-Match')||'';const expected=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(expected)||expected>=Number.MAX_SAFE_INTEGER)return fail(428,'revision required');
    let data;try{data=await body(request)}catch{return fail(413,'invalid snapshot size')}
    return this.ctx.storage.transactionSync(()=>{
      const identity=this.sql.exec('SELECT space FROM owner_identity WHERE id=1').toArray()[0];if(identity&&!same(identity.space,tail))return fail(403,'worker belongs to another owner');
      const current=this.sql.exec('SELECT rev FROM snapshot_meta WHERE id=1').toArray()[0]?.rev||0;
      if(current!==expected)return fail(409,'revision changed',current);
      if(!identity)this.sql.exec('INSERT INTO owner_identity(id,space) VALUES(1,?)',tail);
      this.sql.exec('DELETE FROM snapshot_parts');
      for(let i=0;i<data.byteLength;i+=CHUNK){const part=data.slice(i,i+CHUNK);this.sql.exec('INSERT INTO snapshot_parts(idx,data) VALUES(?,?)',i/CHUNK,part.buffer)}
      const rev=current+1;
      this.sql.exec('INSERT INTO snapshot_meta(id,rev,size) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,size=excluded.size',rev,data.byteLength);
      return empty(204,rev);
    });
  }
}
const pages={
  welcome:{title:'山径 · 浏览工作区',text:'独立山径 Worker 已连通。此页面只展示本服务提供的测试文档，不向第三方网站转发请求。',items:[['旅行资料','通过山径资料库管理来源和核验时间。'],['路线规划','地图和路网仍使用山径既有本机功能。'],['同步','这个 Worker 仅接受唯一所有者空间。']]},
  connection:{title:'通信状态',text:'这是受控的本服务页面，可以在山径中打开和操作。浏览会话不共享第三方网站的登录状态。',items:[['连接','HTTPS · 受控页面'],['范围','仅本站内置页面'],['安全','不转发任意网址，不获取第三方登录凭据。']]}
};
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function page(id){
 const p=Object.hasOwn(pages,id)?pages[id]:null;if(!p)return fail(404,'unknown workspace page');
 const content=p.items.map(([a,b])=>'<article><h3>'+escape(a)+'</h3><p>'+escape(b)+'</p></article>').join('');
 const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>'+escape(p.title)+'</title><style>body{font:16px system-ui;margin:0;padding:18px;background:Canvas;color:CanvasText}h2{font-size:22px;margin:.3em 0}p{line-height:1.6}nav{display:flex;gap:12px;margin:16px 0}a{color:LinkText}article{border-block-start:1px solid color-mix(in srgb,CanvasText 16%,transparent);padding:12px 0}h3{font-size:16px;margin:0}article p{margin:5px 0}input{font:inherit;padding:12px;width:100%;box-sizing:border-box;border-radius:10px;border:1px solid GrayText;background:Canvas;color:CanvasText}</style></head><body><h2>'+escape(p.title)+'</h2><p>'+escape(p.text)+'</p><nav><a href="/workspace/v1/page/welcome">首页</a><a href="/workspace/v1/page/connection">连接详情</a></nav><input id="q" aria-label="搜索当前页面" placeholder="搜索当前页面">'+content+'<script src="/workspace/v1/page.js"></script></body></html>';
 return new Response(html,{headers:headers(undefined,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors "+APP_ORIGIN+"; form-action 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'})});
}
const pageJS=`(()=>{const input=document.getElementById('q');const publish=()=>{const visible=[...document.querySelectorAll('article')].filter(x=>!x.hidden).map(x=>x.innerText);parent.postMessage({type:'shanjing-workspace-page',page:location.pathname,title:document.title,text:document.querySelector('h2').innerText+'\\n'+document.querySelector('body>p').innerText+'\\n'+visible.join('\\n'),filter:input.value},${JSON.stringify(APP_ORIGIN)})};input.addEventListener('input',()=>{for(const a of document.querySelectorAll('article'))a.hidden=!a.innerText.includes(input.value);publish()});publish()})()`;
// Device-only JSON-RPC relay; not a proxy. Registered client IDs are owner-assigned,
// and the device's separate random code is pinned on its first connection.
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
export const deviceHash=id=>sha('shanjing-device-v1:'+id);
const rpcError=(id,code,message,status=200)=>json({jsonrpc:'2.0',id:id??null,error:{code,message}},status);
const MAX_RPC=900000,MAX_REPLY=4*1024*1024;
export class PersonalRelay {
 constructor(ctx){this.ctx=ctx;this.sql=ctx.storage.sql;this.pending=new Map();this.sql.exec('CREATE TABLE IF NOT EXISTS device_identity (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL)')}
 async fetch(request){
  const url=new URL(request.url);
  // Internal check only. Never enroll a device or change an MCP connection here.
  if(url.pathname==='/verify-tiny'){
   const row=this.sql.exec('SELECT code_hash FROM device_identity WHERE id=1').toArray()[0];
   const proof=request.headers.get('X-Tiny-Proof');
   return new Response(null,{status:row && isHex(proof) && same(proof,await sha('tiny-v1:'+row.code_hash))?204:401});
  }
  if(url.pathname==='/browser'){
   const id=url.searchParams.get('id')||'',code=url.searchParams.get('code')||'';
   if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket'||request.headers.get('Origin')!==APP_ORIGIN||!UUID.test(id)||!/^[A-Z0-9]{8}$/.test(code))return fail(403,'invalid device connection');
   const digest=await sha('shanjing-device-code-v1:'+id+':'+code);
   const allowed=this.ctx.storage.transactionSync(()=>{const r=this.sql.exec('SELECT code_hash FROM device_identity WHERE id=1').toArray()[0];if(r)return same(r.code_hash,digest);this.sql.exec('INSERT INTO device_identity(id,code_hash) VALUES(1,?)',digest);return true});
   if(!allowed)return fail(403,'device code did not match');
   const pair=new WebSocketPair(),client=pair[0],server=pair[1];
   // Multiple tabs may share an owner device identity. Keep their connections
   // alive; closing the previous tab makes both clients reconnect forever.
   if(this.ctx.getWebSockets().filter(ws=>ws.readyState===1).length>=16)return fail(429,'too many device connections');
   server.serializeAttachment({connectedAt:Date.now()});
   this.ctx.acceptWebSocket(server);
   return new Response(null,{status:101,webSocket:client});
  }
  if(request.method!=='POST')return fail(405,'use JSON-RPC POST');
  let m;try{
   const declared=request.headers.get('Content-Length');if(declared!==null&&Number(declared)>MAX_RPC)return fail(413,'RPC too large');
   if(!request.body)return rpcError(null,-32700,'Parse error',400);const reader=request.body.getReader(),chunks=[];let size=0;try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RPC){await reader.cancel();return fail(413,'RPC too large')}chunks.push(value)}}finally{reader.releaseLock()}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}m=JSON.parse(new TextDecoder().decode(bytes));
  }catch{return rpcError(null,-32700,'Parse error',400)}
  if(!m||Array.isArray(m)||m.jsonrpc!=='2.0'||typeof m.method!=='string'||(m.id!==undefined&&m.id!==null&&typeof m.id!=='string'&&typeof m.id!=='number'))return rpcError(null,-32600,'Invalid request',400);
  if(m.id===undefined&&m.method.startsWith('notifications/'))return empty(202);
  if(!['initialize','ping','tools/list','tools/call'].includes(m.method))return rpcError(m.id,-32601,'Unknown method');
  if(m.id===undefined)return rpcError(null,-32600,'Request id required',400);
  // Execute a call on only one client: prefer the most recently connected tab.
  // Existing sockets without an attachment remain compatible across upgrades.
  const ws=this.ctx.getWebSockets().filter(x=>x.readyState===1).reduce((best,x)=>!best||(x.deserializeAttachment()?.connectedAt||0)>=(best.deserializeAttachment()?.connectedAt||0)?x:best,null);
  if(!ws)return rpcError(m.id,-32001,'山径设备未连接，请在 App 中开启 AI 连接',503);
  if(this.pending.size>=3)return rpcError(m.id,-32002,'设备正在处理请求，请稍后重试',429);
  const requestId=crypto.randomUUID();
  return new Promise(resolve=>{
   const timer=setTimeout(()=>{this.pending.delete(requestId);resolve(rpcError(m.id,-32003,'设备响应超时',504))},45000);
   this.pending.set(requestId,{ws,timer,resolve,id:m.id});
   try{ws.send(JSON.stringify({request:requestId,message:m}))}catch{clearTimeout(timer);this.pending.delete(requestId);resolve(rpcError(m.id,-32001,'设备已断开',503))}
  });
 }
 reject(ws){for(const [id,p] of this.pending){if(p.ws===ws){clearTimeout(p.timer);this.pending.delete(id);p.resolve(rpcError(p.id,-32001,'设备已断开',503))}}}
 webSocketMessage(ws,message){
  if(typeof message!=='string'||message.length>MAX_REPLY)return;let v;try{v=JSON.parse(message)}catch{return}
  const p=this.pending.get(v?.request);if(!p||p.ws!==ws||!v.reply||v.reply.jsonrpc!=='2.0'||v.reply.id!==p.id)return;
  clearTimeout(p.timer);this.pending.delete(v.request);p.resolve(json(v.reply));
 }
 webSocketClose(ws){this.reject(ws)}
 webSocketError(ws){this.reject(ws);try{ws.close(1011,'Device error')}catch{}}
}
async function routeDevice(request,env,url){
 const id=url.pathname==='/browser'?url.searchParams.get('id')||'':url.pathname.slice('/mcp/'.length);
 const allowed=String(env.OWNER_DEVICE_HASHES||'').split(',').map(s=>s.trim());
 if(!env.PERSONAL_RELAY||!allowed.length||allowed.length>8||!allowed.every(isHex)||!UUID.test(id))return fail(404,'device not registered');
 const hash=await deviceHash(id);if(!allowed.some(x=>same(x,hash)))return fail(404,'device not registered');
 // Separate object per approved device of this Worker owner.
 return env.PERSONAL_RELAY.get(env.PERSONAL_RELAY.idFromName(hash)).fetch(request);
}
const LAB_ORIGIN='https://shanjing-browser-lab.zhanghaosheng628.chatgpt.site';
const route='/tiny/v1/fetch';
// Guest headers pass through unchanged, since sites check Origin, Referer and their
// own X-* headers. Credentials, hop-by-hop and network-identity headers do not.
const blockedHeader=k=>['authorization','cookie','x-api-key','host','content-length','accept-encoding','connection','keep-alive','te','trailer','transfer-encoding','upgrade','expect','via','forwarded','x-real-ip','true-client-ip','x-tiny-request'].includes(k)||/^(cf-|proxy-|x-forwarded-)/.test(k);
const resultHeaders=['content-type','content-length','content-range','accept-ranges','etag','last-modified','cache-control','expires','location','content-disposition','vary','date','access-control-allow-origin','access-control-allow-methods','access-control-allow-headers','access-control-expose-headers','access-control-allow-credentials','content-security-policy','x-frame-options','referrer-policy','cross-origin-resource-policy','cross-origin-opener-policy','cross-origin-embedder-policy'];
function publicTarget(raw,self){
 const u=new URL(raw);
 // Use Workers public fetch with a DNS name only. Never follow a redirect here.
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||
    !/^[a-z0-9.-]+\.[a-z][a-z0-9-]*$/i.test(u.hostname)||
    /\.(localhost|local|internal|lan|home|arpa|onion)$/.test(u.hostname)||
    u.hostname===self||u.hostname==='shanjing-personal.zhanghaosheng628.workers.dev')throw Error('target');
 u.hash='';return u;
}
function encodeMeta(data){
 return btoa(String.fromCharCode(...encoder.encode(JSON.stringify(data))));
}
async function tiny(req,env){
 const origin=req.headers.get('origin');
 if(origin!==APP_ORIGIN && origin!==LAB_ORIGIN)return new Response(null,{status:403});
 const h={'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; sandbox",'Content-Type':'application/octet-stream',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Tiny-Request',
  'Access-Control-Expose-Headers':'X-Tiny-Response'};
 h['Access-Control-Allow-Origin']=origin;
 const error=status=>new Response(null,{status,headers:h});
 if(req.method==='OPTIONS')return error(204);
 if(req.method!=='POST')return error(405);
 const credentials=/^Bearer ([a-f0-9-]{36})[.]([a-f0-9]{64})$/.exec(req.headers.get('authorization')||'');
 if(!credentials||!UUID.test(credentials[1])||!env.PERSONAL_RELAY)return error(401);
 const hash=await deviceHash(credentials[1]);
 const devices=String(env.OWNER_DEVICE_HASHES||'').split(',').map(s=>s.trim());
 if(devices.length>8||!devices.every(isHex)||!devices.some(x=>same(x,hash)))return error(401);
 const device=env.PERSONAL_RELAY.get(env.PERSONAL_RELAY.idFromName(hash));
 const verify=await device.fetch(new Request('https://device.internal/verify-tiny',{headers:{'X-Tiny-Proof':credentials[2]}}));
 if(verify.status!==204)return error(401);
 const meta=req.headers.get('x-tiny-request');
 if(!meta||meta.length>16384)return error(400);
 let target,method,jar=false,out=new Headers();
 try{
  const m=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(meta),c=>c.charCodeAt(0))));
  target=publicTarget(m.url,new URL(req.url).hostname);
  method=m.method;
  if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(method))return error(405);
  jar=m.guestJar===true&&target.protocol==='https:';
  if(jar&&m.guestCookie)out.set('Cookie',m.guestCookie);
  const input=new Headers(m.headers);
  for(const [k,v] of input)if(!blockedHeader(k))out.set(k,v);
 }catch{return error(400)}
 try{
  const body=['GET','HEAD'].includes(method)?null:req.body;
  const r=await fetch(target.href,{method,body,headers:out,redirect:'manual',signal:AbortSignal.any && req.signal ? AbortSignal.any([req.signal,AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000)});
  const headers={};
  for(const k of resultHeaders)if(r.headers.has(k))headers[k]=r.headers.get(k);
  if(r.headers.has('content-encoding'))delete headers['content-length'];
  const cookies=jar&&r.headers.has('set-cookie')?(r.headers.getSetCookie?.()??r.headers.getAll?.('Set-Cookie')??[r.headers.get('Set-Cookie')]):[];
  const info=encodeMeta({status:r.status,statusText:r.statusText,headers,cookies});
  if(info.length>32768){await r.body?.cancel();return error(502)}
  h['X-Tiny-Response']=info;
  return new Response(r.body,{status:200,headers:h});
 }catch{return error(502)}
}
export async function handle(request,env){
 const url=new URL(request.url);
 if(url.pathname===route)return tiny(request,env);
 if(request.method==='OPTIONS')return empty(204);
 if(url.pathname==='/browser'||url.pathname.startsWith('/mcp/'))return routeDevice(request,env,url);
 if(url.pathname==='/'||url.pathname==='/workspace/v1/health'){
   if(request.method!=='GET')return fail(405,'method not allowed');
   return json({service:'shanjing-personal',version:1,scope:'single-user',workspace:'controlled-first-party',syncConfigured:isHex(env.OWNER_SPACE)&&Boolean(env.PERSONAL_SYNC),aiConfigured:Boolean(env.PERSONAL_RELAY&&String(env.OWNER_DEVICE_HASHES||'').split(',').every(isHex)),pages:['welcome','connection']});
 }
 if(url.pathname==='/workspace/v1/page.js'&&request.method==='GET')return new Response(pageJS,{headers:headers(undefined,{'Content-Type':'text/javascript; charset=utf-8'})});
 if(url.pathname.startsWith('/workspace/v1/page/')&&request.method==='GET')return page(url.pathname.slice('/workspace/v1/page/'.length));
 if(!url.pathname.startsWith(PREFIX))return fail(404,'not found');
 if(!isHex(env.OWNER_SPACE)||!env.PERSONAL_SYNC)return fail(503,'owner space not provisioned');
 const tail=url.pathname.slice(PREFIX.length);
 if(tail!=='health'){
   if(url.search||!isHex(tail)||!same(tail,env.OWNER_SPACE))return fail(403,'owner space not provisioned');
   const token=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization')||'')?.[1];
   if(!token||!same(await syncSpace(token),env.OWNER_SPACE))return fail(401,'unauthorized');
 }else if(request.method!=='GET')return fail(405,'method not allowed');
 return env.PERSONAL_SYNC.get(env.PERSONAL_SYNC.idFromName('owner')).fetch(request);
}
export default {async fetch(request,env){try{return await handle(request,env)}catch{return fail(503,'service temporarily unavailable')}}};

