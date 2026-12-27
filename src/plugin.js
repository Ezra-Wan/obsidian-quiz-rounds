'use strict';
const {Plugin,Modal,Notice}=require('obsidian');
const {eligible,makeLibrary}=require('./library');
const {mount}=require('./ui');

class PracticeModal extends Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin=plugin;
    this.modalEl.classList.add('yp-modal');
    this.modalEl.setAttribute('aria-label','DEV-04');
  }
  async onOpen(){
    this.closed=false;
    const root=this.contentEl;
    root.textContent='正在读取题库…';
    try{
      const [{banks,skipped},store]=await Promise.all([
        this.plugin.library.all(),this.plugin.getProgress()
      ]);
      if(this.closed)return;
      if(!banks.length){
        root.textContent='没有找到可练习的题目。把 Markdown 放到「题库」文件夹，或将文件命名为「名称.题库.md」。'+(skipped?' 已跳过 '+skipped+' 项。':'');
        return;
      }
      this.unmount=mount(root,banks,store,data=>this.plugin.putProgress(data),skipped);
    }catch(error){
      if(!this.closed)root.textContent='打开失败，原题和存档已保留。'+(error.message||'');
    }
  }
  onClose(){
    this.closed=true;
    this.unmount?.();
    this.contentEl.replaceChildren();
    if(this.plugin.dialog===this)this.plugin.dialog=null;
  }
}
module.exports=class PracticePlugin extends Plugin {
  async onload(){
    this.writing=Promise.resolve();
    this.disposed=false;
    const vault=this.app.vault;
    let disk;
    if(vault.adapter && this.manifest?.id){
      const dir=this.manifest.dir || vault.configDir+'/plugins/'+this.manifest.id;
      const path=dir+'/question-index.json';
      disk={
        async load(){return await vault.adapter.exists(path)?JSON.parse(await vault.adapter.read(path)):null},
        async save(index){await vault.adapter.write(path,JSON.stringify(index))}
      };
    }
    this.library=makeLibrary(vault,disk,msg=>new Notice(msg));
    const schedule=(file,old)=>{
      if(this.disposed || (file && !eligible(file.path) && !eligible(old) && file.children===undefined))return;
      clearTimeout(this.syncHandle);
      this.syncHandle=setTimeout(()=>{
        if(!this.disposed)this.library.sync().catch(()=>new Notice('题库暂时不能同步，请检查文件权限。'));
      },650);
    };
    this.app.workspace?.onLayoutReady(()=>{
      if(this.disposed)return;
      for(const event of ['create','modify','rename','delete']) {
        this.registerEvent(vault.on(event,(file,old)=>schedule(file,typeof old==='string'?old:'')));
      }
      schedule();
    });
    const start=()=>{
      if(this.dialog){this.dialog.contentEl.focus();return}
      this.dialog=new PracticeModal(this);
      this.dialog.open();
    };
    this.addCommand({id:'practice',name:'开始刷题',callback:start});
    this.addRibbonIcon('list-checks','DEV-04',start);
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
  onunload(){this.disposed=true;clearTimeout(this.syncHandle);this.dialog?.close()}
};
