'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const net=require('node:net');

test('use installer home from a restricted PATH and connect to exact non-ASCII Unix path',async()=>{
  const home=fs.mkdtempSync('/tmp/relay-socket-');
  process.env.HOME=home;
  delete process.env.CODEX_HOME;
  const config=path.join(home,'.local/share/codex-shared-relay/current');
  const custom=path.join(home,'本机 home');
  const dir=path.join(custom,'app-server-control');
  const sock=path.join(dir,'app-server-control.sock');
  fs.mkdirSync(config,{recursive:true});
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(config,'runtime.json'),JSON.stringify({home:custom}));
  const {codexHome,connectUnix,endpoint}=require('../projects/feed');
  assert.equal(codexHome(),custom);
  const server=net.createServer(connection=>connection.end('HTTP/1.1 404 Not Found\r\n\r\n'));
  server.listen(sock);
  try {
    await once(server,'listening');
    const ws=connectUnix(1000);
    const [err]=await once(ws,'error');
    assert.match(err.message,/404/);
    fs.chmodSync(dir,0o755);
    assert.throws(()=>endpoint(),/private socket/);
    process.env.CODEX_HOME=path.join(home,'alternate');
    assert.equal(codexHome(),process.env.CODEX_HOME);
  } finally {
    server.close();
  }
});
