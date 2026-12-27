'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {destination,buttonMode,pendingOpen,modes}=require('../projects/destinations');
const id='00000000-0000-4000-8000-000000000001';
test('auto uses only a ready shared sidebar and preserves existing editor preference',()=>{
  assert.equal(destination('auto',undefined,false),'cli');
  assert.equal(destination(null,undefined,true),'sidebar');
  assert.equal(destination('auto',undefined,true,true),'editor');
  assert.equal(destination('auto',undefined,true,true,true),'sidebar');
  assert.equal(destination('auto',undefined,false,true),'cli');
});
test('explicit row buttons always override automatic, CLI, sidebar and ask defaults',()=>{
  const b=buttonMode({ThemeIcon:class {constructor(id){this.id=id;}}});
  assert.deepEqual(b.map(x=>x.mode),['sidebar','cli','read']);
  assert.deepEqual(modes.map(x=>x.mode),['auto','sidebar','cli','ask']);
  for(const {mode} of modes) for(const ready of [false,true]) {
    for (const item of b) assert.equal(destination(mode,item.mode,ready),item.mode);
    if(mode!=='auto') assert.equal(destination(mode,undefined,ready),mode);
  }
  assert.equal(destination('cli',undefined,true,true),'cli');
  assert.equal(destination('sidebar',undefined,false),'sidebar');
  assert.equal(destination('junk','garbage',false),'cli');
});
test('reload can only resume an explicitly selected ID or a new chat for a short time',()=>{
  assert.equal(pendingOpen({id,mode:'sidebar',at:5000},5100).id,id);
  assert.equal(pendingOpen({id:null,mode:'sidebar',at:5000},5100).id,null);
  for (const v of [undefined,{}, {id:'x',mode:'sidebar',at:5000},
    {id,mode:'sidebar',at:200000},{id,mode:'cli',at:5000},{id,mode:'sidebar',at:0}]) {
    assert.equal(pendingOpen(v,93000),undefined);
  }
});
