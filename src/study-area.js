'use strict';
// The first provider in this workspace owns the native view and setting tab.
// Peers contribute their own controls. Neither plugin imports the other,
// reads its data, or needs to be installed first.
function joinStudyArea(plugin,api,part){
  const w=plugin.app.workspace;
  let host,owned,ended=false;
  const listen=(event,fn)=>{if(w?.on)plugin.registerEvent(w.on(event,fn))};
  function connect(){
    if(ended||host)return;
    w?.trigger?.('study-view:surface-v2',surface=>{host=surface});
    if(!host)host=owned=studySurface(plugin,api,part);
    host.add(part);
  }
  listen('study-view:surface-v2',reply=>{
    if(owned&&!ended&&typeof reply==='function')reply(owned);
  });
  listen('study-view:release-v2',former=>{
    if(!ended&&host===former){host=null;queueMicrotask(connect)}
  });
  connect();
  return {
    sync(){if(!ended)host?.sync()},
    show(){if(!ended)return host?.show()},
    settings(page=part.id){if(!ended)return host?.settings(page)},
    dispose(){
      if(ended)return;
      ended=true;
      if(owned){
        owned.destroy();
        w?.trigger?.('study-view:release-v2',owned);
      }else host?.remove(part);
      host=owned=null;
    }
  };
}

// One registration per host icon library. Both plugins can provide Learn
// independently, and another workspace can still be using the same artwork.
function acquireRoundsIcon({addIcon,removeIcon}){
  const fallback={id:'book-open-check'};
  if(typeof addIcon!=='function')return fallback;
  const id='rounds-learn-mark';
  const key=Symbol.for('rounds.learn.mark.owners.v1');
  const owners=globalThis[key]??=new Map();
  if(!owners.has(addIcon)){
    // The approved 24-unit drawing, scaled for Obsidian's 100-unit icon box.
    try{
      addIcon(id,`<g class="sv-rounds-mark" transform="scale(4.166666667)">
  <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <path d="M2.75 11.15 A9.3 9.3 0 1 0 11.33 2.72" stroke-width="2.53"/>
    <path d="M9.1 8.3 V16.6 M9.1 13.97 C9.1 10.56 11.76 8.15 15.07 8.15" stroke-width="2.92"/>
  </g>
  <circle stroke="none" cx="5.45" cy="5.4" r="1.64" fill="currentColor"/>
</g>`);
    }catch{
      if(!owners.size)delete globalThis[key];
      return fallback;
    }
  }
  owners.set(addIcon,(owners.get(addIcon)||0)+1);
  return {id,release(){
    const left=owners.get(addIcon)-1;
    if(left){owners.set(addIcon,left);return}
    owners.delete(addIcon);
    if(!owners.size)delete globalThis[key];
    removeIcon?.(id);
  }};
}

