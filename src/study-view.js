'use strict';
const api=require('obsidian');
const {joinStudyArea,studyTools}=require('./study-area');
const {catalog,selection,groupsFor,checked,unique,signature,answerKey}=require('./collections');
const {parseMarkdown}=require('./markdown');
const {allowed}=require('./scope');
const {modes,layouts}=require('./session');
const visibleKey='study-view:visible:v1';

// Extra diagnostics are collected only while a reader is inspecting a note.
// They never change the serialized questions or their progress IDs.
function inspectQuizNote(text,path){
  const report={issues:[],lines:[]};
  const {questions}=parseMarkdown(text,path,report);
  const set=catalog([{id:'current',name:path,path,questions}]).join(['current']);
  const issues=[...report.issues];
  const first=new Map();
  for(const [i,q] of questions.entries()){
    const key=signature(q),prior=first.get(key);
    if(!prior)first.set(key,{answer:answerKey(q),line:report.lines[i]});
    else if(answerKey(q)!==prior.answer)issues.push({line:report.lines[i],reason:'与第 '+prior.line+' 行的答案不同'});
  }
  const summary=[];
  if(report.marked&&!set.total&&!issues.length)summary.push('仅识别 quiz 标记内的题目');
  if(set.duplicates)summary.push('合并重复题 '+set.duplicates+' 道');
  return {count:set.total,summary,issues:issues.sort((a,b)=>a.line-b.line)};
}

