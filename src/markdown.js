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

function parseMarkdown(text, path='') {
  const questions=[];
  let skipped=0, stem='', id='', options=new Map(), invalid=false, last=null;
  let fence='', header=false;
  function reset() {
    stem=''; id=''; options=new Map(); invalid=false; last=null;
  }
  function discard() {
    if (options.size || invalid) skipped++;
    reset();
  }
  function finish(answer) {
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
  const lines=text.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
  for (let n=0;n<lines.length;n++) {
    const line=lines[n].trim().replace(/^(?:>\s*)+/,'');
    if (n===0 && line==='---') {header=true;continue}
    if (header) { if (line==='---'||line==='...') header=false; continue }
    if (fence) {
      if(line.length>=fence.length && line.split('').every(ch=>ch===fence[0])) fence='';
      continue;
    }
    const start=/^(\x60{3,}|~{3,})/.exec(line);
    if (start) { discard(); fence=start[1]; continue }
    if (!line) continue;
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {discard();continue}
    const answer=/^(?:参考|正确)?答案\s*[:：]\s*(.*)$/.exec(line);
    if (answer) {finish(answer[1]);continue}
    const explanation=/^(?:答案)?解析\s*[:：]\s*(.*)$/.exec(line);
    if (explanation) {
      if (last) last.explanation=explanation[1].trim();
      continue;
    }
    const choice=/^(?:[-+*]\s+)?([A-Za-zＡ-Ｚａ-ｚ])(?:\s*[.．、)）:：]\s*|\s+)(.*)$/.exec(line);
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
