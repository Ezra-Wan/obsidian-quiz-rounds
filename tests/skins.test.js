'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {acquireSkins,createRegistry}=require('../src/skin-registry');
const {snapshot}=require('../src/skin-renderer');
const {groupModel}=require('../src/skin-groups');

function fixture(){
  const prefs=new Map(),events=new Map();
  const workspace={
    on(name,fn){events.set(name,fn);return {name}},
    offref(ref){events.delete(ref.name)},
    trigger(name,data){events.get(name)?.(data)}
  };
  return {workspace,prefs,loadLocalStorage:key=>prefs.get(key),saveLocalStorage:(k,v)=>prefs.set(k,v)};
}
test('两份独立的安装在同一工作区只注册一次，先关哪一边都能继续使用',()=>{
  for(const first of [0,1]){
    const app=fixture(),ports=[acquireSkins(app),acquireSkins(app)];
    const other=acquireSkins(fixture());
    let found=0,api;
    app.workspace.trigger('rounds:skins:v1',v=>{found++;api=v});
    assert.equal(found,1);
    assert.equal(ports[0].api,api);assert.equal(ports[1].api,api);
    assert.notEqual(api,other.api);
    const off=api.registerSkin({api:1,id:'alpha',name:'A',views:{quiz:''}});
    assert.equal(api.select('alpha'),true);
    assert.equal(other.api.active(),'default');
    assert.equal(ports[0].current().views.quiz,'');
    assert.equal(ports[0].current().views.recall,undefined);
    ports[first].release();ports[first].release();
    assert.equal(ports[1-first].current().id,'alpha');
    assert.deepEqual([...app.prefs],[['rounds:skin:v1','alpha']]);
    off();off();assert.equal(api.active(),'default');
    ports[1-first].release();
    app.workspace.trigger('rounds:skins:v1',()=>found++);
    assert.equal(found,1);
    other.release();
  }
});
test('漏按钮或有未知动作仍可使用，卸载后回到默认，再次加载和手动恢复分开处理',()=>{
  const a=fixture(),r=createRegistry(a),api=r.api;
  const definition={api:1,id:'local.paper',name:'纸',views:{quiz:'<button data-action="later"></button>'},variables:{'--rr-title':'17px','--unrelated':'red'}};
  const dispose=api.registerSkin(definition);
  assert.equal(api.select('absent'),false);
  api.select(definition.id);
  assert.deepEqual(r.current().variables,{'--rr-title':'17px'});
  definition.views.quiz='changed';
  assert.match(r.current().views.quiz,/later/);
  assert.throws(()=>api.registerSkin(definition),/Duplicate/);
  assert.throws(()=>api.registerSkin({api:2,id:'future'}));
  assert.throws(()=>api.registerSkin({id:'default'}));
  dispose();
  const next=createRegistry(a);
  assert.equal(next.api.active(),'default');
  next.api.registerSkin(definition);
  assert.equal(next.api.active(),'local.paper');
  next.api.reset();
  const fresh=createRegistry(a);
  fresh.api.registerSkin(definition);assert.equal(fresh.api.active(),'default');
});
test('界面拿到的副本与原数据分开，修改嵌套列表不会影响练习',()=>{
  const input={choices:[{text:'甲'}]},copy=snapshot(input);
  assert.throws(()=>copy.choices[0].text='乙',TypeError);
  assert.throws(()=>copy.choices.pop(),TypeError);
  input.choices[0].text='丙';
  assert.equal(copy.choices[0].text,'甲');
});
test('同名的两类组按所属插件和 id 操作，禁用和无效操作不会启动练习',()=>{
  const log=[];
  const m=groupModel(['recall','quiz'].map(kind=>({
    kind,head:{ready:()=>true,filtered:()=>kind==='quiz',select:id=>log.push(kind+id),create:()=>log.push(kind+'+'),labels:['题目','筛选']},
    rows:[{group:{name:'默认',id:1,secret:'private'},done:2,total:5,edit:()=>log.push(kind+'edit'),details:{open:()=>log.push(kind+'info')},
      go:()=>log.push(kind+'go'),enabled:kind==='quiz'}]
  })));
  assert.equal(JSON.stringify(m.sections).includes('private'),false);
  const ref={kind:'quiz',id:1};
  assert.equal(m.run('start',{kind:'recall',id:1}),false);
  assert.equal(m.run('start',{kind:'quiz',id:99}),false);
  assert.equal(m.run('saved',ref),true);
  assert.equal(m.run('create',ref),true);
  assert.equal(m.run('start',ref),true);
  assert.equal(m.run('edit',{...ref,kind:'recall'}),true);
  assert.equal(m.run('details',ref),true);
  assert.deepEqual(log,['quiz1','quiz+','quizgo','recalledit','quizinfo']);
});

