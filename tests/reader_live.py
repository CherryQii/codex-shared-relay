"""Verify actual paging and no writer subscription on an unloaded lab thread."""
import subprocess
import shutil
from lab import Client, Lab, ROOT

with Lab(managed_mode=True) as lab:
    writer = Client(lab)
    tid = writer.start(lab)
    for question, answer in [('first', 'Original response'), ('second', '# Estimate\n\n' + r'\[\frac{1}{2}\]')]:
        lab.reply(answer)
        writer.turn(tid, question)
        writer.completed(tid)
    writer.close()
    lab.daemon.terminate()
    lab.daemon.wait(6)
    # Plain Unix mode avoids the managed daemon's automatic preload.
    lab.managed_mode = False
    lab.__enter__()
    observer = Client(lab)
    assert tid not in observer.rpc('thread/loaded/list')['data']
    script = r"""
const {readPage,renderTurn}=require('./projects/reader');
const assert=require('node:assert/strict');
(async()=>{
  const id=process.argv[1];
  const a=await readPage(id,null);
  assert.ok(a.nextCursor);
  const html=renderTurn({title:'Test',project:'test'},a.data[0],0,true);
  assert.match(html,/<h1>Estimate<\/h1>/);
  assert.match(html,/<mfrac>/);
  assert.match(html,/second/);
  const b=await readPage(id,a.nextCursor);
  assert.ok(b.data[0].items.some(i=>i.text==='Original response'));
  assert.ok(!b.nextCursor);
  console.log('PASS newest and preceding turns read on isolated Unix server, heading and fraction rendered');
})().catch(e=>{console.error(e); process.exitCode=1});
"""
    subprocess.run([shutil.which('node'),'-e',script,tid],check=True,cwd=ROOT,env=lab.env,timeout=25)
    assert tid not in observer.rpc('thread/loaded/list')['data']
    print('PASS reading did not load the thread')
    observer.close()
