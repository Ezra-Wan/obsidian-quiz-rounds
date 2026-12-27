'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const release=path.join(__dirname,'../dist/yiji-practice');
const markdown=['# 问题','','三颗行星','',String.fromCharCode(96).repeat(3)+'yiji-question',
 JSON.stringify({questionId:'one',stem:'离太阳最近的是？',type:'single',options:[{key:'A',text:'金星'},{key:'B',text:'水星'}],answers:['B']}),
 String.fromCharCode(96).repeat(3)].join('\n');

class Element {
 constructor(tag='root'){
   this.tag=tag;this.ownerDocument={createElement:x=>new Element(x)};this.children=[];
   this.style={};this.classList={add(){},toggle(){},remove(){}};this.events={};this.attrs={};
 }
 setAttribute(k,v){this.attrs[k]=v}
 appendChild(n){this.children.push(n);n.parentElement=this}
 insertBefore(n,target){this.children.splice(this.children.indexOf(target),0,n);n.parentElement=this}
 remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);this.parentElement=null}
 click(){if(!this.disabled)this.onclick({preventDefault(){},stopPropagation(){}})}
 querySelectorAll(){return []}
 replaceChildren(...children){this.children=[];this.textContent='';for(const child of children)this.appendChild(child)}
 focus(){}
 scrollIntoView(){}
 closest(){return null}
 addEventListener(k,fn){this.events[k]=fn}
 removeEventListener(k){delete this.events[k]}
 all(){return [this,...this.children.flatMap(e=>e.all())]}
 querySelector(cls){return this.all().find(e=>e.className?.split(' ').includes(cls.slice(1)))}
 key(k,mod={}){
   let stopped=false;
   this.events.keydown({target:this,key:k,preventDefault(){},stopPropagation(){stopped=true},...mod});
   return stopped;
 }
}
class Modal{
 constructor(app){this.app=app;this.modalEl=new Element();this.contentEl=new Element()}
 open(){this.ready=this.onOpen()}
 close(){this.onClose()}
}
class Plugin{
 constructor(vault){this.app={vault};this.writes=[];this.concurrent=0;this.peak=0;}
 addCommand(config){this.action=config.callback;(this.commands??={})[config.id]=config.callback}
 addStatusBarItem(){return this.status=new Element('div')}
 addRibbonIcon(id,label,click){this.click=click;return this.ribbon=new Element('div')}
 async loadData(){return this.stored??null}
 async saveData(state){
   this.concurrent++;this.peak=Math.max(this.peak,this.concurrent);
   await new Promise(resolve=>setImmediate(resolve));
   this.stored=state;this.writes.push(state);this.concurrent--;
 }
}
function getPlugin(overrides={}){
 const mod={exports:{}};
 const init=vm.compileFunction(fs.readFileSync(path.join(release,'main.js'),'utf8'),['module','require']);
 init(mod,id=>{assert.equal(id,'obsidian');return {Plugin,Modal,Notice:class{},...overrides}});
 return mod.exports;
}
const vault={getMarkdownFiles:()=>[{path:'易记题库/题目/星空/q_one.md'}],cachedRead:async()=>markdown};
test('打包版可通过入口打开，关闭时释放监听，连续按键串行存档，不写回笔记',async()=>{
 const P=getPlugin(),p=new P(vault);
 await p.onload();p.action();await p.dialog.ready;
 const el=p.dialog.contentEl;
 assert.equal(el.querySelector('.yp-stem').textContent,'离太阳最近的是？');
 assert.equal(el.key('1',{ctrlKey:true}),false);
 assert.equal(el.key('1',{isComposing:true}),false);
 assert.equal(el.key('1'),true);el.key('2');el.key(' ');el.key(' ',{repeat:true});
 assert.equal(el.querySelector('.yp-result').children[0].textContent,'答对了');
 p.dialog.close();assert.equal(el.events.keydown,undefined);
 p.click();await p.dialog.ready;
 assert.equal(p.peak,1);assert.equal(p.stored.stats.one.attempts,1);
 assert.equal(p.dialog.contentEl.querySelector('.yp-result').children[0].textContent,'答对了');
 p.dialog.contentEl.key(' ');await p.writing;
 assert.equal(p.stored.stats.one.attempts,1);
 assert.ok(p.dialog.contentEl.querySelector('.yp-end'));
 p.onunload();assert.equal(p.dialog,null);
});
test('打包版空库不写入，不覆盖无法识别的进度',async()=>{
 const P=getPlugin(),p=new P({getMarkdownFiles:()=>[]});
 await p.onload();p.action();await p.dialog.ready;
 assert.match(p.dialog.contentEl.textContent,/没有找到/);p.dialog.close();
 Object.assign(p.app.vault,vault);p.stored={version:999};p.action();await p.dialog.ready;
 assert.match(p.dialog.contentEl.textContent,/存档格式不兼容/);
 assert.equal(p.writes.length,0);p.onunload();
});
test('打包版自动导入并建立独立索引，修订时不覆盖正在作答的一轮',async()=>{
  const P=getPlugin(),file={path:'题库/测验.md'};
  let note='题干？\nA 对\nB 错\n答案：A';
  const handlers={},disk=new Map(),vault={configDir:'.obsidian',
    getMarkdownFiles:()=>[file],cachedRead:async()=>note,
    on:(ev,fn)=>{handlers[ev]=fn;return ev},
    adapter:{exists:async k=>disk.has(k),read:async k=>disk.get(k),write:async(k,s)=>disk.set(k,s)}};
  const p=new P(vault);p.manifest={id:'yiji-practice'};p.registerEvent=()=>{};
  p.app.workspace={onLayoutReady:cb=>cb()};
  await p.onload(); p.action();await p.dialog.ready;
  const fileKey='.obsidian/plugins/yiji-practice/question-index.json';
  assert.equal(disk.size,1);assert.equal(JSON.parse(disk.get(fileKey)).entries[0].questions.length,1);
  note=note.replace('题干','新题干');handlers.modify(file);
  await new Promise(resolve=>setTimeout(resolve,800));
  assert.equal(JSON.parse(disk.get(fileKey)).entries[0].questions[0].stem,'新题干？');
  assert.equal(p.dialog.contentEl.querySelector('.yp-stem').textContent,'题干？');
  p.dialog.close();p.click();await p.dialog.ready;
  assert.equal(p.dialog.contentEl.querySelector('.yp-stem').textContent,'新题干？');
  assert.equal(p.writes.length,0);p.onunload();
});
test('翻题按钮和方向键共用只读浏览，空格回到草稿，回看时保留选择和解析',async()=>{
  const P=getPlugin(),file={path:'题库/天文.md'};
  const p=new P({getMarkdownFiles:()=>[file],cachedRead:async()=>
    '第一题？\nA 对\nB 错\n答案：A\n解析：第一题解析\n第二题？\nA 一\nB 二\n答案：B\n解析：不能提前展示'});
  await p.onload();p.action();await p.dialog.ready;
  const el=p.dialog.contentEl,find=cls=>el.querySelector('.yp-'+cls);
  assert.equal(find('prev').disabled,true);
  el.key('2');await p.writing;
  const count=p.writes.length;
  find('next').onclick();
  assert.equal(find('stem').textContent,'第二题？');
  assert.equal(find('kind').textContent,'预览 · 单选题');
  assert.equal(find('choice').disabled,true);
  assert.equal(find('next').disabled,true);
  assert.equal(find('note'),undefined);
  assert.equal(find('progress').style.width,'0%');
  el.key('1');el.key(' ');await p.writing;
  assert.equal(find('stem').textContent,'第一题？');
  assert.equal(p.writes.length,count);
  assert.equal(find('choices').children[1].attrs['aria-pressed'],'true');
  el.key(' ');el.key('ArrowRight');el.key('2');await p.writing;
  const savedCount=p.writes.length;
  assert.equal(find('progress').style.width,'50%');
  el.key('ArrowLeft');
  assert.equal(find('kind').textContent,'回看 · 判断题');
  assert.equal(find('yours').textContent,'你选了 2');
  assert.equal(find('note').textContent,'第一题解析');
  assert.equal(find('progress').style.width,'50%');
  el.key('1');el.key('PageDown');el.key('PageUp');el.key(' ');await p.writing;
  assert.equal(p.writes.length,savedCount);
  assert.equal(find('stem').textContent,'第二题？');
  assert.equal(find('choices').children[1].attrs['aria-pressed'],'true');
  el.key(' ');el.key(' ');
  assert.ok(find('end'));
  find('review').onclick();assert.equal(find('yours').textContent,'你选了 2');
  el.key(' ');assert.ok(find('end'));await p.writing;
  assert.equal(Object.values(p.stored.stats).reduce((n,s)=>n+s.attempts,0),2);
  p.onunload();
});

