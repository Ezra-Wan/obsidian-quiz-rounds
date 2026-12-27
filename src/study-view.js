'use strict';
// Both plugins are independent. Share a visibility preference, never study data.
const key='study-view:visible:v1';
function studyView(plugin,start){
  const {app}=plugin, w=app.workspace;
  const strips=new Map();
  let visible=true,recall=false,byPath=new Map(),counts=new Map();
  const on=(event,fn)=>{
    if(w?.on)plugin.registerEvent(w.on(event,fn));
  };
  try{
    const saved=app.loadLocalStorage?app.loadLocalStorage(key):
      JSON.parse(window.localStorage.getItem(app.vault.getName()+':'+key));
    if(typeof saved==='boolean')visible=saved;
  }catch{/* Persistence is optional. */}
  w?.trigger?.('study-view:query-v1',value=>{if(typeof value==='boolean')visible=value});
  w?.trigger?.('study-view:recall-query-v1',value=>{recall=value===true});
  const button=(host,cls,label,fn)=>{
    const el=host.ownerDocument.createElement('button');
    el.className=cls;el.type='button';el.textContent=label;
    el.onclick=()=>{if(!plugin.disposed)fn()};
    host.appendChild(el);
    return el;
  };
  const status=plugin.addStatusBarItem?.();
  status?.classList.add('yp-status');
  const toggle=status && button(status,'yp-study-toggle','',switchView);
  const launch=status && button(status,'yp-launch','刷题',start);
  if(launch)launch.title='开始刷题';
  const ribbon=plugin.addRibbonIcon('list-checks','开始刷题',start);
  ribbon?.classList.add('yp-ribbon');

  function setVisible(value){
    if(plugin.disposed||typeof value!=='boolean'||visible===value)return;
    visible=value;
    if(!visible)plugin.dialog?.close();
    render();
  }
  function switchView(){
    if(plugin.disposed)return;
    setVisible(!visible);
    try{
      if(app.saveLocalStorage)app.saveLocalStorage(key,visible);
      else window.localStorage.setItem(app.vault.getName()+':'+key,JSON.stringify(visible));
    }catch{/* Keep both controls usable in a read-only vault. */}
    w?.trigger?.('study-view:change-v1',visible);
  }
  function renderStatus(){
    if(ribbon)ribbon.hidden=!visible;
    if(!status)return;
    toggle.textContent=visible?'学习视图 · 开':'学习视图 · 关';
    toggle.title=visible?'隐藏学习视图':'显示学习视图';
    toggle.setAttribute('aria-label','学习视图');
    toggle.setAttribute('aria-pressed',String(visible));
    toggle.hidden=recall;
    launch.hidden=!visible;
    status.hidden=recall&&!visible;
  }
  function strip(view,bank,done){
    const host=view.contentEl,doc=host.ownerDocument;
    const row=doc.createElement('div');row.className='yp-study-row';
    row.setAttribute('role','group');
    row.setAttribute('aria-label','选择题 · '+bank.name);
    const total=bank.questions.length;
    const label=doc.createElement('span');label.className='yp-study-count';
    label.textContent='已练 '+done+' / '+total;
    label.title='做过的题目数，同一道题只计一次';
    row.appendChild(label);
    const bar=doc.createElement('progress');
    bar.max=total;bar.value=done;bar.setAttribute('aria-label','已练题数');
    row.appendChild(bar);
    const practice=button(row,'yp-practice',done&&done<total?'继续刷题':'刷题',()=>{
      if(visible&&view.file?.path===bank.path)start(bank.path);
    });
    practice.title=bank.name;
    const hide=button(row,'yp-fold','收起',()=>{if(visible)switchView()});
    hide.title='收起学习视图';
    hide.setAttribute('aria-label','收起学习视图');
    // Sibling of the editor. Neither reading mode nor CodeMirror owns this node.
    host.parentElement.insertBefore(row,host);
    return row;
  }
  function render(){
    if(plugin.disposed)return;
    renderStatus();
    const keep=new Set();
    if(visible)for(const leaf of w?.getLeavesOfType?.('markdown')||[]){
      const view=leaf.view,path=view?.file?.path;
      const bank=byPath.get(path),host=view?.contentEl?.parentElement;
      if(!bank||!host||!plugin.inScope(path))continue;
      keep.add(view);
      const done=counts.get(path)||0;
      const prior=strips.get(view);
      if(prior?.node.parentElement===host && prior.bank===bank && prior.done===done)continue;
      prior?.node.remove();
      strips.set(view,{bank,done,node:strip(view,bank,done)});
    }
    for(const [view,{node}] of strips)if(!keep.has(view)){
      node.remove();strips.delete(view);
    }
  }
  function update(banks,progress){
    if(plugin.disposed)return;
    if(banks)byPath=new Map(banks.filter(b=>b.path).map(b=>[b.path,b]));
    counts=new Map();
    for(const [path,bank] of byPath){
      let done=0;
      for(const q of bank.questions)if(progress?.stats?.[q.id]?.attempts>0)done++;
      counts.set(path,done);
    }
    render();
  }
  function dispose(){
    for(const {node} of strips.values())node.remove();
    strips.clear();byPath.clear();counts.clear();
    status?.remove();ribbon?.remove?.();
  }
  on('study-view:change-v1',setVisible);
  on('study-view:query-v1',reply=>{
    if(!plugin.disposed && typeof reply==='function')reply(visible);
  });
  on('study-view:recall-v1',value=>{
    if(!plugin.disposed&&typeof value==='boolean'){recall=value;renderStatus()}
  });
  for(const event of ['layout-change','file-open','active-leaf-change'])on(event,render);
  plugin.addCommand({id:'toggle-study-view',name:'切换学习视图',callback:switchView});
  render();
  return {render,update,dispose,get visible(){return visible}};
}
module.exports={studyView};
