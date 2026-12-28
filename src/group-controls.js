'use strict';
const {setIcon}=require('obsidian');
const {studyTools}=require('./study-area');
function el(parent,cls,text,tag="div"){
 const e=parent.ownerDocument.createElement(tag);e.className=cls
 if(text!=null)e.textContent=text
 parent.appendChild(e);return e
}
function labelOf(path){return path.split("/").pop().replace(/\.md$/i,"")}
function keyboardButton(p,css,title,click){
 const b=el(p,css,title,"button");b.type="button"
 b.onclick=e=>{e.preventDefault();e.stopPropagation();click(e)}
 return b
}
function getField(p,title,placeholder){
 const field=el(p,"xr-field",null,"input")
 field.type="text";field.placeholder=placeholder;field.autocomplete="off";field.setAttribute("aria-label",title)
 return field
}

// Shared Learn group controls. Each plugin can run alone.
function noteTree(notes){
 const root={path:"",folders:new Map(),children:[],all:[]}
 for(const note of notes){
  const names=note.path.split("/");names.pop()
  let node=root
  node.all.push(note)
  for(const name of names){
   if(!node.folders.has(name))node.folders.set(name,{name,path:node.path+name+"/",folders:new Map(),children:[],all:[]})
   node=node.folders.get(name)
   node.all.push(note)
  }
  node.children.push(note)
 }
 return root
}
function chooseNotes(rows,selected,on){
 for(const {path} of rows)if(on)selected.add(path);else selected.delete(path)
}
function noteSelection(box,rows,selected){
 const n=rows.reduce((sum,c)=>sum+Number(selected.has(c.path)),0)
 box.disabled=!rows.length
 box.checked=!!n&&n===rows.length
 box.indeterminate=n>0&&n<rows.length
 box.setAttribute("aria-checked",box.indeterminate?"mixed":String(box.checked))
 return n
}

function studyNextName(groups,t){
 const names=new Set(groups.map(g=>g.name.trim()))
 const digits='一二三四五六七八九'
 for(let n=1;;n++){
  const ones=digits[n%10-1]||''
  const number=n<10?ones:n<100?(n<20?'':digits[Math.floor(n/10)-1])+'十'+ones:String(n)
  const name=t("组"+number,"Group "+n)
  if(!names.has(name))return name
 }
}

// Management is attached to the whole row, not just its label. Keyboard
// users can open the same menu on the group name with Shift+F10.
function studyRowMenu(row,Menu,items){
 if(!Menu||!items?.length)return
 function show(e,key=false){
  e.preventDefault();e.stopPropagation()
  const menu=new Menu()
  for(const [name,icon,run,danger] of items){
   menu.addItem(item=>{
    item.setTitle(name).setIcon(icon).onClick(()=>{if(row.isConnected!==false)run()})
    if(danger)item.setWarning?.(true)
   })
  }
  if(key&&menu.showAtPosition&&row.getBoundingClientRect){
   const rect=row.getBoundingClientRect()
   menu.showAtPosition({x:rect.left+12,y:rect.bottom},row.ownerDocument)
  }else menu.showAtMouseEvent(e)
 }
 row.oncontextmenu=e=>show(e)
 row.onkeydown=e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10"))show(e,true)}
}

