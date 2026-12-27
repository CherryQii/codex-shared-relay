'use strict';
const {tr}=require('./language');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {route}=require('./catalog');
const {endpoint,codexHome}=require('./feed');

const home=os.homedir();
const program=path.join(home,'.local/bin/codex-shared');

async function validate(cwd) {
  await fs.promises.access(program,fs.constants.X_OK);
  if (!(await fs.promises.stat(cwd)).isDirectory()) throw Error('Invalid directory');
  await fs.promises.access(cwd,fs.constants.X_OK);
  endpoint(); // Also checked by codex-shared when the terminal actually launches.
}

async function workspaceDirectory({workspace,window}) {
  const folders=workspace.workspaceFolders || [];
  if (folders.length===1) return folders[0].uri.fsPath;
  if (!folders.length) {
    const picked=await window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,
      canSelectMany:false,openLabel:tr('在这里新建共享对话','Start shared conversation here')});
    return picked?.[0]?.fsPath;
  }
  const active=window.activeTextEditor?.document.uri;
  const folder=active && workspace.getWorkspaceFolder(active);
  return (folder || await window.showWorkspaceFolderPick({placeHolder:tr('选择新对话的项目','Choose a project for the new conversation')}))?.uri.fsPath;
}

class SharedTabs {
  constructor(api,check=validate) {
    this.api=api;
    this.check=check;
    this.live=new Map();
    this.closed=api.window.onDidCloseTerminal(term=>{
      for (const [id,t] of this.live) if (t===term) this.live.delete(id);
    });
  }
  async open(cwd,id,title='') {
    if (id!==undefined) route(id);
    if (!path.isAbsolute(cwd)) throw Error('Missing absolute directory');
    await this.check(cwd);
    const existing=this.live.get(id);
    if (existing && !existing.exitStatus) return existing.show();
    // Start the installed program directly. No shell, interpolation or text injection.
    const caption=Array.from(title.replace(/[\s\x00-\x1f\x7f]+/g,' ').trim()).slice(0,22).join('');
    const term=this.api.window.createTerminal({
      name:caption?'Codex · '+caption:tr('共享 Codex','Shared Codex'),
      cwd, shellPath:program, shellArgs:id?['resume',id]:['new','--cd',cwd],
      env:{HOME:home,CODEX_HOME:codexHome()},
      location:this.api.TerminalLocation.Editor, isTransient:true
    });
    if (id) this.live.set(id,term);
    term.show();
    // On a cold start, the picker can restore focus to the status bar while
    // VS Code creates its first terminal. Respect any subsequent tab switch.
    const {window,commands,TabInputTerminal}=this.api;
    if (await term.processId && window.activeTerminal===term &&
        window.tabGroups.activeTabGroup.activeTab?.input instanceof TabInputTerminal) {
      await commands.executeCommand('workbench.action.focusActiveEditorGroup');
    }
  }
  dispose() {
    this.closed.dispose();
    this.live.clear();
  }
}
module.exports={SharedTabs,workspaceDirectory};