function studySurface(plugin,api,primary){
  const {app}=plugin,w=app.workspace;
  const {ItemView,PluginSettingTab,setIcon,Menu,Notice}=api;
  const type='study-view-area-v2',parts=new Map();
  const doc=w?.containerEl?.ownerDocument||globalThis.document;
  const t=(zh,en)=>primary.language?.()==='en'?en:zh;
  const ordered=()=>[...parts.values()].sort((a,b)=>a.order-b.order);
  const title=()=> 'Learn';
  const changedSize=()=>{if(view?.contentEl)view.contentEl.style.setProperty('--sv-size',fontSize+'px')};
  let dead=false,ready=false,view=null,tab,operation=Promise.resolve(),closeTimer;
  let alternative=null,watch,requested=false;
  const leaves=()=>w?.getLeavesOfType?.(type)||[];
  const listen=(event,fn)=>{if(w?.on)plugin.registerEvent(w.on(event,fn))};
  function pref(name,value){
    const k='study-view:'+name+':v2';
    try{
      if(value===undefined)return app.loadLocalStorage?app.loadLocalStorage(k):
        JSON.parse(doc.defaultView.localStorage.getItem(app.vault.getName()+':'+k));
      if(app.saveLocalStorage)app.saveLocalStorage(k,value);
      else doc.defaultView.localStorage.setItem(app.vault.getName()+':'+k,JSON.stringify(value));
    }catch{/* The controls still work without local preferences. */}
  }
  function elem(parent,tag,cls,text){
    const el=parent.ownerDocument.createElement(tag);
    el.className=cls;
    if(text!=null)el.textContent=text;
    parent.appendChild(el);
    return el;
  }
  function button(parent,cls,label,click,icon){
    const b=elem(parent,'button',cls,icon?'':label);
    b.type='button';b.title=label;b.setAttribute('aria-label',label);
    if(icon){setIcon?.(b,icon);if(!b.firstChild)b.textContent=label}
    b.onclick=e=>{if(!dead)click(e)};
    return b;
  }
  function describe(leaf){
    const root=leaf?.getRoot?.(),group=leaf?.parent;
    if(!root||!group)return null;
    const side=root===w.leftSplit?'left':root===w.rightSplit?'right':root===w.rootSplit?'below':'window';
    const where={side};
    if(side==='window'){
      const win=leaf.view?.containerEl?.ownerDocument?.defaultView;
      if(win&&win!==doc?.defaultView&&win.outerWidth>=260&&win.outerHeight>=240){
        where.width=win.outerWidth;where.height=win.outerHeight;
      }
      return where;
    }
    const tabs=group.children||[],split=group.parent,groups=split?.children||[],i=groups.indexOf(group);
    if(tabs.length>1){
      where.tab=tabs.find(x=>x!==leaf)?.id;
    }else if(i>=0){
      const other=groups[i-1]||groups[i+1];
      where.near=other?.children?.[0]?.id;
      where.before=i===0;
      where.direction=split.direction;
      if(group.dimension>0&&group.dimension<100)where.percent=group.dimension;
    }
    return where;
  }
  let position=pref('position')||{side:'window'};
  function remember(leaf){
    const where=describe(leaf);
    if(!where||dead||JSON.stringify(where)===JSON.stringify(position))return;
    position=where;pref('position',where);
  }
  function newLeaf(where){
    if(where.side==='window'&&w.openPopoutLeaf){
      try{
        const width=Math.min(1100,Math.max(298,Number(where.width)||360));
        const height=Math.min(1100,Math.max(320,Number(where.height)||410));
        return w.openPopoutLeaf({size:{width,height}});
      }catch{/* The desktop host can disable separate windows. */}
    }
    const sibling=w.getLeafById?.(where.near||where.tab||'');
    const side=where.side==='right'?w.rightSplit:where.side==='below'?w.rootSplit:w.leftSplit;
    if(sibling?.parent&&sibling.getRoot?.()===side&&sibling.view?.getViewType?.()!==type){
      if(where.tab&&w.createLeafInTabGroup)return w.createLeafInTabGroup(sibling.parent);
      if(where.near&&w.createLeafBySplit&&['horizontal','vertical'].includes(where.direction))
        return w.createLeafBySplit(sibling,where.direction,!!where.before);
    }
    if(where.side==='right')return w.getRightLeaf?.(true);
    if(where.side==='below'){
      const note=w.getMostRecentLeaf?.(w.rootSplit);
      if(note&&note.view?.getViewType?.()!==type&&w.createLeafBySplit)
        return w.createLeafBySplit(note,'horizontal',false);
    }
    return w.getLeftLeaf?.(true);
  }
  function resize(leaf,where){
    const g=leaf?.parent,split=g?.parent,list=split?.children||[];
    if(where.tab||where.side==='window'||list.length!==2||!list.includes(g)||g.children?.length!==1)return;
    const other=list.find(x=>x!==g);
    if(!g.setDimension||!other?.setDimension)return;
    const n=Math.max(12,Math.min(88,Number(where.percent)||42));
    g.setDimension(n);other.setDimension(100-n);split.recomputeChildrenDimensions?.();
  }
  async function show(where,force){
    if(dead||!ready||!ItemView||!plugin.registerView)return;
    const existing=leaves().slice();
    if(!primary.visible()){
      if(existing.length)remember(existing[0]);
      for(const leaf of existing)leaf.detach();
      return;
    }
    let leaf=existing[0];
    if(!leaf||where){
      const location=where||position;
      const next=newLeaf(location);
      if(!next)throw Error('No study pane');
      try{
        await next.setViewState({type,active:false});
        if(next.view?.getViewType?.()!==type)throw Error('Could not create study pane');
        if(dead){if(next.view===view)next.detach();return}
        leaf=next;
        resize(leaf,location);
        force=true;
      }catch(error){
        if(next.view?.getViewType?.()===type||next.view?.getViewType?.()==='empty')next.detach();
        throw error;
      }
    }
    if(leaf.isDeferred&&leaf.loadIfDeferred)await leaf.loadIfDeferred();
    if(force){
      await w.revealLeaf?.(leaf);
      if(dead||!primary.visible())return;
      // A background popout may already have this leaf selected.
      const win=leaf.view?.containerEl?.ownerDocument?.defaultView;
      if(win&&win!==doc?.defaultView&&!win.closed)win.focus?.();
    }
    if(dead)return;
    for(const old of existing)if(old!==leaf&&old.view?.getViewType?.()===type)old.detach();
    if(force)remember(leaf);
  }
  function schedule(where,force=false){
    operation=operation.then(()=>show(where,force)).catch(()=>{
      if(!dead&&Notice)new Notice(t('未能打开面板，请点左侧 Learn 重试。','Could not open the panel. Click Learn to try again.'));
    });
    return operation;
  }
  // Only the workspace owner registers this command. Unlike the ribbon,
  // repeated palette invocations reveal the same pane and never hide it.
  function openLearn(){
    if(dead)return;
    if(!primary.visible()){
      primary.toggle(); // sync() will schedule exactly one reveal.
      return operation;
    }
    return schedule(null,true);
  }
  plugin.addCommand?.({
    id:'open-learn',name:t('Learn · 打开学习面板','Learn · Open study panel'),callback:openLearn
  });
  function activate(){
    if(dead)return;
    const current=leaves()[0];
    if(ItemView&&plugin.registerView&&primary.visible()&&(!current||current.getRoot?.()?.collapsed||current.parent?.activeLeaf&&current.parent.activeLeaf!==current)){
      schedule(null,true);return;
    }
    primary.toggle();
  }
  function moveMenu(e){
    if(!Menu)return;
    const menu=new Menu();
    for(const [side,icon,label] of [
      ['window','picture-in-picture-2',t('独立浮窗','Separate window')],
      ['left','panel-left',t('文件列表下方','Below file explorer')],
      ['right','panel-right',t('右侧栏','Right sidebar')],
      ['below','panel-bottom',t('笔记下方','Below current note')]
    ])menu.addItem(item=>{
      item.setTitle(label).setIcon(icon).onClick(()=>{if(!dead&&primary.visible())schedule({side},true)});
      item.setChecked?.(describe(view?.leaf)?.side===side);
    });
    menu.showAtMouseEvent(e);
  }

  // The left launcher remains available even when all study controls are off.
  const mark=acquireRoundsIcon(api);
  const launcherIcon=mark.id;
  const ribbon=plugin.addRibbonIcon?.(launcherIcon,title(),activate);
  if(ribbon){
    ribbon.classList.add('sv-launcher');
    ribbon.setAttribute('role','button');ribbon.tabIndex=0;
    elem(ribbon,'span','sv-launcher-text',title());
    ribbon.onkeydown=e=>{
      if((e.key==='Enter'||e.key===' ')&&!e.repeat){e.preventDefault();e.stopPropagation();activate()}
    };
  }
  const appearance=pref('look')||{};
  let size=[16,19,22].includes(appearance.size)?appearance.size:19;
  let fontSize=[13,14,15,16].includes(appearance.fontSize)?appearance.fontSize:14;
  let color=/^#[0-9a-f]{6}$/i.test(appearance.color)?appearance.color:null;
  function decorate(node){
    if(!node)return;
    const state=primary.visible();
    node.setAttribute('aria-expanded',String(state));
    node.setAttribute('aria-label',state?t('收起 Learn','Hide Learn'):t('打开 Learn','Open Learn'));
    node.style?.setProperty?.('--sv-icon-size',size+'px');
    if(color){
      const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
      node.style?.setProperty?.('--sv-bg',color);
      node.style?.setProperty?.('--sv-ink',.2126*r+.7152*g+.0722*b>.179?'#141414':'white');
    }else{
      node.style?.removeProperty?.('--sv-bg');
      node.style?.removeProperty?.('--sv-ink');
    }
  }
  function launcher(){
    if(dead)return;
    decorate(ribbon);
    if(!doc?.body||!ready)return;
    const missing=!ribbon||ribbon.isConnected===false||ribbon.getClientRects?.().length===0||
      ribbon.getBoundingClientRect?.().width===0;
    if(missing){
      if(!alternative){
        alternative=button(doc.body,'sv-launcher sv-fallback',title(),activate,launcherIcon);
        if(alternative.firstElementChild)elem(alternative,'span','sv-launcher-text',title());
      }
      decorate(alternative);
    }else{alternative?.remove();alternative=null}
  }
  function lookSettings(root){
    const box=elem(root,'section','sv-look');
    const head=elem(box,'div','sv-pref-line');
    elem(head,'h3','',t('Learn 按钮','Learn button'));
    const row=elem(box,'div','sv-pref-line');
    const preview=elem(row,'div','sv-launcher sv-preview');
    setIcon?.(preview,launcherIcon);elem(preview,'span','sv-launcher-text',title());
    const sizes=elem(row,'div','sv-segments');
    const buttons=[[16,t('小','S')],[19,t('中','M')],[22,t('大','L')]].map(([n,name])=>
      [n,button(sizes,'sv-segment',name,()=>{size=n;apply(true)})]);
    const field=elem(row,'label','sv-color',t('颜色','Color'));
    const input=elem(field,'input','');input.type='color';input.setAttribute('aria-label',t('按钮颜色','Button color'));
    const apply=save=>{
      for(const [n,b] of buttons)b.setAttribute('aria-pressed',String(size===n));
      input.value=color||'#8564ed';
      decorate(preview);launcher();
      changedSize();if(save)pref('look',{size,color,fontSize});
    };
    const font=elem(box,'label','sv-pref-line',t('面板字号','Panel font size'));
    const select=elem(font,'select','dropdown');
    for(const n of [13,14,15,16])elem(select,'option','',n+' px').value=String(n);
    select.value=String(fontSize);
    select.onchange=()=>{fontSize=Number(select.value);apply(true)};
    button(head,'sv-text-button',t('恢复默认','Reset'),()=>{color=null;size=19;fontSize=14;select.value='14';apply(true)});
    input.oninput=()=>{color=input.value;apply(false)};
    input.onchange=()=>{color=input.value;apply(true)};
    apply(false);
  }
  if(ItemView&&plugin.registerView){
    class StudyView extends ItemView{
      constructor(leaf){super(leaf);this.canDropAnywhere=true;this.childrenByPart=new Map()}
      getViewType(){return type}
      getDisplayText(){return title()}
      getIcon(){return launcherIcon}
      async onOpen(){
        if(dead)return;
        clearTimeout(closeTimer);
        view=this;
        const root=this.contentEl;
        root.classList.add('sv-panel');
        root.replaceChildren();
        const head=elem(root,'div','sv-header');
        changedSize();
        this.backButton=button(head,'sv-icon sv-back',t('返回','Back'),()=>this.route?.back?.(),'arrow-left');
        this.backButton.hidden=true;
        this.heading=elem(head,'strong','sv-title',title());
        if(Menu)button(head,'sv-icon sv-move',t('移动 Learn','Move Learn'),moveMenu,'panels-top-left');
        button(head,'sv-icon sv-settings',t('Learn 设置','Learn settings'),()=>settings(),'settings');
        button(head,'sv-icon sv-fold',t('收起 Learn','Hide Learn'),()=>{
          if(primary.visible())primary.toggle();
        },'chevron-down');
        this.body=elem(root,'div','sv-sections');
        this.reconcile();
      }
      navigate(part,label,back){
        if(!this.body||dead)return;
        if(!label&&part&&this.route&&this.route.part!==part)return;
        this.route=label?{part,label,back}:null;
        this.backButton.hidden=!label;
        this.heading.textContent=label||title();
        this.body.classList.toggle('sv-detail',!!label);
        for(const [p,x] of this.childrenByPart)x.node.hidden=!!label&&p!==part;
      }
      reconcile(){
        if(!this.body)return;
        for(const [p,x] of this.childrenByPart)if(parts.get(p.id)!==p){
          x.release?.();x.node.remove();this.childrenByPart.delete(p);
          if(this.route?.part===p)this.navigate(null);
        }
        for(const p of ordered())if(!this.childrenByPart.has(p)){
          const node=elem(this.body,'section','sv-section sv-'+p.id);
          node.style.order=String(p.order);node.setAttribute('aria-label',p.name());
          // Keep keyboard traversal aligned with the visible order even
          // when the quiz provider registers after the review provider.
          const after=ordered().find(x=>x.order>p.order&&this.childrenByPart.has(x));
          if(after)this.body.insertBefore(node,this.childrenByPart.get(after).node);
          const x={node};
          this.childrenByPart.set(p,x);
          node.hidden=!!this.route&&this.route.part!==p;
          x.release=p.mount(node,(label,back)=>this.navigate(p,label,back));
        }
      }
      async onClose(){
        for(const {release} of this.childrenByPart.values())release?.();
        this.childrenByPart.clear();
        this.body=null;
        if(view!==this)return;
        view=null;
        clearTimeout(closeTimer);
        // A move, workspace restore or host hand-off can close one view and
        // mount the next before the workspace has finished updating its tree.
        if(!dead)closeTimer=setTimeout(()=>{
          if(!dead&&ready&&w.layoutReady!==false&&!view&&!leaves().length&&primary.visible())primary.toggle();
        },100);
      }
    }
    plugin.registerView(type,leaf=>new StudyView(leaf));
  }

  if(PluginSettingTab&&plugin.addSettingTab){
    class AreaSettings extends PluginSettingTab{
      constructor(){
        super(app,plugin);this.name=title();this.icon=launcherIcon;
        this.mounted=new Map();this.pages=new Map();
      }
      display(){
        if(dead)return;
        if(!this.layout||!this.containerEl.contains(this.layout)){
          this.hide();
          this.containerEl.replaceChildren();
          this.layout=elem(this.containerEl,'div','sv-prefs');
          const top=elem(this.layout,'div','sv-pref-head');
          elem(top,'h2','',title());
          this.nav=elem(top,'div','sv-segments');
          this.nav.setAttribute('role','group');this.nav.setAttribute('aria-label',title());
          this.look=elem(this.layout,'div','sv-page sv-appearance');
          lookSettings(this.look);
          this.pages.set('look',this.look);
        }
        this.reconcile();
      }
      reconcile(){
        if(!this.layout)return;
        for(const [p,x] of this.mounted)if(parts.get(p.id)!==p){
          x.release?.();x.node.remove();x.look.remove();this.mounted.delete(p);this.pages.delete(p.id);
        }
        for(const p of ordered())if(!this.mounted.has(p)){
          const node=elem(this.layout,'div','sv-page sv-options-'+p.id);
          const look=elem(this.look,'div','sv-appearance-'+p.id);
          this.pages.set(p.id,node);
          this.mounted.set(p,{node,look,release:p.preferences(node,look,this)});
        }
        this.nav.replaceChildren();
        this.triggers=new Map();
        for(const [id,label] of [...ordered().map(p=>[p.id,p.name()]),['look',t('个性化','Appearance')]]){
          this.triggers.set(id,button(this.nav,'sv-segment',label,()=>this.select(id)));
        }
        this.select(this.request||this.page||ordered()[0]?.id);
        this.request=null;
      }
      select(id){
        this.page=this.pages.has(id)?id:ordered()[0]?.id||'look';
        for(const [key,node] of this.pages)node.hidden=key!==this.page;
        for(const [key,b] of this.triggers)b.setAttribute('aria-pressed',String(key===this.page));
        this.containerEl.scrollTop=0;
      }
      hide(){
        for(const {release} of this.mounted.values())release?.();
        this.mounted.clear();this.pages.clear();this.layout=null;
      }
    }
    plugin.addSettingTab(tab=new AreaSettings());
  }
  async function settings(id){
    if(dead)return;
    try{
      if(tab&&app.setting?.openTabById){
        tab.request=id;
        await app.setting.open();
        if(dead)return;
        await app.setting.openTabById(tab.id);
        if(id&&tab.layout)tab.select(id);
        tab.request=null;
        return;
      }
    }catch{/* The native settings list is still reachable. */}
    if(Notice)new Notice(t('请从 Obsidian 设置中打开 Learn。','Open Learn in Obsidian settings.'));
  }
  function refresh(){
    view?.reconcile();tab?.reconcile();launcher();
  }
  function sync(){
    if(dead)return;
    launcher();
    const now=primary.visible();
    if(now!==requested){requested=now;schedule(null,now)}
  }
  listen('layout-change',()=>{
    if(!dead&&ready){launcher();if(view?.leaf&&primary.visible())remember(view.leaf)}
  });
  function begin(){
    if(dead)return;
    ready=true;
    const Observer=doc?.defaultView?.ResizeObserver;
    if(Observer&&ribbon){
      watch=new Observer(launcher);
      watch.observe(ribbon);
    }
    requested=primary.visible();
    launcher();schedule();
  }
  if(w?.onLayoutReady)w.onLayoutReady(begin);else begin();
  return {
    sync,settings,show:()=>schedule(null,true),
    add(p){parts.set(p.id,p);refresh()},
    remove(p){if(parts.get(p.id)===p){parts.delete(p.id);refresh()}},
    destroy(){
      dead=true;clearTimeout(closeTimer);watch?.disconnect();
      plugin.removeCommand?.('open-learn');
      alternative?.remove();ribbon?.remove?.();
      parts.clear();view?.reconcile();tab?.hide();
      for(const leaf of leaves().slice())if(leaf.view?.getViewType?.()===type)leaf.detach();
      mark.release?.();
    }
  };
}

