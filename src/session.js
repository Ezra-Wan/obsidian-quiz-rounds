'use strict';
const {createRound, advance, toggle, isCorrect, active, record} = require('./engine');

const {observe}=require('./latency');
const layouts = {
  '1234': '1234567890',
  QWER: 'QWERTYUIOP',
  ASDF: 'ASDFGHJKL;',
};
const modes = {order:'顺序', random:'随机', mix:'混合', wrong:'错题本', history:'旧账'};
const code = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','B','A','B','A'];
function keyset(layout, n) {
  const row = layouts[layout] || layouts['1234'];
  return {keys: row.slice(0,n), unknown:row[Math.max(n,4)] || '/'};
}
function secret(buffer, key) {
  const seq = [...buffer, key].slice(-code.length);
  return {seq, match:seq.join('|')===code.join('|')};
}
function practice(banks, data) {
  if (!banks.length) throw Error('没有可读的题库');
  if (data != null && (data.version !== 1 || !data.stats || !data.sessions)) {
    throw Error('存档格式不兼容，已停止写入。');
  }
  const state = data || {version:1, stats:{}, sessions:{}, layout:'1234'};
  if (!Object.hasOwn(layouts,state.layout)) state.layout='1234';
  const bankMap = new Map(banks.map(b => [b.id,b]));
  state.models ||= {};
  let bank, byId, mode, run, resumed;
  function open(id, wanted, restart=false) {
    bank = bankMap.get(id) || banks[0];
    byId = new Map(bank.questions.map(q=>[q.id,q]));
    const ids = Array.from(byId.keys());
    mode = Object.hasOwn(modes,wanted) ? wanted : 'order';
    state.bank=bank.id;
    // History is intentionally a transient view, never the default on reopen.
    if(mode!=='history') state.mode=mode;
    const slot = bank.id + '/' + mode;
    const previous = state.sessions[slot];
    const queue = previous?.round?.queue;
    const review=mode==='wrong'||mode==='history';
    const valid=Array.isArray(queue) && queue.every(k=>byId.has(k)) &&
      (review || queue.length===ids.length) &&
      (!previous.round.current || byId.has(previous.round.current));
    const eligible = key => mode==='wrong' ? active(state.stats[key]) : state.stats[key]?.errors>0;
    const outdated=review && valid && (!previous.round.current ||
      (!previous.result && !eligible(previous.round.current)) ||
      ids.some(k=>eligible(k) && !queue.includes(k)));
    resumed=!restart && valid && !outdated;
    if (!resumed) {
      run={round:createRound(ids,mode,state.stats),selected:[],unknown:false,result:null,correct:0,seen:0};
      state.sessions[slot]=run;
    } else run=previous;
    if(run.round.current){
      const view=signature(current());
      if(run.view && run.view!==view){run.selected=[];run.unknown=false;if(run.result){advance(run.round,state.stats);run.result=null}}
      run.view=signature(current());
    }
    return run;
  }
  open(state.bank, state.mode==='history' ? 'order' : state.mode);
  function signature(q){return q?JSON.stringify([q.options,q.correct]):null}
  function current(){return byId.get(run.round.current)}
  function choose(index) {
    const q=current();
    if (!q || run.result) return;
    if (index===-1) {
      run.selected=[]; run.unknown=!run.unknown;
    } else if(Number.isInteger(index) && index>=0 && index<q.options.length) {
      run.unknown=false;
      run.selected=toggle(run.selected,index,q.multiple);
    }
  }
  function confirm(elapsedMs=null) {
    const q=current();
    if (!q) return false;
    if(run.result) {
      advance(run.round,state.stats);
      while(mode==='wrong' && run.round.current && !active(state.stats[run.round.current])) {
        advance(run.round,state.stats);
      }
      run.selected=[]; run.unknown=false; run.result=null; resumed=false;
      run.view=signature(current());
      return true;
    }
    if(!run.unknown && !run.selected.length)return false;
    run.result=run.unknown?'unknown':isCorrect(run.selected,q.correct)?'correct':'wrong';
    const timing=observe(state.models,q,elapsedMs,run.result);
    const previous=state.stats[q.id];
    const slow=timing.learned ? timing.slow : !!previous?.slow && run.result==='correct';
    record(state.stats,q.id,run.result,{slow,nowMs:Date.now()});
    run.seen++;
    if(run.result==='correct') run.correct++;
    return true;
  }
  return {state,open,current,choose,confirm,
    get resumed(){return resumed},get bank(){return bank}, get mode(){return mode},get run(){return run},
    get wrong(){return bank.questions.filter(q=>active(state.stats[q.id])).length}
  };
}
module.exports={practice,layouts,modes,keyset,secret};
