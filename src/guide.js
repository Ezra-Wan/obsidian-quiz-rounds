'use strict';

// The diagrams are drawn from fixed UI primitives. No note text, user answers,
// remote assets or vault APIs are needed for a practice run.
function drawLessonFrame(doc,lesson,step,choice) {
  const node=(parent,tag,attrs={},content)=>{
    const child=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))child.setAttribute(key,String(value));
    if(content!=null)child.textContent=content;
    if(parent)parent.appendChild(child);
    return child;
  };
  const W=360,H=190;
  const svg=node(null,'svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':step===4?lesson.action(choice):lesson.alt[step]});
  const ink='#f9d583',purple='#b9a4fc',fg='#e4e4e6',muted='#b0afb6';
  const rect=(x,y,w,h,fill,r=0,stroke='none')=>node(svg,'rect',{x,y,width:w,height:h,fill,rx:r,stroke});
  const text=(x,y,value,size=14,fill=fg,weight=450,anchor='start')=>
    node(svg,'text',{x,y,'font-size':size,fill,'font-weight':weight,'text-anchor':anchor},value);
  const line=(d,stroke=muted,width=1.7,fill='none',transform,opacity=1)=>
    node(svg,'path',{d,stroke,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',fill,opacity,...(transform?{transform}:{})});
  const icon=(x,y,path,color=muted,size=17,width=1.8)=>line(path,color,width,'none',`translate(${x} ${y}) scale(${size/24})`);
  const logo=(x,y,s)=>{
    icon(x,y,'M2.75 11.15 A9.3 9.3 0 1 0 11.33 2.72',purple,s,2.53);
    icon(x,y,'M9.1 8.3 V16.6 M9.1 13.97 C9.1 10.56 11.76 8.15 15.07 8.15',purple,s,2.92);
    node(svg,'circle',{cx:x+s*5.45/24,cy:y+s*5.4/24,r:s*1.64/24,fill:'#77d8b7'});
  };
  // A transparent opening in the scrim keeps the actual control legible.
  function spot(x,y,w,h,r=6,opacity=.47) {
    const d=`M0 0H360V190H0Z M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} ${-r} ${r}h${2*r-w}q${-r} 0 ${-r} ${-r}v${2*r-h}q0 ${-r} ${r} ${-r}Z`;
    node(svg,'path',{d,fill:'#050507','fill-opacity':opacity,'fill-rule':'evenodd'});
  }
  function ring(x,y,w,h,tilt=-7) {
    const transform=`translate(${x} ${y}) rotate(${tilt}) scale(${w/100} ${h/100})`;
    const nib=(d,width,opacity)=>line(d,ink,width,'none',transform,opacity).setAttribute('vector-effect','non-scaling-stroke');
    nib('M30 -44 C-15 -64 -56 -32 -50 8 C-44 57 21 62 45 25 C63 -5 39 -49 -12 -49',2.35,.97);
    nib('M-47 19 C-34 60 28 57 45 30 M-17 -46 C4 -51 32 -40 43 -22',1.2,.75);
  }
  function arrow(tail,head) {
    line(tail,ink,2.15);line(head,ink,2.65);
  }
  rect(0,0,W,H,'#202022');
  const {en,quiz}=lesson;
  if(step===0){
    rect(0,0,46,H,'#28282a');rect(45,0,1,H,'#3d3d40');
    rect(46,0,314,37,'#29292c');rect(46,36,314,1,'#3a3a3c');
    icon(14,11,'M4 4h16v16H4zM10 4v16',muted,18);
    icon(14,50,'M10 17a7 7 0 1 1 .01 0 M15 15l6 6',muted,18);
    icon(14,84,'M4 6h6l2 2h8v12H4zM4 11h16',muted,18);
    logo(11,116,24);
    icon(14,160,'M4 5v14l8-5 8 5V5Z',muted,18);
    icon(62,10,'M3 5c4-1 6 0 9 2 3-2 6-3 9-2v14c-3-1-6 0-9 2-3-2-6-3-9-2ZM12 7v14',muted,16);
    text(86,23,lesson.note,13);
    text(71,78,lesson.note,21,fg,650);
    text(72,110,lesson.question,en?12.3:14,fg,500);
    rect(72,126,quiz?160:200,6,'#504f56',3);
    rect(72,143,quiz?120:160,6,'#46464b',3);
    spot(6,111,34,34,8,.53);ring(23.5,128,41,43,-20);
    arrow('M133 164 Q97 170 53 139','M66 138 Q57 138 51 138 L58 150');
    line('M45 104l4 -7M52 110l9 -4',ink,2);
  }else if(step===1){
    logo(19,14,20);text(47,29,quiz?'Quiz':'Recall',15,fg,600);
    icon(318,15,'M6 9l6 6 6-6',muted,18);
    lesson.panel({rect,text,icon,line,fg,muted,purple});
    spot(293,82,31,34,7,.42);ring(309,99,45,45,9);
    arrow('M218 151 C247 155 264 149 290 122','M275 125 Q284 123 291 120 L289 134');
    line('M331 79l6 -7M336 88l9 -3',ink,2);
  }else{
    lesson.detail({rect,text,icon,line,spot,ring,arrow,fg,muted,purple,ink},step,choice);
  }
  return svg;
}

function quizLesson(layout) {
  const keys=['1234','QWER','ASDF'].includes(layout)?layout:'1234';
  const options=['金星','水星','地球','火星'];
  const question='离太阳最近的行星是？';
  return {
    quiz:true,keys,options,question,note:'行星小测',
    steps:['打开 Learn','开始练习','选一个答案','松开空格确认'],
    alt:['点击左侧的圆形 R，打开 Learn','点击选择题组右侧的三角形播放键','离太阳最近的行星是？点击选项，或按 '+keys.split('').join('、'),'按空格，或点击右下角的确认答案'],
    hints:['左侧栏的圆形 R','组名右侧的三角形','也可以按 '+keys.split('').join('、'),'还可以改选'],
    panel({rect,text,icon,fg,muted}){
      rect(22,43,74,28,'#343434',7);rect(24,45,35,24,'#4c4662',5);
      icon(33,48,'M3 6l2 2 4-5 M12 6h9 M3 15l2 2 4-5 M12 15h9','#ad99fc',17,2.15);
      icon(68,48,'M19 17H6a2.5 2.5 0 0 0 0 5h14M3.5 19.5v-15A2.5 2.5 0 0 1 6 2h13.5v15L18 19.5l1 2.5M9 7l5 5m0-5-5 5',muted,17,1.9);
      icon(300,48,'M5 12h14M12 5v14',muted,18,1.9);
      text(22,97,'行星小测',16,fg,600);text(235,97,'0 / 2',14,fg,500,'end');
      rect(22,108,213,6,'#4a4a4d',3);
      rect(259,84,65,30,'#38383c',6);
      icon(267,90,'M3 5h3m3 0h11M3 11h3m3 0h5M3 17h3m4 4 1-4 8-8 3 3-8 8z',fg,18);
      rect(294,84,30,30,'#8064d5',6);
      icon(300,90,'M6 4L19 12L6 20Z','#ffffff',18,2.7);
    },
    detail({rect,text,line,ring,spot,arrow,ink,fg,muted,purple},step,choice){
      const done=step===4;
      text(22,20,'单选题',12,purple,600);text(332,20,'‹    01 / 02    ›',12,muted,500,'end');
      text(22,42,question,16,'#fafafc',650);
      for(let i=0;i<4;i++){
        const y=56+i*22,h=20,picked=choice===i;
        const color=done&&i===1?'#74d5a6':done&&picked?'#f48988':picked?'#ac8bff':'#3b3b3f';
        rect(22,y,312,h,done&&i===1?'#1f392e':done&&picked?'#482924':picked?'#403655':'#2b2b2d',5,color);
        rect(31,y+(h-17)/2,19,17,picked&&!done?'#9473e3':'#45454b',3);
        text(40.5,y+h/2+4,keys[i],11.5,'#fff',600,'middle');
        text(61,y+h/2+4.7,options[i],13.5,fg,500);
        if(picked||(done&&i===1))text(311,y+h/2+5,done&&i!==1?'×':'✓',14,color,700);
      }
      if(done){
        text(23,168,'从太阳向外依次是水星、金星、地球、火星。',13,fg,500);
        return;
      }
      text(30,166,'不知道',12,muted);
      rect(207,148,124,29,step===3?'#805bd1':'#453959',6);
      text(220,167,'确认答案',13,step===3?'#fff':muted,550);
      rect(282,154,38,17,step===3?'#6042aa':'#40334c',4);
      text(301,166,'空格',11,step===3?'#fff':muted,450,'middle');
      if(step===2){
        spot(24,55,98,88,7,.39);
        line('M98 52 C74 48 34 47 23 58 C13 70 13 123 22 137 C34 152 96 149 114 141 C134 134 133 70 116 58 Q106 51 80 52',ink,2.15);
        line('M16 101 Q13 132 28 142 M92 148 Q111 147 121 139',ink,1.25);
        arrow('M248 85 Q209 109 146 105','M157 98 L144 105 Q151 110 157 112');
      }else{
        spot(206,147,126,31,7,.38);ring(269,162,150,45,-3);
        arrow('M125 139 Q141 161 189 161','M178 154 L190 161 L178 168');
      }
    },
    action:choice=>choice===1?'答对了，水星离太阳最近。':`你选了${options[choice]}。离太阳最近的是水星。`
  };
}

// One note can host multiple independent demos. Only the focused demo handles
// keys. Nothing is registered on the workspace, and no answer reaches storage.
function mountRoundsGuide(host,makeLesson){
  const doc=host.ownerDocument;
  const add=(parent,tag,name,label)=>{
    const item=doc.createElement(tag);
    item.className=name;
    if(label!=null)item.textContent=label;
    parent.appendChild(item);
    return item;
  };
  const root=add(host,'section','rounds-tutor');
  const button=(parent,name,label,fn)=>{
    const b=add(parent,'button',name,label);
    b.type='button';
    b.addEventListener('click',e=>{e.stopPropagation();fn()});
    return b;
  };
  let lesson,step=-1,choice=-1,held=false;
  function show(next,focus=true){
    if(next!==3)held=false;
    if(next===-1||step===-1)lesson=makeLesson();
    if(next<=2)choice=-1;
    if(next===3&&lesson.quiz&&choice<0)choice=1;
    step=next;
    const {en,quiz,steps,alt}=lesson;
    const title=en?'Review a question':quiz?'刷一道选择题':'背一道大题';
    root.replaceChildren();
    root.className='rounds-tutor'+(step>=0?' rt-active':'');
    root.lang=en?'en':'zh-CN';
    root.setAttribute('aria-label',title);
    const head=add(root,'div','rt-head');
    if(step<0){
      add(head,'strong','rt-title',title);
      const start=button(head,'rt-start',en?'Try it':'跟着做',()=>show(0));
      const board=add(root,'div','rt-board');
      steps.forEach((label,index)=>{
        const tile=button(board,'rt-tile',null,()=>show(index));
        tile.setAttribute('aria-label',(en?'Practice step ':'试一试，第 ')+(index+1)+(en?' · ':' 步，')+alt[index]);
        tile.appendChild(drawLessonFrame(doc,lesson,index,index===3?1:-1));
        const caption=add(tile,'span','rt-caption');
        add(caption,'span','rt-number','0'+(index+1));
        add(caption,'span','rt-caption-text',label);
      });
      if(focus)start.focus({preventScroll:true});
      return;
    }
    const end=step===4;
    const heading=add(head,'strong','rt-title',end?title:steps[step]);
    heading.setAttribute('aria-live','polite');
    if(!end)add(head,'span','rt-page',`${step+1} / 4`);
    const leave=button(head,'rt-exit','×',()=>show(-1));
    leave.setAttribute('aria-label',en?'Exit tutorial':'退出演示');
    leave.title=leave.getAttribute('aria-label')+' (Esc)';
    const scene=add(root,'div','rt-scene');
    scene.appendChild(drawLessonFrame(doc,lesson,step,choice));
    const foot=add(root,'div','rt-foot');
    const status=add(foot,'span','rt-status',end?lesson.action(choice):lesson.hints[step]);
    status.setAttribute('role','status');
    scene.scrollIntoView?.({block:'nearest',inline:'nearest'});
    if(end){
      const replay=button(foot,'rt-start',en?'Replay':'再来一次',()=>show(0));
      replay.focus({preventScroll:true});
      return;
    }
    const back=button(foot,'rt-back',step===0?(en?'Overview':'图解'):(en?'Back':'上一步'),()=>show(step-1));
    back.setAttribute('aria-label',back.textContent);
    const target=(x,y,w,h,label,fn,primary=true)=>{
      const b=button(scene,'rt-target',null,fn);
      b.setAttribute('aria-label',label);
      b.style.left=x/3.6+'%';b.style.top=y/1.9+'%';
      b.style.width=w/3.6+'%';b.style.height=h/1.9+'%';
      if(primary){
        b.className+=' rt-circled';
        b.focus({preventScroll:true});
      }
      return b;
    };
    const nextStep=()=>show(step+1);
    if(step===0)target(1,106,45,45,alt[0],nextStep);
    else if(step===1)target(289,78,42,42,alt[1],nextStep);
    else if(quiz){
      if(step===2){
        scene.tabIndex=-1;
        scene.setAttribute('role','group');
        scene.setAttribute('aria-label',alt[2]);
        scene.focus({preventScroll:true});
      }
      lesson.options.forEach((label,i)=>{
        const row=target(22,55+i*22,312,22,lesson.keys[i]+' '+label,()=>choose(i),false);
        row.setAttribute('aria-pressed',String(choice===i));
        row.setAttribute('aria-keyshortcuts',lesson.keys[i]);
      });
      if(step===3)target(200,144,139,40,'确认答案',nextStep).setAttribute('aria-keyshortcuts','Space');
    }else if(step===2)target(23,94,309,45,alt[2],nextStep);
    else target(249,44,34,38,alt[3],nextStep);
  }
  function choose(i){choice=i;show(3)}
  const external=e=>e.defaultPrevented||e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey;
  root.addEventListener('compositionstart',()=>{held=false});
  root.addEventListener('focusout',e=>{if(e.relatedTarget&&!root.contains(e.relatedTarget))held=false});
  root.addEventListener('keyup',e=>{
    if(!held||e.key!==' ')return;
    held=false;
    if(external(e)||doc.hidden||doc.hasFocus?.()===false)return;
    e.preventDefault();e.stopPropagation();
    if(step===3&&lesson.quiz)show(4);
  });
  root.addEventListener('keydown',event=>{
    if(step<0||external(event)||event.key==='Tab'){held=false;return}
    let apply;
    if(event.key==='Escape')apply=()=>show(-1);
    else if(step<4&&event.key==='ArrowLeft')apply=()=>show(step-1);
    else if(lesson.quiz&&(step===2||step===3)){
      if(event.key===' '&&(event.target.classList.contains('rt-scene')||event.target.classList.contains('rt-target'))){
        event.preventDefault();event.stopPropagation();
        if(!event.repeat)held=true;
        return;
      }
      const i=lesson.keys.indexOf(event.key.toUpperCase());
      if(i>=0&&event.key.length===1)apply=()=>choose(i);
    }
    if(!apply)return;
    event.preventDefault();
    event.stopPropagation();
    if(!event.repeat)apply();
  });
  show(-1,false);
}

function registerQuizGuide(plugin){
  plugin.registerMarkdownCodeBlockProcessor?.('quiz-rounds-guide',(source,host)=>{
    if(source.trim()){
      const pre=host.ownerDocument.createElement('pre');
      pre.textContent=source;
      host.appendChild(pre);
      return;
    }
    mountRoundsGuide(host,()=>quizLesson(plugin.study.keyboardLayout()));
  });
}
module.exports={registerQuizGuide};
