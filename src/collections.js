'use strict';
const {active}=require('./engine');
const unique=xs=>Array.from(new Set(xs));
const normalize=s=>s.normalize('NFC').trim().replace(/[ \t]+/g,' ');
const signature=q=>JSON.stringify([normalize(q.stem),q.options.map(normalize).sort()]);
const answerKey=q=>JSON.stringify(q.correct.map(i=>normalize(q.options[i])).sort());
const stamp=q=>JSON.stringify([q.options,q.correct]);
const read=(obj,key)=>Object.hasOwn(obj,key)?obj[key]:null;

// Only bank identities and per-group checkboxes are persisted. A missing or
// temporarily malformed note stays a member and never becomes a practice source.
function preferences(raw){
  const cfg={version:1,groups:[],picks:{},single:null,combined:false,follow:true,mode:'order',layout:null,tips:[]};
  if(raw==null)return cfg;
  const dict=x=>x&&typeof x==='object'&&!Array.isArray(x);
  const ids=a=>Array.isArray(a)&&a.every(v=>typeof v==='string');
  const used=new Set();
  if(!dict(raw)||raw.version!==1||!Array.isArray(raw.groups)||!dict(raw.picks)||
    !Object.entries(raw.picks).every(([id,v])=>/^(?:ungrouped|g-[a-z0-9-]+)$/.test(id)&&ids(v))||
    !raw.groups.every(g=>dict(g)&&typeof g.name==='string'&&g.name.trim()&&ids(g.ids)&&
      typeof g.id==='string'&&/^g-[a-z0-9-]+$/.test(g.id)&&!used.has(g.id)&&used.add(g.id)))throw Error('分组数据无法识别');
  return {...raw,version:1,groups:raw.groups.map(g=>({...g,ids:unique(g.ids)})),
    picks:Object.fromEntries(Object.entries(raw.picks).map(([k,a])=>[k,unique(a)])),
    single:typeof raw.single==='string'?raw.single:null,combined:raw.combined===true,
    follow:raw.follow!==false,mode:['order','random','mix'].includes(raw.mode)?raw.mode:'order',
    layout:['1234','QWER','ASDF'].includes(raw.layout)?raw.layout:null,tips:ids(raw.tips)?raw.tips:[]};
}
function groupsFor(cfg,banks){
  const available=new Set(banks.map(b=>b.id)),used=new Set();
  const groups=cfg.groups.map(g=>{
    const ids=g.ids.filter(id=>available.has(id));
    for(const id of ids)used.add(id);
    return {...g,ids};
  });
  const spare=banks.filter(b=>!used.has(b.id)).map(b=>b.id);
  if(spare.length)groups.push({id:'ungrouped',name:groups.length?'未分组':'我的题库',ids:spare});
  return groups;
}
function selection(groups,picks){
  return groups.map(g=>{
    const chosen=new Set(picks[g.id]||[]);
    return {...g,ids:g.ids.filter(id=>chosen.has(id))};
  }).filter(g=>g.ids.length);
}
function checked(picks,group,id,on){
  const next=new Set(picks[group.id]||[]);
  if(id!=null&&!group.ids.includes(id))return picks;
  for(const b of id==null?group.ids:[id]){
    if(on)next.add(b);else next.delete(b);
  }
  return {...picks,[group.id]:[...next]};
}
// Index once per library refresh. Options are matched by content, so reordering
// a list cannot turn "B" in one note and "A" in another into a false conflict.
function catalog(banks){
  const byId=new Map(),byKey=new Map(),owners=new Map();
  for(const bank of banks){
    const list=[];
    byId.set(bank.id,{bank,list});
    for(const q of bank.questions){
      const key=signature(q),answer=answerKey(q);
      const entry={key,q,answer,bank,token:JSON.stringify([bank.id,q.id,answer,stamp(q)])};
      list.push(entry);
      if(!byKey.has(key))byKey.set(key,[]);
      byKey.get(key).push(entry);
      if(!owners.has(q.id))owners.set(q.id,key);
    }
  }
  // Distinct content with the same hand-authored id must not overwrite a
  // different question in the same combined round.
  for(const entries of byKey.values())for(const e of entries){
    e.id=owners.get(e.q.id)===e.key?e.q.id:'distinct:'+JSON.stringify([e.bank.id,e.q.id,e.key]);
  }
  function join(ids,stats={},decisions=new Map()){
    const members=unique(ids).map(id=>byId.get(id)).filter(Boolean);
    const rows=new Map(),duplicates=new Set();
    for(const {list} of members)for(const source of list){
      let row=rows.get(source.key);
      if(!row){row={key:source.key,sources:[]};rows.set(row.key,row)}
      else duplicates.add(row.key);
      row.sources.push(source);
    }
    const questions=[],conflicts=[],wrong=[];
    let done=0;
    for(const row of rows.values()){
      const answers=new Set(row.sources.map(e=>e.answer));
      const chosen=decisions.get(row.key);
      const pick=row.sources.find(e=>e.token===chosen)||row.sources[0];
      const conflict=answers.size>1&&!row.sources.some(e=>e.token===chosen);
      // Preserve the id with progress when two formats describe the same item.
      const aliases=byKey.get(row.key);
      let id=pick.id;
      for(const a of aliases){
        if(a.answer!==pick.answer)continue;
        const entry=read(stats,a.id),old=read(stats,id);
        if(entry&&(!old||(entry.lastAt||0)>(old.lastAt||0)))id=a.id;
      }
      const state=read(stats,id);
      row.question=pick.q.id===id?pick.q:{...pick.q,id};
      row.active=active(state);
      if(state?.attempts>0)done++;
      if(row.active)wrong.push(row.question);
      if(conflict)conflicts.push(row);
      questions.push(row.question);
    }
    const key=members.length===1?members[0].bank.id:'collection:'+JSON.stringify(members.map(x=>x.bank.id).sort());
    return {id:key,questions,conflicts,done,wrong,duplicates:duplicates.size,total:questions.length,
      name:members.length===1?members[0].bank.name:members.length+' 份题库',missing:members.length!==unique(ids).length};
  }
  return {join,byId};
}
module.exports={unique,signature,answerKey,preferences,groupsFor,selection,checked,catalog};
