'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {extensions,projectFacts,id}=require('./generated.cjs');
const {assert,digest,pinned,provenance,originOf}=require('./provenance.cjs');
const types={definitions:'definition',calls:'directCall',io:'directIO',reads:'stateRead',writes:'stateWrite'};
const policy={minSamples:3000,minProjects:3,minNegatives:1,definition:{precision:.999,recall:.995},directCall:{precision:.999,recall:.99},directIO:{precision:.99,recall:.99},stateRead:{precision:.99,recall:.99},stateWrite:{precision:.99,recall:.99}};
function validateTruth(key,items,files){
 assert(Array.isArray(items)&&items.every(x=>typeof x==='string'),'Expected array of labels for '+key);
 for(const item of items){
  const ids=key==='calls'?item.split(' -> '):[item];
  assert(ids.length===(key==='calls'?2:1),'Malformed edge label');
  for(const label of ids){
   const match=/^([^:]+):([1-9]\d*):(.+)$/.exec(label);
   assert(match&&Object.hasOwn(files,match[1]),'Label outside pinned files: '+label);
   if(key==='reads'||key==='writes')assert(/^.+ @ .+$/.test(match[3]),'Malformed state label');
  }
 }
}
function panels(s){
 const checked=Object.keys(types).filter(key=>Object.hasOwn(s,key));
 assert(checked.length,'No truth labels');
 const negatives=Object.hasOwn(s,'negatives')?s.negatives:{};
 assert(negatives&&typeof negatives==='object'&&!Array.isArray(negatives)&&Object.keys(negatives).every(k=>checked.includes(k)),'Negative labels require a corresponding positive array');
 return checked.map(key=>{
  const positive=s[key],negative=Object.hasOwn(negatives,key)?negatives[key]:[];
  validateTruth(key,positive,s.files);validateTruth(key,negative,s.files);
  return {key,positive,negative};
 });
}
function classifier(){
 const file=path.join(__dirname,'../../dist/lab/origin.js');
 return fs.existsSync(file)?require(file).classifyOrigin:undefined;
}
// Only pinned sources and optional index bytes enter the isolated scan. No sample build hooks.
async function realSamples(base,config,scanProject,lab,classify=classifier(),reviews=[]){
 const projects=new Map(),registry=provenance();
 if(!config)return projects;
 const bytes=fs.readFileSync(config),data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
 const dual=reviews.length>0;
 if(dual){
  const {samples,receipt}=require('./holdout.cjs').verify(config,data,reviews);
  data.samples=samples;lab.check('dual-review','agreement',true,receipt);
 }
 assert(Array.isArray(data.samples)&&data.samples.length>0,'No configured samples');
 lab.check('manifest','real-inputs',true,{sha256:digest(bytes),sampleCount:data.samples.length});
 for(const [i,s] of data.samples.entries()){
  const {project,language,files,split}=s;
  assert(['development','calibration','holdout'].includes(split),'Invalid split');
  assert(Object.hasOwn(extensions,language)&&files&&typeof files==='object'&&!Array.isArray(files)&&Object.keys(files).length,'Unsupported language or missing files');
  const root=fs.realpathSync(path.resolve(path.dirname(config),s.root));
  const family=registry.project(s,root),labels=panels(s),inputs=[];
  const dir=path.join(base,'real-'+i);fs.mkdirSync(dir);
  for(const file of Object.keys(files).sort()){
   assert(file.endsWith('.'+extensions[language]),'Mismatched extension: '+file);
   const sha256=files[file],source=pinned(root,file,sha256);
   const normalizedSha256=registry.source(source,sha256,split);
   const detected=classify?.(file,source.subarray(0,4096).toString('utf8'))?.origin??'unknown';
   inputs.push({file,sha256,normalizedSha256,detected});
   const dest=path.join(dir,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,source,{flag:'wx'});
  }
  const origin=originOf(s,inputs,classify);
  let scip;
  if(s.index){
   scip=path.join(dir,'index.scip');
   fs.writeFileSync(scip,pinned(root,s.index.path,s.index.sha256));
   registry.index(s.index.sha256,split);
   if(s.index.manifestSha256)fs.writeFileSync(scip+'.sha256.json',pinned(root,s.index.path+'.sha256.json',s.index.manifestSha256));
  }
  const report=await scanProject(dir,{scip}),observed=projectFacts(report);
  assert(report.stats.files===inputs.length&&!report.stats.parseErrors&&!report.stats.skippedFiles,'Incomplete source scan');
  if(s.index||labels.some(x=>x.key==='calls'))assert(report.stats.semantic?.mode==='scip'&&report.stats.semantic.matched===report.stats.files,'Missing or stale SCIP document');
  const states=key=>observed.methods.flatMap(v=>v.chunk[key].map(slot=>id(v.chunk)+' @ '+slot));
  observed.reads=states('stateReads');observed.writes=states('stateWrites');
  for(const {key,positive,negative} of labels){
   const type=types[key];
   const eligible=split==='holdout'&&origin==='production'&&!!s.reviewId&&negative.length>=policy.minNegatives;
   const row={source:'real',language,split,type,origin,eligible,reviewed:dual&&eligible};
   lab.score(row,`${dual?'sample':project}.${i}.${type}`,positive,observed[key],{negatives:negative,redact:dual});
   if(eligible&&positive.length){
    const stratum=language+':'+type;
    if(!projects.has(stratum))projects.set(stratum,new Set());
    projects.get(stratum).add(family);
   }
  }
  if(dual)lab.check('snapshot',`sample.${i}`,true,{language,split,origin,files:inputs.length,truthSha256:digest(JSON.stringify(labels)),sha256:digest(JSON.stringify(files))});
  else lab.check('snapshot',`${project}.${i}`,true,{language,split,origin,files:inputs.length,sha256:digest(JSON.stringify(files)),project,family,
   reviewId:s.reviewId??null,inputs,truthSha256:digest(JSON.stringify(labels)),indexSha256:s.index?.sha256??null,manifestSha256:s.index?.manifestSha256??null});
 }
 return projects;
}
function admission(metrics,projects){
 return Object.keys(extensions).flatMap(language=>Object.values(types).map(type=>{
  const row=metrics.find(m=>m.language===language&&m.type===type&&m.source==='real'&&m.split==='holdout'&&m.origin==='production'&&m.eligible===true);
  const samples=row?.samples??0,negatives=row?.negatives??0,n=projects.get(language+':'+type)?.size??0;
  return {language,type,projects:n,samples,negatives,fpr:row?.fpr??null,fnr:row?.fnr??null,
   reviewed:row?.reviewed===true,sufficient:row?.reviewed===true&&n>=policy.minProjects&&samples>=policy.minSamples&&negatives>=policy.minNegatives,
   targetMet:!!row&&Number.isFinite(row.fpr)&&row.precision>=policy[type].precision&&row.recall>=policy[type].recall};
 }));
}
module.exports={realSamples,policy,admission};
