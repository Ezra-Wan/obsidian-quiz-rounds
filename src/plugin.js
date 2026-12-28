'use strict';
const obsidian=require('obsidian');
const {Plugin,Modal,Notice,Component,MarkdownRenderer}=obsidian;
const {createMediaRenderer}=require('./media');
const {makeLibrary}=require('./library');
const {allowed,includesPath,moveScope}=require('./scope');
const {studyView}=require('./study-view');
const {preferences}=require('./collections');
const {mount}=require('./ui');
const {registerQuizGuide}=require('./guide');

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
  constructor(plugin,request) {
    super(plugin.app);
    this.plugin=plugin;
    this.request=request;
    this.modalEl.classList.add('yp-modal');
    this.modalEl.setAttribute('aria-label','Quiz Rounds · 刷选择题');
  }
  async onOpen(){
    // Obsidian attaches a modal to the focused window. Move the full overlay
    // before mounting so keyboard, media and sizing use the main document.
    const doc=this.app.workspace?.containerEl?.ownerDocument;
    if(this.containerEl&&doc?.body&&this.containerEl.ownerDocument!==doc){
      doc.body.appendChild(this.containerEl);
      doc.defaultView?.focus?.();
    }
    this.closed=false;
    const root=this.contentEl;
    root.textContent='正在读取题库…';
    try{
      const [{banks,skipped,markerWarning,markerLocation},store]=await Promise.all([
        this.plugin.library.all(),this.plugin.getProgress()
      ]);
      if(this.closed)return;
      this.plugin.study.update(banks,store,markerWarning,markerLocation);
      if(!banks.length){
        root.textContent=markerWarning || '没有找到可练习的题目。右键笔记或文件夹选择「加入学习范围」，也可把 Markdown 放到「题库」文件夹。'+(skipped?' 已跳过 '+skipped+' 项。':'');
        return;
      }
      const cfg=this.plugin.study.config;
      const data=store||{version:1,stats:{},sessions:{},layout:'1234'};
      // A command can run before initial indexing. Resolve the now-current
      // selection here too, so a cold launch never bypasses answer conflicts.
      const request=this.request||this.plugin.study.currentRequest();
      if(!request.ids.length){this.close();this.plugin.study.chooseScope();return}
      const view=this.plugin.study.resolve(request,banks,data);
      data.bank=view.id;data.mode=request.mode;
      if(cfg.layout)data.layout=cfg.layout;
      if(markerWarning)new Notice(markerWarning);
      this.unmount=mount(root,[view],data,(snapshot,graded)=>this.plugin.putProgress(snapshot,graded),skipped,
        (host,q)=>renderExplanation(this.app,host,q),createMediaRenderer(this.app,obsidian),this.plugin.study.hints);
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
    this.groupWrites=Promise.resolve();
    let cfg=preferences();
    this.disposed=false;
    const {vault,workspace:w}=this.app;
    this.rules=Object.create(null);
    let disk;
    if(vault.adapter && this.manifest?.id){
      const dir=this.manifest.dir || vault.configDir+'/plugins/'+this.manifest.id;
      disk=jsonFile(vault.adapter,dir+'/question-index.json');
      this.scopeFile=jsonFile(vault.adapter,dir+'/study-scope.json');
      this.groupsFile=jsonFile(vault.adapter,dir+'/study-groups.json');
      try{cfg=preferences(await this.groupsFile.load())}
      catch{
        this.groupsLocked=true;
        new Notice('选择题组读取失败，已保留原文件，本次暂停写入分组。');
      }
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
    const start=request=>{
      if(this.disposed)return;
      if(this.dialog){
        const content=this.dialog.contentEl;
        content.ownerDocument.defaultView?.focus?.();
        content.focus({preventScroll:true});
        return;
      }
      this.dialog=new PracticeModal(this,request);
      this.dialog.open();
    };
    this.study=studyView(this,start,cfg);
    registerQuizGuide(this);
    this.addCommand({id:'practice',name:'开始刷题',callback:()=>this.study.launch()});
    w?.onLayoutReady?.(()=>{
      if(this.disposed)return;
      if(vault.on)for(const event of ['create','modify','rename','delete']) {
        this.registerEvent(vault.on(event,(file,old)=>{
          if(this.disposed||!file)return;
          const previous=event==='rename'&&typeof old==='string'?old:'';
          const before=previous&&this.inScope(previous);
          if(previous){
            this.library.rename(previous,file.path);
            this.renameScope(previous,file.path);
          }
          if(file.children!==undefined||before||this.inScope(file.path)||/^易记题库\/题目\//.test(file.path)||/^易记题库\/题目\//.test(previous))this.schedule();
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
        const [{banks,markerWarning,markerLocation},data]=await Promise.all([this.library.all(),this.getProgress()]);
        if(!this.disposed)this.study.update(banks,this.latest||data,markerWarning,markerLocation);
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
    if(value && !this.study.visible)new Notice('已加入学习范围。点击左侧 Learn 展开。');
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
    const loaded=await this.loadData();
    if(loaded!=null&&(loaded.version!==1||!loaded.stats||!loaded.sessions||Array.isArray(loaded.stats)||Array.isArray(loaded.sessions)||
       typeof loaded.stats!=='object'||typeof loaded.sessions!=='object'))throw Error('存档格式不兼容，已停止写入。');
    return loaded;
  }
  putProgress(data,graded=true){
    this.latest=data;
    if(graded&&!this.disposed)this.study.update(null,data);
    const job=this.writing.then(()=>this.saveData(data));
    this.writing=job.catch(()=>{new Notice('Quiz Rounds 进度未能保存，请检查存储空间。')});
    return job;
  }
  onunload(){
    this.disposed=true;
    clearTimeout(this.syncHandle);
    this.dialog?.close();
    this.study?.dispose();
  }
};
