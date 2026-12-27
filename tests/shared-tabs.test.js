'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const os=require('node:os');
const {SharedTabs, workspaceDirectory}=require('../projects/tabs');

const id='00000000-0000-4000-8000-000000000001';
const cwd="/tmp/有 空格的目录 '$(id)";
function fixture(fail=false) {
  const created=[];
  let closed;
  const window={
    createTerminal(options){
      const term={options,count:0,show(){++this.count;}};
      created.push(term);
      return term;
    },
    onDidCloseTerminal(fn){closed=fn;return {dispose(){closed=undefined;}}}
  };
  const api={window,TerminalLocation:{Editor:2}};
  const validate=dir=>{
    if(fail) throw Error('missing socket');
    assert.equal(dir,cwd);
  };
  const tabs=new SharedTabs(api,validate);
  return {tabs,created,close:term=>closed(term)};
}
test('launch exact ID in a transient VS Code editor, no command string or settings',async()=>{
  const {tabs,created,close}=fixture();
  await tabs.open(cwd,id);
  assert.equal(created.length,1);
  const {options}=created[0];
  assert.equal(options.shellPath,path.join(os.homedir(),'.local/bin/codex-shared'));
  assert.deepEqual(options.shellArgs,['resume',id]);
  assert.equal(options.cwd,cwd);
  assert.equal(options.location,2);
  assert.equal(options.isTransient,true);
  assert.equal(options.env.CODEX_HOME,process.env.CODEX_HOME||path.join(os.homedir(),'.codex'));
  await tabs.open(cwd,id);
  assert.equal(created.length,1);
  assert.equal(created[0].count,2);
  close(created[0]);
  await tabs.open(cwd,id);
  assert.equal(created.length,2);
  tabs.dispose();
});
test('new chats launch separately and keep workspace cwd',async()=>{
  const {tabs,created}=fixture();
  await tabs.open(cwd);
  await tabs.open(cwd);
  assert.equal(created.length,2);
  assert.deepEqual(created[0].options.shellArgs,['new','--cd',cwd]);
  assert.equal(created[0].options.cwd,cwd);
  tabs.dispose();
});
test('invalid ID, missing directory or unavailable socket cannot spawn a private server',async()=>{
  const {tabs,created}=fixture(true);
  await assert.rejects(tabs.open(cwd,id),/missing socket/);
  await assert.rejects(tabs.open(cwd,'--no-daemon'),/Invalid thread/);
  await assert.rejects(tabs.open(cwd,''),/Invalid thread/);
  await assert.rejects(tabs.open('',id));
  await assert.rejects(tabs.open('relative',id));
  assert.equal(created.length,0);
});
test('select current project, use active worktree, never guess in multi-root windows',async()=>{
  const folder={uri:{fsPath:cwd}};
  let selected=0;
  const api={
    workspace:{workspaceFolders:[folder],getWorkspaceFolder:()=>folder},
    window:{showWorkspaceFolderPick:async()=>{selected++;return undefined},
      showOpenDialog:async()=>[folder.uri]}
  };
  assert.equal(await workspaceDirectory(api),cwd);
  api.workspace.workspaceFolders.push({uri:{fsPath:'/tmp/other'}});
  assert.equal(await workspaceDirectory(api),undefined);
  api.window.activeTextEditor={document:{uri:folder.uri}};
  assert.equal(await workspaceDirectory(api),cwd);
  api.workspace.workspaceFolders=[];
  assert.equal(await workspaceDirectory(api),cwd);
  assert.equal(selected,1);
});
test('focus the just opened terminal editor only if it is still active',async()=>{
  const {tabs,created}=fixture();
  const actions=[];
  const {window}=tabs.api;
  class Input {}
  tabs.api.TabInputTerminal=Input;
  tabs.api.commands={executeCommand:name=>actions.push(name)};
  window.tabGroups={activeTabGroup:{activeTab:{input:new Input()}}};
  const create=window.createTerminal;
  window.createTerminal=options=>{
    const term=create(options);
    term.processId=Promise.resolve(42);
    if (created.length===1) window.activeTerminal=term;
    return term;
  };
  await tabs.open(cwd,id,'原对话\n标题');
  assert.ok(created[0].options.name.includes('原对话 标题'));
  assert.deepEqual(actions,['workbench.action.focusActiveEditorGroup']);
  await tabs.open(cwd);
  assert.equal(actions.length,1);
});
