'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setLanguage}=require('../projects/language');
test('English and Chinese labels with untouched conversation contents',()=>{
  setLanguage('en-US');
  const {renderTurn}=require('../projects/reader');
  const {modes}=require('../projects/destinations');
  const {formatAge}=require('../projects/catalog');
  const render=()=>renderTurn({project:'示例',title:'原文'},null,0,false);
  assert.equal(modes[1].label,'Official Sidebar');
  assert.match(render(),/<html lang="en">/);
  assert.match(render(),/原文/);
  assert.match(render(),/Read-only/);
  assert.equal(formatAge(119,120),'just now');
  setLanguage('zh-cn');
  assert.match(render(),/只读/);
});
test('Every manifest string has English and Chinese translations',()=>{
  const labels=JSON.stringify(require('../projects/package.json')).matchAll(/"%([\w.]+)%"/g);
  for (const [,key] of labels) for (const name of ['package.nls','package.nls.zh-cn']) {
    assert.ok(require('../projects/'+name+'.json')[key]);
  }
});
