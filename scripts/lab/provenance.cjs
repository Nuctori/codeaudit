'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const digest=data=>createHash('sha256').update(data).digest('hex');
const normalized=data=>digest(data.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'));
const normalizeId=value=>value.normalize('NFKC').trim().toLowerCase();
const origins=['production','framework','generated','vendor','test','verification','tooling','legacy','unknown'];
function assert(condition,message){if(!condition)throw Error(message)}
function identifier(value){
 assert(typeof value==='string'&&value.trim()===value&&value&&!/[\x00-\x1f]/.test(value),'Invalid project, family or review identifier');
 return normalizeId(value);
}
function pinned(root,file,hash){
 assert(typeof file==='string'&&!/[\\:\x00-\x1f]/.test(file)&&file.split('/').every(s=>s&&s!=='.'&&s!=='..'),'Expected canonical relative file');
 const absolute=fs.realpathSync(path.join(root,file)),rel=path.relative(root,absolute);
 assert(!path.isAbsolute(rel)&&!rel.split(path.sep).includes('..'),'File outside sample root');
 const data=fs.readFileSync(absolute);
 assert(digest(data)===hash,`Source hash mismatch: ${file}`);
 return data;
}
// One identity namespace for project ids and optional family ids. Siblings of a
// monorepo count once, not as independent validation projects.
function provenance(){
 const identities=new Map(),families=new Map(),roots=new Map(),raw=new Set(),content=new Map(),indexes=new Map();
 const publicExamples=new Set([...require('./generated.cjs').publicSources(),...Object.values(require('./controls.cjs').stateSources())].map(normalized));
 for(const dir of ['ts','cs']){
  const base=path.join(__dirname,'../precision-check',dir);
  for(const name of fs.readdirSync(base))if(name.endsWith('.'+dir))publicExamples.add(normalized(fs.readFileSync(path.join(base,name))));
 }
 function register(map,id,split,what){
  if(map.has(id)&&map.get(id)!==split)throw Error(`${what} appears in multiple splits`);
  map.set(id,split);
 }
 function project(sample,root){
  const id=identifier(sample.project),family=Object.hasOwn(sample,'family')?identifier(sample.family):id;
  const {split}=sample;
  register(identities,id,split,'Project');register(identities,family,split,'Family');
  for(const name of [id,family]){
   assert(!families.has(name)||families.get(name)===family,'Project has inconsistent family identity');
   families.set(name,family);
  }
  const key=process.platform==='win32'?root.toLowerCase():root;
  const prior=roots.get(key);
  if(prior&&prior.split!==split)throw Error('Physical sample root appears in multiple splits');
  if(prior&&prior.family!==family&&split==='holdout'&&sample.origin==='production'&&sample.reviewId)
   throw Error('Shared holdout root must use a single family');
  roots.set(key,{family,split});
  return family;
 }
 function source(bytes,hash,split){
  assert(!raw.has(hash),'Duplicate source digest in real samples');raw.add(hash);
  const canonical=normalized(bytes);
  if(split==='holdout')assert(!publicExamples.has(canonical),'Public compiler fixture cannot be a holdout sample');
  if(split==='holdout')assert(!content.has(canonical),'Duplicate normalized holdout source within or across splits');
  register(content,canonical,split,'Normalized source');
  return canonical;
 }
 return {project,source,index:(hash,split)=>register(indexes,hash,split,'Index')};
}
function originOf(sample,inputs,classify){
 const declared=Object.hasOwn(sample,'origin')?sample.origin:'unknown';
 assert(origins.includes(declared),'Invalid origin');
 if(Object.hasOwn(sample,'reviewId'))identifier(sample.reviewId);
 const detected=new Set(inputs.map(x=>x.detected).filter(x=>x!=='unknown'));
 if(declared==='production'){
  assert(classify,'Cannot validate production origin; build the current scanner first');
  assert([...detected].every(x=>x==='production'),'Production origin conflicts with detected non-production input');
 }
 return declared==='unknown'&&detected.size===1&&!detected.has('production')?[...detected][0]:declared;
}
module.exports={assert,digest,pinned,provenance,originOf};
