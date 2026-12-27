'use strict';
const {tr}=require('./language');
const {route}=require('./catalog');

const modes=[
  {mode:'auto',label:tr('自动','Automatic'),icon:'sync',description:tr('已连接共享侧栏时用侧栏，否则用 CLI','Use a configured shared Sidebar, otherwise the CLI')},
  {mode:'sidebar',label:tr('官方侧栏 Sidebar','Official Sidebar'),icon:'layout-sidebar-right',description:tr('在官方聊天区打开，首次需连接共享后台','Open in the official chat view after first-time setup')},
  {mode:'cli',label:tr('CLI 标签页','CLI tab'),icon:'terminal',description:tr('在 VS Code 终端中打开，无需配置','Use an integrated terminal with no additional settings')},
  {mode:'ask',label:tr('每次询问','Ask each time'),icon:'list-selection',description:tr('点开时再选择','Choose when opening a conversation')}
];

function destination(preference,override,ready,legacyEditor=false,isNew=false) {
  if (['cli','sidebar','editor','read'].includes(override)) return override;
  if (['sidebar','cli','ask'].includes(preference)) return preference;
  if (!ready) return 'cli';
  return legacyEditor && !isNew?'editor':'sidebar';
}

function buttonMode({ThemeIcon}) {
  return [
    {mode:'sidebar',iconPath:new ThemeIcon('layout-sidebar-right'),tooltip:tr('在官方侧栏 Sidebar 打开','Open in official Sidebar')},
    {mode:'cli',iconPath:new ThemeIcon('terminal'),tooltip:tr('在 CLI 标签页打开','Open in CLI tab')},
    {mode:'read',iconPath:new ThemeIcon('book'),tooltip:tr('排版阅读 · Markdown 和数学公式（只读）','Read Markdown and math (read-only)')}
  ];
}

function pendingOpen(value,now=Date.now()) {
  if (!value || !['sidebar','editor'].includes(value.mode) || !Number.isFinite(value.at)
      || value.at>now || now-value.at>90000) return;
  if (value.id===null && value.mode==='sidebar') return value;
  try {route(value.id);} catch {return;}
  return value;
}
module.exports={modes,destination,buttonMode,pendingOpen};
