'use strict';
const {mediaParts}=require('./media');
const {stripNumber,legacyIdText}=require('./numbering');

// The display text stays as written. Only identity matching ignores whitespace,
// list formatting, answer changes and option order.
function identity(stem, options) {
  const norm = text => text.normalize('NFKC').replace(/\s+/gu, '');
  const key = JSON.stringify([norm(stem), ...options.map(norm).sort()]);
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i=0; i<key.length; i++) {
    a = Math.imul(a ^ key.charCodeAt(i), 16777619);
    b = Math.imul(b ^ key.charCodeAt(key.length - i - 1), 0x5bd1e995);
  }
  const hex = x => (x >>> 0).toString(16).padStart(8, '0');
  return 'md-auto-' + hex(a) + hex(b);
}

const choiceLine=/^(?:[-+*]\s+)?([A-Za-zＡ-Ｚａ-ｚ])(?:\s*[.．、)）:：]\s*|\s+)(.*)$/s;
const answerLine=/^(?:参考|正确)?答案\s*[:：]\s*(.*)$/;
const explanationLine=/^(?:(?:答案)?解析\s*[:：]|【(?:答案)?解析】\s*[:：]?|(\*\*|__)(?:【(?:答案)?解析】|(?:答案)?解析)\s*[:：]?\1\s*[:：]?)\s*(.*)$/;
const divider=/^(?:-{3,}|\*{3,}|_{3,})$/;
const codeFence=/^(\x60{3,}|~{3,})/;

// Markers are control lines, never substrings of prose or code samples.
// Mask non-content with null, not a blank line: a partial question may not
// borrow a choice, an answer or an explanation across a structural boundary.
const quizTag=/^<!--\s*(\/?)\s*quiz\s*-->$/i;
function quizRegions(lines) {
  const ranges=[],errors=[];
  let yaml=false, fence='',comment='',marked=false,depth=0,start=0,nested=false;
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(i===0 && line==='---')yaml=true;
    if(yaml){
      if(i>0 && (line==='---'||line==='...'))yaml=false;
      lines[i]=null;continue;
    }
    if(fence){
      if(line.length>=fence.length && line.split('').every(ch=>ch===fence[0]))fence='';
      lines[i]=null;continue;
    }
    if(comment){
      // A literal quiz marker inside a comment example is not its closing line.
      if(line.includes(comment)&&!quizTag.test(line))comment='';
      lines[i]=null;continue;
    }
    const code=codeFence.exec(line);
    if(code){fence=code[1];lines[i]=null;continue}
    const tag=quizTag.exec(line);
    if(!tag){
      const open=line.startsWith('<!--')?'<!--':line.startsWith('%%')?'%%':'';
      if(open){
        const close=open==='%%'?'%%':'-->';
        if(!line.includes(close,open.length))comment=close;
        lines[i]=null;
      }
      continue;
    }
    marked=true;lines[i]=null;
    if(!tag[1]){
      if(depth++===0){start=i;nested=false}
      else if(!nested){errors.push({line:i+1,reason:'quiz 标记不能嵌套'});nested=true}
    }else if(!depth){
      errors.push({line:i+1,reason:'缺少 <!-- quiz -->'});
    }else if(--depth===0&&!nested){
      ranges.push([start+1,i]);
    }
  }
  if(depth&&!nested)errors.push({line:start+1,reason:'缺少 <!-- /quiz -->'});
  // Even a stray closing marker opts out of whole-note recognition.
  if(!marked)ranges.push([0,lines.length]);
  return {ranges,marked,errors};
}

