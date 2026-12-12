import {afterEach,expect,it} from 'vitest';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})});
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'ca-recheck-'));dirs.push(dir);
 const root=join(dir,'private');mkdirSync(root);
 const config=join(dir,'config.json'),report=join(dir,'gaps.json');
 const put=(file:string,text:string)=>writeFileSync(join(root,file),text);
 put('Secret.cs','class Secret{}');put('Secret.asmdef','{"name":"PrivateApp","precompiledReferences":["Private.dll"]}');put('Private.dll','metadata');
 const run=(...args:string[])=>{
  const p=spawnSync(process.execPath,[resolve('scripts/context/index.cjs'),...args,root,config,report],{cwd:dir,encoding:'utf8',timeout:10000});
  expect(p.error).toBeUndefined();return p;
 };
 const first=run();expect(first.status,first.stderr).toBe(0);
 return {root,config,report,put,dir,verify:()=>run('--verify')};
}
it('recomputes context and returns only an anonymous summary without rewriting the evidence',()=>{
 const {config,report,dir,verify}=fixture();const prev=[config,report].map(p=>readFileSync(p,'utf8'));
 const before=readdirSync(dir),out=verify();expect(out.status,out.stderr).toBe(0);
 const x=JSON.parse(prev[1]!);expect(JSON.parse(out.stdout)).toMatchObject({mode:'unity',files:1,assemblies:1,gaps:x.gaps.length,sourceFingerprint:x.sourceFingerprint,projectFingerprint:x.projectFingerprint,configSha256:x.configSha256});
 expect(out.stdout).not.toMatch(/PrivateApp|Secret|Private\.dll|ca-recheck-/);
 expect(readdirSync(dir)).toEqual(before);expect([config,report].map(p=>readFileSync(p,'utf8'))).toEqual(prev);
});
it.each(['replace','grow','fault'] as const)('checks descriptor identity and size and closes on %s',kind=>{
 const {root,config,report}=fixture();
 const code=`
 const fs=require('node:fs'),assert=require('node:assert/strict');
 const [entry,root,p,gaps,kind]=process.argv.slice(1),{verifyContext}=require(entry);
 const {lstatSync,openSync,readSync,closeSync,readFileSync}=fs;
 const size=lstatSync(p).size;let armed=true,fd,closed=false,total=0;
 fs.lstatSync=function(file,...args){
  const stat=lstatSync(file,...args);
  if(file===p&&armed&&kind==='replace'){
   armed=false;fs.renameSync(p,p+'.original');fs.copyFileSync(p+'.original',p);
  }
  return stat;
 };
 fs.openSync=function(file,...args){const n=openSync(file,...args);if(file===p)fd=n;return n};
 fs.readFileSync=function(file,...args){if(file===p||file===fd)throw Error('unbounded read');return readFileSync(file,...args)};
 fs.readSync=function(n,...args){
  if(n===fd){
   if(kind==='fault')throw Error('injected-failure');
   if(kind==='grow'&&armed){armed=false;fs.appendFileSync(p,'extra');}
  }
  const got=readSync(n,...args);if(n===fd)total+=got;return got;
 };
 fs.closeSync=function(n){if(n===fd)closed=true;return closeSync(n)};
 assert.throws(()=>verifyContext(root,p,gaps),kind==='fault'?/injected-failure/:/context-artifact-changed/);
 assert.equal(closed,true);assert.equal(total,kind==='grow'?size:0);`;
 const out=spawnSync(process.execPath,['-e',code,resolve('scripts/context/index.cjs'),root,config,report,kind],{encoding:'utf8',timeout:10000});
 expect(out.status,out.stderr).toBe(0);
});
it.each(['source','metadata','dll','configuration','gap','inventory'] as const)('blocks %s drift before the snapshot can be reused',kind=>{
 const {put,config,report,verify}=fixture();
 switch(kind){
  case 'source':put('Secret.cs','class Secret{int x;}');break;
  case 'metadata':put('Secret.asmdef','{"name":"PrivateApp", "precompiledReferences":["Private.dll"]}');break;
  case 'dll':put('Private.dll','new bytes');break;
  case 'configuration':writeFileSync(config,readFileSync(config,'utf8')+' ');break;
  case 'gap':{const obj=JSON.parse(readFileSync(report,'utf8'));obj.gaps=[];writeFileSync(report,JSON.stringify(obj,null,2)+'\n');break}
  case 'inventory':put('Extra.cs','class Extra{}');break;
 }
 const out=verify();expect(out.status).toBe(1);expect(out.stderr).toContain('context-');expect(out.stdout).toBe('');
});