function studyWorkspace(){
  const {EventEmitter}=require('node:events');
  const w=new EventEmitter(),disk=new Map(),settings=new Map(),notes=new Map(),events=new EventEmitter();
  const leaves=[],reads=[],writes=[];
  w.trigger=w.emit;
  w.onLayoutReady=fn=>fn();
  w.getLeavesOfType=kind=>kind==='markdown'?leaves:[];
  w.getActiveFile=()=>leaves[0]?.view.file;
  function addNote(path,source){
    const file={path,extension:'md'};
    notes.set(file,source);
    const host=new Element(),contentEl=new Element();
    host.appendChild(contentEl);
    leaves.push({view:{file,contentEl,getMode:()=> 'source'}});
    return {file,host,contentEl};
  }
  const app={workspace:w,
    loadLocalStorage:key=>settings.get(key),saveLocalStorage:(key,value)=>{settings.set(key,value);writes.push(value)},
    vault:{configDir:'.obsidian',on:events.on.bind(events),
      getMarkdownFiles:()=>[...notes.keys()],
      cachedRead:async f=>{reads.push(f.path);return notes.get(f)},
      adapter:{exists:async k=>disk.has(k),read:async k=>disk.get(k),write:async(k,v)=>disk.set(k,v)}}};
  async function start(){
    const P=getPlugin(),p=new P(app.vault);
    p.manifest={id:'yiji-practice'};p.app=app;p.registerEvent=()=>{};
    await p.onload();await nextUpdate();
    return p;
  }
  function scope(file){
    let click,title;
    const item={setTitle(t){title=t;return this},setIcon(){return this},onClick(fn){click=fn}};
    w.trigger('file-menu',{addItem:fn=>fn(item)},file);
    return {click,title};
  }
  return {start,w,events,disk,scope,addNote,app,settings,reads,writes};
}
const nextUpdate=()=>new Promise(resolve=>setTimeout(resolve,15));