const {practice}=require('../src/session');
const {quizSnapshot,quizDispatch}=require('../src/quiz-presenter');
const fixtureBank=require('./practice-fixture');
test('一套视图数据供原生和自定义模板使用，交卷前不返回判分键、解析、路径或其他题',()=>{
  const b=structuredClone(fixtureBank);
  b.questions[0].path='private/path.md';
  b.questions[0].explanation='private_solution';
  const p=practice([b]);
  p.choose(0);
  const first=quizSnapshot(p);
  assert.equal(first.status,'live');
  assert.equal(first.stem,'Q0');
  assert.equal(first.choices.length,4);
  assert.equal(first.choices[0].selected,true);
  assert.doesNotMatch(JSON.stringify(first),/private|sample-|Q1|"correct":|test-bank/);
  p.browse(1);
  const future=quizSnapshot(p);
  assert.equal(future.canConfirm,false);
  assert.equal(future.solution,'');assert.equal(future.expected,'');
  p.home();p.confirm();
  const graded=quizSnapshot(p);
  assert.equal(graded.solution,'private_solution');
  assert.equal(graded.expected,'正确选项 B');
  assert.equal(graded.choices[0].state,'wrong');
  assert.equal(graded.choices[1].state,'missed');
  p.confirm();p.browse(-1);
  const past=quizSnapshot(p);
  assert.equal(past.canConfirm,false);assert.equal(past.picked,'你选了 A');
});
test('自定义界面不能随意改分、跳到隐含历史或对预览页提交',()=>{
  const p=practice([fixtureBank]);
  const send=quizDispatch(p,{choose:i=>p.choose(i),submit:()=>p.confirm(),flip:d=>p.browse(d),
    order:v=>p.changeOrder(v),wrong:()=>p.toggleWrong(),home:()=>p.home()});
  assert.equal(send('confirm'),false);
  for(const [name,value] of [['choice',-1],['choice',20],['choice','1'],['mode','history'],['mode','wrong'],['keys','anything'],['save',{}],['__proto__',{}]])assert.equal(send(name,value),false);
  assert.equal(send('choice',1),true);
  assert.equal(send('next'),true);
  assert.equal(send('confirm'),false);
  assert.equal(send('choice',0),false);
  assert.equal(send('home'),true);
  assert.equal(send('confirm'),true);
  assert.equal(p.run.result,'correct');
  assert.equal(send('confirm'),true);
  assert.equal(p.state.stats['sample-0'].attempts,1);
});
if(process.env.RECALL_ROUNDS_ENTRY){
  test('两个独立分发包搭配使用时，皮肤注册、渲染与分组实现一致',()=>{
    const fs=require('node:fs'),path=require('node:path');
    const peer=fs.readFileSync(process.env.RECALL_ROUNDS_ENTRY,'utf8').replaceAll('\r\n','\n');
    for(const name of ['skin-registry','skin-renderer','skin-groups']){
      const body=fs.readFileSync(path.join(__dirname,'../src/'+name+'.js'),'utf8').replaceAll('\r\n','\n').trim();
      assert.ok(peer.includes(body),name);
    }
  });
}
