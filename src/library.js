'use strict';
const {parseMarkdown}=require('./markdown');
const {readBanks}=require('./bank');

function eligible(path) {
  if (!path || /(^|\/)(?:\.|归档\/|易记题库\/)/.test(path)) return false;
  return /^(?:题库\/.+|.+\.题库)\.md$/i.test(path);
}

// Catalog is a disposable, local index of explicitly designated files. Learning
// records stay in data.json, independently of the order of files and questions.
function makeLibrary(vault, storage, onWarning=()=>{}) {
  let index = null;
  const version=1;
  let pending=Promise.resolve();
  async function readIndex() {
    if(index)return;
    try {
      const disk=await storage?.load();
      if(disk?.version===version && Array.isArray(disk.entries) &&
         disk.entries.every(e=>eligible(e.path)&&typeof e.id==='string'&&Array.isArray(e.questions))) index=disk;
    } catch {onWarning('题库索引无法读取，将从 Markdown 重新建立。')}
    index ||= {version, entries:[]};
  }
  async function refresh() {
    await readIndex();
    const files=vault.getMarkdownFiles().filter(f=>eligible(f.path))
      .sort((a,b)=>a.path.localeCompare(b.path,'zh-Hans-CN',{numeric:true}));
    const byPath=new Map(index.entries.map(e=>[e.path,e]));
    const here=new Set(files.map(f=>f.path));
    const used=new Set(index.entries.filter(e=>here.has(e.path)).map(e=>e.id));
    const oldOwner=new Map();
    const priorIds=new Set(index.entries.map(e=>e.id));
    for(const entry of index.entries) if(!here.has(entry.path)){
      for(const q of entry.questions) if(q?.id)oldOwner.set(q.id,entry.id);
    }
    const entries=[];
    let skipped=0;
    for (const file of files) {
      const path=file.path, prev=byPath.get(path);
      let parsed;
      try{
        // Always compare to the actual source, even if a sync client preserved mtime.
        parsed=parseMarkdown(await vault.cachedRead(file),path);
      }catch{
        // Do not silently quiz a stale answer. Keep a failed read retryable.
        skipped++;continue;
      }
      skipped+=parsed.skipped;
      const seen=new Set(),questions=[];
      for (const q of parsed.questions){
        if (seen.has(q.id)){skipped++;continue}
        seen.add(q.id);questions.push(q);
      }
      if(!questions.length)continue;
      let id=prev?.id;
      if(!id){
        const inherited=new Set(questions.map(q=>oldOwner.get(q.id)).filter(Boolean));
        if(inherited.size===1 && !used.has([...inherited][0]))id=[...inherited][0];
        if(!id){
          const base='plain:'+encodeURIComponent(path);
          id=base;
          for(let i=2;used.has(id)||priorIds.has(id);i++)id=base+'~'+i;
        }
      }
      used.add(id);
      const name=path.split('/').pop().replace(/(?:\.题库)?\.md$/i,'');
      entries.push({id,name,path,questions});
    }
    const next={version,entries};
    if (JSON.stringify(index)!==JSON.stringify(next)){
      try{await storage?.save(next);index=next}
      catch{onWarning('题库索引暂时无法保存，仍可从 Markdown 读取。')}
    }
    return {banks:entries,skipped};
  }
  function sync() {
    const job=pending.then(refresh,refresh);
    pending=job.catch(()=>{});
    return job;
  }
  async function all() {
    const [plain,legacy]=await Promise.all([sync(),readBanks(vault)]);
    return {banks:[...plain.banks,...legacy.banks],skipped:plain.skipped+legacy.skipped};
  }
  return {sync,all};
}
module.exports={eligible,makeLibrary};
