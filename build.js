'use strict';
// Small deterministic bundler. No network, dynamic evaluation or npm install.
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const out=path.join(__dirname,'dist');
const plugin=path.join(out,'yiji-practice');
fs.mkdirSync(plugin,{recursive:true});
const write=(name,data)=>fs.writeFileSync(path.join(out,name),data,'utf8');
function bundle(names) {
  const table=names.map(n=>JSON.stringify('./'+n)+': function(module,require){\n'+read('src/'+n+'.js')+'\n}').join(',\n');
  return 'const modules={\n'+table+'\n};\nconst cache=Object.create(null);\n'+
    'function load(name){\n'+
    '  if(name==="obsidian")return require("obsidian");\n'+
    '  if(!cache[name]){ const m={exports:{}}; modules[name](m,load); cache[name]=m.exports; }\n'+
    '  return cache[name];\n}\n';
}
const shared=['engine','latency','question-text','round-merge','session','ui'];
write('yiji-practice/manifest.json',read('manifest.json'));
write('yiji-practice/styles.css',read('styles.css'));
write('yiji-practice/SKILL.md',read('SKILL.md'));
write('yiji-practice/main.js',"'use strict';\n"+bundle([...shared,'bank','numbering','markdown','scope','library','study-area','group-controls','collections','quiz-check','import-check','study-view','media','guide','plugin'])+
  "if(require.main===module&&typeof process!=='undefined'&&process.argv?.[2]==='--check'){\n"+
  "  load('./import-check').runImportCheck(require('node:fs'),load('./quiz-check').checkQuiz);\n"+
  "}else module.exports=load('./plugin');\n");
const sample=JSON.parse(read('demo.json'));
const html=read('preview.html').replace('/* STYLE */',()=>read('styles.css')).replace('/* APP */',()=>bundle(shared))
  .replace('/* DEMO */',()=>JSON.stringify(sample).replace(/</g,'\\u003c'));
write('DEV-04.html',html);
console.log('Built '+plugin+' and offline preview. Demo questions: '+sample.questions.length);