// Two stable work modes. The thumb follows the pointer, while the rows
// only change after release. A cancelled drag leaves the previous mode.
function studyGroupHead(ui,{labels,icons,caption,createTitle,create,filtered,change}){
 const head=ui.section(caption)
 head.replaceChildren()
 const rail=ui.el(head,"sv-mode")
 rail.setAttribute("role","radiogroup")
 rail.setAttribute("aria-label",caption)
 const thumb=ui.el(rail,"sv-mode-thumb",null,"span")
 thumb.setAttribute("aria-hidden","true")
 const buttons=labels.map((text,i)=>{
  const button=ui.button(rail,"sv-action sv-mode-option",null,e=>{
   if(suppress&&e.detail){suppress=false;return}
   select(i)
  },icons[i])
  button.setAttribute("role","radio")
  button.setAttribute("aria-label",text);button.title=text
  button.onkeydown=e=>{
   if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
   const dir=rail.ownerDocument.defaultView?.getComputedStyle?.(rail)?.direction==="rtl"?-1:1
   const key=e.key
   const index=key==="Home"?0:key==="End"?1:key==="ArrowRight"||key==="ArrowDown"?(i+dir+2)%2:
    key==="ArrowLeft"||key==="ArrowUp"?(i-dir+2)%2:null
   if(index==null)return
   e.preventDefault();e.stopPropagation()
   select(index)
   buttons[index].focus({preventScroll:true})
  }
  return button
 })
 let index=filtered?1:0,drag=null,suppress=false
 function paint(){
  rail.setAttribute("data-side",index?"second":"first")
  for(let i=0;i<buttons.length;i++){
   buttons[i].setAttribute("aria-checked",String(i===index))
   buttons[i].tabIndex=i===index?0:-1
  }
 }
 function select(next){
  if(next===index)return
  index=next;paint();change(!!index)
 }
 function position(e){
  const bounds=rail.getBoundingClientRect()
  const x=(e.clientX-bounds.left)/bounds.width
  const rtl=rail.ownerDocument.defaultView?.getComputedStyle?.(rail)?.direction==="rtl"
  return Math.max(0,Math.min(1,((rtl?1-x:x)-.25)*2))
 }
 rail.onpointerdown=e=>{
  if(e.button!==0||e.isPrimary===false||drag)return
  suppress=false;drag={id:e.pointerId,x:e.clientX,y:e.clientY,slid:false}
  try{e.target.setPointerCapture(e.pointerId)}catch{}
 }
 rail.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return
  if(!drag.slid&&Math.abs(e.clientX-drag.x)<4)return
  drag.slid=true;rail.classList.add("is-sliding")
  thumb.style.setProperty("--sv-slide",String(position(e)))
 }
 function release(e,cancel){
  if(!drag||drag.id!==e.pointerId)return
  const moved=drag.slid
  drag=null;rail.classList.remove("is-sliding")
  thumb.style.removeProperty("--sv-slide")
  if(!moved)return
  suppress=true
  const r=rail.getBoundingClientRect()
  if(!cancel&&e.clientY>=r.top-12&&e.clientY<=r.bottom+12)select(position(e)>=.5?1:0)
 }
 rail.onpointerup=e=>release(e,false)
 rail.onpointercancel=rail.onlostpointercapture=e=>release(e,true)
 paint()
 const add=ui.button(head,"sv-action sv-tail",null,create,"plus")
 add.setAttribute("aria-label",createTitle);add.title=createTitle
 return add
}

function studyGroupRow(list,options){
 const {Menu,setIcon,group,review,done,total,edit,editTitle,context,details,go,goTitle,enabled,metric}=options
 const row=studyTools(list,setIcon).el(list,"sv-group-row")
 row.setAttribute("data-group-id",group.id)
 row.setAttribute("aria-label",group.name)
 row.setAttribute("role","group")
 const ui=studyTools(row,setIcon)
 const track=ui.progress(group.name,done,total,edit,editTitle+" · "+group.name,review,
  {...details,group:true})
 studyRowMenu(row,Menu,context)
 const actions=ui.operations(track)
 ui.symbol(actions,"list-edit",editTitle,edit,"sv-manage")
 const launch=ui.symbol(actions,review?"shuffle":"play",goTitle,go,review?"sv-go":"sv-go sv-primary")
 launch.disabled=enabled==null?!total:!enabled
 const ratio=total?100*done/total:0
 const rounded=Math.round(ratio*10)/10
 const percent=done&&rounded===0?"<0.1":done<total&&rounded===100?">99.9":String(rounded)
 const description=total?metric+" "+percent+"% · "+done+" / "+total:options.empty
 track.title=description
 track.setAttribute("aria-valuenow",String(rounded))
 track.setAttribute("aria-valuetext",description)
 const count=row.querySelector(".sv-count")
 if(count){
  if(options.quantity!=null)count.textContent=String(options.quantity)
  count.title=options.quantity!=null?"":description+(details?.label?" · "+details.label:"")
  count.setAttribute("aria-label",group.name+" · "+(options.quantity!=null?details.label+" · "+options.quantity:count.title))
 }
 if(options.solid){
  // The number carries the result. The bar keeps the same geometry but
  // must never announce a fictitious 100% to users or assistive software.
  track.title="";track.tabIndex=-1;track.setAttribute("aria-hidden","true")
  for(const key of ["role","aria-label","aria-valuenow","aria-valuetext"])track.removeAttribute?.(key)
  track.classList.add("sv-solid")
  track.querySelector(".sv-fill").style.width="100%"
 }
 return {row,track,ui,actions}
}