test('仅在有效题库显示进度，收起和切换笔记不记答，重开沿用原选择，按路径打开正确题库',async()=>{
  const lab=studyWorkspace();
  const first=lab.addNote('题库/A.md','甲？\nA 是\nB 否\n答案：A');
  const second=lab.addNote('题库/B.md','乙？\nA 一\nB 二\n答案：B');
  const other=lab.addNote('日记.md','不在范围');
  const p=await lab.start();
  assert.ok(first.host.querySelector('.yp-study-row'));
  assert.equal(other.host.children.length,1);
  assert.equal(lab.reads.includes('日记.md'),false);
  second.host.querySelector('.yp-practice').click();await p.dialog.ready;
  assert.equal(p.dialog.contentEl.querySelector('.yp-stem').textContent,'乙？');
  p.dialog.contentEl.key('2');
  lab.w.trigger('study-view:change-v1',false);
  await p.writing;
  assert.equal(p.dialog,null);
  assert.equal(Object.keys(p.stored.stats).length,0);
  assert.equal(first.host.children.length,1);assert.equal(second.host.children.length,1);
  assert.equal(p.ribbon.hidden,true);assert.equal(p.status.querySelector('.yp-launch').hidden,true);
  lab.w.trigger('study-view:change-v1','true');assert.equal(p.study.visible,false);
  p.status.querySelector('.yp-study-toggle').click();
  second.host.querySelector('.yp-practice').click();await p.dialog.ready;
  assert.equal(p.dialog.contentEl.querySelector('.yp-choices').children[1].attrs['aria-pressed'],'true');
  p.dialog.contentEl.key(' ');p.dialog.close();await p.writing;
  assert.equal(first.host.querySelector('.yp-study-count').textContent,'已练 0 / 1');
  assert.equal(second.host.querySelector('.yp-study-count').textContent,'已练 1 / 1');
  second.host.querySelector('.yp-fold').click();
  assert.deepEqual(lab.writes,[true,false]);
  assert.equal(lab.settings.get('study-view:visible:v1'),false);
  p.onunload();
  const next=await lab.start();
  assert.equal(next.study.visible,false);
  next.commands['toggle-study-view']();
  assert.equal(second.host.children.length,2);
  lab.w.trigger('layout-change');assert.equal(second.host.children.length,2);
  next.onunload();assert.equal(second.host.children.length,1);
});

