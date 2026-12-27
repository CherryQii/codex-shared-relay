'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {build, query, formatAge, route} = require('../projects/catalog');

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const t = (n, cwd, ts, extra={}) => ({
  id:id(n), cwd, createdAt:n, updatedAt:ts, recencyAt:ts, preview:'prompt ' + n, ...extra
});
const opts = {folders:['/work/alpha'], roots:['/work/alpha/paper'], repos:['/work/alpha/code']};
const groups = rows => build(rows,[],opts).groups;

test('older thread with a new turn rises to the top across projects', () => {
  const rows=[t(1,'/a',99),t(2,'/b',55),t(3,'/a',88)];
  const data=build(rows,[],{});
  assert.deepEqual(data.recent.map(t=>t.id),[id(1),id(3),id(2)]);
  assert.deepEqual(data.groups.map(g=>g.name),['a','b']);
  assert.deepEqual(data.groups[0].items.map(t=>t.id),[id(1),id(3)]);
  rows[1].recencyAt=110;
  assert.equal(groups(rows)[0].name,'b');
});

test('root boundaries, exact cwd fallback, nested repo, duplicate folder names',()=>{
  const list=groups([t(1,'/work/alpha/x',1),t(2,'/work/alpha/paper/x',2),
    t(3,'/work/alpha/code/src',3),t(4,'/work/alpha-beta',4),t(5,'/z/alpha',5)]);
  assert.equal(list.length,5);
  assert.equal(new Set(list.map(g=>g.name)).size,5);
  assert.deepEqual(list.map(g=>g.path),['/z/alpha','/work/alpha-beta','/work/alpha/code',
    '/work/alpha/paper','/work/alpha']);
  assert.equal(build([t(1,'/work/alpha/file',1),t(2,'/work/alpha2',2)],[],
    {...opts,onlyWorkspace:true}).recent.length,1);
});

test('native project membership wins, even with multiple roots and sparse records',()=>{
  const ps=[{id:'P',name:'统计研究',roots:[{path:'/one'},{path:'/two'}]}];
  const rows=[t(1,'/other',2,{projectId:'P'}),t(2,'/two/test',3),t(3,'/one',4)];
  const data=build(rows,ps,{});
  assert.deepEqual(data.groups.map(g=>g.name),['统计研究']);
  assert.equal(data.groups[0].items.length,3);
});

test('preserve only display metadata, hide subagents and drafts, render approvals',()=>{
  const row=t(1,'/a',2,{name:'  a\nb  ',status:{type:'active',activeFlags:['waitingOnApproval']},turns:['secret']});
  const data=build([row,row,t(2,'/b',10,{ephemeral:true}),t(3,'/b',11,{parentThreadId:id(1)}),
    t(4,'/b',12,{preview:''}),t(5,'/c',13,{id:'../../unsafe'})],[],{});
  assert.equal(data.recent.length,1);
  assert.equal(data.recent[0].title,'a b');
  assert.equal(data.recent[0].state,'待审批');
  assert.equal(data.groups[0].active,1);
  assert.ok(!JSON.stringify(data).includes('secret'));
  assert.equal(formatAge(119,120),'刚刚');
  assert.equal(formatAge(60,180),'2 分钟前');
});

test('metadata requests only, cursor pagination, bounded result, no writer',async()=>{
  const calls=[];
  const pages = await query(async (method,p)=>{
    calls.push([method,p]);
    if(method==='project/list')return {data:[],nextCursor:null};
    assert.equal(method,'thread/list');
    assert.equal(p.sortKey,'recency_at');
    assert.equal(p.useStateDbOnly,true);
    assert.equal(p.archived,false);
    return {data:[t(1,'/a',1)],nextCursor:p.cursor?null:'more'};
  },1000);
  assert.equal(pages.rows.length,2);
  assert.equal(calls.length,3);
  assert.equal(pages.more,false);
  assert.equal(route(id(1)),'/local/'+id(1));
  assert.throws(()=>route('bad/path'));
});

test('events distinguish different turns inside a single Unix second',()=>{
  const rows=[t(2,'/b',55),t(1,'/a',55)];
  const activity = new Map([[id(1),3],[id(2),2]]);
  const data=build(rows,[],{activity});
  assert.equal(data.recent[0].id,id(1));
  assert.equal(data.groups[0].path,'/a');
  rows[0].recencyAt=56;
  assert.equal(build(rows,[],{activity}).recent[0].id,id(2));
});

test('only unsupported project/list falls back to directory grouping',async()=>{
  const call=async(method)=>{
    if(method==='project/list') throw Object.assign(Error(),{code:-32601});
    return {data:[t(3,'/dir',4)],nextCursor:null};
  };
  const {rows,projects}=await query(call);
  assert.equal(build(rows,projects).groups[0].name,'dir');
  await assert.rejects(query(async()=>{throw Error('closed');}));
});
