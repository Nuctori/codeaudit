import {it,expect,vi} from 'vitest';
import {mkdtempSync,rmSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {create,toBinary} from '@bufbuild/protobuf';
import {scanProject} from '../../src';
import {projectEvidence} from '../../src/scip/project';
vi.mock('node:fs',async original=>{const fs=await original<typeof import('node:fs')>();return {...fs,statSync:vi.fn(fs.statSync)}});
const hash=(x:string|Uint8Array)=>createHash('sha256').update(x).digest('hex');
it('checks the exact indexed inventory and digests, but counts only syntax-verified files',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ca-inventory-'));
 try{
  const {IndexSchema}=await import('@scip-code/scip');
  const index=join(root,'test.scip'),side=index+'.sha256.json';
  const documents=[{relativePath:'A.cs',text:'class A {}'},{relativePath:'Bad.cs',text:'class Bad { void Broken( {'}];
  for(const d of documents)writeFileSync(join(root,d.relativePath),d.text);
  const bytes=toBinary(IndexSchema,create(IndexSchema,{metadata:{toolInfo:{name:'codeaudit-roslyn'}},documents}));
  writeFileSync(index,bytes);
  const status=(await scanProject(root,{scip:index})).stats.semantic!;
  expect(status.matched).toBe(1);
  const read=(config?:string)=>projectEvidence(status,index,config,[]);
  expect(read()).toBeNull();
  for(const config of [undefined,'explicit']){
   const err=Object.assign(Error('stat fault'),{code:config?'EIO':'EACCES'});
   vi.mocked(statSync).mockImplementationOnce(()=>{throw err});
   try{read(config);throw Error('ignored stat error')}catch(actual){expect(actual).toBe(err)}
  }
  const save=(files:Record<string,string>)=>{
   const sdk='10.0.103',assemblies=[{name:'App',files:Object.keys(files),defines:[],references:[],projectReferences:[]}];
   writeFileSync(side,JSON.stringify({version:1,index:hash(bytes),sdk,assemblies,files,fingerprint:hash(JSON.stringify({sdk,assemblies}))}));
  };
  const files=Object.fromEntries(documents.map(d=>[d.relativePath,hash(d.text)]));
  save({...files,'Extra.cs':hash('')});expect(()=>read()).toThrow(/文件集合/);
  save({'A.cs':files['A.cs']!,'Extra.cs':hash('')});expect(()=>read()).toThrow(/文件集合/);
  save({...files,'Bad.cs':hash('different')});expect(()=>read()).toThrow(/文件集合/);
  save(files);expect(read()?.assemblies).toEqual([{name:'App',files:1,indexedFiles:2,projectReferences:[]}]);
 }finally{rmSync(root,{recursive:true,force:true})}
});
