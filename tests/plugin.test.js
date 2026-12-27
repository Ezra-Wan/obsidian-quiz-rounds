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
   this.style={};this.classList={add(){}};this.events={};this.attrs={};
 }
 setAttribute(k,v){this.attrs[k]=v}
 appendChild(n){this.children.push(n)}
 replaceChildren(){this.children=[]}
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
 addCommand(config){this.action=config.callback}
 addRibbonIcon(id,label,click){this.click=click}
 async loadData(){return this.stored??null}
 async saveData(state){
   this.concurrent++;this.peak=Math.max(this.peak,this.concurrent);
   await new Promise(resolve=>setImmediate(resolve));
   this.stored=state;this.writes.push(state);this.concurrent--;
 }
}
function getPlugin(){
 const mod={exports:{}};
 const init=vm.compileFunction(fs.readFileSync(path.join(release,'main.js'),'utf8'),['module','require']);
 init(mod,id=>{assert.equal(id,'obsidian');return {Plugin,Modal,Notice:class{}}});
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
