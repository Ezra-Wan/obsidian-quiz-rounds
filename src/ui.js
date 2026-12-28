'use strict';
const {practice,layouts,modes,keyset,secret}=require('./session');

const {createTimer}=require('./latency');
function mount(root,banks,data,save,skipped=0,renderExplanation,renderMedia,hints){
  let clearExplanation;
  const doc=root.ownerDocument;
  const touch=doc.body?.classList?.contains?.("is-mobile");
  const app=practice(banks,data);
  const {state}=app;
  const timer=createTimer();
  let media=new Map(),epoch=0;
  const inactive=()=>{epoch++;timer.invalidate()};
  const startTimer=()=>{
    inactive();
    const token=epoch;
    function start(){
      if(token===epoch&&!disposed&&app.current()&&!app.run.result&&!app.resumed&&
          !doc.hidden&&doc.hasFocus?.()!==false)timer.start();
    }
    // Slow or missing assets must not teach the scheduler a slow response.
    if(media.size)Promise.all([...media.values()].map(item=>item.ready))
      .then(done=>{if(done.every(Boolean))start()});
    else start();
  };
  let panel=false, seq=[], disposed=false, revision=0, warning='';
  const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  root.classList.add('yp');
  root.tabIndex=-1;
  function el(parent,tag,cls,text){
    const node=doc.createElement(tag);
    node.className=cls;
    if(text!=null)node.textContent=text;
    parent.appendChild(node);
    return node;
  }
  function button(parent,cls,text,fn) {
    const b=el(parent,'button',cls,text);
    b.type='button'; b.onclick=fn;
    return b;
  }
  function hint(parent,id,message){
    if(hints&&!hints.visible(id))return;
    const row=el(parent,'div','yp-caption yp-hint');
    el(row,'span','',message);
    if(!hints)return;
    const close=button(row,'yp-away','×',()=>{hints.dismiss(id);row.remove();root.focus({preventScroll:true})});
    close.title='关闭提示';close.setAttribute('aria-label','关闭提示');
  }
  function select(parent,label,values,initial,fn){
    const s=el(parent,'select','yp-select');
    s.setAttribute('aria-label',label);
    for (const [id,name] of values){
      const o=el(s,'option','',name); o.value=id;
    }
    s.value=initial; s.onchange=()=>fn(s.value);
    return s;
  }
  function changed(next=false,graded=false) {
    const n=++revision;
    warning='';
    // A snapshot prevents later keypresses mutating an in-flight save.
    const commit=async()=>save(JSON.parse(JSON.stringify(state)),graded);
    commit().catch(()=>{
      if(!disposed && n===revision){
        warning='进度暂未保存，请检查本地存储。';
        root.querySelector('.yp-warning').textContent=warning;
      }
    });
    draw(next);
  }
  function open(mode,id=app.bank.id,again=false){
    cancelSpace();
    app.open(id,mode,again); hints?.mode(mode); panel=false; seq=[]; changed(true); startTimer();
  }
  function choose(index){
    if(app.page().kind!=='live'||app.run.result)return;
    app.choose(index);changed();
  }
  function flip(direction){
    cancelSpace();
    const moving=direction===1 && app.page().kind==='live' && !!app.run.result;
    if(!app.browse(direction))return;
    inactive();
    if(moving){changed(true);startTimer()}
    else draw(true);
  }
  function returnToCurrent(){
    cancelSpace();
    if(!app.home())return false;
    draw(true);
    return true;
  }
  function submit(){
    if(returnToCurrent())return;
    if(!app.current())return;
    const moving=!!app.run.result;
    if(!moving && !app.run.unknown && !app.run.selected.length)return;
    if(doc.hidden||doc.hasFocus?.()===false)inactive();
    if(app.confirm(moving?null:timer.finish())) {
      changed(moving,!moving);
      if(moving)startTimer();
      if(!moving)revealFeedback();
    }
  }
  function revealFeedback(){
    const message=root.querySelector('.yp-result');
    if(!message)return;
    message.scrollIntoView({block:'nearest'});
    const section=root.querySelector('.yp-explanation');
    if(!section?.getBoundingClientRect)return;
    // Keep the verdict and next button visible even for a very long solution.
    const viewport=root.getBoundingClientRect(),box=section.getBoundingClientRect();
    const available=Math.max(0,message.getBoundingClientRect().top-viewport.top-12);
    const overflow=Math.max(0,Math.min(box.bottom,box.top+156)+16-viewport.bottom);
    root.scrollTop+=Math.min(available,overflow);
  }
  function showKeys(on){
    cancelSpace();inactive();panel=on;seq=[];draw();
  }
  // One Space press belongs to one view. Read the selection on release,
  // never on a timer. Option changes redraw the view but keep the press.
  let spaceHeld=false;
  const heldOptions=new Set();
  const isSpace=e=>e.key===' '||e.code==='Space';
  const keyId=e=>e.code||e.key.toUpperCase();
  function cancelSpace(){
    if(!spaceHeld)return;
    spaceHeld=false;
    root.classList.remove('yp-space-held');
  }
  function loseFocus(){
    cancelSpace();
    heldOptions.clear();
    inactive();
  }
  function focusOut(e){
    if(e.relatedTarget&&!root.contains(e.relatedTarget))loseFocus();
  }
  function passThrough(e){
    return e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||e.isComposing||e.keyCode===229||
      e.target.closest?.('input,select,textarea,[contenteditable]:not([contenteditable="false"]),.yp-explanation summary,.yp-note a,.yp-note button');
  }
  function keyup(e){
    heldOptions.delete(keyId(e));
    if(!spaceHeld||!isSpace(e))return;
    cancelSpace();
    if(disposed||panel||passThrough(e)||doc.hidden||doc.hasFocus?.()===false)return;
    e.preventDefault();e.stopPropagation();
    submit();
  }
  function keydown(e) {
    if(passThrough(e)||e.key==='Tab'||e.key==='Escape'&&!panel){
      cancelSpace();return;
    }
    const k=e.key.length===1?e.key.toUpperCase():e.key;
    const take=()=>{e.preventDefault();e.stopPropagation()};
    if(panel) {
      if(k==='Escape'){take(); showKeys(false);return}
      if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','B','A'].includes(k)){
        if(k!=='Shift')seq=[];
        return;
      }
      take();if(e.repeat)return;
      const part=secret(seq,k);seq=part.seq;
      if(part.match)open('history',app.bank.id,true);
      return;
    }
    if(['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(k)){
      take();if(!e.repeat)flip(k==='ArrowLeft'||k==='PageUp'?-1:1);
      return;
    }
    const {q,kind}=app.page();
    if(!q)return;
    if(isSpace(e)){
      if(e.target.closest?.('.yp-tools button,.yp-nav button,.yp-away'))return;
      take();
      if(!e.repeat&&!spaceHeld&&!doc.hidden&&doc.hasFocus?.()!==false){
        spaceHeld=true;
        root.classList.add('yp-space-held');
      }
      return;
    }
    if(kind!=='live')return;
    const {keys,unknown}=keyset(state.layout,q.options.length);
    const i=keys.indexOf(k);
    if(i<0 && k!==unknown)return;
    take();
    const id=keyId(e);
    if(e.repeat||heldOptions.has(id))return;
    heldOptions.add(id);
    if(!app.run.result)choose(i);
  }
  function draw(reset=false) {
    const scroll=reset ? 0 : root.scrollTop;
    clearExplanation?.();clearExplanation=undefined;
    root.replaceChildren();
    const {bank,run,mode,wrong}=app, {round}=run;
    const {q,kind,index,extra,result,selected,unknown,canPrev,canNext}=app.page();
    const past=kind==='past', future=kind==='future', browsing=past||future;
    // A selection redraws the controls. Reuse loaded fields on this page so
    // MathJax and image loads survive keyboard input without flashing.
    const old=media;
    media=new Map();
    function field(parent,tag,cls,text,slot){
      const prev=old.get(slot);
      if(prev&&prev.id===q.id&&prev.source===q.path&&prev.text===text){
        old.delete(slot);
        media.set(slot,prev);
        parent.appendChild(prev.host);
        return prev.host;
      }
      const host=el(parent,tag,cls,text);
      const rendering=renderMedia?.(host,text,q.path||'');
      if(rendering)media.set(slot,{...rendering,host,id:q.id,source:q.path,text});
      return host;
    }
    const bar=el(root,'header','yp-tools');
    const tools=el(bar,'div','yp-bank');
    if(banks.length>1){
      select(tools,'选择题库',banks.map(b=>[b.id,b.name+' · '+b.questions.length]),bank.id,id=>open(mode==='history'?'order':mode,id));
    } else el(tools,'span','yp-book',bank.name);
    select(bar,'刷题模式',Object.entries(modes).filter(([m])=>m!=='history'||mode==='history').map(([m,t])=>[m,m==='wrong'?t+' · '+wrong:t]),mode,m=>open(m));
    const shortcut=button(bar,'yp-keys',null,()=>showKeys(!panel));
    shortcut.setAttribute('aria-label','键位设置');
    shortcut.setAttribute('aria-expanded',String(panel));
    shortcut.title='键位设置';
    const icon=el(shortcut,'span','yp-key-icon');
    for(let i=0;i<7;i++)el(icon,'i','');
    if(!touch)el(shortcut,'span','',state.layout);
    if(panel){
      const row=el(root,'div','yp-panel');
      const group=el(row,'div','yp-presets');
      for(const name of Object.keys(layouts)){
        const btn=button(group,'yp-preset',name,()=>{state.layout=name;hints?.layout(name);seq=[];changed()});
        btn.setAttribute('aria-pressed',String(state.layout===name));
      }
      button(row,'yp-link','完成',()=>showKeys(false));
      hint(row,'keyboard','单选可改选，多选再按取消。松开空格确认，← → 翻题。');
    }
    const line=el(root,'div','yp-line');
    const done=Math.min(round.total,round.done+Number(!!run.result && !round.extra));
    el(line,'div','yp-progress').style.width=(round.total?100*done/round.total:0)+'%';
    const body=el(root,'section','yp-body');
    if(!q) {
      const end=el(body,'section','yp-end');
      if(!round.total){
        el(end,'h2','yp-stem',mode==='history'?'还没有历史错题':'错题本是空的');
        el(end,'p','yp-caption',mode==='history'?'答错过的题会留在这里。':'错题多次答对后会自动移出。');
        button(end,'yp-action','回到顺序练习',()=>open('order'));
      }else{
        el(end,'h2','yp-stem','这一轮练完了');
        el(end,'p','yp-endtext','共作答 '+run.seen+' 次，答对 '+run.correct+' 次。');
        const btns=el(end,'div','yp-endbuttons');
        if(canPrev)button(btns,'yp-link yp-review','答题记录',()=>flip(-1));
        if(wrong) button(btns,'yp-action','练错题 · '+wrong,()=>open('wrong',bank.id,mode==='wrong'));
        if(mode!=='wrong') button(btns,wrong?'yp-link':'yp-action','再来一轮',()=>open(mode,bank.id,true));
        else button(btns,wrong?'yp-link':'yp-action','回到顺序练习',()=>open('order'));
      }
    }else{
      const {keys,unknown:skipKey}=keyset(state.layout,q.options.length);
      const meta=el(body,'div','yp-meta');
      const type=q.multiple?'多选题':q.options.length===2&&q.options.includes('对')?'判断题':'单选题';
      el(meta,'span','yp-kind',type);
      const nav=el(meta,'nav','yp-nav');
      nav.setAttribute('aria-label','翻题');
      function turn(delta,label,enabled){
        const b=button(nav,'yp-turn '+(delta<0?'yp-prev':'yp-next'),null,()=>flip(delta));
        b.setAttribute('aria-label',label);
        b.title=label+(delta<0?'（←）':'（→）');
        b.disabled=!enabled;
      }
      if(browsing){
        const home=button(nav,'yp-home',null,returnToCurrent);
        const label=app.current()?'回到当前题':'返回总结';
        home.setAttribute('aria-label',label);
        home.setAttribute('aria-keyshortcuts','Space');
        home.title=label+'（空格）';
      }
      turn(-1,'上一题',canPrev);
      el(nav,'span','yp-count',(extra?'穿插复习 · ':'')+String(index).padStart(2,'0')+' / '+String(round.total).padStart(2,'0'));
      turn(1,past&&!app.current()&&index===round.total?'返回总结':
        !browsing&&result&&!extra&&index===round.total?'完成本轮':'下一题',canNext);
      const heading=field(body,'h2','yp-stem',q.stem,'stem');
      heading.setAttribute('aria-live','polite');
      const list=el(body,'div','yp-choices'+(browsing?' is-browsing':''));
      q.options.forEach((text,i)=>{
        const picked=selected.includes(i), correct=q.correct.includes(i);
        const mark=result ? (correct?'right':picked?'miss':'') : picked?'picked':'';
        const b=button(list,'yp-choice '+(mark?'is-'+mark:''),null,()=>choose(i));
        b.setAttribute('aria-pressed',String(picked)); b.disabled=browsing||!!result;
        el(b,'kbd','yp-key',keys[i]||letters[i]);
        field(b,'span','yp-option',text,i);
        if(mark){
          const missed=mark==='right'&&!picked;
          const hint=q.multiple&&result==='wrong'?'漏选':'正确';
          el(b,'span','yp-mark',mark==='miss'?'×':missed?hint:'✓');
        }
      });
      const foot=el(body,'div','yp-foot');
      if(!result){
        const forget=button(foot,'yp-forget',null,()=>choose(-1));
        forget.disabled=browsing;
        forget.setAttribute('aria-pressed',String(unknown));
        if(!touch)el(forget,'kbd','yp-key',skipKey);
        el(forget,'span','','不知道');
      }else{
        const msg=el(foot,'div','yp-result '+(result==='correct'?'is-good':result==='wrong'?'is-wrong':''));
        msg.setAttribute('role','status');
        const answer=q.correct.map(i=>keys[i]||letters[i]).join('、');
        const incomplete=result==='wrong'&&q.multiple&&selected.every(i=>q.correct.includes(i));
        el(msg,'strong','',result==='correct'?'答对了':incomplete?'漏选了':result==='wrong'?'答错了':'记一下');
        if(past||result==='wrong')el(msg,'span','yp-yours',unknown?'当时选了「不知道」':'你选了 '+selected.map(i=>keys[i]||letters[i]).join('、'));
        if(result!=='correct')el(msg,'span','','正确选项 '+answer);
      }
      const last=!round.extra && round.done+1===round.total;
      if(!past){
        const go=button(foot,'yp-action',null,submit);
        el(go,'span','',result?(last?'完成':'下一题'):'确认答案');
        if(!touch&&!browsing)el(go,'kbd','yp-space','空格');
        go.disabled=browsing||(!result&&!selected.length&&!unknown);
      }
      if(result&&q.explanation?.trim()){
        const section=el(body,'details','yp-explanation');
        section.open=true;
        const label=el(section,'summary','yp-explanation-title','答案解析');
        // Clicking the disclosure should leave Space available for the quiz.
        label.onmousedown=e=>{if(e.button===0)e.preventDefault()};
        const note=el(section,'div','yp-note',q.explanation);
        if(renderExplanation)clearExplanation=renderExplanation(note,q);
      }
      if(mode==='wrong'&&!browsing)hint(body,'retire','多次答对后，题目会自动移出错题本。');
      else if(!touch&&hints&&!panel&&!result&&!browsing)hint(body,'keys',state.layout+' 选择　松开空格确认　← → 翻题');
    }
    for(const item of old.values())item.dispose();
    if(skipped)hint(body,'skipped','已跳过 '+skipped+' 项无法识别或重复的内容。');
    el(root,'div','yp-warning',warning).setAttribute('role','alert');
    root.focus({preventScroll:true});root.scrollTop=scroll;
  }
  root.addEventListener('keydown',keydown,true);
  root.addEventListener('keyup',keyup,true);
  root.addEventListener('focusout',focusOut);
  root.addEventListener('compositionstart',cancelSpace,true);
  doc.defaultView?.addEventListener('blur',loseFocus);
  doc.addEventListener?.('visibilitychange',loseFocus);
  draw(true);startTimer();
  return ()=>{disposed=true;
    clearExplanation?.();
    inactive();
    for(const item of media.values())item.dispose();
    media.clear();
    cancelSpace();heldOptions.clear();
    doc.defaultView?.removeEventListener('blur',loseFocus);
    doc.removeEventListener?.('visibilitychange',loseFocus);
    root.removeEventListener('keyup',keyup,true);
    root.removeEventListener('focusout',focusOut);
    root.removeEventListener('compositionstart',cancelSpace,true);
    root.removeEventListener('keydown',keydown,true);root.replaceChildren()};
}
module.exports={mount};
