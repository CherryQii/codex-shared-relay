"""An observer and independent writer on a real managed-mode test server."""
import json
import select
import subprocess
import shutil
import threading
import time
from lab import Client, Lab, ROOT

node = """
const {Feed}=require('./projects/feed');
const feed=new Feed((data)=>console.log(JSON.stringify(data)),error=>console.log(JSON.stringify({error})));
feed.start();
process.stdin.on('end',()=>{feed.dispose();process.exit(0)});
process.stdin.resume();
"""


def observe(p,condition,timeout=5):
    deadline = time.monotonic()+timeout
    while time.monotonic()<deadline:
        if not select.select([p.stdout],[],[],max(0,deadline-time.monotonic()))[0]:
            break
        line=p.stdout.readline()
        assert line, "observer exited"
        data=json.loads(line)
        if condition(data):
            return data
    raise AssertionError("no matching refresh within deadline")


with Lab(managed_mode=True) as lab:
    observer = subprocess.Popen([shutil.which('node'),'-e',node],cwd=ROOT,env=lab.env,
                                stdin=subprocess.PIPE,stdout=subprocess.PIPE,bufsize=0)
    try:
        observe(observer,lambda d:d.get("recent")==[])
        writer=Client(lab)
        t1=writer.start(lab)
        writer.turn(t1,'alpha')
        writer.completed(t1)
        observe(observer,lambda d:d.get("recent") and d["recent"][0]["id"]==t1)
        bdir=lab.root/'study-B'
        bdir.mkdir()
        t2=writer.rpc('thread/start',cwd=str(bdir))['thread']['id']
        writer.turn(t2,"beta")
        writer.completed(t2)
        observe(observer,lambda d:len(d.get("groups",[]))==2 and d["recent"][0]["id"]==t2)
        print('PASS independent new threads in two folders')
        writer.rpc("thread/name/set", threadId=t1,name="Alpha renamed")
        observe(observer,lambda d:any(r["title"]=="Alpha renamed" for r in d.get("recent",[])))
        print('PASS rename propagated')
        gate=threading.Event()
        lab.reply('live',gate)
        then=time.monotonic()
        writer.turn(t1,'continue first')
        writer.event('item/agentMessage/delta',t1)
        data=observe(observer,lambda d:d.get('recent') and d['recent'][0]['state']=='运行中'
                     and d['recent'][0]['id']==t1)
        print('PASS old conversation became newest while running in %.2fs'%(time.monotonic()-then))
        gate.set()
        writer.completed(t1)
        observe(observer,lambda d:d.get('recent') and d['recent'][0]['id']==t1 and not d['recent'][0]['state'])
        writer.close()
        lab.daemon.terminate()
        lab.daemon.wait(6)
        observe(observer,lambda d:bool(d.get('error')))
        # Managed mode preloads recent chats on startup, even with no clients.
        # Use plain Unix mode for the control so loading any thread would be visible.
        lab.managed_mode=False
        lab.__enter__()
        d=observe(observer,lambda d:len(d.get("recent",[]))==2,timeout=12)
        print("PASS socket disconnect, automatic reconnect, history retained")
        check=Client(lab)
        assert t1 not in check.rpc("thread/loaded/list")["data"]
        assert t2 not in check.rpc("thread/loaded/list")["data"]
        print("PASS no thread loaded by the observer after restart")
        check.close()
    finally:
        observer.stdin.close()
        observer.wait(4)
