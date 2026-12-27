'use strict';
const obsidian=require('obsidian');
const {Plugin,Modal,Notice,Component,MarkdownRenderer}=obsidian;
const {createMediaRenderer}=require('./media');
const {makeLibrary}=require('./library');
const {allowed,includesPath,moveScope}=require('./scope');
const {studyView}=require('./study-view');
const {mount}=require('./ui');

function jsonFile(adapter,path){
  return {
    async load(){return await adapter.exists(path)?JSON.parse(await adapter.read(path)):null},
    async save(data){await adapter.write(path,JSON.stringify(data))}
  };
}
// Render links and equations with the source note's path. The offline preview
// and older hosts use the plain-text copy already placed in the answer panel.
function renderExplanation(app,host,question){
  if(!Component||!MarkdownRenderer?.render)return;
  const owner=new Component();
  const content=host.ownerDocument.createElement('div');
  content.className='markdown-rendered yp-rendered';
  let active=true;
  function release(){
    if(!active)return;
    active=false;owner.unload();
  }
  async function render(){
    try{
      owner.load();
      await MarkdownRenderer.render(app,question.explanation,content,question.path||'',owner);
      if(active)host.replaceChildren(content);
    }catch{
      // Keep the readable text when a renderer or a third-party processor fails.
      release();
    }
  }
  render();
  return release;
}
class PracticeModal extends Modal {
  constructor(plugin,path) {
    super(plugin.app);
    this.plugin=plugin;
    this.path=path;
    this.modalEl.classList.add('yp-modal');
    this.modalEl.setAttribute('aria-label','DEV-04');
  }
  async onOpen(){
    this.closed=false;
    const root=this.contentEl;
    root.textContent='正在读取题库…';
    try{
      const [{banks,skipped,markerWarning},store]=await Promise.all([
        this.plugin.library.all(),this.plugin.getProgress()
      ]);
      if(this.closed)return;
      this.plugin.study.update(banks,store);
      if(!banks.length){
        root.textContent=markerWarning || '没有找到可练习的题目。右键笔记或文件夹选择「加入学习范围」，也可把 Markdown 放到「题库」文件夹。'+(skipped?' 已跳过 '+skipped+' 项。':'');
        return;
      }
      if(this.path){
        const index=banks.findIndex(b=>b.path===this.path);
        if(index<0){
          root.textContent=markerWarning || '这篇笔记里没有可练习的题目，请检查题干、选项和答案。';
          return;
        }
        const [focus]=banks.splice(index,1);
        banks.unshift(focus);
        if(store && store.bank!==focus.id){store.bank=focus.id;store.mode='order'}
      }
      if(markerWarning)new Notice(markerWarning);
      this.unmount=mount(root,banks,store,data=>this.plugin.putProgress(data),skipped,
        (host,q)=>renderExplanation(this.app,host,q),createMediaRenderer(this.app,obsidian));
    }catch(error){
      if(!this.closed)root.textContent='打开失败，原题和存档已保留。'+(error.message||'');
    }
  }
  onClose(){
    this.closed=true;
    this.unmount?.();
    this.contentEl.replaceChildren();
    if(this.plugin.dialog===this)this.plugin.dialog=null;
    if(this.plugin.latest)this.plugin.study.update(null,this.plugin.latest);
  }
}
module.exports=class PracticePlugin extends Plugin {
  async onload(){
    this.writing=Promise.resolve();
    this.scopeWrites=Promise.resolve();
    this.disposed=false;
    const {vault,workspace:w}=this.app;
    this.rules=Object.create(null);
    let disk;
    if(vault.adapter && this.manifest?.id){
      const dir=this.manifest.dir || vault.configDir+'/plugins/'+this.manifest.id;
      disk=jsonFile(vault.adapter,dir+'/question-index.json');
      this.scopeFile=jsonFile(vault.adapter,dir+'/study-scope.json');
      try{
        const saved=await this.scopeFile.load();
        if(saved!==null){
          if(saved.version!==1||!saved.rules||Array.isArray(saved.rules)||typeof saved.rules!=='object'||
              Object.values(saved.rules).some(v=>typeof v!=='boolean'))throw Error('scope');
          Object.assign(this.rules,saved.rules);
        }
      }catch{
        this.scopeLocked=true;
        new Notice('学习范围读取失败，暂用默认范围。原文件已保留。');
      }
    }
    if(this.disposed)return;
    this.library=makeLibrary(vault,disk,msg=>new Notice(msg),this.rules);
    const start=path=>{
      if(this.disposed)return;
      if(this.dialog){this.dialog.contentEl.focus();return}
      this.dialog=new PracticeModal(this,typeof path==='string'?path:null);
      this.dialog.open();
    };
    this.study=studyView(this,start);
    this.addCommand({id:'practice',name:'开始刷题',callback:()=>start()});
    w?.onLayoutReady?.(()=>{
      if(this.disposed)return;
      if(vault.on)for(const event of ['create','modify','rename','delete']) {
        this.registerEvent(vault.on(event,(file,old)=>{
          if(this.disposed||!file)return;
          const previous=event==='rename'&&typeof old==='string'?old:'';
          const before=previous&&this.inScope(previous);
          if(previous)this.renameScope(previous,file.path);
          if(file.children!==undefined||before||this.inScope(file.path))this.schedule();
        }));
      }
      if(w.on)this.registerEvent(w.on('file-menu',(menu,file)=>{
        if(this.disposed||!allowed(file?.path)||(!file.children&&!/\.md$/i.test(file.path)))return;
        const included=this.inScope(file.path);
        menu.addItem(item=>item.setTitle(included?'移出学习范围':'加入学习范围')
          .setIcon(included?'book-minus':'book-plus').onClick(()=>this.scope(file.path,!included)));
      }));
      this.schedule(0);
    });
  }
  schedule(delay=650){
    clearTimeout(this.syncHandle);
    this.syncHandle=setTimeout(async()=>{
      if(this.disposed)return;
      try{
        const [{banks},data]=await Promise.all([this.library.sync(),this.getProgress()]);
        if(!this.disposed)this.study.update(banks,this.latest||data);
      }catch{if(!this.disposed)new Notice('题库暂时不能同步，请检查文件权限。')}
    },delay);
  }
  inScope(path){return includesPath(path,this.rules)}
  scope(path,value){
    if(this.disposed||!allowed(path))return;
    if(this.scopeLocked){new Notice('学习范围文件读取失败，暂时不能修改。');return}
    delete this.rules[path];
    if(this.inScope(path)!==value)this.rules[path]=value;
    this.saveScope();
    this.study.render();
    this.schedule(0);
    if(value && !this.study.visible)new Notice('已加入学习范围。点击「学习视图」显示控件。');
  }
  renameScope(before,after){
    if(!Object.keys(this.rules).some(k=>k===before||k.startsWith(before+'/')))return;
    const moved=moveScope(this.rules,before,after);
    for(const key of Object.keys(this.rules))delete this.rules[key];
    Object.assign(this.rules,moved);
    this.saveScope();
  }
  saveScope(){
    const data={version:1,rules:{...this.rules}};
    this.scopeWrites=this.scopeWrites.then(()=>this.scopeFile?.save(data))
      .catch(()=>new Notice('本次范围变更仅在当前窗口生效，请检查存储权限。'));
  }
  async getProgress(){
    await this.writing;
    if(this.latest)return JSON.parse(JSON.stringify(this.latest));
    return this.loadData();
  }
  putProgress(data){
    this.latest=data;
    const job=this.writing.then(()=>this.saveData(data));
    this.writing=job.catch(()=>{new Notice('DEV-04 进度未能保存，请检查存储空间。')});
    return job;
  }
  onunload(){
    this.disposed=true;
    clearTimeout(this.syncHandle);
    this.dialog?.close();
    this.study?.dispose();
  }
};
