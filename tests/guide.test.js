'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {registerQuizGuide}=require('../src/guide');
const {parseMarkdown}=require('../src/markdown');

function example(){
  const doc={createElementNS:(_,tag)=>doc.createElement(tag),createElement:tag=>({
    tag,ownerDocument:doc,attrs:{},events:{},children:[],style:{},
    get classList(){return {contains:name=>this.className.split(' ').includes(name)}},
    setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},appendChild(c){this.children.push(c)},
    addEventListener(k,fn){this.events[k]=fn},replaceChildren(){this.children=[]},
    focus(){doc.active=this},click(){this.events.click({stopPropagation(){}})}
  })};
  const host=doc.createElement('div');
  const plugin={
    layout:'QWER',
    registerMarkdownCodeBlockProcessor(name,render){assert.equal(name,'quiz-rounds-guide');this.render=render},
    study:{keyboardLayout:()=>plugin.layout}
  };
  registerQuizGuide(plugin);
  function all(n){return [n,...n.children.flatMap(all)]}
  const get=cls=>all(host).filter(n=>n.className?.split(' ').includes(cls));
  const key=(key,mod={},type="keydown")=>{
    let handled=false;
    host.children[0].events[type]({key,target:doc.active,...mod,stopPropagation(){handled=true},preventDefault(){}});
    return handled;
  };
  return {doc,host,plugin,get,key};
}
test('the two questions in the sample match the walkthrough and only quiz regions are indexed',()=>{
  const note=fs.readFileSync(path.join(__dirname,'../demo/行星小测.md'),'utf8');
  const {questions,skipped}=parseMarkdown(note,'题库/行星小测.md');
  assert.equal(skipped,0);
  assert.equal(questions.length,2);
  assert.deepEqual(questions.map(q=>q.correct),[[1],[0,1]]);
  assert.match(note,/```quiz-rounds-guide\r?\n```/);
  const {host,plugin,get}=example();plugin.render('',host);
  const items=get('rt-tile');
  assert.equal(items.length,4);
  items[2].click();
  assert.deepEqual(get('rt-target').map(b=>b.attrs['aria-label'].slice(2)),questions[0].options);
});
test('walkthrough reads the current layout, supports corrections and leaves practice storage alone',()=>{
  const {doc,host,plugin,get,key}=example();
  plugin.render('',host);
  assert.equal(key('W'),false);
  plugin.layout='ASDF';
  get('rt-start')[0].click();
  get('rt-target')[0].click();get('rt-target')[0].click();
  assert.deepEqual(get('rt-target').map(b=>b.attrs['aria-keyshortcuts']),[...'ASDF']);
  assert.equal(key('s',{metaKey:true}),false);
  assert.equal(key('s',{isComposing:true}),false);
  assert.equal(key('W'),false);
  assert.equal(key('s',{repeat:true}),true);
  assert.equal(get('rt-page')[0].textContent,'3 / 4');
  key('d');key('s');
  assert.equal(get('rt-target')[1].attrs['aria-pressed'],'true');
  doc.active.click();
  assert.match(get('rt-status')[0].textContent,/答对了/);
  key('Escape');assert.equal(get('rt-tile').length,4);
  assert.equal(doc.active,get('rt-start')[0]);
});
test('an authored guide block is displayed as plain text',()=>{
  const {host,plugin}=example();
  const message='<em>my note</em>';
  plugin.render(message,host);
  assert.equal(host.children[0].tag,'pre');
  assert.equal(host.children[0].textContent,message);
  assert.equal(host.children[0].children.length,0);
});

test('walkthrough follows the quiz release gesture including changes while Space is held',()=>{
  const {host,plugin,get,key}=example();
  plugin.render('',host);
  get('rt-tile')[2].click();
  key(' ');key('q');key('Control',{ctrlKey:true});key(' ',{},'keyup');
  assert.equal(get('rt-page')[0].textContent,'4 / 4');
  key(' ');key('w');key(' ',{repeat:true});
  assert.equal(get('rt-target')[1].attrs['aria-pressed'],'true');
  assert.equal(get('rt-page')[0].textContent,'4 / 4');
  key(' ',{},'keyup');assert.match(get('rt-status')[0].textContent,/答对了/);
});
