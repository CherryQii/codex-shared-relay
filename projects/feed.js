'use strict';
const {tr}=require('./language');
const WebSocket = require('ws');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {build, query, repositories} = require('./catalog');

const events = new Set([
  'thread/started','thread/status/changed','thread/name/updated','thread/archived',
  'thread/unarchived','thread/deleted','thread/closed','thread/project/updated',
  'project/changed','thread/readState/changed','turn/started','turn/completed'
]);
function codexHome() {
  let home=process.env.CODEX_HOME;
  if (!home) {
    const config=path.join(os.homedir(),'.local/share/codex-shared-relay/current/runtime.json');
    try { home=JSON.parse(fs.readFileSync(config,'utf8')).home; }
    catch(e) {
      if (e.code!=='ENOENT') throw e;
      home=path.join(os.homedir(),'.codex');
    }
  }
  if (!path.isAbsolute(home)) throw Error('Invalid home');
  return home;
}
function endpoint() {
  const home=codexHome();
  const sock = fs.realpathSync(path.join(home,'app-server-control','app-server-control.sock'));
  const file=fs.statSync(sock), dir=fs.statSync(path.dirname(sock));
  if (!file.isSocket() || file.uid !== process.getuid() || dir.uid !== process.getuid() ||
      (dir.mode & 0o077)) throw Error('Expected private socket');
  return sock;
}

function connectUnix(handshakeTimeout) {
  const socketPath=endpoint();
  // Keep user paths out of URL parsing. Never connect to a TCP endpoint.
  return new WebSocket('ws+unix:///local:/',{
    handshakeTimeout,perMessageDeflate:false,maxPayload:32<<20,
    createConnection:()=>net.createConnection({path:socketPath})
  });
}

// Each connection has its own request IDs. Nothing here resumes or writes a thread.
class Feed {
  constructor(onData,onError,options=()=>({})) {
    this.onData=onData;
    this.onError=onError;
    this.options=options;
    this.limit=1000;
    this.activity=new Map();
    this.serial=0;
    this.delay=1000;
  }
  start() {
    if (this.enabled) return;
    this.enabled=true;
    this.connect();
  }
  dispose() {
    this.enabled=false;
    clearTimeout(this.retry);
    this.session?.stop();
  }
  refresh() {
    if (!this.enabled) return;
    if (this.session) this.session.refresh();
    else {
      clearTimeout(this.retry);
      this.connect();
    }
  }
  connect() {
    if (!this.enabled || this.session) return;
    let ws,seq=0,timer,poll,request,ready=false,busy=false,dirty=false,stopped=false;
    const stop = (why)=>{
      if (stopped) return;
      stopped=true;
      clearTimeout(timer);
      clearInterval(poll);
      this.session=null;
      if (request) {
        clearTimeout(request.timeout);
        request.reject(Error('Closed'));
        request=null;
      }
      ws?.terminate();
      if (!this.enabled) return;
      this.onError(why);
      this.retry=setTimeout(()=>this.connect(), this.delay);
      this.delay=Math.min(30000,this.delay*2);
    };
    const rpc = (method,params)=>new Promise((resolve,reject)=>{
      if (stopped || request) return reject(Error('Unavailable'));
      const id=++seq;
      const timeout=setTimeout(()=>stop(tr('后台响应超时，正在重连','Server timeout, reconnecting')),10000);
      request={id,resolve,reject,timeout};
      ws.send(JSON.stringify({id,method,params}));
    });
    const refresh = async ()=>{
      if (!ready || stopped) return;
      if (busy) { dirty=true; return; }
      busy=true;
      try {
        const {rows,projects,more}=await query(rpc,this.limit);
        const repos=await repositories(rows);
        if (stopped) return;
        this.delay=1000;
        this.onData({...build(rows,projects,{repos,activity:this.activity,...this.options()}),more});
      } catch {
        stop(tr('无法读取对话索引，正在重连','Cannot read conversation index, reconnecting'));
      } finally {
        busy=false;
        if (dirty && !stopped) { dirty=false; schedule(); }
      }
    };
    const schedule=()=>{
      if (timer || stopped) return;
      timer=setTimeout(()=>{timer=null;refresh();},220);
    };
    this.session={stop,refresh};
    const disconnected=()=>stop(tr('共享后台未连接，正在重试','Shared server disconnected, retrying'));
    try {
      ws=connectUnix(5000);
    } catch { disconnected(); return; }
    ws.on('error',disconnected);
    ws.on('close',disconnected);
    ws.on('message',raw=>{
      if (stopped) return;
      try {
        const msg=JSON.parse(raw.toString());
        if (request && !msg.method && msg.id===request.id) {
          const pending=request;
          request=null;
          clearTimeout(pending.timeout);
          if (msg.error) pending.reject(Object.assign(Error('RPC error'),{code:msg.error.code}));
          else pending.resolve(msg.result);
        } else if (events.has(msg.method)) {
          // recencyAt has second resolution. Remember only the order of recent starts.
          const p=msg.params;
          if (msg.method==='turn/started' ||
              (msg.method==='thread/status/changed' && p?.status?.type==='active' && !p.status.activeFlags?.length)) {
            this.activity.delete(p.threadId);
            this.activity.set(p.threadId,++this.serial);
            if (this.activity.size>2048) this.activity.delete(this.activity.keys().next().value);
          }
          schedule();
        }
      } catch { stop(tr('后台消息格式异常，正在重连','Unexpected server response, reconnecting')); }
    });
    ws.on('open',async()=>{
      try {
        await rpc('initialize',{clientInfo:{name:'codex_projects',version:require('./package.json').version},
          capabilities:{experimentalApi:true}});
        if (stopped) return;
        ws.send(JSON.stringify({method:'initialized'}));
        ready=true;
        poll=setInterval(refresh,20000);
        refresh();
      } catch { disconnected(); }
    });
  }
}
module.exports={Feed,endpoint,codexHome,connectUnix};