test('右键选定范围与学习视图分开保留，目录改名迁移排除项，关闭时仍可加入',async()=>{
  const lab=studyWorkspace(),folder={path:'课程',children:[]};
  const a=lab.addNote('课程/甲.md','甲？\nA 一\nB 二\n答案：A');
  const b=lab.addNote('课程/乙.md','乙？\nA 一\nB 二\n答案：B');
  const p=await lab.start();
  assert.equal(lab.scope(folder).title,'加入学习范围');
  assert.equal(lab.scope({path:'归档',children:[]}).click,undefined);
  p.commands['toggle-study-view']();
  lab.scope(folder).click();await p.scopeWrites;await nextUpdate();
  assert.equal(a.host.children.length,1);
  p.commands['toggle-study-view']();
  assert.equal(a.host.children.length,2);assert.equal(b.host.children.length,2);
  assert.equal(lab.scope(b.file).title,'移出学习范围');
  lab.scope(b.file).click();await p.scopeWrites;
  assert.equal(b.host.children.length,1);
  folder.path='学习';a.file.path='学习/甲.md';b.file.path='学习/乙.md';
  lab.events.emit('rename',folder,'课程');await p.scopeWrites;
  p.onunload();
  const next=await lab.start();
  assert.equal(next.inScope('学习/甲.md'),true);assert.equal(next.inScope('学习/乙.md'),false);
  assert.equal(next.inScope('课程/甲.md'),false);
  assert.equal(a.host.children.length,2);assert.equal(b.host.children.length,1);
  assert.equal(next.writes.length,0);
  next.onunload();
});

// Optional local integration run. The runtime has no import or path to any peer.
if(process.env.RECALL_ROUNDS_ENTRY){
  const mod={exports:{}};
  vm.compileFunction(fs.readFileSync(process.env.RECALL_ROUNDS_ENTRY,'utf8'),['module','require'])(mod,id=>{
    assert.equal(id,'obsidian');
    return {Plugin:class{}};
  });
  for(const first of ['quiz','recall'])test('两插件联动，先加载 '+first+'，开关去重、收起和卸载互不丢记录',async()=>{
    const lab=studyWorkspace(),otherVault=studyWorkspace();
    const note=lab.addNote('题库/示例.md','判断？\nA 对\nB 错\n答案：A');
    const peer=new mod.exports();
    const bar=new Element();
    bar.ownerDocument.querySelectorAll=()=>[];
    Object.assign(peer,{app:lab.app,bar,guideLang:'zh',guideBlocks:new Set(),idx:new Map(),
      obs:{disconnect(){},observe(){}},s:{marks:{q1:2},decks:[],options:{}},
      registerEvent(){},addCommand(){},targets:new WeakMap()});
    const changes=[];
    lab.w.on('study-view:change-v1',value=>changes.push(value));
    const isolated=await otherVault.start();
    if(first==='recall')peer.registerStudyView();
    const quiz=await lab.start();
    if(first==='quiz')peer.registerStudyView();
    assert.equal(quiz.status.querySelector('.yp-study-toggle').hidden,true);
    assert.equal(peer.studyVisible,true);
    assert.equal(note.host.children.length,2);
    note.host.querySelector('.yp-fold').click();
    assert.equal(peer.studyVisible,false);assert.equal(quiz.study.visible,false);
    assert.equal(quiz.status.hidden,true);
    assert.equal(peer.studyToggle.attrs['aria-pressed'],'false');
    assert.equal(isolated.study.visible,true);
    peer.studyToggle.click();
    assert.equal(quiz.study.visible,true);
    assert.equal(note.host.children.length,2);
    assert.equal(quiz.status.querySelector('.yp-study-toggle').hidden,true);
    const sidebar=new Element();peer.panels(sidebar);sidebar.querySelector('.xr-hide-study').click();
    assert.equal(quiz.study.visible,false);
    assert.equal(note.host.children.length,1);
    assert.deepEqual(changes,[false,true,false]);assert.deepEqual(lab.writes,changes);
    assert.equal(quiz.writes.length,0);
    assert.deepEqual(peer.s.marks,{q1:2});
    if(first==='recall'){
      quiz.onunload();
      peer.studyToggle.click();
      assert.equal(peer.studyVisible,true);assert.equal(quiz.study.visible,false);
      peer.onunload();
    }else{
      peer.onunload();
      assert.equal(quiz.status.querySelector('.yp-study-toggle').hidden,false);
      assert.equal(quiz.status.hidden,false);
      quiz.status.querySelector('.yp-study-toggle').click();
      assert.equal(quiz.study.visible,true);assert.equal(peer.studyVisible,false);
      quiz.onunload();
    }
    isolated.onunload();
    assert.deepEqual(changes,[false,true,false,true]);assert.deepEqual(lab.writes,changes);
  });
}

