import {it,expect,afterEach} from 'vitest';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,copyFileSync} from 'node:fs';
import {create,toBinary} from '@bufbuild/protobuf';
import {IndexSchema,SymbolRole as R,SymbolInformation_Kind as K} from '@scip-code/scip';
import {scanProject} from '../../src';
import {buildIR} from '../../src/lab/ir';
import {decodeIndex} from '../../src/scip/decode';
const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})});
const temp=()=>{const dir=mkdtempSync(join(tmpdir(),'ir-'));dirs.push(dir);return dir};
const text='function run(){sink(); const x=sink;}\nfunction sink(){} // secret-value\n';
function example(){
 const root=temp(),scip=join(root,'x.scip');
 const symbols=['run','sink','local 1'];
 const index=create(IndexSchema,{documents:[{relativePath:'a.ts',text,positionEncoding:2,symbols:[
  {symbol:symbols[0],kind:K.Function,displayName:'run',documentation:['secret-value'],relationships:[{symbol:'outside',isImplementation:true,isTypeDefinition:true,isReference:true,isDefinition:true}]},
  {symbol:symbols[1],kind:K.Function,displayName:'sink'},
  {symbol:'local 1',kind:K.Variable,displayName:'x',enclosingSymbol:'run'}],occurrences:[
   {symbol:'run',range:[0,9,12],symbolRoles:R.Definition},
   {symbol:'sink',range:[0,15,19]}, {symbol:'sink',range:[0,31,35],symbolRoles:R.ReadAccess},
   {symbol:'sink',range:[1,9,13],symbolRoles:R.Definition},
   {symbol:'local 1',range:[0,29,30],symbolRoles:R.WriteAccess|R.Definition},
   {symbol:'outside',range:[0,31,35],symbolRoles:R.Import},
  ]},{relativePath:'b.ts',text:'let y=2;',positionEncoding:2,symbols:[{symbol:'local 1',displayName:'y',kind:K.Variable}],occurrences:[{symbol:'local 1',range:[0,4,5],symbolRoles:R.Definition}]}],externalSymbols:[{symbol:'outside',displayName:'External',kind:K.Interface},{symbol:'unused',displayName:root,documentation:['secret-value']} ]});
 writeFileSync(join(root,'a.ts'),text);writeFileSync(join(root,'b.ts'),'let y=2;');writeFileSync(scip,toBinary(IndexSchema,index));return {root,scip,index};
}
it('keeps exact verified calls distinct from ordinary references, roles and explicit relationships',async()=>{
 const {root,scip}=example(), report=await scanProject(root,{scip}),ir=await buildIR(root,report,scip);
 const chunk=(name:string)=>report.verdicts.find(v=>v.chunk.name===name)!.chunk;
 expect(ir.verifiedFiles).toEqual(['a.ts','b.ts']);expect(ir.relations.filter(r=>r.kind==='CALLS')).toMatchObject([{from:chunk('run').key,to:chunk('sink').key,line:1,provider:'scip'}]);
 for(const k of ['DEFINES','READS','WRITES','IMPORTS','REFERENCES','IMPLEMENTS','TYPE_DEFINITION','DEFINITION','REFERENCE','CONTAINS'])expect(ir.relations.some(r=>r.kind===k),k).toBe(true);
 expect(ir.entities.filter(e=>e.kind==='local')).toHaveLength(2);expect(ir.entities.some(e=>e.kind==='external'&&e.name==='External')).toBe(true);
 expect(ir.relations.some(r=>r.kind==='READS'&&r.to===chunk('sink').key)).toBe(true);
 const ids=new Set(ir.entities.map(e=>e.id));expect(ir.relations.every(r=>ids.has(r.from)&&ids.has(r.to))).toBe(true);
 expect(JSON.stringify(ir)).not.toContain('secret-value');expect(JSON.stringify(ir)).not.toContain('function sink');expect(JSON.stringify(ir)).not.toContain(JSON.stringify(root).slice(1,-1));
 expect((await decodeIndex(scip)).documents[0]?.occurrences[0]).toEqual({symbol:'run',definition:true,range:[0,9,0,12]});
 expect(await buildIR(root,report,scip)).toEqual(ir);
});
it('drops stale document edges and does not attach another index to the same report',async()=>{
 const {root,scip,index}=example(),r=await scanProject(root,{scip});writeFileSync(join(root,'a.ts'),text.replace('secret-value','updated'));
 const stale=await buildIR(root,r,scip);expect(stale.verifiedFiles).toEqual(['b.ts']);expect(stale.relations.some(e=>e.kind==='CALLS')).toBe(false);expect(stale.limitations.length).toBeGreaterThan(0);
 writeFileSync(join(root,'a.ts'),text);index.documents[0]!.symbols[0]!.displayName='spoofed';writeFileSync(scip,toBinary(IndexSchema,index));
 const changed=await buildIR(root,r,scip);expect(changed.verifiedFiles).toEqual([]);expect(changed.relations.some(e=>e.provider==='scip')).toBe(false);
});
it('keeps state local to its chunk; no string-based linking in syntax mode',async()=>{
 const root=temp();writeFileSync(join(root,'f.ts'),'function f(p){p.x=1;} function g(p){p.x=2; f(p)}');const r=await scanProject(root),ir=await buildIR(root,r);
 expect(ir.relations.some(e=>e.kind==='CALLS')).toBe(false);expect(ir.entities.filter(e=>e.kind==='state'&&e.name==='p.x')).toHaveLength(2);expect(new Set(ir.relations.filter(e=>e.kind==='WRITES').map(e=>e.to)).size).toBe(2);expect(ir.verifiedFiles).toEqual([]);expect(ir.limitations.length).toBeGreaterThan(0);
});
it('reuses the original source manifest and fails closed after it is replaced',async()=>{
 const root=temp(),scip=join(root,'index.scip');for(const name of ['checkout.ts','pricing.ts','index.scip','index.scip.sha256.json'])copyFileSync(join('scripts','precision-check','ts',name),join(root,name));
 const r=await scanProject(root,{scip});expect((await buildIR(root,r,scip)).relations.filter(e=>e.kind==='CALLS')).toHaveLength(3);
 const file=scip+'.sha256.json',hashes=JSON.parse(readFileSync(file,'utf8'));hashes.index='invalid';writeFileSync(file,JSON.stringify(hashes));expect((await buildIR(root,r,scip)).verifiedFiles).toEqual([]);
});

