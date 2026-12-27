'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {practice,keyset,secret}=require('../src/session');
const sample=require('../demo.json');
const banks=[sample,{...sample,id:'other',questions:sample.questions.map(q=>({...q,id:'other-'+q.id}))}];

test('换布局按第五键选择不知道，五六选项题不占用有效键',()=>{
  assert.deepEqual(keyset('1234',4),{keys:'1234',unknown:'5'});
  assert.deepEqual(keyset('ASDF',2),{keys:'AS',unknown:'G'});
  assert.deepEqual(keyset('QWER',6),{keys:'QWERTY',unknown:'U'});
  assert.deepEqual(keyset('ASDF',5),{keys:'ASDFG',unknown:'H'});
});
test('不同模式和题库保存独立进度，重开已提交的题不重复判分',()=>{
  const p=practice(banks);
  assert.equal(p.confirm(),false);
  p.choose(0);p.choose(1);assert.equal(p.run.result,null);
  p.open('demo','mix');p.choose(0);
  p.open('other','order');p.choose(-1);p.confirm();
  p.open('demo','order');
  assert.deepEqual(p.run.selected,[1]);
  p.confirm();assert.equal(p.run.result,'correct');
  const q=practice(banks,JSON.parse(JSON.stringify(p.state)));
  assert.equal(q.run.result,'correct');q.confirm();
  assert.equal(q.state.stats['sample-0'].attempts,1);
  assert.equal(q.current().id,'sample-1');
  q.open('demo','mix');assert.deepEqual(q.run.selected,[0]);
  q.open('other','order');assert.equal(q.run.result,'unknown');
  assert.equal(q.wrong,1);
});
test('不知道可取消和改选，交卷后不能二次选答案，退出历史不会暴露隐藏入口',()=>{
  const p=practice(banks);
  p.choose(-1);p.choose(-1);assert.equal(p.confirm(),false);
  p.choose(-1);p.choose(1);assert.equal(p.run.unknown,false);
  p.choose(-1);assert.deepEqual(p.run.selected,[]);
  p.confirm();p.choose(0);assert.deepEqual(p.run.selected,[]);
  p.open('demo','wrong');
  for(let i=0;i<4;i++){
    p.choose(1);p.confirm();p.confirm();
    assert.equal(p.wrong,Number(i<3));
    p.open('demo','wrong',true);
  }
  assert.equal(p.current(),undefined);
  p.open('demo','history');assert.equal(p.current().id,'sample-0');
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
  p.open('demo','order');assert.equal(p.current(),undefined);
  p.open('demo','order',true);assert.equal(p.wrong,4);assert.equal(p.current().id,'sample-0');
});