function studyView(plugin,start,cfg){
  const {app}=plugin,w=app.workspace;
  let area,root,ui,navigate,preferencesEl,tipsEl,preferenceText=zh=>zh;
  let visible=true,page='home',allWrong=false,wrongFrom='home',previous;
  let editing,preview=false,lastPath,ready=false,displayed=false;
  let banks=[],db=catalog([]),stats={},progress=null,groups=[],single=cfg.single;
  let openGroups=new Set(),openWrong=new Set(),dataWarning='',saveWarning=false;
  let draftPicks=cfg.picks;
  const nameCounts=new Map(),paths=new Map();
  const answers=new Map(),known=new Set(cfg.tips);
  function on(event,fn){if(w?.on)plugin.registerEvent(w.on(event,fn))}
  try{
    const saved=app.loadLocalStorage?app.loadLocalStorage(visibleKey):
      JSON.parse(window.localStorage.getItem(app.vault.getName()+':'+visibleKey));
    if(typeof saved==='boolean')visible=saved;
  }catch{}
  w?.trigger?.('study-view:query-v1',v=>{if(typeof v==='boolean')visible=v});
  function setVisible(v){
    if(plugin.disposed||typeof v!=='boolean'||visible===v)return;
    visible=v;
    if(!visible){plugin.dialog?.close();displayed=false}
    area?.sync();
  }
  function toggle(){
    if(plugin.disposed)return;
    setVisible(!visible);
    try{
      if(app.saveLocalStorage)app.saveLocalStorage(visibleKey,visible);
      else window.localStorage.setItem(app.vault.getName()+':'+visibleKey,JSON.stringify(visible));
    }catch{}
    w?.trigger?.('study-view:change-v1',visible);
  }
  function persist(){
    if(plugin.disposed)return;
    cfg.tips=[...known];
    if(plugin.groupsLocked){saveWarning=true;return}
    const snapshot=JSON.parse(JSON.stringify(cfg));
    plugin.groupWrites=plugin.groupWrites.then(()=>plugin.groupsFile?.save(snapshot))
      .then(()=>{if(saveWarning){saveWarning=false;render()}})
      .catch(()=>{
        if(!saveWarning&&!plugin.disposed)new api.Notice('选择题组暂时无法保存，请检查存储空间。');
        saveWarning=true;
      });
  }
  function dismiss(id){
    known.add(id);persist();
    if(tipsEl)renderTipsSettings();
  }
  const hints={
    visible:id=>!known.has(id),dismiss,
    layout:layout=>{cfg.layout=layout;persist()},
    mode:mode=>{if(['order','mix','random'].includes(mode)){cfg.mode=mode;persist()}}
  };
  const byId=id=>db.byId.get(id)?.bank;
  const chosen=()=>selection(groups,draftPicks);
  const bankIds=list=>unique(list.flatMap(g=>g.ids));
  const activeIds=()=>cfg.combined||page==='groups'||preview?bankIds(chosen()):single&&byId(single)?[single]:[];
  const summary=ids=>db.join(ids,stats,answers);
  const label=b=>b.path&&nameCounts.get(b.name)>1?b.path.replace(/\.md$/i,''):b.name;
  const current=()=>paths.get(lastPath);
  function follow(file){
    const path=file?.path;
    if(!path||!path.endsWith('.md'))return;
    lastPath=path;
    const match=current();
    if(match&&cfg.follow&&!cfg.combined&&single!==match.id){
      single=cfg.single=match.id;
      if(!plugin.groupsLocked)persist();
    }
  }
  let warningSource,hiddenWarning;
  function update(list,data,warning='',source){
    if(plugin.disposed)return;
    if(data){progress=data;stats=data.stats||{}}
    if(list){
      const initial=!ready,before=current()?.id;
      ready=true;banks=list.filter(b=>!b.path||plugin.inScope(b.path));db=catalog(banks,progress?.sessions);
      nameCounts.clear();paths.clear();
      for(const b of banks){
        nameCounts.set(b.name,(nameCounts.get(b.name)||0)+1);
        if(b.path)paths.set(b.path,b);
      }
      if(dataWarning!==warning)hiddenWarning=null;
      warningSource=source;
      groups=groupsFor(cfg,banks);dataWarning=warning;
      lastPath=lastPath||w?.getActiveFile?.()?.path;
      if(cfg.follow&&!cfg.combined&&(initial||!before))single=current()?.id||single;
      if(!byId(single))single=[cfg.single,progress?.bank,banks[0]?.id].find(id=>byId(id));
    }
    if(page!=='edit')render();
    area?.changed?.();
  }
  function selectBank(id){
    cfg.single=single=id||null;cfg.combined=false;preview=false;answers.clear();
    persist();go('home');
  }
  function back(){
    if(page==='resolve'){const target=previous?.from||'home';previous=null;go(target)}
    else if(page==='edit')go('groups');
    else if(page==='wrong')go(wrongFrom);
    else {preview=false;go('home')}
  }
  function go(next){
    if(next!==page)displayed=false;
    page=next;render(true);
  }
  function openGroupsPage(){
    preview=!cfg.combined;
    draftPicks=cfg.picks;
    if(!bankIds(chosen()).length&&single){
      const group=groups.find(g=>g.ids.includes(single));
      if(group)draftPicks=checked(cfg.picks,group,single,true);
    }
    openGroups=new Set([(chosen()[0]||groups[0])?.id]);
    go('groups');
  }
  function selectGroup(group,id,value){
    cfg.picks=draftPicks=checked(draftPicks,group,id,value);
    answers.clear();cfg.combined=true;preview=false;
    persist();render();
  }
  function enterWrong(){
    wrongFrom=page;allWrong=false;
    openWrong=new Set([(chosen()[0]||groups[0])?.id]);go('wrong');
  }
  function practice(ids,mode=cfg.mode,focus=null){
    if(plugin.disposed||!visible||!ids.length)return;
    const set=summary(ids);
    if(set.missing){new api.Notice('题库已变化，请重新选择。');return}
    if(set.conflicts.length){previous={from:page,ids,mode,focus};go('resolve');return}
    if(page==='groups'&&preview){
      cfg.picks=draftPicks;cfg.combined=true;preview=false;persist();
    }
    start({ids,mode,focus,answers:new Map(answers)});
  }
  function currentRequest(){
    return {ids:activeIds(),mode:cfg.mode,answers:new Map(answers)};
  }
  function resolve(request,list,store){
    const set=catalog(list,store?.sessions).join(request.ids,store?.stats||{},request.answers);
    if(set.missing)throw Error('部分题库已变更，请重新选择。');
    if(set.conflicts.length)throw Error('题库存在新的答案冲突，请回到 Learn 选择来源。');
    let {questions,id,name}=set;
    if(request.focus){
      questions=set.wrong.filter(q=>q.id===request.focus);
      if(!questions.length)throw Error('这道题已经移出错题本。');
      id='retry:'+JSON.stringify([id,request.focus]);
    }
    return {id,name,questions,merge:set.merge};
  }
  function hint(parent,id,text){
    if(known.has(id)&&!(id==='dedupe'&&displayed))return;
    if(id==='dedupe'&&!displayed){displayed=true;dismiss(id)}
    const row=ui.el(parent,'sv-hint');
    ui.el(row,'sv-grow',text,'span');
    ui.symbol(row,'x','关闭提示',()=>{if(id==='dedupe')displayed=false;dismiss(id);row.remove()});
  }
  function duplicates(parent,sourceList,wrongOnly=false){
    if(known.has('dedupe')&&!displayed)return;
    const seen=new Set(),repeated=new Set();
    for(const id of sourceList){
      const entries=db.byId.get(id)?.list||[];
      const wrong=wrongOnly?new Set(summary([id]).wrong.map(signature)):null;
      for(const entry of entries){
        if(wrong&&!wrong.has(entry.key))continue;
        const key=entry.key+'|'+entry.answer;
        if(seen.has(key))repeated.add(key);else seen.add(key);
      }
    }
    if(repeated.size)hint(parent,'dedupe','已合并 '+repeated.size+' 道重复'+(wrongOnly?'错题':'题'));
  }
  function row(parent,title,fn,extra,active=false){
    const b=ui.button(parent,'sv-option'+(active?' sv-active':''),title,fn);
    if(extra!=null)ui.el(b,'sv-num',extra,'span');
    if(active)ui.icon(b,'check');
    return b;
  }
  function sourceWarning(set,ids){
    if(set.conflicts.length){
      const b=ui.button(root,'sv-warning',set.conflicts.length+' 道题答案不同，选择来源',()=>{
        previous={from:page,ids};go('resolve');
      });
      ui.icon(b,'chevron-right');
    }
  }
  function actions(set,ids,track){
    sourceWarning(set,ids);
    const label=set.done&&set.done<set.total?'继续练习':'开始练习';
    if(track){
      const bar=ui.operations(track);
      const count=set.wrong.length;
      const wrong=ui.symbol(bar,'book-x','错题本',enterWrong,'sv-mistakes');
      wrong.title='错题本 · '+count+' 道';
      if(count>9)wrong.classList.add('sv-multi-count');
      if(count>99)wrong.classList.add('sv-many');
      if(count>999)wrong.classList.add('sv-thousands');
      if(!count)wrong.classList.add('sv-empty');
      ui.el(wrong,'sv-num',String(count),'span');
      ui.symbol(bar,'play',label,()=>practice(ids),'sv-go sv-primary');
      return;
    }
    const bar=ui.el(root,'sv-actions');
    const launch=ui.button(bar,'sv-primary sv-grow mod-cta',label,()=>practice(ids),'play');
    launch.disabled=!ids.length;
    const wrong=ui.button(bar,'sv-alt sv-mistakes','错题本',enterWrong,'book-x');
    wrong.disabled=!ids.length;
    ui.el(wrong,'sv-num',String(set.wrong.length),'span');
  }
  function home(){
    const head=ui.section('选择题','list-checks');
    const ids=activeIds();
    if(ids.length>1)ui.el(head,'sv-muted',ids.length+' 库','span');
    ui.button(head,'sv-action sv-tail','组库',openGroupsPage,'layers');
    if(!ids.length){
      const name=!ready?'正在读取题库…':banks.length?'选择题库':'添加题库';
      const pick=ui.button(root,'sv-alt sv-full',name,()=>banks.length?go('banks'):area.inspect('import'),'folder-open');
      pick.disabled=!ready;return;
    }
    const caption=ids.length===1?label(byId(ids[0])):chosen().map(g=>g.name).join(' + ');
    const set=summary(ids);
    const track=ui.progress(caption,set.done,set.total,()=>go('banks'),caption+' · 切换题库',false,
      {label:'已答题数 · 查看练习范围',open:()=>area.inspect('quiz')});
    actions(set,ids,track);
  }
  function picker(){
    for(const b of banks){
      const btn=row(root,label(b),()=>selectBank(b.id),b.questions.length+' 题',!cfg.combined&&single===b.id);
      btn.title=b.path||b.name;
    }
    ui.button(root,'sv-action sv-full','组库',openGroupsPage,'layers');
  }
  function branch(group,n,open,counts,wrong){
    const block=ui.el(root,'sv-branch');
    const line=ui.el(block,'sv-branch-line');
    const toggle=ui.button(line,'sv-fold-group',group.name,()=>{
      if(open.has(group.id))open.delete(group.id);else open.add(group.id);
      render();
    },open.has(group.id)?'chevron-down':'chevron-right');
    toggle.setAttribute('aria-expanded',String(open.has(group.id)));
    ui.el(line,'sv-num',counts,'span');
    if(wrong){
      const b=ui.symbol(line,'play','练习「'+group.name+'」错题',()=>practice(group.ids,'wrong'));
      b.disabled=!n;
    }else{
      checkbox(line,'勾选整组 '+group.name,n===group.ids.length&&n>0,on=>selectGroup(group,null,on),n>0&&n<group.ids.length,!group.ids.length);
    }
    return open.has(group.id)?ui.el(block,'sv-children'):null;
  }
  function checkbox(parent,title,checked,fn,half=false,disabled=false){
    const input=ui.el(parent,'sv-box',null,'input');
    input.type='checkbox';input.checked=checked;input.indeterminate=half;input.disabled=disabled;
    input.setAttribute('aria-label',title);input.title=title;
    input.onchange=()=>fn(input.checked);
    return input;
  }
  function groupView(){
    const ids=activeIds(),set=summary(ids);
    const head=ui.el(root,'sv-kind');
    ui.button(head,'sv-action','回到单库',()=>selectBank(current()?.id||single||banks[0]?.id),'arrow-left');
    ui.button(head,'sv-action sv-tail','新建组',()=>edit(null),'plus');
    ui.progress(ids.length+' 份题库',set.done,set.total);
    for(const g of groups){
      const selected=new Set(draftPicks[g.id]||[]);
      const count=g.ids.filter(id=>selected.has(id)).length;
      const kids=branch(g,count,openGroups,count+' / '+g.ids.length,false);
      if(!kids)continue;
      for(const id of g.ids){
        const b=byId(id),line=ui.el(kids,'sv-choice-line',null,'label');
        line.title=b.path||b.name;
        ui.el(line,'sv-label',label(b),'span');ui.el(line,'sv-num',b.questions.length+' 题','span');
        checkbox(line,label(b),selected.has(id),on=>selectGroup(g,id,on));
      }
      if(g.id!=='ungrouped')ui.button(kids,'sv-action','编辑分组',()=>edit(g),'pencil');
    }
    if(!groups.length)ui.el(root,'sv-muted','请先将含有选择题的笔记加入学习范围。');
    duplicates(root,chosen().flatMap(g=>g.ids));actions(set,ids);
  }
  function edit(group){
    const raw=cfg.groups.find(x=>x.id===group?.id);
    editing={id:raw?.id,name:raw?.name||'',ids:new Set(raw?.ids||[])};
    go('edit');
  }
  function editor(){
    const draft=editing,gid=draft.id;
    const field=ui.el(root,'sv-field',null,'input');
    field.type='text';field.placeholder='选择题组名称';field.value=draft.name;field.maxLength=60;
    field.setAttribute('aria-label',field.placeholder);
    field.oninput=()=>{draft.name=field.value};
    const list=ui.el(root,'sv-children sv-edit-list');
    for(const b of banks){
      const line=ui.el(list,'sv-choice-line',null,'label');line.title=b.path||b.name;
      ui.el(line,'sv-label',label(b),'span');
      checkbox(line,label(b),draft.ids.has(b.id),on=>on?draft.ids.add(b.id):draft.ids.delete(b.id));
    }
    const msg=ui.el(root,'sv-muted');
    const footer=ui.el(root,'sv-actions');
    function finish(remove){
      const name=draft.name.trim();
      if(!remove&&(!name||cfg.groups.some(g=>g.id!==gid&&g.name===name))){
        msg.textContent=!name?'请填写名称。':'已有同名组。';field.focus();return;
      }
      const id=gid||'g-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
      const members=[...draft.ids];
      const selected=new Set(bankIds(chosen()));
      const record={id,name,ids:members};
      if(remove)cfg.groups=cfg.groups.filter(g=>g.id!==id);
      else if(gid)cfg.groups=cfg.groups.map(g=>g.id===id?record:g);
      else cfg.groups.push(record);
      groups=groupsFor(cfg,banks);
      const next={...draftPicks};
      if(remove)delete next[id];
      else next[id]=(next[id]||[]).filter(k=>draft.ids.has(k));
      // Reassign existing selections only. Editing group membership must
      // never silently add a new subject to a combination.
      const spare=groups.find(g=>g.id==='ungrouped');
      next.ungrouped=(next.ungrouped||[]).filter(k=>!byId(k)||spare?.ids.includes(k));
      const left=new Set(bankIds(selection(groups,next)));
      for(const bid of selected)if(!left.has(bid)){
        const target=groups.find(g=>g.ids.includes(bid));
        if(target)next[target.id]=unique([...(next[target.id]||[]),bid]);
      }
      draftPicks=cfg.picks=next;
      openGroups=new Set([remove?groups[0]?.id:id]);
      persist();go('groups');
    }
    if(gid){
      let confirm=false;
      const del=ui.button(footer,'sv-action','删除组',()=>{
        if(confirm){finish(true);return}
        confirm=true;del.textContent='确认删除';msg.textContent='仅删除分组，保留笔记和进度。';
      });
    }else ui.button(footer,'sv-alt','取消',back);
    ui.button(footer,'sv-primary sv-grow mod-cta','保存分组',()=>finish(false));
    field.onkeydown=e=>{
      if(e.key!=='Enter'||e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.repeat)return;
      e.preventDefault();finish(false);
    };
    field.focus();
  }
  function wrongView(){
    const ids=allWrong?banks.map(b=>b.id):activeIds(),set=summary(ids),n=set.wrong.length;
    const tabs=ui.el(root,'sv-segments sv-scopes');
    for(const [all,name] of [[false,activeIds().length>1?'已选题库':'当前题库'],[true,'全部题库']]){
      const btn=ui.button(tabs,'sv-segment',name,()=>{
        if(allWrong!==all){allWrong=all;displayed=false;render(true)}
      });
      btn.setAttribute('aria-pressed',String(all===allWrong));
    }
    sourceWarning(set,ids);
    if(set.conflicts.length&&!n)return;
    const head=ui.el(root,'sv-kind sv-error-count');
    ui.el(head,'sv-num',String(n),'strong');ui.el(head,'','道错题','span');
    if(!allWrong&&ids.length===1){
      ui.el(head,'sv-label sv-tail',label(byId(ids[0])),'span');
      for(const [index,q] of set.wrong.entries()){
        const b=row(root,String(index+1).padStart(2,'0')+'　'+q.stem,()=>practice(ids,'wrong',q.id));
        b.title=q.stem;ui.icon(b,'chevron-right');
      }
    }else{
      ui.button(head,'sv-action sv-tail','组库',openGroupsPage,'layers');
      const list=allWrong?groups:chosen();
      for(const g of list){
        const count=summary(g.ids).wrong.length;
        const kids=branch(g,count,openWrong,count,true);
        if(!kids)continue;
        for(const id of g.ids){
          const b=byId(id),k=summary([id]).wrong.length;
          const pick=row(kids,label(b),()=>practice([id],'wrong'));
          pick.title=b.path||b.name;pick.disabled=!k;
          const track=ui.el(pick,'sv-mini',null,'span');
          ui.el(track,'sv-fill',null,'span').style.width=(n?Math.min(100,100*k/n):0)+'%';
          ui.el(pick,'sv-num',k,'span');ui.icon(pick,'chevron-right');
        }
      }
      duplicates(root,list.flatMap(g=>g.ids),true);
    }
    const retry=ui.button(root,'sv-primary mod-cta sv-full',n?'练这 '+n+' 道错题':'暂无错题',()=>practice(ids,'wrong'),'play');
    retry.disabled=!n;
  }
  function conflictView(){
    const job=previous;
    const rows=summary(job.ids).conflicts;
    if(!rows.length){ui.button(root,'sv-alt sv-full','返回',back);return}
    const first=rows[0];
    ui.el(root,'sv-muted',rows.length+' 道题需要选择答案来源');
    ui.el(root,'sv-question',first.question.stem);
    for(const source of first.sources){
      const q=source.q;
      const pick=ui.button(root,'sv-source',source.q.path||source.bank.path||source.bank.name,()=>{
        answers.set(first.key,source.token);
        if(summary(job.ids).conflicts.length){render(true);return}
        previous=null;go(job.from);
        if(job.mode)practice(job.ids,job.mode,job.focus);
      });
      ui.el(pick,'sv-answer',q.correct.map(i=>String.fromCharCode(65+i)+'. '+q.options[i]).join('、'),'span');
    }
    hint(root,'source','只用于本次组合，原笔记不变。');
  }
  function render(reset=false){
    if(plugin.disposed||!root||!visible)return;
    const titles={home:null,banks:'切换题库',groups:'组库',wrong:'错题本',resolve:'选择答案来源',edit:editing?.id?'编辑分组':'新建组'};
    const scroller=root.parentElement,top=reset?0:scroller?.scrollTop||0;
    navigate(titles[page],back);
    root.replaceChildren();
    if(plugin.groupsLocked||saveWarning)ui.el(root,'sv-warning','分组暂未保存，请检查文件。');
    if(dataWarning&&dataWarning!==hiddenWarning&&page==='home'){
      if(!warningSource)ui.el(root,'sv-warning',dataWarning);
      else{
        const {path,line}=warningSource,box=ui.el(root,'sv-file-warning');
        const jump=ui.button(box,'sv-action',path.split('/').pop()+' · 第 '+line+' 行',()=>area.locate(path,line),'file-warning');
        jump.title=dataWarning;jump.setAttribute('aria-label',dataWarning);
        ui.symbol(box,'x','关闭格式提示',()=>{hiddenWarning=dataWarning;render()});
      }
    }
    ({home,groups:groupView,banks:picker,wrong:wrongView,resolve:conflictView,edit:editor})[page]();
    if(scroller)scroller.scrollTop=top;
  }
  function renderTipsSettings(){
    if(!tipsEl)return;
    tipsEl.replaceChildren();
    if(!known.size)return;
    const tools=studyTools(tipsEl,api.setIcon);
    const restore=tools.button(tipsEl,'sv-text-button sv-pref-reset',preferenceText('恢复提示','Restore tips'),()=>{
      known.clear();persist();renderTipsSettings();
    });
    restore.title=preferenceText('恢复已关闭的选择题提示','Restore dismissed quiz tips');
    restore.setAttribute('aria-label',restore.title);
  }
  function preferences(el,look,tab,t=zh=>zh){
    preferencesEl=el;preferenceText=t;
    const tools=studyTools(el,api.setIcon);
    const section=title=>{
      const box=tools.el(el,'sv-pref-section',null,'section');
      const head=tools.el(box,'sv-group-head');
      tools.el(head,'',title,'h3');
      return {box,head};
    };
    const row=(parent,title,cls='')=>{
      const line=tools.el(parent,'sv-pref-line '+cls);
      tools.el(line,'sv-pref-name',title,'span');
      return tools.el(line,'sv-pref-control');
    };
    const practice=section(t('练习','Practice'));
    tipsEl=tools.el(practice.head,'sv-pref-tools');
    const modeLabel=t('默认练习模式','Default mode'),keyLabel=t('选项快捷键','Answer keys');
    tools.choices(row(practice.box,modeLabel),modeLabel,
      ['order','random','mix'].map((id,i)=>[id,t(modes[id],['In order','Random','Mixed'][i])]),cfg.mode,value=>{cfg.mode=value;persist()});
    tools.choices(row(practice.box,keyLabel),keyLabel,
      Object.keys(layouts).map(key=>[key,key]),cfg.layout||progress?.layout||'1234',value=>{cfg.layout=value;persist()});
    const scope=section(t('题库范围','Question banks'));
    tools.button(scope.head,'sv-text-button sv-pref-link',t('管理题组','Manage groups'),()=>{
      app.setting?.close?.();
      if(!visible)toggle();
      openGroupsPage();area.show?.();
    },'layers');
    const followLabel=t('跟随当前笔记','Follow active note');
    const followBox=tools.el(row(scope.box,followLabel,'sv-pref-switch'),'',null,'input');
    followBox.type='checkbox';followBox.checked=cfg.follow;
    followBox.setAttribute('role','switch');followBox.setAttribute('aria-label',followLabel);
    followBox.onchange=()=>{
      cfg.follow=followBox.checked;if(cfg.follow)follow(w.getActiveFile?.());
      persist();render();
    };
    const source=row(scope.box,t('默认识别','Default sources'),'sv-pref-sources');
    tools.el(source,'sv-pref-value',t('题库/ 下的笔记和以 .题库.md 结尾的文件','Notes in 题库/ and files ending in .题库.md'));
    tools.el(source,'sv-pref-help',t('右键笔记或文件夹可调整范围。','Right-click a note or folder to change its scope.'));
    const rules=Object.entries(plugin.rules);
    if(rules.length){
      const more=tools.el(scope.box,'sv-pref-rules',null,'details');
      const summary=tools.el(more,'',t('自定义范围','Custom sources'),'summary');
      tools.el(summary,'sv-pref-total',String(rules.length),'span');
      for(const [path,include] of rules){
        const item=tools.el(more,'sv-pref-path');
        tools.el(item,'sv-grow',path,'span');tools.el(item,'sv-pref-help',include?t('加入','Included'):t('排除','Excluded'),'span');
      }
    }
    renderTipsSettings();
    return ()=>{if(preferencesEl===el){preferencesEl=null;tipsEl=null}};
  }
  function mount(node,route){
    root=node;ui=studyTools(node,api.setIcon);navigate=route;render();
    return ()=>{if(root===node){root=null;ui=null;navigate=null}};
  }
  on('study-view:change-v1',setVisible);
  on('study-view:query-v1',reply=>{
    if(!plugin.disposed&&typeof reply==='function')reply(visible);
  });
  on('file-open',file=>{
    if(plugin.disposed)return;
    const old=single;follow(file);
    if(old!==single&&page!=='edit'&&page!=='resolve')render();
  });
  function inspect(path,text,file){
    const info=inspectQuizNote(text,path);
    if(!plugin.inScope(path)){
      info.summary.unshift(allowed(path)?'未加入选择题范围':'所在目录不参与识别');
      if(file&&allowed(path)&&!plugin.scopeLocked)info.action={label:'加入范围',run:()=>plugin.scope(path,true)};
    }else if(!info.count&&!info.issues.length)info.summary.push('识别题干、连续选项和答案行');
    return info;
  }
  function coverage(){
    const ids=activeIds(),set=summary(ids);
    const entries=[];
    for(const id of ids){
      const b=byId(id);if(!b)continue;
      const x=summary([id]);
      entries.push({path:b.path,label:label(b),number:x.done+' / '+x.total+(x.wrong.length?' · 错 '+x.wrong.length:'')});
    }
    const totals=['已答 '+set.done+' / '+set.total,'错题 '+set.wrong.length];
    if(set.duplicates)totals.push('重复 '+set.duplicates);
    if(set.conflicts.length)totals.push('答案冲突 '+set.conflicts.length);
    const name=cfg.combined?chosen().map(g=>g.name).join(' + '):entries[0]?.label;
    return {title:'练习范围',name:name||'选择题',text:totals.join(' · '),entries,actions:[{label:'错题本',run:enterWrong}]};
  }
  area=joinStudyArea(plugin,api,{
    inspect,coverage,imported:()=>plugin.schedule(0),
    importRules:()=>({includes:path=>plugin.inScope(path)}),
    id:'quiz',order:1,name:(t=zh=>zh)=>t('选择题','Quiz'),visible:()=>visible,toggle,mount,preferences,livePreferences:true
  });
  function launch(){
    const ids=activeIds();
    if(!visible)toggle();
    if(ids.length)practice(ids);
    else if(!ready||!banks.length)start();
    else {openGroupsPage();area.show()}
  }
  return {
    update,render,resolve,currentRequest,hints,launch,toggle,config:cfg,
    keyboardLayout:()=>cfg.layout||progress?.layout||'1234',
    get visible(){return visible},
    dispose(){area.dispose();answers.clear();banks=[]}
  };
}
module.exports={studyView,inspectQuizNote};
