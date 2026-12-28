'use strict';
const {parseMarkdown}=require('./markdown');
const {readBanks}=require('./bank');
const {signature,answerKey}=require('./collections');
const {allowed,includesPath}=require('./scope');

function eligible(path) {
  return includesPath(path) && /\.md$/i.test(path);
}

// Catalog is a disposable, local index of explicitly designated files. Learning
// records stay in data.json, independently of the order of files and questions.
function makeLibrary(vault, storage, onWarning=()=>{}, rules={}) {
  let index = null;
  const version=1;
  let pending=Promise.resolve();
  async function readIndex() {
    if(index)return;
    try {
      const disk=await storage?.load();
      const isBank=e=>allowed(e?.path) && /\.md$/i.test(e.path) && typeof e.id==='string';
      if(disk?.version===version && Array.isArray(disk.entries) &&
         disk.entries.every(e=>isBank(e)&&Array.isArray(e.questions)) &&
         (!disk.inactive || (Array.isArray(disk.inactive)&&disk.inactive.every(isBank)))) index=disk;
    } catch {onWarning('题库索引无法读取，将从 Markdown 重新建立。')}
    index ||= {version, entries:[]};
  }
  async function refresh() {
    await readIndex();
    const byPath=new Map([...index.entries,...(index.inactive||[])].map(e=>[e.path,e]));
    const files=[],inactive=[],here=new Set();
    for(const file of vault.getMarkdownFiles()){
      const path=file.path,prev=byPath.get(path);
      if(prev)here.add(path);
      if(includesPath(path,rules))files.push(file);
      // Preserve the original bank ID across opt-out and restart, even when
      // renamed earlier. Do not read or cache out-of-scope question text.
      else if(prev)inactive.push({path,id:prev.id});
    }
    files.sort((a,b)=>a.path.localeCompare(b.path,'zh-Hans-CN',{numeric:true}));
    const used=new Set([...here].map(path=>byPath.get(path).id));
    const oldOwner=new Map();
    const priorIds=new Set([...byPath.values()].map(e=>e.id));
    for(const entry of index.entries) if(!here.has(entry.path)){
      for(const q of entry.questions) if(q?.id)oldOwner.set(q.id,entry.id);
    }
    const entries=[];
    let skipped=0,markerWarning;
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
      const issue=parsed.markerErrors?.[0];
      if(issue&&!markerWarning)markerWarning=path+' 第 '+issue.line+' 行，'+issue.reason+'。已跳过不完整的区域。';
      if(parsed.dividerIssue&&!markerWarning){
        const {line,divider}=parsed.dividerIssue;
        markerWarning=path+' 第 '+line+' 行的 '+divider+' 前有未完成的题。题内分隔线请放进代码块。';
      }
      // An automatic question id deliberately survives answer corrections.
      // Keep contradictory copies so the learner can choose the source.
      const seen=new Map(),questions=[];
      for (const q of parsed.questions){
        let copies=seen.get(q.id);
        if(!copies)seen.set(q.id,copies=[]);
        if(copies.some(prev=>signature(prev)===signature(q)&&answerKey(prev)===answerKey(q))){
          skipped++;continue;
        }
        copies.push(q);questions.push(q);
      }
      if(!questions.length){
        // A temporarily empty / unfinished quiz must not lose a renamed bank's ID.
        if(prev)inactive.push({path,id:prev.id});
        continue;
      }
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
    if(inactive.length)next.inactive=inactive.sort((a,b)=>a.path.localeCompare(b.path));
    if (JSON.stringify(index)!==JSON.stringify(next)){
      try{await storage?.save(next);index=next}
      catch{onWarning('题库索引暂时无法保存，仍可从 Markdown 读取。')}
    }
    return {banks:entries,skipped,...(markerWarning?{markerWarning}:{})};
  }
  function sync() {
    const job=pending.then(refresh,refresh);
    pending=job.catch(()=>{});
    return job;
  }
  async function all() {
    const [plain,legacy]=await Promise.all([sync(),readBanks(vault)]);
    return {...plain,banks:[...plain.banks,...legacy.banks],skipped:plain.skipped+legacy.skipped};
  }
  return {sync,all};
}
module.exports={eligible,makeLibrary};