test('交卷才展开解析，答对、答错和不知道均显示，回看与续刷沿用交卷快照',async()=>{
  const file={path:'题库/解析.md'},P=getPlugin();
  let source='哪些数是质数？\nA 2\nB 4\nC 7\n答案：AC\n答案解析：\n2 和 7 是质数。\n4 可以写成 2 × 2。\n判断题？\nA 对\nB 错\n答案：A\n解析：判断依据';
  const p=new P({getMarkdownFiles:()=>[file],cachedRead:async()=>source});
  await p.onload();p.action();await p.dialog.ready;
  const find=cls=>p.dialog.contentEl.querySelector('.yp-'+cls);
  const key=k=>p.dialog.contentEl.key(k);
  const original='2 和 7 是质数。\n4 可以写成 2 × 2。';
  assert.equal(find('explanation'),undefined);
  key('1');key('3');assert.equal(find('explanation'),undefined);
  key('ArrowRight');assert.equal(find('note'),undefined);
  key(' ');key(' ');
  assert.equal(find('explanation').open,true);
  assert.equal(find('explanation-title').textContent,'答案解析');
  assert.equal(find('note').textContent,original);
  assert.equal(find('result').children[0].textContent,'答对了');
  key(' ');key('5');assert.equal(find('note'),undefined);key(' ');
  assert.equal(find('note').textContent,'判断依据');
  assert.equal(find('result').children[1].textContent,'正确选项 1');
  p.dialog.close();await p.writing;
  source=source.replace('判断依据','新版判断依据').replace('2 和 7 是质数。','新版解析。');
  p.action();await p.dialog.ready;
  assert.equal(find('note').textContent,'判断依据');
  key('ArrowLeft');assert.equal(find('note').textContent,original);
  key(' ');key(' ');find('endbuttons').children.find(n=>n.textContent==='再来一轮').click();
  key('1');key(' ');
  assert.equal(find('result').children[0].textContent,'漏选了');
  assert.equal(find('choices').children[2].querySelector('.yp-mark').textContent,'漏选');
  assert.equal(find('yours').textContent,'你选了 1');
  assert.equal(find('result').children[2].textContent,'正确选项 1、3');
  assert.match(find('note').textContent,/新版解析/);
  p.onunload();
});

test('解析按源笔记路径渲染，翻题释放组件，过期回调不覆盖新内容，渲染失败保留原文',async()=>{
  const file={path:'题库/推导.md'},calls=[],owners=[];
  class Component{
    constructor(){owners.push(this);this.unloaded=0}
    load(){this.loaded=true}
    unload(){this.unloaded++}
  }
  const MarkdownRenderer={render(app,text,host,path,owner){
    assert.equal(owner.loaded,true);
    return new Promise((resolve,reject)=>calls.push({text,host,path,resolve,reject}));
  }};
  const P=getPlugin({Component,MarkdownRenderer}),p=new P({getMarkdownFiles:()=>[file],
    cachedRead:async()=> '题甲？\nA 对\nB 错\n答案：A\n解析：**原理**与 [[笔记]]\n题乙？\nA 对\nB 错\n答案：B\n解析：$1+1=2$'});
  await p.onload();p.action();await p.dialog.ready;
  const el=p.dialog.contentEl;
  el.key('ArrowRight');assert.equal(calls.length,0);el.key(' ');
  el.key('1');el.key(' ');assert.equal(calls[0].path,file.path);
  assert.equal(calls[0].text,'**原理**与 [[笔记]]');
  el.key(' ');assert.equal(owners[0].unloaded,1);
  calls[0].resolve();await Promise.resolve();
  assert.equal(el.querySelector('.yp-note'),undefined);
  el.key('5');el.key(' ');calls[1].reject(Error('mock'));await Promise.resolve();
  assert.equal(el.querySelector('.yp-note').textContent,'$1+1=2$');
  el.key('ArrowLeft');calls[2].resolve();await Promise.resolve();
  assert.equal(el.querySelector('.yp-rendered'),calls[2].host);
  p.dialog.close();assert.deepEqual(owners.map(o=>o.unloaded),[1,1,1]);
  p.onunload();
});

test('无解析的题只显示判分和正确选项，不创建空解析区',async()=>{
  const P=getPlugin(),p=new P(vault);
  await p.onload();p.action();await p.dialog.ready;
  const el=p.dialog.contentEl;
  el.key('5');el.key(' ');
  assert.ok(el.querySelector('.yp-result'));
  assert.equal(el.querySelector('.yp-explanation'),undefined);
  p.onunload();
});

