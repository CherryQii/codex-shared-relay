'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {markdown,renderTurn,readPage,Reader}=require('../projects/reader');
const id='00000000-0000-4000-8000-000000000001';

test('local reader typesets dollar and bracket math, headings and tables without touching code',()=>{
  const html=markdown('# 回归模型\n\n## 均值\n\n行内 $x^2$ 和 \\(z_i\\)。\n\n\\[\\frac{1}{2}\\]\n\n$$\n\\sum_{i=1}^n x_i\n$$\n\n`$raw$`\n\n~~~txt\n\\[literal\\]\n~~~\n\n|a|b|\n|---|---|\n|2|3|');
  assert.match(html,/<h1>回归模型<\/h1>/);
  assert.match(html,/<h2>均值<\/h2>/);
  assert.equal((html.match(/class="katex"/g)||[]).length,4);
  assert.equal((html.match(/class="katex-display"/g)||[]).length,2);
  assert.match(html,/<mfrac>/);
  assert.match(html,/<code>\$raw\$<\/code>/);
  assert.ok(html.includes('\\[literal\\]'));
  assert.match(html,/<table>/);
});
test('text cannot load external images, execute commands or inject HTML',()=>{
  const md=markdown('<img src="https://example.invalid/x">\n\n![a](https://example.invalid/a) [go](command:doIt) [url](https://example.invalid) $\\href{https://example.invalid/a}{hello}$');
  assert.doesNotMatch(md,/<(script|img|a |iframe|object|style|embed)|src="https:/i);
  assert.match(md,/&lt;img/);
  const html=renderTurn({title:'" <iframe>',project:'<script>',cwd:'/a'},{
    status:'completed',items:[{type:'userMessage',content:[{type:'text',text:'my input'}]},
      {type:'agentMessage',text:'## My answer'}, {type:'commandExecution',output:'internal log'}]
  },0,true);
  assert.match(html,/my input/);
  assert.match(html,/<h2>My answer/);
  assert.doesNotMatch(html,/<script|<iframe|internal log|url\(fonts\//);
  assert.match(html,/default-src 'none'/);
  assert.match(html,/data:font\/woff2/);
});
test('untrusted IDs never reach a socket',async()=>{
  await assert.rejects(readPage('../../oops',null),/Invalid thread/);
});
test('reader pages move back, forward and to newest and release panel state',async()=>{
  const calls=[], registered={};
  const panel={webview:{},active:true,reveal(){},onDidDispose(cb){this.cleanup=cb;},dispose(){this.cleanup();}};
  const api={commands:{registerCommand(id,cb){registered[id]=cb;return {dispose(){}}}},
    window:{createWebviewPanel(_id,_name,_loc,options){
      assert.equal(options.enableScripts,false);assert.deepEqual(options.localResourceRoots,[]);
      return panel;
    }},ViewColumn:{Beside:2}};
  const reader=new Reader(api,async (tid,cursor)=>{
    assert.equal(tid,id);calls.push(cursor);
    return {data:[{items:[{type:'agentMessage',text:cursor?'Older':'Latest'}]}],nextCursor:cursor?null:'prev'};
  });
  await reader.show({id,title:'Example',project:'A',cwd:'/w'});
  assert.match(panel.webview.html,/Latest/);
  await registered['codexProjects.readerPrevious']();
  assert.match(panel.webview.html,/Older/);
  await registered['codexProjects.readerNext']();
  await registered['codexProjects.readerPrevious']();
  await registered['codexProjects.readerRefresh']();
  assert.deepEqual(calls,[null,'prev',null,'prev',null]);
  panel.dispose();
  await registered['codexProjects.readerPrevious']();
  assert.equal(calls.length,5);
  reader.dispose();
});

test('editor palette paints the full page even when system theme disagrees with VS Code',()=>{
  const html=renderTurn({title:'Theme',project:'Test'},{items:[]},0,false);
  const styles=html.slice(html.lastIndexOf(':root {'),html.indexOf('</style>'));
  assert.ok(!/color-scheme:\s*light\s+dark/.test(styles),'do not delegate the canvas color to OS preferences');
  const canvas=styles.match(/html,\s*body\s*\{([^}]+)\}/)?.[1] || '';
  assert.match(canvas,/background-color:\s*var\(--vscode-editor-background/);
  assert.match(canvas,/\bcolor:\s*var\(--vscode-editor-foreground/);
  assert.match(styles,/vscode-dark/);
  assert.match(styles,/vscode-high-contrast/);
  assert.match(styles,/pre code\s*\{[^}]*background:\s*transparent/);
});
