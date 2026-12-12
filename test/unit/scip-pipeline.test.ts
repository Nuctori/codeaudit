import {expect,it,afterEach} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {scanProject} from '../../src';
import {execFileSync} from 'node:child_process';
const roots:string[]=[];
afterEach(()=>{for(const r of roots.splice(0))rmSync(r,{recursive:true,force:true})});
function root(){const dir=mkdtempSync(join(tmpdir(),'ca-scip-'));roots.push(dir);writeFileSync(join(dir,'a.ts'),'function sink(){ console.log(1) }\nfunction run(){ sink() }\n');return dir}
it('never links even obvious local names without an index',async()=>{
 const dir=root();const r=await scanProject(dir);
 expect(r.verdicts.flatMap(v=>[...v.chunk.calls].filter(k=>k!=='?'))).toEqual([]);
 expect(r.stats.semantic?.mode).toBe('syntax');
 expect(r.verdicts.find(v=>v.chunk.name==='sink')?.chunk.direct.has('io')).toBe(true);
});
it('reports fallback when an explicitly supplied index is absent or invalid',async()=>{
 const dir=root(),scip=join(dir,'index.scip');
 for(const broken of [false,true]){
  if(broken)writeFileSync(scip,'not protobuf');
  const r=await scanProject(dir,{scip});expect(r.stats.semantic?.mode).toBe('syntax');expect(r.stats.semantic?.warnings.length).toBeGreaterThan(0);
 }
});
it('CLI emits no zero topology in syntax mode',()=>{
 const dir=root(),out=join(dir,'out.json');
 execFileSync(process.execPath,['dist/cli.js','scan',dir,'--topology','--json',out],{stdio:'pipe'});
 const data=JSON.parse(readFileSync(out,'utf8'));expect(data.topology).toBeNull();expect(data.stats.cycles).toBeNull();expect(data.stats.semantic.mode).toBe('syntax');
});

import {fixtureIndex,scanIndexed} from '../scip-fixture';
it('requires the exact callee span, excludes value references and rejects conflicting symbols',async()=>{
 const dir=root();writeFileSync(join(dir,'a.ts'),'function sink(){} function other(){} function run(){const saved=sink; sink()}');
 const value=await scanIndexed(dir,[['a.ts','sink','a.ts','sink',1]]);
 expect(value.stats.semantic?.bound).toBe(0);
 const conflict=await scanIndexed(dir,[['a.ts','sink','a.ts','sink'],['a.ts','sink','a.ts','other']]);expect(conflict.stats.semantic?.bound).toBe(0);
 const ok=await scanIndexed(dir,[['a.ts','sink','a.ts','sink']]);expect(ok.stats.semantic?.bound).toBe(1);
});
it('rejects stale embedded text even at the very same coordinates',async()=>{
 const dir=root(),scip=join(dir,'x.scip');writeFileSync(scip,fixtureIndex(dir,[['a.ts','sink','a.ts','sink']]));
 const before=await scanProject(dir,{scip});expect(before.stats.semantic?.bound).toBe(1);
 writeFileSync(join(dir,'a.ts'),readFileSync(join(dir,'a.ts'),'utf8').replace('log(1)','log(2)'));
 const after=await scanProject(dir,{scip});expect(after.stats.semantic).toMatchObject({mode:'syntax',bound:0,stale:1});
});
it.each(['ts','cs'])('keeps 3 project edges with real %s index and rejects a copied hash list for another index',async lang=>{
 const rootDir=join('scripts','precision-check',lang),scip=join(rootDir,'index.scip');
 const r=await scanProject(rootDir,{scip});expect(r.stats.semantic).toMatchObject({mode:'scip',matched:2,bound:3});
 const dir=root(),copy=join(dir,'copy.scip');
 writeFileSync(copy,Buffer.concat([readFileSync(scip),Buffer.from([0x9a,6,0])]));
 writeFileSync(copy+'.sha256.json',readFileSync(scip+'.sha256.json'));
 expect((await scanProject(rootDir,{scip:copy})).stats.semantic?.mode).toBe('syntax');
});
