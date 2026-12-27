'use strict';
const {tr}=require('./language');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function route(id) {
  if (!UUID.test(id)) throw new Error('Invalid thread ID');
  return '/local/' + id;
}
function clean(s) {
  return typeof s === 'string' ? s.replace(/[\s\x00-\x1f\x7f]+/g,' ').trim() : '';
}
function inside(cwd, root) {
  return cwd === root || cwd.startsWith(root === '/' ? '/' : root + '/');
}
function statusText(status) {
  if (status?.type === 'systemError') return tr('异常','Error');
  if (status?.type !== 'active') return '';
  if (status.activeFlags?.includes('waitingOnApproval')) return tr('待审批','Approval needed');
  if (status.activeFlags?.includes('waitingOnUserInput')) return tr('待回复','Waiting for input');
  return tr('运行中','Running');
}
function formatAge(seconds, now = Date.now()/1000) {
  const mins = Math.floor((now-seconds)/60);
  if (mins < 1) return tr('刚刚','just now');
  if (mins < 60) return Math.floor(mins) + tr(' 分钟前',' min ago');
  if (mins < 1440) return Math.floor(mins/60) + tr(' 小时前',' hr ago');
  if (mins < 10080) return Math.floor(mins/1440) + tr(' 天前',' d ago');
  return new Date(seconds*1000).toLocaleDateString(tr('zh-CN','en'), {month:'short',day:'numeric',
    ...(mins > 365*1440 ? {year:'numeric'} : {})});
}

// Look up .git only along known cwd paths. Don't scan directories or launch git.
async function repositories(rows) {
  const home = os.homedir();
  const visits = new Map();
  async function nearest(dir) {
    if (!path.isAbsolute(dir) || dir === '/' || dir === home) return null;
    if (!visits.has(dir)) {
      visits.set(dir, fs.stat(path.join(dir,'.git')).then(() => dir, () => nearest(path.dirname(dir))));
    }
    return visits.get(dir);
  }
  const cwd = [...new Set(rows.map(r=>r.cwd).filter(Boolean))];
  return [...new Set((await Promise.all(cwd.map(nearest))).filter(Boolean))];
}

function build(rows, projects, {folders=[], roots=[], repos=[], activity=new Map(), onlyWorkspace=false}={}) {
  const byId = new Map(projects.map(p=>[p.id,p]));
  const byRoot = projects.flatMap(p=>(p.roots||[]).map(r=>({path:r.path,project:p})))
    .filter(r=>r.path).sort((a,b)=>b.path.length-a.path.length);
  const implicit = [...new Set([...folders,...repos])].filter(r=>r && r!=='/' && r!==os.homedir());
  const configured = roots.filter(r=>typeof r==='string' && path.isAbsolute(r)).map(r=>path.resolve(r));
  const ranked = [configured,implicit].flatMap(list=>list.sort((a,b)=>b.length-a.length));
  const all = new Map();
  const ordered = [...rows].sort((a,b)=>(b.recencyAt??b.updatedAt)-(a.recencyAt??a.updatedAt)
    || (activity.get(b.id)||0)-(activity.get(a.id)||0)
    || b.updatedAt-a.updatedAt || b.createdAt-a.createdAt);
  const seen = new Set();
  const recent = [];
  for (const t of ordered) {
    if (!UUID.test(t.id) || seen.has(t.id) || t.ephemeral || t.parentThreadId || t.attachedToThreadId) continue;
    const title = clean(t.name) || clean(t.preview);
    if (!title) continue;
    const cwd = t.cwd || '';
    if (onlyWorkspace && !folders.some(root=>inside(cwd,root))) continue;
    seen.add(t.id);
    const project = byId.get(t.projectId) || byRoot.find(r=>inside(cwd,r.path))?.project;
    const root = project?.roots?.[0]?.path || ranked.find(r=>inside(cwd,r)) || cwd;
    const key = project ? 'project:'+project.id : 'folder:'+root;
    let group = all.get(key);
    if (!group) {
      const name=clean(project?.name) || path.basename(root) || root || tr('未指定目录','No directory');
      group={key,name,path:root,items:[],active:0};
      all.set(key,group);
    }
    const state = statusText(t.status);
    if (t.status?.type==='active') group.active++;
    const item = {id:t.id, title:title.slice(0,180), cwd, group:key, state,
      time:t.recencyAt??t.updatedAt??t.createdAt};
    group.items.push(item);
    recent.push(item);
  }
  const groups = [...all.values()];
  const counts = new Map();
  for (const g of groups) counts.set(g.name,(counts.get(g.name)||0)+1);
  for (const g of groups) {
    if (counts.get(g.name)>1) g.name += ' · ' + (path.dirname(g.path) || g.key);
    for (const t of g.items) t.project = g.name;
  }
  return {groups,recent};
}

async function paginate(call, method, params, limit) {
  const data=[];
  const cursors = new Set();
  let cursor = null;
  do {
    const page = await call(method,{...params,cursor,limit:Math.min(100,limit-data.length)});
    data.push(...page.data);
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('Repeated cursor');
    cursors.add(cursor);
  } while (cursor && data.length < limit);
  return {data, more:Boolean(cursor)};
}
async function query(call,limit=1000) {
  let projects=[];
  try { projects=(await paginate(call,'project/list',{},10000)).data; }
  catch (error) {
    if (error.code!==-32601) throw error;
    // An older daemon without project/list can still group threads by folder.
  }
  const {data:rows,more} = await paginate(call,'thread/list',{
    archived:false, useStateDbOnly:true, sortKey:'recency_at', sortDirection:'desc',
    modelProviders:[], sourceKinds:['cli','vscode','appServer']
  },limit);
  return {rows,projects,more};
}

module.exports = {build, query, repositories, formatAge, route};
