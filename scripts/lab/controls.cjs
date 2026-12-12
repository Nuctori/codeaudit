'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const {create,toBinary}=require('@bufbuild/protobuf');
const {extensions,projectFacts}=require('./generated.cjs');

// Small independent source annotations. No label is derived from observed chunks.
function stateSources(){
 const js='class Account {\n write(){this.total=1;}\n read(){return this.total}\n}';
 const sources={js,ts:js.replace('Account {','Account {total=0;'),tsx:js.replace('Account {','Account {total=0;'),
  cs:'class Account { int total;\n void write(){ this.total=1; }\n int read(){return this.total;}\n}',
  py:'class Account:\n    def write(self):\n        self.total=1\n    def read(self):\n        return self.total',
  go:'package demo\ntype Account struct{total int}\nfunc(a *Account) write(){a.total=1}\nfunc(a *Account) read() int{return a.total}'};
 return sources;
}
async function state(base,scanProject,lab){
 const sources=stateSources();
 for(const [language,ext] of Object.entries(extensions)){
  const dir=join(base,language);fs.mkdirSync(dir);
  fs.writeFileSync(join(dir,'account.'+ext),sources[ext]);
  const result=await scanProject(dir);
  const {methods}=projectFacts(result);
  for(const [name,prop,type] of [['write','stateWrites','stateWrite'],['read','stateReads','stateRead']]){
   const slots=methods.flatMap(v=>v.chunk[prop].map(slot=>v.chunk.name+' @ '+slot));
   const expected=ext==='go'?name+' @ a.total':'Account.'+name+' @ self.total';
   lab.score({source:'manual',language,split:'development',type},`${language}.${type}`,[expected],slots,{negatives:[expected.replace(name,name==='write'?'read':'write')]});
  }
 }
}

async function controls(base,scanProject,lab){
 const {IndexSchema}=await import('@scip-code/scip');
 const dir=join(base,'negative');fs.mkdirSync(dir);
 const scip=join(dir,'controls.scip');
 const texts=['function foo(){}\nfunction run(){ const f=foo; [1].map(foo); }',
  'function foo(){}\nfunction run(){ foo() }'];
 const occurrence=(line,column,symbolRoles=0)=>({range:[line,column,column+3],symbol:'local 3',symbolRoles});
 const docs=texts.map((text,i)=>{
  const relativePath=i+'.ts',body=text.split('\n')[1];
  fs.writeFileSync(join(dir,relativePath),text);
  const occurrences=[occurrence(0,9,1),...Array.from(body.matchAll(/foo/g),m=>occurrence(1,m.index))];
  return {relativePath,text,positionEncoding:2,occurrences};
 });
 async function run(documents){
  fs.writeFileSync(scip,toBinary(IndexSchema,create(IndexSchema,{documents})));
  return scanProject(dir,{scip});
 }
 const original=await run(docs),actual=projectFacts(original).calls;
 lab.check('counterexample','ordinary reference and callback are not calls; local SCIP IDs are document scoped',actual.length===1&&actual[0]==='1.ts:2:run -> 1.ts:1:foo',{actual});
 const duplicate=await run([...docs,docs[1]]);
 lab.check('counterexample','duplicate index paths',duplicate.stats.semantic.bound===0&&!projectFacts(duplicate).calls.length);
 const invalid=await run(docs.map(d=>({...d,text:''})));
 lab.check('counterexample','no proof of freshness',invalid.stats.semantic.mode==='syntax'&&invalid.stats.semantic.bound===0);
 const shifted=await run(docs.map(d=>({...d,occurrences:d.occurrences.map(o=>o.symbolRoles?o:{...o,range:[1,o.range[1]-1,o.range[2]]})})));
 lab.check('counterexample','partially overlapping call span',shifted.stats.semantic.bound===0);
 const reversed=await run([...docs].reverse());
 lab.check('metamorphic','permuted documents',JSON.stringify(actual)===JSON.stringify(projectFacts(reversed).calls));
 fs.writeFileSync(join(dir,'unrelated.ts'),'export function foo(){ console.log(1); }');
 const unrelated=await run(docs);
 lab.check('metamorphic','unindexed same-name sibling',JSON.stringify(actual)===JSON.stringify(projectFacts(unrelated).calls));
}
module.exports={state,controls,stateSources};
