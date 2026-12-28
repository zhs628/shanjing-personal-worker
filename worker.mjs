// Dedicated, single-owner 山径 service. No generic outbound proxy.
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
export async function handle(request,env){
 const url=new URL(request.url);
 if(request.method==='OPTIONS')return empty(204);
 if(url.pathname==='/'||url.pathname==='/workspace/v1/health'){
   if(request.method!=='GET')return fail(405,'method not allowed');
   return json({service:'shanjing-personal',version:1,scope:'single-user',workspace:'controlled-first-party',syncConfigured:isHex(env.OWNER_SPACE)&&Boolean(env.PERSONAL_SYNC),pages:['welcome','connection']});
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