// Changing a mark or answering a question must not scroll a long list back
// to the first group. Only a newly created group needs to be brought into view.
function studyListScroll(list,top,reveal){
 list.scrollTop=top||0
 if(reveal==null)return
 const row=Array.from(list.children).find(node=>node.getAttribute?.("data-group-id")===String(reveal))
 if(!row)return
 const bottom=row.offsetTop+row.offsetHeight
 if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight
 else if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop
}

function studyGroupEditor(dialog,model){
 const {deck,notes,selected,counts,t,title,groupLabel,groups,commitGroup,addDeletion,missingIn,recover,seed,focus}=model
 const root=dialog.contentEl
 dialog.setTitle(title)
 dialog.modalEl.classList.add("sv-group-modal")
 root.classList.add("sv-group-editor")
 const automatic=studyNextName(groups,t)
 const field=getField(root,groupLabel,t("组名，例如 自然科学","Group name, e.g. Biology"))
 field.classList.add("xr-group-name");field.value=deck?.name||""
 field.maxLength=Math.max(80,field.value.length)
 const error=el(root,"xr-validation");error.setAttribute("role","alert");error.hidden=true
 const head=el(root,"xr-tools")
 const filter=getField(head,t("搜索笔记","Search notes"),t("搜索笔记或文件夹","Search notes or folders"));filter.type="search"
 const only=keyboardButton(head,"xr-filter",t("已选","Selected"),()=>{chosen=!chosen;draw()})
 only.setAttribute("aria-pressed","false")
 const selection=el(head,"xr-bulk",null,"label")
 const bulk=el(selection,"",null,"input");bulk.type="checkbox"
 const bulkName=el(selection,"",t("全选","All"),"span")
 bulk.onchange=()=>{chooseNotes(visible,selected,bulk.checked);refresh()}
 const list=el(root,"xr-note-list")
 list.setAttribute("role","group");list.setAttribute("aria-label",t("选择笔记","Choose notes"))
 const footer=el(root,"xr-actions")
 const tally=el(footer,"xr-tally");tally.setAttribute("aria-live","polite")
 const actions=el(footer,"xr-action-buttons")
 if(deck)addDeletion?.(deck,actions,footer)
 keyboardButton(actions,"xr-cancel",t("取消","Cancel"),()=>dialog.close())
 const commit=()=>{
  const name=field.value.trim()||(deck?"":automatic)
  let msg=""
  if(!name)msg=t("请填写组名","Enter a group name.")
  else if(model.reserved?.includes(name))msg=t("这个名称已保留，请换一个名字。","Choose another name.")
  else if(groups.some(g=>g.id!==deck?.id&&g.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase()))msg=t("已有同名组，请换一个名字。","This name is already in use.")
  if(msg){error.textContent=msg;error.hidden=false;field.focus();return}
  const result=commitGroup(name,selected)
  if(result){error.textContent=result;error.hidden=false;return}
  dialog.close()
 }
 const save=keyboardButton(actions,"mod-cta xr-save",deck?t("保存","Save"):t("创建","Create"),commit)
 if(!deck){
  const label=()=>{save.textContent=field.value.trim()?t("创建","Create"):t("创建「"+automatic+"」","Create “"+automatic+"”")}
  field.addEventListener("input",label)
  label()
 }
 let visible=[],chosen=false
 const update=()=>{
  const n=[...selected].reduce((sum,path)=>sum+(counts.get(path)||0),0)
  tally.textContent=t("已选 "+selected.size+" 篇 · "+n+" 题",selected.size+" selected · "+n+(n===1?" question":" questions"))
  only.setAttribute("aria-pressed",String(chosen))
  updateBoxes()
 }
 const folded=new Set(),expanded=new Set()
 let controls=[],boxes=[]
 function updateBoxes(){
  noteSelection(bulk,visible,selected)
  bulkName.textContent=filter.value.trim()?t("全选结果","All results"):t("全选","All")
  for(const [box,rows,text] of controls)text.textContent=noteSelection(box,rows,selected)+" / "+rows.length
  for(const [box,note] of boxes)box.checked=selected.has(note.path)
 }
 function refresh(){
  if(chosen)draw()
  else update()
 }
 function renderTree(host,node,term){
  for(const branch of node.folders.values()){
   const line=el(host,"xr-note xr-folder-line")
   const arrow=keyboardButton(line,"xr-folder-arrow","",()=>show(children.hidden,true))
   const label=el(line,"xr-folder-label",null,"label")
   const check=el(label,"",null,"input")
   check.type="checkbox";check.dataset.folder=branch.path
   check.setAttribute("aria-label",t("选择文件夹 ","Select folder ")+branch.path)
   el(label,"xr-note-title",branch.name,"span")
   const count=el(label,"xr-note-stat",null,"span")
   controls.push([check,branch.all,count])
   check.onchange=()=>{chooseNotes(branch.all,selected,check.checked);refresh()}
   const children=el(host,"xr-folder-children")
   children.setAttribute("role","group");children.setAttribute("aria-label",branch.path)
   function show(open,remember){
    children.hidden=!open
    if(remember&&open){folded.delete(branch.path);expanded.add(branch.path)}
    else if(remember){folded.add(branch.path);expanded.delete(branch.path)}
    arrow.setAttribute("aria-expanded",String(open))
    arrow.setAttribute("aria-label",(open?t("收起 ","Collapse "):t("展开 ","Expand "))+branch.path)
    if(setIcon)setIcon(arrow,open?"chevron-down":"chevron-right")
    else arrow.textContent=open?"▾":"▸"
   }
   const open=!!term||chosen||expanded.has(branch.path)||!folded.has(branch.path)&&
    (notes.length<=40||branch.all.some(c=>selected.has(c.path)))
   show(open)
   renderTree(children,branch,term)
  }
  for(const c of node.children){
   const label=el(host,"xr-note xr-leaf",null,"label");label.title=c.path
   const box=el(label,"",null,"input");box.type="checkbox";box.dataset.note=c.path
   box.setAttribute("aria-label",c.path);boxes.push([box,c])
   el(el(label,"xr-note-text",null,"span"),"xr-note-title",labelOf(c.path),"span")
   const count=counts.get(c.path)
   el(label,"xr-note-stat",count+t(" 题",count===1?" question":" questions"),"span")
   box.onchange=()=>{chooseNotes([c],selected,box.checked);refresh()}
  }
 }
 const draw=()=>{
  const term=filter.value.trim().toLowerCase()
  visible=notes.filter(c=>(!chosen||selected.has(c.path))&&c.path.toLowerCase().includes(term))
  controls=[];boxes=[]
  list.replaceChildren()
  const missing=deck?(missingIn?.(deck.id)||[]).filter(c=>c.path.toLowerCase().includes(term)):[]
  for(const lost of missing){
   keyboardButton(list,"xr-pick-row xr-lost-row",lost.path+t(" · 找不到文件"," · File not found"),()=>{
    recover(lost,(path,count)=>{
     if(path){
      selected.add(path)
      counts.set(path,count)
     }
     draw()
    })
   })
  }
  if(!visible.length&&!missing.length)el(list,"xr-empty",!notes.length?t("还没有可加入的笔记","No notes available yet"):term?t("没有匹配的笔记","No matching notes"):t("还没有选中笔记","No notes selected"))
  renderTree(list,noteTree(visible),term)
  update()
 }
 field.oninput=()=>{error.hidden=true}
 field.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&!footer.hidden){e.preventDefault();commit()}}
 filter.oninput=()=>{draw();list.scrollTop=0}
 filter.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing&&!e.ctrlKey&&!e.metaKey){e.preventDefault();list.querySelector("input[data-note]")?.click()}}
 root.addEventListener("keydown",e=>{
  if(!root.classList.contains("xr-recovering")&&(e.ctrlKey||e.metaKey)&&e.key==="Enter"&&!e.isComposing&&!e.defaultPrevented&&!footer.hidden){
   e.preventDefault();commit()
  }
 })
 draw()
 if(focus==="delete"){root.querySelector(".xr-remove")?.click();return}
 if(focus==="notes")filter.focus()
 else {field.focus();if(deck)field.select()}
 if(seed){
  const anchor=list.querySelector("input[data-note]:checked")
  if(anchor)root.ownerDocument.defaultView.requestAnimationFrame(()=>{
   if(anchor.isConnected)anchor.closest(".xr-note")?.scrollIntoView?.({block:"center",behavior:"instant"})
  })
 }
}
// End shared Learn group controls.
module.exports={studyGroupEditor,studyGroupHead,studyGroupRow,studyListScroll};
