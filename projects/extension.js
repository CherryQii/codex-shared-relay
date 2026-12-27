'use strict';
const {tr}=require('./language');
const vscode = require('vscode');
require('./language').setLanguage(vscode.env.language);
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const {destination,buttonMode,modes,pendingOpen}=require('./destinations');
const {Reader}=require('./reader');
const {Feed} = require('./feed');
const {formatAge,route} = require('./catalog');
const {SharedTabs,workspaceDirectory} = require('./tabs');
const {window,commands,workspace,TreeItem,TreeItemCollapsibleState: State,ThemeIcon,Uri} = vscode;

function activate(context) {
  const add=(...entries)=>context.subscriptions.push(...entries);
  const adapter=path.join(os.homedir(),'.local/bin/codex-sidebar');
  const configured=()=>workspace.getConfiguration('chatgpt').get('cliExecutable')===adapter;
  const config=()=>workspace.getConfiguration('codexProjects');
  const folders=()=> (workspace.workspaceFolders || []).map(f=>f.uri.fsPath);
  let needsReload=false, pickerOpen=false;
  const tabs=new SharedTabs(vscode);
  const reader=new Reader(vscode);
  add(reader);
  const supportsOverride=()=>{
    const config=vscode.extensions.getExtension('openai.chatgpt')?.packageJSON?.contributes?.configuration;
    return [config].flat().some(section=>section?.properties?.['chatgpt.cliExecutable']);
  };
  const official=()=>configured() && !needsReload && supportsOverride();
  const bar=window.createStatusBarItem('codexProjects.launch',vscode.StatusBarAlignment.Left,90);
  bar.name=tr('共享 Codex','Shared Codex');
  bar.text=tr('$(comment-discussion) 共享 Codex','$(comment-discussion) Shared Codex');
  bar.command='codexProjects.launch';
  bar.tooltip=tr('新建或继续对话，可选择官方侧栏、CLI 和排版阅读','Start or resume a chat in the Sidebar, terminal or reader');
  bar.show();
  add(tabs,bar);
  let filtered=context.workspaceState.get('filtered',false);
  let catalog={groups:[],recent:[],more:false}, error='', connected=false, lastRender='';
  const changed=new vscode.EventEmitter();
  const provider={
    onDidChangeTreeData: changed.event,
    getChildren(parent) {
      if (parent?.items) return parent.items.map(thread=>({thread,parent:parent.key}));
      if (parent) return [];
      const nodes=[];
      if (needsReload) nodes.push({key:'setup'});
      if (catalog.recent.length) {
        nodes.push({key:'recent',name:tr('最近更新','Recently updated'),items:catalog.recent.slice(0,5)});
        nodes.push(...catalog.groups);
      }
      if (catalog.more) nodes.push({key:'more'});
      return nodes;
    },
    getTreeItem(node) {
      if (node.key==='setup' || node.key==='more') {
        const setup=node.key==='setup';
        const item=new TreeItem(setup?(needsReload?tr('重载后启用共享后台','Reload to enable sharing'):tr('连接官方侧栏到共享后台','Connect Sidebar to the shared server')):tr('载入更早的对话','Load older threads'));
        item.id=node.key;
        item.iconPath=new ThemeIcon(setup?'plug':'chevron-down');
        item.command={command:setup?'codexProjects.setup':'codexProjects.more',title:item.label};
        return item;
      }
      if (!node.thread) {
        const recent=node.key==='recent';
        const item=new TreeItem(node.name,recent?State.Expanded:State.Collapsed);
        item.id=node.key;
        item.iconPath=new ThemeIcon(recent?'history':node.active?'folder-active':'folder');
        if (!recent) {
          item.description=node.items.length+tr(' 条',' chats')+(node.active?' · '+node.active+tr(' 进行中',' active'):'');
          item.tooltip=[node.name,node.path,node.items.length+tr(' 条对话',' conversations')].join('\n');
        }
        return item;
      }
      const t=node.thread;
      const item=new TreeItem(t.title);
      item.id=node.parent+'/'+t.id;
      item.description=[node.parent==='recent'?t.project:'', t.state || formatAge(t.time)].filter(Boolean).join(' · ');
      item.tooltip=[t.title,t.cwd,(t.state ? t.state+' · ' : '')+new Date(t.time*1000).toLocaleString(tr('zh-CN','en')),t.id].join('\n');
      const icon={[tr('运行中','Running')]:'sync~spin',[tr('待审批','Approval needed')]:'shield',[tr('待回复','Waiting for input')]:'question',[tr('异常','Error')]:'warning'}[t.state] || 'comment';
      item.iconPath=new ThemeIcon(icon,t.state ? new vscode.ThemeColor(
        t.state===tr('运行中','Running')?'progressBar.background':'notificationsWarningIcon.foreground') : undefined);
      item.contextValue='codexProjects.thread';
      item.command={command:'codexProjects.open',title:tr('打开原对话','Open original thread'),arguments:[node]};
      return item;
    }
  };
  const views=['primary','secondary'].map(name=>window.createTreeView('codexProjects.'+name,{
    treeDataProvider:provider,showCollapseAll:true
  }));
  function render(force=false) {
    const fingerprint=JSON.stringify([Math.floor(Date.now()/60000),connected,error,filtered,catalog]);
    if (!force && fingerprint===lastRender) return;
    lastRender=fingerprint;
    const running=catalog.recent.filter(t=>t.state && t.state!==tr('异常','Error')).length;
    for (const v of views) {
      v.description=(filtered?tr('当前工作区 · ','Workspace · '):'')+(connected?catalog.groups.length+tr(' 个项目',' projects'):'');
      v.badge=running?{value:running,tooltip:tr('有进行中的对话','Active conversations')}:undefined;
      v.message=error || (!connected?tr('正在连接共享后台…','Connecting to the shared server…'):!catalog.recent.length?
        (filtered?tr('当前工作区没有匹配对话，点击筛选按钮查看全部。','No matching conversations. Clear the workspace filter to show all.'):tr('暂时没有已保存的对话。','No saved conversations yet.')):undefined);
    }
    changed.fire(undefined);
  }
  const feed=new Feed(data=>{
    catalog=data; connected=true; error=''; render();
  },msg=>{
    connected=false; error=msg+tr('。可运行 codex-shared status 检查。','. Run codex-shared status to check.');
    catalog={groups:[],recent:[],more:false};
    render();
  },()=>({folders:folders(),roots:config().get('roots',[]),onlyWorkspace:filtered}));
  function visibility() {
    if (pickerOpen || views.some(v=>v.visible)) feed.start();
    else {
      feed.dispose();
      connected=false;
      lastRender='';
    }
  }
  const register=(name,fn)=>add(commands.registerCommand('codexProjects.'+name,async (...args)=>{
    try {return await fn(...args);}
    catch {window.showErrorMessage(tr('无法打开对话，请检查原项目目录是否存在，以及服务器的 Codex 连接。','Check the original working directory and the server connection.'));}
  }));
  const remember=async mode=>{
    await context.globalState.update('openMode',mode);
    render(true);
  };
  const offerReload=async pending=>{
    const ok=pending?tr('旧任务已结束，重载并打开对话','Tasks finished, reload and open'):tr('旧任务已结束，重载此窗口','Tasks finished, reload window');
    const answer=await window.showInformationMessage(
      tr('重载后官方侧栏将使用共享后台。若有依赖当前窗口的任务仍在运行，请等任务结束后再重载。','The Sidebar will use the shared server after reload. Wait for tasks that depend on this window before reloading.'),ok,tr('稍后','Later'));
    if (answer!==ok) return;
    if (pending) await context.workspaceState.update('afterReload',{...pending,at:Date.now()});
    try {await commands.executeCommand('workbench.action.reloadWindow');}
    catch (e) {await context.workspaceState.update('afterReload',undefined);throw e;}
  };
  async function setup({pending,makeDefault=false}={}) {
    if (!supportsOverride()) {
      window.showWarningMessage(tr('需要支持 chatgpt.cliExecutable 的官方扩展。可以先点终端图标用 CLI 打开。','Enable an official Codex build that supports chatgpt.cliExecutable. The CLI button is also available.'));
      return;
    }
    try {fs.accessSync(adapter,fs.constants.X_OK);}
    catch {window.showErrorMessage(tr('找不到服务器适配器 ','Missing server adapter at ')+adapter);return;}
    if (!configured()) {
      const line='"chatgpt.cliExecutable": '+JSON.stringify(adapter);
      const cfg=workspace.getConfiguration('chatgpt');
      const old=cfg.get('cliExecutable');
      const answer=await window.showWarningMessage(tr('首次使用官方侧栏，需要连接共享后台','Connect the official Sidebar to the shared server?'),
        {modal:true,detail:tr('这会更改电脑端应用级设置。同一 VS Code 实例的本地窗口和其他主机也将使用这个路径。','This changes an application-wide desktop setting. Local windows and other hosts in the same VS Code instance will also use this path. ')+
          tr('如果还需要在其他主机上使用 Codex，建议先打开独立的 VS Code 实例。\n\n','Use a separate VS Code instance if you use Codex on other hosts.\n\n')+line+
          (old?tr('\n原值为 ','\nPrevious value was ')+old:'')+tr('\n\n不会自动重载。也可以取消后直接使用 CLI 或排版阅读。','\n\nNo automatic reload. You can cancel and use the CLI or reader.')},
        tr('写入用户设置','Write User Settings'),tr('复制设置','Copy setting'));
      if (answer===tr('复制设置','Copy setting')) return vscode.env.clipboard.writeText(line);
      if (answer!==tr('写入用户设置','Write User Settings')) return;
      try {
        await cfg.update('cliExecutable',adapter,vscode.ConfigurationTarget.Global);
        if (!configured()) throw Error('Not configured');
      } catch {
        window.showWarningMessage(tr('请用 Preferences: Open User Settings (JSON) 手动加入 ','Add the following in Preferences: Open User Settings (JSON) ')+line);
        return;
      }
      needsReload=true;render(true);
    }
    if (makeDefault) await remember('sidebar');
    if (needsReload) return offerReload(pending);
    window.showInformationMessage(tr('已指定共享适配器。可运行 codex-shared status 检查连接。','Adapter configured. Run codex-shared status to check the connection.'));
  }
  const preference=()=>context.globalState.get('openMode','auto');
  const resolveMode=(explicit,isNew=false)=>destination(preference(),explicit,official(),
    config().get('openInEditor',false),isNew);
  async function setDefault() {
    const list=modes.map(item=>({
      label:'$('+item.icon+') '+item.label,mode:item.mode,
      description:(item.mode===preference()?tr('当前 · ','Current · '):'')+item.description
    }));
    const next=await window.showQuickPick(list,{title:tr('默认打开方式','Default destination'),placeHolder:tr('适用于共享 Codex 和项目对话，行末按钮可临时切换','Choose a default. The buttons on each row override it for one chat.')});
    if (!next) return;
    if (next.mode==='sidebar' && !official()) {
      await setup({makeDefault:true});
      return;
    }
    await remember(next.mode);
  }
  async function openOfficial(id,mode) {
    if (!official()) return setup({pending:{id,mode}});
    await vscode.extensions.getExtension('openai.chatgpt').activate();
    if (!official()) return;
    if (id===null) return commands.executeCommand('chatgpt.newChat');
    const target=route(id);
    if (mode==='sidebar') {
      const uri=Uri.from({scheme:vscode.env.uriScheme,authority:'openai.chatgpt',path:target});
      const opened=await commands.executeCommand('vscode.open',uri);
      if (opened===false) window.showWarningMessage(tr('未能打开官方侧栏。请检查官方扩展，或改用 CLI 打开。','Could not open the Sidebar. Check the official extension or use the CLI.'));
      return;
    }
    return commands.executeCommand('vscode.openWith',Uri.from({
      scheme:'openai-codex',authority:'route',path:target
    }),'chatgpt.conversationEditor',{preview:false});
  }
  async function open(node,explicit) {
    const isNew=node===null;
    const thread=!isNew && catalog.recent.find(t=>t.id===node?.thread?.id);
    if (!isNew && !thread) return window.showWarningMessage(tr('对话列表已变化，请重新选择。','The list has changed. Please select the thread again.'));
    let mode=resolveMode(explicit,isNew);
    if (mode==='ask') {
      const options=modes.filter(x=>['sidebar','cli'].includes(x.mode)).map(x=>({
        label:'$('+x.icon+') '+x.label,mode:x.mode
      }));
      if (!isNew) options.push({label:tr('$(book) 排版阅读（只读）','$(book) Reader (read-only)'),mode:'read'});
      const action=await window.showQuickPick(options,{title:tr('这次用什么打开？','Open with'),placeHolder:isNew?tr('新建对话','New chat'):thread.title});
      if (!action) return;
      mode=action.mode;
    }
    if (mode==='read' && thread) return reader.show(thread);
    if (mode==='cli') {
      if (thread) return tabs.open(thread.cwd,thread.id,thread.title);
      const cwd=await workspaceDirectory(vscode);
      if (cwd) return tabs.open(cwd);
      return;
    }
    return openOfficial(isNew?null:thread.id,mode);
  }
  register('setup',()=>setup());
  register('default',setDefault);
  register('open',node=>open(node));
  register('editor',node=>open(node,'editor'));
  register('tab',node=>open(node,'cli'));
  register('sidebar',node=>open(node,'sidebar'));
  register('read',node=>open(node,'read'));
  register('new',()=>open(null));
  register('copy',node=>vscode.env.clipboard.writeText(node.thread.id));
  register('more',()=>{feed.limit+=1000;feed.refresh();});
  register('refresh',()=>feed.refresh());
  register('filter',async()=>{
    filtered=!filtered;
    await context.workspaceState.update('filtered',filtered);
    await commands.executeCommand('setContext','codexProjects.filtered',filtered);
    feed.refresh();
  });
  function choose(direct) {
    if (pickerOpen) return;
    pickerOpen=true;
    visibility();
    const picker=window.createQuickPick();
    const labels={sidebar:tr('官方侧栏','Sidebar'),editor:tr('官方编辑器','Official editor'),cli:'CLI',ask:tr('每次询问','Ask each time')};
    const defaultName=(preference()==='auto'?tr('自动 · ','Auto · '):'')+labels[resolveMode()];
    picker.title=(direct?tr('共享 Codex','Shared Codex'):tr('搜索项目对话','Search project chats'))+tr('    ·    默认打开方式 · ','    ·    Default · ')+defaultName;
    picker.buttons=[{iconPath:new ThemeIcon('gear'),tooltip:tr('设置默认打开方式','Choose default destination')}];
    const buttons=buttonMode(vscode);
    picker.matchOnDescription=true;
    picker.matchOnDetail=true;
    const fill=()=>{
      const selected=picker.activeItems[0]?.thread?.id;
      picker.busy=!connected;
      picker.placeholder=error || (connected?(filtered?tr('仅当前工作区 · ','Workspace only · '):'')+tr('搜索标题、项目或目录','Search by title, project or directory'):tr('正在获取最新对话…','Getting recent chats…'));
      const items=[];
      if (connected) {
        if (direct) {
          items.push({label:tr('$(add) 新建对话','$(add) New chat'),description:workspace.workspaceFolders?.length===1?
            workspace.workspaceFolders[0].name:tr('选择项目','Select project'),create:true,buttons:buttons.slice(0,2)});
          if (catalog.recent.length) items.push({kind:vscode.QuickPickItemKind.Separator,label:tr('最近更新','Recently updated')});
        }
        for (const thread of catalog.recent) items.push({
          label:thread.title,description:[thread.project,thread.state].filter(Boolean).join(' · '),
          detail:thread.cwd,thread,buttons
        });
      }
      picker.items=items;
      const current=selected && picker.items.find(item=>item.thread?.id===selected);
      if (current) picker.activeItems=[current];
    };
    const updates=changed.event(fill);
    picker.onDidHide(()=>{
      pickerOpen=false;
      updates.dispose();
      picker.dispose();
      visibility();
    });
    const run=(node,mode)=>open(node,mode).catch(()=>window.showErrorMessage(
      tr('未能打开对话，请检查共享后台、原项目目录或官方扩展。','Check the shared server, original working directory and official extension.')));
    picker.onDidTriggerButton(async()=>{
      picker.hide();
      await commands.executeCommand('codexProjects.default');
      if (!needsReload) choose(direct);
    });
    picker.onDidTriggerItemButton(({item,button})=>{
      if (!button.mode) return;
      picker.hide();
      run(item.create?null:item,button.mode);
    });
    picker.onDidAccept(()=>{
      const pick=picker.selectedItems[0];
      if (!pick) return;
      picker.hide();
      run(pick.create?null:pick);
    });
    fill();
    picker.show();
  }
  register('search',()=>choose(false));
  register('launch',()=>choose(true));
  add(changed,feed,...views,...views.map(v=>v.onDidChangeVisibility(visibility)),
    workspace.onDidChangeWorkspaceFolders(()=>feed.refresh()),
    window.onDidChangeWindowState(s=>{if (s.focused) feed.refresh();}),
    workspace.onDidChangeConfiguration(e=>{
      if (e.affectsConfiguration('chatgpt.cliExecutable')) {needsReload=configured();render(true);}
      if (e.affectsConfiguration('codexProjects.roots')) feed.refresh();
    }));
  commands.executeCommand('setContext','codexProjects.filtered',filtered);
  render();
  visibility();
  const pending=context.workspaceState.get('afterReload');
  if (pending) {
    context.workspaceState.update('afterReload',undefined).then(async()=>{
      const action=pendingOpen(pending);
      if (action && official()) await openOfficial(action.id,action.mode);
    }).catch(()=>window.showWarningMessage(tr('请在共享 Codex 里重新选择要打开的对话。','Please select the thread again in Shared Codex.')));
  }
}

module.exports={activate};
