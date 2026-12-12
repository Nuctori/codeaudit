import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject} from '../../src';
import {programFlow} from '../../src/lab/flow';
const dirs:string[]=[];
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true})});
async function fixture(source:string,ext='ts'){
 const dir=mkdtempSync(join(tmpdir(),'ca-flow-'));dirs.push(dir);
 const path=join(dir,'a.'+ext);writeFileSync(path,source);
 const report=await scanProject(dir);return {path,dir,report,flow:await programFlow(dir,report)};
}
it('joins path-specific defs, propagates copies, computes lexical control and data slices without source',async()=>{
 const {flow,report}=await fixture(`function branch(flag:boolean){
 let n=1;
 if(flag){
  n=2;
 }else{
  n=2;
 }
 const copy=n;
 return copy;
 throw Error('SECRET_TEXT');
}`);
 const f=flow.functions[0]!;expect(f.key).toBe(report.verdicts.find(v=>v.chunk.name==='branch')!.chunk.key);
 const at=(n:number)=>f.blocks.find(b=>b.line===n&&b.kind!=='exit')!;
 expect(at(10).reachable).toBe(false);expect(at(8).idom).toBe(at(3).id);
 expect(f.edges.filter(e=>e.from===at(3).id).map(e=>e.kind).sort()).toEqual(['false','true']);
 expect(f.defUse.filter(d=>d.to===at(8).id&&d.variable==='n').map(d=>d.from).sort()).toEqual([at(4).id,at(6).id].sort());
 expect(at(8).liveIn).toContain('n');expect(at(8).liveOut).toContain('copy');expect(at(8).constants).toContain('copy');
 expect(at(8).aliases).toContainEqual({target:'copy',source:'n'});
 expect(f.slices.find(s=>s.block===at(9).id)!.backward).toEqual(expect.arrayContaining([at(4).id,at(6).id,at(3).id]));
 expect(f.slices.find(s=>s.block===at(4).id)!.forward).toContain(at(9).id);
 expect(JSON.stringify(flow)).not.toContain('SECRET_TEXT');
});
it('routes continue through update, break past loop, throw to exit, solves loop carried defs',async()=>{
 const {flow}=await fixture(`function loop(xs){
 let z=0;
 for(let i=0;i<xs.length;i++){
  if(i===3) continue;
  if(i===8) break;
  z=z+1;
 }
 if(z) throw Error();
 return z;
}`,'js');
 const f=flow.functions[0]!;const b=(kind:string)=>f.blocks.find(x=>x.kind===kind)!;
 for(const [kind,dest] of [['continue','update'],['break','branch'],['throw','exit'],['return','exit']]){
  const target=f.edges.find(e=>e.from===b(kind).id)!.to;
  expect(f.blocks.find(x=>x.id===target)!.kind).toBe(dest);
 }
 expect(f.defUse.some(e=>e.from===e.to&&e.variable==='z')).toBe(true);
 expect(b('return').constants).not.toContain('z');
});
it('keeps inner functions separate, flags unsupported exception handling and rejects stale AST matches',async()=>{
 const x=await fixture(`function outer(){ function inner(){throw Error('private-literal')} try {inner()} catch(e){} return 1; }`);
 const outer=x.flow.functions.find(f=>f.name==='outer')!;expect(outer.blocks.some(b=>b.kind==='throw')).toBe(false);
 expect(outer.limitations.join(' ')).toContain('try');expect(x.flow.functions.find(f=>f.name==='inner')!.blocks.some(b=>b.kind==='throw')).toBe(true);
 writeFileSync(x.path,'function outer(){return 2}');const later=await programFlow(x.dir,x.report);
 expect(later.functions).toHaveLength(0);expect(later.skipped).toBe(2);
});
it.each([['py','def choose(x):\n    if x:\n        return 1\n    return 2\n'],['cs','class C { public int Choose(bool x){ if(x) return 1; return 2; } }'],['go','package p\nfunc choose(x bool) int { if x {return 1}; return 2 }']])('uses real %s conditional and return nodes',async(ext,source)=>{
 const {flow}=await fixture(source,ext);const f=flow.functions[0]!;expect(f.blocks.filter(b=>b.kind==='return'&&b.reachable)).toHaveLength(2);expect(f.edges.some(e=>e.kind==='false')).toBe(true);
});
it('bounds large bodies and refuses to report a truncated proof',async()=>{
 const {flow}=await fixture('function long(){'+ 'foo();'.repeat(1000)+'}');expect(flow.skipped).toBe(1);expect(flow.functions).toEqual([]);expect(flow.limitations.length).toBeGreaterThan(0);
});

it('routes a falling-through Python elif arm to the common continuation, not the next arm',async()=>{
 const {flow}=await fixture('def f(x):\n    if x:\n        return 1\n    elif y:\n        a=2\n    elif z:\n        return 3\n    else:\n        return 2\n    return a\n','py');
 const f=flow.functions[0]!;const lhs=f.blocks.find(b=>b.line===5)!;expect(lhs.defs).toContain('a');
 expect(f.edges.find(e=>e.from===lhs.id)?.to).toBe(f.blocks.find(b=>b.line===10&&b.kind==='return')?.id);
});
it('does not create impossible paths for syntactic false and true literals',async()=>{
 const {flow}=await fixture('function f(){while(true){if(false)break}return 42}');
 const f=flow.functions[0]!;expect(f.blocks.find(b=>b.kind==='return')!.reachable).toBe(false);expect(f.blocks.find(b=>b.kind==='break')!.reachable).toBe(false);
});
it('never collapses contradictory constants, and excludes statements after both arms terminate',async()=>{
 const {flow}=await fixture('const f = (flag:boolean) => { let a; if(flag){a=1}else{a=2} const v=a; if(v)return v;else throw Error(); alert(1); }');
 const f=flow.functions[0]!;expect(f.blocks.find(b=>b.defs.includes('v'))!.constants).not.toContain('v');expect(f.blocks.find(b=>b.uses.includes('alert'))!.reachable).toBe(false);
});
