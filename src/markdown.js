'use strict';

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

const choiceLine=/^(?:[-+*]\s+)?([A-Za-zＡ-Ｚａ-ｚ])(?:\s*[.．、)）:：]\s*|\s+)(.*)$/;
const answerLine=/^(?:参考|正确)?答案\s*[:：]\s*(.*)$/;
const explanationLine=/^(?:(?:答案)?解析\s*[:：]|【(?:答案)?解析】\s*[:：]?|(\*\*|__)(?:【(?:答案)?解析】|(?:答案)?解析)\s*[:：]?\1\s*[:：]?)\s*(.*)$/;
const divider=/^(?:-{3,}|\*{3,}|_{3,})$/;
const codeFence=/^(\x60{3,}|~{3,})/;

// An explanation may itself compare A. and B. Scan a run of choices only
// from a possible stem, and accept that boundary only if an answer follows.
function startsQuestion(lines,n) {
  if (choiceLine.test(lines[n])) return false;
  let count=0;
  for (let i=n+1;i<lines.length;i++){
    const line=lines[i];
    if (!line) continue;
    if (!choiceLine.test(line)) return count>0 && answerLine.test(line);
    count++;
  }
  return false;
}

function readExplanation(raw,lines,start,first) {
  const parts=first?[first]:[];
  let i=start+1, blank=false;
  for (;i<lines.length;i++) {
    const line=lines[i];
    if (!line){blank=true;continue}
    // Separate unrelated prose after a blank line. Indented and quoted
    // paragraphs explicitly continue the explanation.
    if (blank && !/^[\s>]/.test(raw[i])) break;
    if (/^#{1,6}\s+/.test(line) || divider.test(line) || codeFence.test(line) ||
        answerLine.test(line) || explanationLine.test(line) || startsQuestion(lines,i)) break;
    if (blank && parts.length) parts.push('');
    blank=false;
    parts.push(raw[i].replace(/^\s*(?:>[ \t]?)+/, '').trimEnd());
  }
  return {text:parts.join('\n').trim(),end:i-1};
}

function parseMarkdown(text, path='') {
  const questions=[];
  let skipped=0, stem='', id='', options=new Map(), invalid=false, last=null;
  let fence='', header=false;
  function reset() {
    stem=''; id=''; options=new Map(); invalid=false; last=null;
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
    if (invalid || !stem || options.size<2 || !contiguous || !labels ||
      correct.includes(-1) || new Set(correct).size!==correct.length) {
      skipped++;
      reset();
      return;
    }
    const choices=[...options.values()];
    const q={
      id:id ? 'md-id-'+id : identity(stem,choices),
      stem, options:choices, correct:correct.sort((a,b)=>a-b),
      multiple:correct.length>1, explanation:'', path
    };
    questions.push(q);
    reset(); last=q;
  }
  const raw=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
  const lines=raw.map(s=>s.trim().replace(/^(?:>\s*)+/,''));
  for (let n=0;n<lines.length;n++) {
    const line=lines[n];
    if (n===0 && line==='---') {header=true;continue}
    if (header) { if (line==='---'||line==='...') header=false; continue }
    if (fence) {
      if(line.length>=fence.length && line.split('').every(ch=>ch===fence[0])) fence='';
      continue;
    }
    const start=codeFence.exec(line);
    if (start) { discard(); fence=start[1]; continue }
    if (!line) continue;
    if (divider.test(line)) {discard();continue}
    const answer=answerLine.exec(line);
    if (answer) {finish(answer[1]);continue}
    const explanation=explanationLine.exec(line);
    if (explanation) {
      if (last) {
        const block=readExplanation(raw,lines,n,explanation[2]);
        last.explanation=block.text;
        n=block.end;
        last=null;
      }
      continue;
    }
    const choice=choiceLine.exec(line);
    if (choice) {
      const key=choice[1].normalize('NFKC').toUpperCase();
      const value=choice[2].trim();
      if (!value || options.has(key)) invalid=true;
      options.set(key,value);
      last=null;
      continue;
    }
    // A new stem cannot inherit options from an unfinished question.
    discard();
    const plain=line.replace(/^#{1,6}\s+/, '').replace(/^\d+\s*[.．、)）]\s*/, '').trim();
    const tag=/\s+\^([\p{L}\p{N}_-]+)$/u.exec(plain);
    if (tag) id=tag[1];
    stem=(tag ? plain.slice(0,tag.index) : plain).trim();
  }
  discard();
  return {questions, skipped};
}
module.exports={parseMarkdown};