// Implemented locally in both packages so either may be installed on its own.
function studyTools(root,icons){
  const el=(parent,cls,label,tag='div')=>{
    const node=parent.ownerDocument.createElement(tag);
    node.className=cls;
    if(label!=null)node.textContent=label;
    parent.appendChild(node);
    return node;
  };
  const icon=(parent,id,cls='')=>{
    const node=el(parent,'sv-symbol '+cls,null,'span');
    icons?.(node,id);
    node.setAttribute('aria-hidden','true');
    return node;
  };
  const button=(parent,cls,name,fn,id)=>{
    const b=el(parent,cls,null,'button');
    b.type='button';
    if(id)icon(b,id);
    if(name)el(b,'sv-label',name,'span');
    b.onclick=e=>{e.preventDefault();e.stopPropagation();fn(e)};
    return b;
  };
  const symbol=(parent,id,name,fn)=>{
    const b=button(parent,'sv-icon',null,fn,id);
    b.title=name;b.setAttribute('aria-label',name);
    return b;
  };
  const section=(title,id)=>{
    const row=el(root,'sv-kind');
    icon(row,id);el(row,'sv-kind-name',title,'strong');
    return row;
  };
  function progress(name,done,total,action,tip,green=false){
    const line=el(root,'sv-bank-line');
    if(action){
      const pick=button(line,'sv-bank-pick',name,action);
      pick.title=tip||name;icon(pick,'chevron-down');
    }else el(line,'sv-bank-static',name,'strong');
    const count=el(line,'sv-count',done+' / '+total,'span');
    const pct=total?100*done/total:0;
    const track=el(root,'sv-meter'+(green?' sv-green':''));
    track.setAttribute('role','progressbar');
    track.setAttribute('aria-label',name);
    track.setAttribute('aria-valuenow',String(Math.round(pct)));
    track.setAttribute('aria-valuetext',count.textContent);
    track.title=count.title=count.textContent+' · '+Math.round(pct)+'%';
    const fill=el(track,'sv-fill',null,'span');
    fill.style.width=pct+'%';
    return track;
  }
  return {el,icon,button,symbol,section,progress};
}

module.exports={joinStudyArea,studyTools};
