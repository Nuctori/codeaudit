#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const os=require('node:os');
const {join}=require('node:path');
const {performance}=require('node:perf_hooks');
const {createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {fixture,ring,repository}=require('./fixtures.cjs');
const stages=['cold','warm','incremental','graph','largeGraph','scipDecode','scipScan','git','html'];
const metrics=[...stages.flatMap(s=>['p50Ms','p95Ms'].map(p=>`timings.${s}.${p}`)),'memory.peakRssBytes','html.bytes'];
const metric=(obj,path)=>path.split('.').reduce((v,key)=>v?.[key],obj);
const schema='codeaudit-bench/1';
function options(args){
 const options={lines:1000,samples:3,nodes:10000,tolerance:0.25};
 const seen=new Set();
 for(let i=0;i<args.length;i+=2){
  const flag=args[i],value=args[i+1];
  if(!/^--(samples|lines|nodes|baseline|tolerance)$/.test(flag)||!value||seen.has(flag))throw Error('Usage: node scripts/bench/run.cjs [--lines 10000] [--samples 5] [--nodes 50000] [--baseline file.json] [--tolerance 0.25]');
  seen.add(flag);const key=flag.slice(2);
  if(key==='baseline')options.baseline=value;
  else {
   const n=Number(value),bounds={lines:[10,1000000],nodes:[3,1000000],samples:[2,100],tolerance:[0,10000]}[key];
   if(!Number.isFinite(n)||n<bounds[0]||n>bounds[1]||(key!=='tolerance'&&!Number.isInteger(n)))throw Error(`Invalid ${flag}: expected ${bounds.join('..')}`);
   options[key]=n;
  }
 }
 return options;
}
function policy(opts){
 if(!opts.baseline)return {limits:{}};
 const b=JSON.parse(fs.readFileSync(opts.baseline,'utf8'));
 if(!b||typeof b!=='object')throw Error('Invalid baseline');
 let limits=b.limits;
 if(b.schema===schema){
  if(b.ok!==true||b.determinism?.ok!==true||!b.determinism.hashes||['lines','samples','nodes'].some(k=>b.workload?.[k]!==opts[k]))throw Error('Baseline must be a successful run with identical workload');
  limits=Object.fromEntries(metrics.map(k=>{
   const v=metric(b,k);if(!Number.isFinite(v)||v<=0)throw Error(`Invalid baseline metric ${k}`);
   return [k,v*(1+opts.tolerance)];
  }));
 }else if(b.schema!==undefined)throw Error('Unsupported baseline version');
 if(!limits||!Object.keys(limits).length||Object.entries(limits).some(([k,v])=>!metrics.includes(k)||!Number.isFinite(v)||v<0))throw Error('Expected a prior JSON run or {"limits":{"timings.warm.p95Ms":100}}');
 return {limits,hashes:b.schema===schema?b.determinism.hashes:undefined};
}
function digest(value){
 const hash=createHash('sha256');
 const encode=(_,v)=>v instanceof Set?[...v].sort():v===Infinity?'Infinity':v;
 if(Array.isArray(value))for(const entry of value)hash.update(JSON.stringify(entry,encode)+'\n');
 else hash.update(typeof value==='string'?value:JSON.stringify(value,encode));
 return hash.digest('hex');
}
async function run(dir,opts,baseline){
 const api=require('../../dist');
 const {decodeIndex}=require('../../dist/scip/decode');
 const {dashboard}=require('../../dist/history/dashboard');
 const {lines,nodes,samples}=opts;
 const src=await fixture(dir,lines),repo=repository(dir);
 const times=Object.fromEntries(stages.map(k=>[k,[]]));
 const hashes={},failures=new Set();
 function check(condition,label){if(!condition)failures.add(label)}
 function remember(name,value){const hash=digest(value);hashes[name]??=hash;check(hashes[name]===hash,'unstable '+name)}
 async function time(stage,fn){
  const start=performance.now();const value=await fn();
  times[stage].push(performance.now()-start);return value;
 }
 const result={schema,workload:{lines,nodes,samples,files:src.files},environment:{node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model},
  unmeasured:['OS page-cache eviction / process startup','external SCIP producer time','browser rendering','Git subprocess peak RSS','real-world repository accuracy or capacity']};
 for(let i=0;i<samples;i++){
  src.reset(false);
  const cacheDir=join(dir,'cache-'+i);
  const scan=()=>api.scanProject(src.root,{cacheDir,useCache:true});
  for(const stage of ['cold','warm','incremental']){
   if(stage==='incremental')src.reset(true);
   const report=await time(stage,scan);
   const count=report.stats.cachedFiles;
   result.cache??={};result.cache[stage]=count;
   check(count===({cold:0,warm:src.files,incremental:src.files-1})[stage],`${stage} cache`);
   check(report.stats.files===src.files&&!report.stats.parseErrors&&!report.stats.skippedFiles,`${stage} source coverage`);
   remember(stage,report.verdicts);
   if(stage==='warm')check(hashes.cold===hashes.warm,'cold vs warm');
   if(stage==='incremental'){
    check(hashes.incremental!==hashes.cold,'edit did not change facts');
    const fresh=await api.scanProject(src.root,{useCache:false});
    check(hashes.incremental===digest(fresh.verdicts),'incremental vs clean');
   }
  }
  src.reset(false);
  const decoded=await time('scipDecode',()=>decodeIndex(src.scip));
  check(decoded.documents.length===src.files,'index documents');
  remember('scipDecode',decoded.documents);
  const report=await time('scipScan',()=>api.scanProject(src.root,{scip:src.scip,useCache:false}));
  const m=report.stats.semantic;
  check(m?.mode==='scip'&&m.matched===src.files&&m.bound===src.edges,'index bindings');
  result.scip={bytes:src.indexBytes,bound:m?.bound,matched:m?.matched};remember('scipScan',report.verdicts);
  const graph=await time('graph',()=>api.graphMetrics(report.verdicts));
  check(graph.knownEdges===src.edges,'indexed edge count');remember('graph',graph);
  result.graph={nodes:graph.nodes,knownEdges:graph.knownEdges};
  const synthetic=ring(nodes);
  const large=await time('largeGraph',()=>api.graphMetrics(synthetic));
  check(large.knownEdges===nodes*2&&large.nodes===nodes&&large.cyclicComponents===1,'large graph oracle');remember('largeGraph',large);
  result.largeGraph={nodes:large.nodes,knownEdges:large.knownEdges,components:large.cyclicComponents};
  const history=await time('git',()=>api.evolution(api.readWindow(repo,4)));
  check(history.commits.length===4&&history.pairs[0]?.together===2,'history oracle');remember('git',history);
  result.git={comparisons:history.commits.length,pairs:history.pairs.length};
  const frames=[{sha:'bench',date:'2020-01-01',subject:'sample',files:[],report}];
  const html=await time('html',()=>dashboard(frames,'benchmark'));
  result.html={bytes:Buffer.byteLength(html)};remember('html',html);
 }
 result.timings=Object.fromEntries(stages.map(s=>{
  const sorted=times[s].slice().sort((a,b)=>a-b);
  const quantile=q=>sorted[Math.ceil(samples*q)-1];
  return [s,{samples,p50Ms:quantile(.5),p95Ms:quantile(.95),rawMs:times[s]}];
 }));
 result.memory={peakRssBytes:process.resourceUsage().maxRSS*1024,endHeapBytes:process.memoryUsage().heapUsed};
 if(baseline.hashes)check(isDeepStrictEqual(baseline.hashes,hashes),'baseline fingerprints differ');
 result.determinism={ok:failures.size===0,hashes,failures:[...failures]};
 result.regressions=[];
 for(const [name,limit] of Object.entries(baseline.limits)){
  const actual=metric(result,name);
  if(!Number.isFinite(actual)||actual>limit)result.regressions.push({metric:name,limit,actual});
 }
 result.ok=result.determinism.ok&&!result.regressions.length;
 return result;
}
async function main(){
 const opts=options(process.argv.slice(2)),baseline=policy(opts);
 // This CLI is never loaded by the library. Sanitize the process that readWindow inherits, too.
 for(const name of Object.keys(process.env))if(/^GIT_/i.test(name))delete process.env[name];
 const dir=fs.mkdtempSync(join(os.tmpdir(),'codeaudit-bench-'));
 process.env.GIT_CONFIG_NOSYSTEM='1';process.env.GIT_CONFIG_GLOBAL=join(dir,'no-config');
 const cleanup=()=>fs.rmSync(dir,{recursive:true,force:true});
 let result;
 try{result=await run(dir,opts,baseline)}catch(error){
  try{cleanup()}catch(secondary){throw new AggregateError([error,secondary],'Benchmark and cleanup failed')}
  throw error;
 }
 cleanup();console.log(JSON.stringify(result));process.exitCode=result.ok?0:1;
}
main().catch(error=>{console.log(JSON.stringify({ok:false,error:error.message,causes:error.errors?.map(e=>e.message)}));process.exitCode=2});
