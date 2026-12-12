#!/usr/bin/env node
'use strict';
const {spawnSync}=require('node:child_process');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,resolve}=require('node:path');
const {ledger}=require('./metrics.cjs');
const {generated,seeds}=require('./generated.cjs');
const {state,controls}=require('./controls.cjs');
const {realSamples,admission,policy}=require('./real.cjs');

function compiler(lab){
 const proc=spawnSync(process.execPath,[join(__dirname,'../precision-check.cjs'),'--json'],{
  cwd:join(__dirname,'../..'),encoding:'utf8',windowsHide:true,timeout:60_000,maxBuffer:4*1024*1024});
 if(proc.error)throw proc.error;
 if(!proc.stdout)throw Error(proc.stderr.slice(0,500)||'No compiler response');
 const result=JSON.parse(proc.stdout);
 lab.check('differential','TypeScript Compiler API and Roslyn',result.ok&&proc.status===0,{exit:proc.status,typescript:result.ts.compiler,csharp:result.cs.compiler});
 for(const [name,language] of [['ts','typescript'],['cs','csharp']])for(const [key,type] of [['symbols','definition'],['edges','directCall']]){
  const {tp,fp,fn,falsePositives,falseNegatives}=result[name][key];
  // The checker returns sets, not a mapping of missed pairs to callee positions.
  lab.add({source:'compiler',split:'development',language,type},{tp,fp,fn,abstained:fn?null:0});
  lab.check('differential',`${name}.${type}`,tp>0&&fp===0&&fn===0,{falsePositives,falseNegatives});
 }
}
const limitations=[
 'Generated SCIP tests verify index consumption, not language indexers. Seeds are public and correlated across languages, not independent observations.',
 'Compiler fixtures share front ends with some producers, so agreement is not independent proof of runtime dispatch.',
 'Only production holdouts with agreeing ballots signed by two distinct authorized Ed25519 keys and explicit negative panels may pass. Key ownership and review independence still require human validation.',
 'FPR uses only explicitly enumerated negative labels; FNR includes unanswered positives. Missing denominators return null. One negative prevents an empty denominator, not a statistical confidence guarantee.',
 'Samples count unique positive labels, not all possible negatives. Coverage is presence of a prediction at a labeled positive anchor, not repository coverage or a claim about runtime completeness.',
 'Mutation scores cover source-input and edge-set changes, not conventional product-source mutation coverage.'
];
async function main(){
 const args=process.argv.slice(2),strict=args.includes('--strict');
 const lab=ledger();let mutations=null,projects=new Map(),temp;
 try{
  if(args.length>(strict?1:0))throw Error('Usage: node scripts/lab/quality.cjs [--strict]');
  const {scanProject}=require('../../dist/index.js');
  temp=mkdtempSync(join(tmpdir(),'codeaudit-quality-'));
  mutations=await generated(temp,scanProject,lab);
  await controls(temp,scanProject,lab);await state(temp,scanProject,lab);
  const {CODEAUDIT_LAB_CONFIG:config,CODEAUDIT_LAB_REVIEW_A:a,CODEAUDIT_LAB_REVIEW_B:b}=process.env;
  if(a||b){
   if(!a||!b||!config)throw Error('Two signed reviews and one private manifest are required');
   try{projects=await realSamples(temp,resolve(config),scanProject,lab,undefined,[a,b])}
   catch(err){throw Error(err instanceof require('./holdout.cjs').ReviewFailure?err.message:'Private review, source hash or scan check failed')}
  }else if(config)projects=await realSamples(temp,resolve(config),scanProject,lab);
  compiler(lab);
 }catch(err){lab.check('harness','execution',false,{error:String(err.message??err)})}
 finally{
  if(temp)try{rmSync(temp,{recursive:true,force:true})}catch(err){lab.check('harness','cleanup',false,{error:String(err.message??err)})}
 }
 const metrics=lab.rows(),gates=admission(metrics,projects);
 const ok=lab.checks.length>0&&lab.checks.every(c=>c.ok);
 const admitted=ok&&lab.checks.some(c=>c.kind==='dual-review'&&c.ok)&&gates.length>0&&gates.every(g=>g.sufficient&&g.targetMet);
 const report={schema:1,ok,admitted,strict,checks:lab.checks,metrics,mutations,seeds,policy,admission:gates,limitations};
 process.stdout.write(JSON.stringify(report)+'\n');
 process.exitCode=!ok||strict&&!admitted?1:0;
}
main().catch(e=>{process.stdout.write(JSON.stringify({ok:false,admitted:false,checks:[{id:'fatal',ok:false,error:String(e)}],limitations})+'\n');process.exitCode=2});