test('损坏的 quiz 区域在打开空题库时明确提示，不会回退到区域外的完整题',async()=>{
  const P=getPlugin(),p=new P({
    getMarkdownFiles:()=>[{path:'题库/临时.md'}],
    cachedRead:async()=> '应当忽略？\nA 是\nB 否\n答案：A\n<!-- quiz -->\n区域还没写完'
  });
  await p.onload();p.action();await p.dialog.ready;
  assert.match(p.dialog.contentEl.textContent,/临时\.md 第 5 行/);
  assert.match(p.dialog.contentEl.textContent,/缺少 <!-- \/quiz -->/);
  assert.equal(p.dialog.contentEl.querySelector('.yp-stem'),undefined);
  assert.equal(p.writes.length,0);
  p.onunload();
});

test('打包实测题干和选项公式，图片选项支持点击及键盘，重绘复用原图，回看继续渲染',async()=>{
  let loads=0,finished=0;
  const formulas=[];
  const P=getPlugin({
    async loadMathJax(){loads++},
    renderMath(tex,display){formulas.push({tex,display});const n=new Element('mjx');n.textContent=tex;return n},
    async finishRenderMath(){finished++}
  });
  const file={path:'题库/图题.md'},resources=[];
  const p=new P({getMarkdownFiles:()=>[file],
    cachedRead:async()=>['<!-- quiz -->','数出 $n$ 个格子。','![[方格.png|230]]',
      'A. ![灰格|80](../插图/A.png) $x$','B. $$','x + 1','$$','答案：A','解析：核对数量',
      '---','第二题 $y$','A. 甲','B. 乙','答案：B','<!-- /quiz -->'].join('\n'),
    getAbstractFileByPath:path=>({path}),
    getResourcePath:f=>{resources.push(f.path);return 'local://'+f.path}});
  await p.onload();p.action();await p.dialog.ready;
  const el=p.dialog.contentEl,find=cls=>el.querySelector('.yp-'+cls);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const images=()=>el.all().filter(e=>e.tag==='img');
  await flush();
  assert.equal(loads,1);
  assert.deepEqual(resources,['题库/方格.png','插图/A.png']);
  assert.deepEqual(formulas,[{tex:'n',display:false},{tex:'x',display:false},{tex:'x + 1',display:true}]);
  assert.equal(finished,3);
  const [first,second]=images();
  assert.equal(first.width,230);assert.equal(second.alt,'灰格');
  first.onload();second.onload();
  find('choice').click();
  assert.equal(find('choice').attrs['aria-pressed'],'true');
  el.key('2');el.key('1');
  assert.equal(images()[0],first);
  assert.equal(images()[1],second);
  el.key(' ');await p.writing;
  assert.equal(find('result').children[0].textContent,'答对了');
  assert.equal(find('note').textContent,'核对数量');
  assert.equal(formulas.length,3);
  assert.equal(resources.length,2);
  assert.equal(JSON.stringify(p.stored).includes('local://'),false);
  el.key('ArrowRight');await flush();
  assert.equal(images().length,0);
  assert.equal(find('math').children[0].textContent,'y');
  el.key('ArrowLeft');await flush();
  assert.equal(find('kind').textContent,'回看 · 单选题');
  assert.equal(find('math').children[0].textContent,'n');
  assert.equal(images().length,2);
  assert.equal(find('choice').disabled,true);
  assert.equal(loads,1);
  const latest=images()[0];
  p.dialog.close();
  assert.equal(latest.onload,null);
  p.onunload();
});

test('图片加载失败时不把等待算成慢答，也不阻断选择与提交',async()=>{
  const P=getPlugin(),file={path:'题库/缺图.md'};
  const p=new P({getMarkdownFiles:()=>[file],cachedRead:async()=>'图片 ![[不在库里.png]]\nA 甲\nB 乙\n答案：A'});
  await p.onload();p.action();await p.dialog.ready;
  const el=p.dialog.contentEl;
  assert.match(el.querySelector('.yp-missing-image').textContent,/不在库里\.png/);
  await new Promise(resolve=>setTimeout(resolve,510));
  el.key('1');el.key(' ');await p.writing;
  assert.equal(el.querySelector('.yp-result').children[0].textContent,'答对了');
  assert.equal(Object.keys(p.stored.models).length,0);
  p.onunload();
});