// Read a complete display formula before looking for more option labels.
// A broken equation cannot absorb a later question or cross a quiz boundary.
const oddMath=line=>line.includes('$$')&&(line.match(/(?<!\\)\$\$/g)||[]).length%2===1;
function endMath(lines,n,end){
  if(!oddMath(lines[n]))return n;
  for(let i=n+1;i<end;i++){
    const line=lines[i];
    if(line===null||divider.test(line)||answerLine.test(line)||explanationLine.test(line))break;
    if(oddMath(line))return i;
  }
  return n;
}
function mediaLine(line){
  if(!/^(?:!\[|\$)/.test(line))return false;
  const parts=mediaParts(line);
  return parts.length>0&&parts.every(p=>p.type!=='text'||!p.raw.trim());
}
const appendLine=(before,text)=>before?before+'\n'+text:text;

// An explanation may itself compare A. and B. Scan a run of choices only
// from a possible stem, and accept that boundary only if an answer follows.
function startsQuestion(lines,n,end) {
  if (choiceLine.test(lines[n])) return false;
  let count=0;
  for (let i=endMath(lines,n,end)+1;i<end;i++){
    let line=lines[i];
    if (line===null||divider.test(line))break;
    if (!line)continue;
    const to=endMath(lines,i,end);
    if(to>i){line=lines.slice(i,to+1).join('\n');i=to}
    if(mediaLine(line))continue;
    if(!choiceLine.test(line))return count>0&&answerLine.test(line);
    count++;
  }
  return false;
}

function readExplanation(raw,lines,start,first,end,marked) {
  const parts=first?[first]:[];
  let i=start+1, blank=false;
  for (;i<end;i++) {
    const line=lines[i];
    if (line===null || divider.test(line))break;
    if (!line){blank=true;continue}
    // Separate unrelated prose after a blank line. Indented and quoted
    // paragraphs explicitly continue the explanation.
    if (!marked && blank && !/^[\s>]/.test(raw[i])) break;
    if ((!marked && /^#{1,6}\s+/.test(line)) ||
        answerLine.test(line) || explanationLine.test(line) || startsQuestion(lines,i,end)) break;
    if (blank && parts.length) parts.push('');
    blank=false;
    parts.push(raw[i].replace(/^\s*(?:>[ \t]?)+/, '').trimEnd());
  }
  return {text:parts.join('\n').trim(),end:i-1};
}

function parseMarkdown(text, path='') {
  const questions=[];
  let skipped=0, stem='', idStem='', id='', options=new Map(), invalid=false, last=null, lastKey='', afterDiagram=false;
  function reset() {
    stem=''; idStem=''; id=''; options=new Map(); invalid=false; last=null; lastKey=''; afterDiagram=false;
  }
  function discard() {
    last=null;
    if (options.size || invalid) skipped++;
    reset();
  }
  function finish(answer) {
    last=null;
    const labels=answer.normalize('NFKC').toUpperCase().replace(/[\s、,;，；/]+/gu,'');
    const keys=[...options.keys()];
    const correct=Array.from(labels, label=>keys.indexOf(label));
    const contiguous=keys.every((_,i)=>options.has(String.fromCharCode(65+i)));
    if (invalid || !stem || options.size<2 || [...options.values()].some(v=>!v) || !contiguous || !labels ||
      correct.includes(-1) || new Set(correct).size!==correct.length) {
      skipped++;
      reset();
      return;
    }
    const choices=[...options.values()];
    const q={
      id:id ? 'md-id-'+id : identity(idStem||stem,choices),
      stem, options:choices, correct:correct.sort((a,b)=>a-b),
      multiple:correct.length>1, explanation:'', path
    };
    questions.push(q);
    reset(); last=q;
  }
  const raw=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
  const lines=raw.map(s=>s.trim().replace(/^(?:>\s*)+/,''));
  const {ranges,marked,errors}=quizRegions(lines);
  for(const [start,end] of ranges){
    for(let n=start;n<end;n++){
      let line=lines[n];
      if (line===null || divider.test(line)) {discard();continue}
      if (!line) continue;
      const answer=answerLine.exec(line);
      if (answer) {finish(answer[1]);continue}
      const explanation=explanationLine.exec(line);
      if (explanation) {
        if (last) {
          const block=readExplanation(raw,lines,n,explanation[2],end,marked);
          last.explanation=block.text;
          n=block.end;
          last=null;
        }
        continue;
      }
      const to=endMath(lines,n,end);
      if(to>n){line=lines.slice(n,to+1).join('\n');n=to}
      // A media-only line belongs to the preceding stem or last option.
      // This also supports "A." followed by just an image or a formula.
      if((stem||lastKey)&&mediaLine(line)){
        if(lastKey)options.set(lastKey,appendLine(options.get(lastKey),line));
        else {
          stem=appendLine(stem,line);
          idStem=appendLine(idStem,line);
          afterDiagram=true;
        }
        continue;
      }
      // Inside a quiz, Q: at the start of a question is an optional stem prefix.
      const prompt=marked&&!options.size&&/^Q[:：]\s*\S/.test(line);
      const choice=prompt?null:choiceLine.exec(line);
      if (choice) {
        const key=choice[1].normalize('NFKC').toUpperCase();
        const value=choice[2].trim();
        if (options.has(key)) invalid=true;
        options.set(key,value);
        lastKey=key;
        last=null;
        continue;
      }
      // Preserve "given … / diagram / what is …?". A new heading,
      // numbered question or explicit Q: still starts a different prompt.
      // Retain the original diagram boundary so existing auto IDs do not
      // absorb a separate preceding illustration when a number is ambiguous.
      const follow=afterDiagram&&!options.size&&!prompt&&!/^(?:#{1,6}\s+|\d+\s*[.．、)）])/.test(line);
      if(!follow)discard();
      const plain=(prompt?line.slice(2).trimStart():line).replace(/^#{1,6}\s+/, '').trim();
      const tag=/\s+\^([\p{L}\p{N}_-]+)$/u.exec(plain);
      if (tag) id=tag[1];
      const original=(tag ? plain.slice(0,tag.index) : plain).trim();
      const fragment=stripNumber(original);
      stem=appendLine(stem,fragment);
      idStem=appendLine(idStem,legacyIdText(original));
      afterDiagram=mediaLine(fragment)||(/!\[|\$\$/.test(fragment)&&
        mediaParts(fragment).some(p=>p.type==='image'||p.display));
    }
    discard();
  }
  if(errors.length)return {questions,skipped:skipped+errors.length,markerErrors:errors};
  return {questions, skipped};
}
module.exports={parseMarkdown};
