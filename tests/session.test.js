'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {practice,keyset,secret}=require('../src/session');
const sample=require('./practice-fixture');
const banks=[sample,{...sample,id:'other',questions:sample.questions.map(q=>({...q,id:'other-'+q.id}))}];

test('选项最多占用五个键，只有前四项时第五键仍为不知道',()=>{
  for(const [layout,row] of [['1234','12345'],['QWER','QWERT'],['ASDF','ASDFG']]){
    for(let n=2;n<=26;n++){
      const {keys,unknown}=keyset(layout,n);
      assert.equal(keys,row.slice(0,Math.min(5,n)));
      assert.equal(unknown,n<5?row[4]:null);
      if(unknown)assert.ok(!keys.includes(unknown));
    }
  }
});
test('不同模式和题库保存独立进度，重开已提交的题不重复判分',()=>{
  const p=practice(banks);
  assert.equal(p.confirm(),false);
  p.choose(0);p.choose(1);assert.equal(p.run.result,null);
  p.open('test-bank','mix');p.choose(0);
  p.open('other','order');p.choose(-1);p.confirm();
  p.open('test-bank','order');
  assert.deepEqual(p.run.selected,[1]);
  p.confirm();assert.equal(p.run.result,'correct');
  const q=practice(banks,JSON.parse(JSON.stringify(p.state)));
  assert.equal(q.run.result,'correct');q.confirm();
  assert.equal(q.state.stats['sample-0'].attempts,1);
  assert.equal(q.current().id,'sample-1');
  q.open('test-bank','mix');assert.deepEqual(q.run.selected,[0]);
  q.open('other','order');assert.equal(q.run.result,'unknown');
  assert.equal(q.wrong,1);
});
test('不知道可取消和改选，交卷后不能二次选答案，退出历史不会暴露隐藏入口',()=>{
  const p=practice(banks);
  p.choose(-1);p.choose(-1);assert.equal(p.confirm(),false);
  p.choose(-1);p.choose(1);assert.equal(p.run.unknown,false);
  p.choose(-1);assert.deepEqual(p.run.selected,[]);
  p.confirm();p.choose(0);assert.deepEqual(p.run.selected,[]);
  p.open('test-bank','wrong');
  for(let i=0;i<4;i++){
    p.choose(1);p.confirm();p.confirm();
    assert.equal(p.wrong,Number(i<3));
    p.open('test-bank','wrong',true);
  }
  assert.equal(p.current(),undefined);
  p.open('test-bank','history');assert.equal(p.current().id,'sample-0');
  const r=practice(banks,structuredClone(p.state));
  assert.equal(r.mode,'wrong');assert.equal(r.current(),undefined);
});
test('隐藏序列输入完整才触发',()=>{
  const code=['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','B','A','B','A'];
  let seq=[];
  code.forEach((key,i)=>{const r=secret(seq,key);seq=r.seq;assert.equal(r.match,i===11)});
  assert.equal(secret(seq,'A').match,false);
});
test('题库增删后不显示失效题目，原历史继续保存',()=>{
  const p=practice(banks);
  p.choose(-1);p.confirm();p.confirm();
  const partial={...sample,questions:sample.questions.slice(2)};
  const r=practice([partial],p.state);
  assert.equal(r.current().id,'sample-2');assert.equal(r.wrong,0);
  assert.equal(r.state.stats['sample-0'].errors,1);
  assert.throws(()=>practice(banks,{version:99}));
});
test('做完保留结算，重刷保留历史，错题不进入其他题库',()=>{
  const p=practice(banks);
  for(let i=0;i<12 && p.current();i++){p.choose(0);p.confirm();p.confirm()}
  assert.equal(p.run.round.done,4);assert.equal(p.current(),undefined);
  assert.equal(p.wrong,4);assert.equal(p.confirm(),false);
  p.open('other','wrong');assert.equal(p.wrong,0);
  p.open('test-bank','order');assert.equal(p.current(),undefined);
  p.open('test-bank','order',true);assert.equal(p.wrong,4);assert.equal(p.current().id,'sample-0');
});

test('追加新题保留顺序、随机和混合轮次，草稿与回看不丢，显式重开才重新排题',()=>{
  for(const mode of ['order','random','mix']){
    const partial={...sample,questions:sample.questions.slice(0,2)};
    const p=practice([partial]);p.open(partial.id,mode,true);
    p.choose(p.current().correct[0]);p.confirm();p.confirm();p.choose(0);
    const base=structuredClone(p.state),old=structuredClone(p.run);
    const next=practice([sample],base);
    assert.equal(next.resumed,true);
    assert.deepEqual(next.run.round.queue.slice(0,2),old.round.queue);
    assert.equal(next.run.round.total,sample.questions.length);
    assert.equal(next.run.round.current,old.round.current);
    assert.deepEqual(next.run.selected,[0]);
    assert.deepEqual(next.run.pages,old.pages);
    assert.deepEqual(next.state.stats,p.state.stats);
    assert.equal(next.browse(-1),true);
    assert.equal(next.page().q.id,old.pages[0].q.id);
    next.home();
    const restored=practice([sample],structuredClone(next.state));
    assert.deepEqual(restored.run.round.queue,next.run.round.queue);
    restored.open(sample.id,mode,true);
    assert.equal(restored.run.round.done,0);
    assert.deepEqual(restored.run.selected,[]);
  }
});

test('结算或交卷后追加题目只补剩下的题，不会重复记分',()=>{
  const partial={...sample,questions:sample.questions.slice(0,1)};
  for(const finished of [true,false]){
    const p=practice([partial]);p.choose(0);p.confirm();
    if(finished)p.confirm();
    const next=practice([sample],structuredClone(p.state));
    if(!finished){
      assert.equal(next.page().result,p.run.result);
      next.confirm();
    }
    assert.equal(next.current().id,sample.questions[1].id);
    assert.equal(next.run.pages.length,1);
    assert.equal(next.run.round.done,1);
    assert.equal(next.run.seen,1);
    assert.deepEqual(next.state.stats,p.state.stats);
  }
});
