import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {create,toBinary} from '@bufbuild/protobuf';
import {scanProject} from '../../src';
import {programFlow} from '../../src/lab/flow';
import {interFlow} from '../../src/lab/inter';

const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})});
async function fixture(lines:string[],ext='ts'){
 const root=mkdtempSync(join(tmpdir(),'ca-inter-'));dirs.push(root);
 const scip=join(root,'calls.scip'),file='a.'+ext,text=lines.join('\n');
 const occurrences=lines.flatMap((line,i)=>[...line.matchAll(/\btarget\b/g)].map(m=>({
  range:[i,m.index!,m.index!+6],symbol:'target',symbolRoles:i===0&&m.index===line.indexOf('target')?1:0
 })));
 const {IndexSchema}=await import('@scip-code/scip');
 const index=create(IndexSchema,{documents:[{relativePath:file,text,positionEncoding:2,occurrences}]});
 writeFileSync(join(root,file),text);writeFileSync(scip,toBinary(IndexSchema,index));
 const report=await scanProject(root,{scip}),flow=await programFlow(root,report);
 return {report,root,flow,run:()=>interFlow(root,report,flow)};
}
it('projects only witnessed sites; slices across two call levels on the real TS fixture',async()=>{
 const root='scripts/precision-check/ts',report=await scanProject(root,{scip:join(root,'index.scip')}),flow=await programFlow(root,report);
 const d=await interFlow(root,report,flow);
 expect(d.sites).toBe(3);expect(d.projected).toBe(3);expect(d.skipped).toBe(0);
 const key=(name:string)=>flow.functions.find(f=>f.name===name)!.key;
 expect(d.relations.filter(x=>x.kind==='argument')).toHaveLength(3);
 expect(d.relations.filter(x=>x.kind==='return')).toHaveLength(3);
 const top=d.slices.find(x=>x.seed.key===key('preview'))!;
 expect(top.forward.some(x=>x.key===key('roundCents'))).toBe(true);
 expect(top.backward.some(x=>x.key===key('roundCents'))).toBe(true);
 const bare=await scanProject(root);expect((await interFlow(root,bare,flow)).relations).toEqual([]);
 const copy={...report,stats:{...report.stats,semantic:{...report.stats.semantic!}}};
 expect((await interFlow(root,copy,flow)).relations).toEqual([]);
});
it('matches statements on the same line by exact position; keeps return paths call-site specific',async()=>{
 const {run,flow}=await fixture(['function target(n:number){return n+12345678}',
 'function one(x:number){ const z=target(x); return z; }',
 'function two(x:number){return target(x)}',
 'function three(x:number){ target(x); return target(x); }']);
 const d=await run();expect(d.projected).toBe(4);
 expect(d.relations.filter(x=>x.kind==='return')).toHaveLength(3);
 expect(d.relations.filter(x=>x.kind==='argument').every(x=>x.argument==='x'&&x.parameter==='n'&&x.position===0)).toBe(true);
 const one=flow.functions.find(x=>x.name==='one')!,two=flow.functions.find(x=>x.name==='two')!;
 const slice=d.slices.find(x=>x.seed.key===one.key)!;
 expect(slice.forward.some(x=>x.key===two.key)).toBe(false);
 expect(slice.backward.some(x=>x.key===two.key)).toBe(false);
 expect(slice.forward.some(x=>x.key===one.key&&one.blocks[x.block]!.kind==='return')).toBe(true);
 expect(JSON.stringify(d)).not.toContain('12345678');expect(JSON.stringify(d)).not.toContain('return n');
});
it('abstains on ambiguity, nested calls, spread, unreachable code and stale source',async()=>{
 const {root,run,flow,report}=await fixture(['function target(n:number){return n}',
 'function one(x:number){return target(...[x])}',
 'function two(x:number){return target(target(x))}',
 'function three(x:number){return x;target(x)}',
 'function four(x:number){return target(x,x)}',
 'function five(x:number){return target(x)}']);
 const d=await run();expect(d.sites).toBe(6);expect(d.projected).toBe(1);expect(d.skipped).toBe(5);
 const noTarget={...flow,functions:flow.functions.filter(x=>x.name!=='target')};
 expect((await interFlow(root,report,noTarget)).relations).toEqual([]);
 writeFileSync(join(root,'a.ts'),'// replacement');expect((await run()).relations).toEqual([]);
});
it('rejects ref and named arguments but accepts an ordinary positional C# invocation',async()=>{
 const d=await (await fixture(['class C { static int target(int x)=>x;',
 ' static int Call(int v){ return target(v); }',
 ' static int Named(int v){return target(x:v);}',
 ' static int Ref(int v){return target(ref v);} }'],'cs')).run();
 expect(d.sites).toBe(3);expect(d.projected).toBe(1);expect(d.relations).toHaveLength(2);
});
it('refuses spoofed symbol IDs, non-function bodies and missing scan identity',async()=>{
 const {report,flow,root,run}=await fixture(['function target(x:number){ return x; }','function f(x:number){ return target(x); }']);
 const accessor={...flow,functions:flow.functions.map(x=>({...x,role:'get' as const}))};
 expect((await interFlow(root,report,accessor)).relations).toEqual([]);
 const edge=report.verdicts.find(v=>v.chunk.name==='f')!.chunk.scipEdges![0]!;
 Object.assign(edge,{symbol:'forged'});
 expect((await run()).skipReasons).toEqual({unverified:1});
});
it('never exports literal arguments, never treats a discarded result as consumed, and respects recursion limits',async()=>{
 const {run}=await fixture(['function target(s:string){return target(s)}',
  'function caller(){target("DO_NOT_EXPORT");}']);
 const d=await run();expect(d.projected).toBe(2);
 expect(d.relations.filter(x=>x.kind==='return')).toHaveLength(1);
 expect(d.omittedSlices).toBeGreaterThan(0);expect(JSON.stringify(d)).not.toContain('DO_NOT_EXPORT');
});
it('accepts only a complete plain positional signature',async()=>{
 for(const param of ['x=1','...x:number[]','{x}:{x:number}']){
  const d=await (await fixture([`function target(${param}){return x}`,'function use(x:number){return target(x)}'])).run();
  expect(d.sites).toBe(1);expect(d.projected).toBe(0);
 }
});
