import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const {realSamples,admission}=require('../../scripts/lab/real.cjs');
const {ledger}=require('../../scripts/lab/metrics.cjs');
// Protocol-only, ephemeral fixtures. No human truth or production credentials are shipped.
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'blind-contract-'));
 const save=(name:string,obj:any)=>writeFileSync(join(dir,name),typeof obj==='string'?obj:JSON.stringify(obj));
 const load=(name:string)=>JSON.parse(readFileSync(join(dir,name),'utf8'));
 const keys=['a','b','x'].map(id=>{const pair=generateKeyPairSync('ed25519');save(id+'.pem',pair.privateKey.export({format:'pem',type:'pkcs8'}));return pair.publicKey.export({format:'pem',type:'spki'})});
 const source='function confidentialName(){} // hidden-material';save('secret.ts',source);
 const sample={project:'private-project',root:'.',language:'typescript',split:'holdout',origin:'production',tasks:['definitions'],files:{'secret.ts':createHash('sha256').update(source).digest('hex')}};
 save('private.json',{trustedReviewers:keys.slice(0,2),samples:[sample]});
 function run(args:string[],status=0){
  const r=spawnSync(process.execPath,[resolve('scripts/lab/holdout.cjs'),...args],{cwd:dir,encoding:'utf8',timeout:15000});
  expect(r.status,r.stderr+r.stdout).toBe(status);expect(r.stderr+r.stdout).not.toMatch(/secret\.ts|confidentialName|private-project|hidden-material|BEGIN PRIVATE/);
  return JSON.parse(r.stdout);
 }
 const prepare=()=>{run(['export','private.json','blind.json']);const blank=load('blind.json');expect(JSON.stringify(blank)).not.toMatch(/secret\.ts|confidentialName|private-project|hidden-material|BEGIN PUBLIC/);return blank};
 function sign(person:string,negative='other'){
  const data=load('blind.json');data.samples[0].panels.definitions={positive:['f1:1:confidentialName'],negative:['f1:1:'+negative]};
  save('filled.json',data);run(['sign','filled.json',person+'.pem',person+'.json']);
 }
 return {dir,run,prepare,sign,save,load,close:()=>rmSync(dir,{recursive:true,force:true})};
}
it('exports a blind blank pack, rejects overwrite and blank approvals, and checks source pins',()=>{
 const f=fixture();try{
  const b=f.prepare();expect(b.samples[0].panels.definitions).toEqual({positive:null,negative:null});
  f.run(['export','private.json','blind.json'],1);f.run(['sign','blind.json','a.pem','signed.json'],1);
  f.save('secret.ts','changed');f.run(['export','private.json','changed.json'],1);
 }finally{f.close()}
});
it('requires two independent trusted keys, authenticated ballots, complete agreement and current sources',()=>{
 const f=fixture();try{
  f.prepare();f.sign('a');f.sign('b');f.sign('x');
  const verify=(b:string,status:number)=>f.run(['verify','private.json','a.json',b+'.json'],status);
  expect(verify('b',0)).toMatchObject({ok:true,samples:1,panels:1});verify('a',1);verify('x',1);
  const altered=f.load('b.json');altered.signature='invalid';f.save('tampered.json',altered);verify('tampered',1);
  f.save('secret.ts','changed');verify('b',1);
 }finally{f.close()}
});
it('rejects negative-panel disagreement and an old signed pack applied to a different family',()=>{
 const f=fixture();try{
  f.prepare();f.sign('a');f.sign('b','different');
  expect(f.run(['verify','private.json','a.json','b.json'],1).error).toMatch(/disagreement/);
  const config=f.load('private.json');config.samples[0].family='other';f.save('private.json',config);
  expect(f.run(['verify','private.json','a.json','b.json'],1).error).toMatch(/snapshot/);
 }finally{f.close()}
});
it('feeds signed panels into realSamples, redacts private checks, and blocks legacy claims even with large denominators',async()=>{
 const f=fixture();try{
  f.prepare();f.sign('a');f.sign('b');
  const lab=ledger(),config=join(f.dir,'private.json');
  const scan=async()=>({stats:{files:1},verdicts:[{chunk:{file:'secret.ts',key:'1',line:1,name:'confidentialName',kind:'function',calls:new Set(),direct:new Set(),stateReads:[],stateWrites:[]}}]});
  const projects=await realSamples(f.dir,config,scan,lab,()=>({origin:'unknown'}),['a','b'].map(id=>join(f.dir,id+'.json')));
  expect(lab.rows()[0]).toMatchObject({tp:1,tn:1,reviewed:true});expect(projects.size).toBe(1);
  expect(JSON.stringify(lab.checks)).not.toMatch(/private-project|secret\.ts|confidentialName/);
  const meta={...lab.rows()[0],samples:3000,reviewed:false};
  const gate=admission([meta],new Map([['typescript:definition',new Set(['1','2','3'])]])).find((x:any)=>x.language==='typescript'&&x.type==='definition');
  expect(gate.sufficient).toBe(false);
  const result=spawnSync(process.execPath,['scripts/lab/quality.cjs','--strict'],{encoding:'utf8',timeout:90000,maxBuffer:16*1024*1024,
   env:{...process.env,CODEAUDIT_LAB_CONFIG:config,CODEAUDIT_LAB_REVIEW_A:join(f.dir,'a.json'),CODEAUDIT_LAB_REVIEW_B:join(f.dir,'b.json')}});
  expect(result.status).toBe(1);const report=JSON.parse(result.stdout);
  expect(report).toMatchObject({ok:true,admitted:false});
  expect(report.checks.find((x:any)=>x.kind==='dual-review')).toMatchObject({agreement:1,panels:1});
  expect(result.stdout).not.toMatch(/private-project|secret\.ts|confidentialName|hidden-material/);
 }finally{f.close()}
},95000);