it('rejects conflicting definitions without mapping a reference to either chunk',async()=>{
 const {root,scip,index}=example();index.documents[0]!.occurrences.push({...index.documents[0]!.occurrences[0]!,symbol:'sink'});writeFileSync(scip,toBinary(IndexSchema,index));
 const report=await scanProject(root,{scip}),ir=await buildIR(root,report,scip);
 expect(ir.defects.ambiguousDefinitions).toBeGreaterThan(0);expect(ir.relations.some(e=>e.kind==='CALLS')).toBe(false);
 expect(ir.relations.filter(e=>e.kind==='READS'&&e.provider==='scip').every(e=>e.to.startsWith('symbol:'))).toBe(true);
});
it('does not trust a different source with the same index if both source and sidecar have changed',async()=>{
 const root=temp(),scip=join(root,'index.scip');for(const name of ['checkout.ts','pricing.ts','index.scip','index.scip.sha256.json'])copyFileSync(join('scripts','precision-check','ts',name),join(root,name));
 const r=await scanProject(root,{scip}),file=join(root,'checkout.ts'),old=readFileSync(file,'utf8');writeFileSync(file,old+'\n');
 const manifest=scip+'.sha256.json',hashes=JSON.parse(readFileSync(manifest,'utf8'));
 hashes.files['checkout.ts']=(await import('node:crypto')).createHash('sha256').update(readFileSync(file)).digest('hex');writeFileSync(manifest,JSON.stringify(hashes));
 const ir=await buildIR(root,r,scip);expect(ir.verifiedFiles).toEqual(['pricing.ts']);expect(ir.relations.some(e=>e.kind==='CALLS')).toBe(false);
});

it('does not silently trust an index after the report lost its in-memory witness',async()=>{
 const {root,scip}=example(),r=await scanProject(root,{scip});const detached=structuredClone(r);
 expect((await buildIR(root,detached,scip)).relations.some(e=>e.kind==='CALLS')).toBe(false);
 const asSaved=await buildIR(root,detached);expect(asSaved.relations.filter(e=>e.kind==='CALLS')).toMatchObject([{certainty:'snapshot'}]);
});
it('does not suppress gaps when only part of the repository has a verified document',async()=>{
 const {root,scip}=example();writeFileSync(join(root,'other.ts'),'export const n=1;');
 const ir=await buildIR(root,await scanProject(root,{scip}),scip);expect(ir.defects.unindexedFiles).toBe(1);
 expect(ir.verifiedFiles).toEqual(['a.ts','b.ts']);
});

it('rejects all chunks with duplicate keys before emitting state, calls or SCIP aliases',async()=>{
 const {root,scip}=example(),r=await scanProject(root,{scip});
 const sink=r.verdicts.find(v=>v.chunk.name==='sink')!,key=sink.chunk.key;
 const left={...sink,chunk:{...sink.chunk,stateWrites:['slotA']}};
 const right={...sink,chunk:{...sink.chunk,name:'conflict',stateWrites:['slotB']}};
 for(const colliding of [[left,right],[right,left],[left,right,left]]){
  const ir=await buildIR(root,{...r,verdicts:[...r.verdicts.filter(v=>v!==sink),...colliding]},scip);
  expect(ir.entities.some(e=>e.id===key||['slotA','slotB','conflict'].includes(e.name))).toBe(false);
  expect(ir.relations.some(e=>e.from===key||e.to===key||e.kind==='CALLS')).toBe(false);
  expect(ir.entities.some(e=>e.name==='run')).toBe(true);
  expect(ir.defects.ambiguousChunkKeys).toBe(1);
  expect(ir.limitations.some(x=>x.includes('重复'))).toBe(true);
 }
});
