'use strict';
const {tr}=require('./language');
const fs=require('node:fs');
const path=require('node:path');
const {connectUnix}=require('./feed');
const {route}=require('./catalog');

let md,style;
function getMarkdown() {
  if (md) return md;
  const parser=require('./vendor/markdown')({html:false,linkify:false,typographer:false});
  parser.use(require('./vendor/math').default,{
    trust:false,strict:'ignore',throwOnError:false,maxExpand:500,maxSize:24,
    enableFencedBlocks:true
  });
  // Match Codex's \(inline\) and \[display\] before Markdown consumes escapes.
  // Tokenize inside prose only, leaving inline code and fenced examples intact.
  parser.inline.ruler.before('escape','bracket_math',(state,silent)=>{
    const start=state.pos;
    if (state.src[start]!=='\\') return false;
    const left=state.src[start+1];
    if (left!=='(' && left!=='[') return false;
    const close=left==='('? '\\)' : '\\]';
    const end=state.src.indexOf(close,start+2);
    if (end<start+3 || end+2>state.posMax) return false;
    if (!silent) {
      const t=state.push(left==='('? 'math_inline':'math_inline_block','math',0);
      t.content=state.src.slice(start+2,end);
    }
    state.pos=end+2;
    return true;
  });
  parser.renderer.rules.link_open=parser.renderer.rules.link_close=()=>'';
  parser.renderer.rules.image=(tokens,i)=>parser.utils.escapeHtml(tokens[i].content||tr('〔图片〕','[image]'));
  md=parser;
  return md;
}

function esc(text) {return getMarkdown().utils.escapeHtml(String(text??''));}
function markdown(value) {
  const text=String(value??'');
  const max=180000;
  if (text.length>max) return '<pre>'+esc(text.slice(0,max))+tr('</pre><p>内容较长，完整消息请在原对话中查看。</p>','</pre><p>Long message truncated. Open the original conversation for the full text.</p>');
  try {return getMarkdown().render(text);}
  catch {return '<pre>'+esc(text)+'</pre>';}
}

const actions=['codexProjects.readerPrevious','codexProjects.readerNext','codexProjects.readerRefresh'];
function renderTurn(thread,turn,page,older,error='') {
  style??=['vendor/katex.css','reader.css'].map(f=>fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n');
  const messages=[];
  for (const item of turn?.items||[]) {
    if (item.type==='userMessage') {
      const text=(item.content||[]).filter(x=>x.type==='text').map(x=>x.text).join('\n');
      messages.push('<details'+(text.length<260?' open':'')+tr('><summary>我的提问</summary>','><summary>My question</summary>')+
        markdown(text||tr('〔非文字输入〕','[non-text input]'))+'</details>');
    } else if (item.type==='agentMessage' && item.text) {
      messages.push('<article>'+markdown(item.text)+'</article>');
    }
  }
  const control=(name,index,active)=>active?'<a href="command:'+actions[index]+'">'+name+'</a>':
    '<span aria-disabled="true">'+name+'</span>';
  const state={inProgress:tr('运行中，点击刷新查看已保存内容','Running. Refresh for the latest saved text.'),interrupted:tr('已中断','Interrupted'),failed:tr('未完成','Incomplete')}[turn?.status];
  const status=error||state||(!messages.length?tr('本轮暂时没有可显示的文字。','No text to display in this turn.'):'');
  return '<!doctype html><html lang="'+tr('zh-CN','en')+'"><head><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; font-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1"><style>'+style+'</style></head><body>'+
    '<nav>'+control(tr('‹ 上一轮','‹ Older'),0,older)+control(tr('下一轮 ›','Newer ›'),1,page>0)+
    control(tr('刷新到最新','Refresh to latest'),2,true)+tr('<small>只读</small></nav><main>','<small>Read-only</small></nav><main>')+
    '<header>'+esc(thread.project)+' · '+(page?tr('往前 ','Back ')+page+tr(' 轮',' turns'):tr('最近一轮','Latest turn'))+'</header>'+
    '<h1 class="topic">'+esc(thread.title)+'</h1>'+
    (status?'<p class="notice">'+esc(status)+'</p>':'')+messages.join('')+'</main></body></html>';
}

// Short lived, read-only connection. No resume, no file reads, no writer subscriptions.
async function readPage(id,cursor) {
  route(id);
  const socket=connectUnix(4500);
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>done(Error('timeout')),12000);
    let next=1,closed=false;
    function done(error,value) {
      if (closed) return;
      closed=true;
      clearTimeout(timeout);
      socket.terminate();
      if (error) reject(error);else resolve(value);
    }
    const send=data=>socket.send(JSON.stringify(data));
    socket.on('error',e=>done(e));
    socket.on('close',()=>done(Error('closed')));
    socket.on('open',()=>send({id:1,method:'initialize',params:{
      clientInfo:{name:'codex_projects_reader',version:require('./package.json').version},
      capabilities:{experimentalApi:true}
    }}));
    socket.on('message',buf=>{
      try {
        const msg=JSON.parse(buf.toString());
        if (closed || msg.method || msg.id!==next) return;
        if (msg.error) return done(Error('RPC error'));
        if (next===2) return done(null,msg.result);
        send({method:'initialized'});
        send({id:++next,method:'thread/turns/list',params:{threadId:id,cursor,limit:1,
          sortDirection:'desc',deferImages:true,itemsView:'summary'}});
      } catch(e) {done(e);}
    });
  });
}

class Reader {
  constructor(api,read=readPage) {
    this.api=api;
    this.read=read;
    this.serial=0;
    this.commands=actions.map((name,i)=>api.commands.registerCommand(name,()=>{
      if (!this.panel || this.busy) return;
      if (i===0 && this.older) return this.load([...this.cursors,this.older]);
      if (i===1 && this.cursors.length>1) return this.load(this.cursors.slice(0,-1));
      if (i===2) return this.load([null]);
    }));
  }
  async show(thread) {
    route(thread.id);
    if (!this.panel) {
      this.panel=this.api.window.createWebviewPanel('codexProjects.reader',tr('排版阅读','Reader'),this.api.ViewColumn.Beside,{
        enableScripts:false,localResourceRoots:[],enableCommandUris:actions
      });
      this.panel.onDidDispose(()=>{
        this.serial++;
        this.panel=this.thread=this.older=this.cursors=undefined;
      });
    } else this.panel.reveal();
    this.thread=thread;
    this.panel.title=tr('阅读 · ','Read · ')+thread.title.slice(0,30);
    this.panel.webview.html=renderTurn(thread,null,0,false,tr('正在读取最近一轮…','Loading latest turn…'));
    return this.load([null]);
  }
  async load(cursors) {
    const current=++this.serial;
    const thread=this.thread;
    this.busy=true;
    try {
      const data=await this.read(thread.id,cursors.at(-1));
      if (current!==this.serial) return;
      this.older=data.nextCursor;
      this.cursors=cursors;
      this.panel.webview.html=renderTurn(thread,data.data[0],cursors.length-1,!!this.older);
    } catch {
      if (current!==this.serial) return;
      this.older=null;
      this.cursors=[null];
      this.panel.webview.html=renderTurn(thread,null,0,false,tr('读取失败，请检查共享后台，再点“刷新到最新”。','Check the shared server, then refresh to latest.'));
    } finally {
      if (current===this.serial) this.busy=false;
    }
  }
  dispose() {
    this.panel?.dispose();
    for (const cmd of this.commands) cmd.dispose();
  }
}
module.exports={markdown,readPage,renderTurn,Reader};
