#!/usr/bin/env node
// Run from any directory with node tools/bump-version.js X.Y.Z
const fs=require('node:fs');
const path=require('node:path');

function bump(source,current,next){
  if(![current,next].every(v=>/^\d+\.\d+\.\d+$/.test(v))) throw Error('Expected X.Y.Z');
  // Match release anchors only. Keep historical comments, the stale-link fixture
  // and dependency versions intact. Tests use both literals and escaped regexes.
  return source.replace(/(CUR='|baymeister-v|\?v=|version )(\d+\\?\.\d+\\?\.\d+)/g,
    (match,prefix,value)=>{
      if(value.replaceAll('\\.','.')!==current) return match;
      return prefix+(value.includes('\\.')?next.replaceAll('.','\\.'):next);
    });
}
module.exports=bump;

if(require.main===module){
  const files=['index.html','sw.js','tests/run.js'].map(f=>path.resolve(__dirname,'..',f));
  const sources=files.map(f=>fs.readFileSync(f,'utf8'));
  const current=sources[0].match(/CUR='([\d.]+)'/)?.[1];
  const next=process.argv[2];
  const output=sources.map(s=>bump(s,current,next));
  if(current===next) process.exit(0);
  if(output.some((s,i)=>s===sources[i])) throw Error('Inconsistent release files. No changes written.');
  files.forEach((f,i)=>fs.writeFileSync(f,output[i]));
  console.log(current+' -> '+next);
}
