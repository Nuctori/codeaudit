import {it, expect} from 'vitest';
import {architecture} from '../../src/lab/architecture';
import type {ScanReport,ScipEdge} from '../../src/core/types';
import {scanProject} from '../../src';
import {join} from 'node:path';

type Pair=[number,number];
const site=(target:string,col:number):ScipEdge=>({target,symbol:`s${target}`,range:[0,col,0,col+1]});
function example(paths:string[],edges:Pair[],mode='scip'){
 const outgoing=paths.map(()=>[] as ScipEdge[]);
 edges.forEach(([a,b],i)=>outgoing[a]!.push(site(String(b),i)));
 return {stats:{semantic:{mode,matched:paths.length}},verdicts:paths.map((file,i)=>({chunk:{key:String(i),file,name:'fn'+i,kind:'function',line:1,endLine:3,complexity:2,calls:new Set(['0','1','2']),scipEdges:outgoing[i]}}))} as unknown as ScanReport;
}
it('never infers a measured zero from absent coverage, guessed calls, stale targets or malformed evidence',()=>{
 const no=architecture(example(['a','b'],[[0,1]],'syntax'));
 expect(no.modules.map(m=>m.fanIn)).toEqual([null,null]);expect(no.dsm).toBeNull();expect(no.limitations.length).toBeGreaterThan(0);
 const r=example(['a','b','c'],[[0,1]]);
 (r.verdicts[2]!.chunk.scipEdges as ScipEdge[]).push(site('missing',1),site('1',-1),{target:'0',symbol:'',range:[0,0,0,1]});
 const a=architecture(r);expect(a.modules.map(m=>[m.path,m.fanIn,m.fanOut])).toEqual([['a',0,1],['b',1,0],['c',null,null]]);
 expect(a.modules[2]!.impact).toBeNull();expect(a.evidence).toHaveLength(1);
});
it('sparse DSM counts sites separately from symbols and file peers, with drill-down and directory projection',()=>{
 const r=example(['A/a.ts','A/a.ts','A/b.ts','B/c.ts'],[[0,1],[1,2],[0,2],[0,2],[2,3],[3,2]]);
 const c=r.verdicts[0]!.chunk.scipEdges as ScipEdge[];c.push(c[0]!);
 const a=architecture(r);expect(a.modules[0]).toMatchObject({fanOut:1,fanIn:0,instability:1});
 expect(a.directories.map(d=>[d.path,d.fanIn,d.fanOut])).toEqual([['A',1,1],['B',1,1]]);
 expect(a.symbols.find(s=>s.key==='0')).toMatchObject({fanOut:2,fanIn:0});
 const cell=a.dsm!.cells.find(c=>c.from==='A/a.ts'&&c.to==='A/b.ts')!;
 expect(cell.sites).toBe(3);expect(cell.evidence.map(i=>a.evidence[i]!.to)).toEqual(['2','2','2']);
 expect(a.dsm!.cells.some(c=>c.from===c.to&&c.sites===1)).toBe(true);
 expect(a.modules[1]!.component).toBe(a.modules[2]!.component);expect(a.modules[0]!.component).not.toBe(a.modules[1]!.component);
 expect(a.modules[2]!.impact).toBe(2);expect(a.modules[2]!.harmonicIn).toBeCloseTo(.75);
});
it('deterministic communities separate cliques, flag mixed directories and do not depend on insertion order',()=>{
 const r=example(['a/x','a/y','b/z','a/p','b/q','b/r'],[[0,1],[1,2],[2,0],[3,4],[4,5],[5,3],[0,3]]);
 const a=architecture(r);expect(a.communities!.map(c=>c.members.length)).toEqual([3,3]);
 expect(a.directoryDeviation!.mixedCommunities).toBe(2);expect(a.directoryDeviation!.splitDirectories).toBe(2);
 r.verdicts.reverse();for(const v of r.verdicts)(v.chunk.scipEdges as ScipEdge[]).reverse();
 expect(architecture(r)).toEqual(a);
});
it('reports file-local class proxies only from declared owners, not dotted names alone',()=>{
 const r=example(['a','a','a','b','b','c'],[[1,4],[2,4],[1,2]]);
 for(const [i,name] of ['A','A.run','A.read','B','B.work','Fake.fn'].entries())Object.assign(r.verdicts[i]!.chunk,{name,kind:name.includes('.')?'function':'class'});
 const a=architecture(r);expect(a.classes).toHaveLength(2);expect(a.classes[0]).toMatchObject({path:'a',name:'A',wmc:4,cbo:1,rfc:3,methods:['1','2']});
 expect(a.classes[1]!.cbo).toBe(1);const x=architecture({...r,stats:{...r.stats,semantic:undefined}});
 expect(x.classes[0]).toMatchObject({wmc:4,cbo:null,rfc:null});
});
it('independently checks degree, SCC, directed harmonic centrality and reverse impact by Floyd–Warshall',()=>{
 let seed=2306;const next=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
 for(let trial=0;trial<40;trial++){
  const n=2+next()%8,paths=Array.from({length:n},(_,i)=>String(i));const edges:Pair[]=[];
  const d=paths.map((_,i)=>paths.map((_,j)=>i===j?0:Infinity));
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j&&(j===i+1||next()%5===0)){edges.push([i,j]);d[i]![j]=1}
  const a=architecture(example(paths,edges));
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)d[i]![j]=Math.min(d[i]![j]!,d[i]![k]!+d[k]![j]!);
  a.modules.forEach((m,i)=>{
   const distances=d.map(row=>row[i]!).filter(x=>x>0&&Number.isFinite(x));
   expect(m.impact).toBe(distances.length);expect(m.harmonicIn).toBeCloseTo(distances.reduce((s,v)=>s+1/v,0)/(n-1));
   expect(m.fanOut).toBe(edges.filter(e=>e[0]===i).length);expect(m.fanIn).toBe(edges.filter(e=>e[1]===i).length);
   a.modules.forEach((other,j)=>expect(m.component===other.component).toBe(Number.isFinite(d[j]![i]!+d[i]![j]!)));
  });
 }
});
it('budget guard does not construct a dense matrix or silently approximate expensive metrics',()=>{
 const n=5000,r=example(Array.from({length:n},(_,i)=>`pack/${i}`),Array.from({length:n-1},(_,i)=>[i,i+1] as Pair));
 const a=architecture(r);expect(a.modules).toHaveLength(n);expect(a.dsm!.cells).toHaveLength(n-1);
 expect(a.modules.every(m=>m.impact===null&&m.harmonicIn===null)).toBe(true);expect(a.limitations.join('')).toContain('预算');
});
it('projects actual verified fixture symbols, scope and no-index fallback',async()=>{
 const root='scripts/precision-check/ts';const actual=architecture(await scanProject(root,{scip:join(root,'index.scip')}));
 expect(actual.modules.map(m=>[m.path,m.fanIn,m.fanOut])).toEqual([['checkout.ts',0,1],['pricing.ts',1,0]]);
 expect(actual.evidence).toHaveLength(3);expect(architecture(await scanProject(root)).dsm).toBeNull();
});
it('does not attribute an out-of-class dotted name or a malformed range to a declared class',()=>{
 const r=example(['a','a','b','b'],[[1,3]]);
 for(const [i,name] of ['C','C.alien','B','B.method'].entries())Object.assign(r.verdicts[i]!.chunk,{name,kind:name.includes('.')?'function':'class'});
 Object.assign(r.verdicts[1]!.chunk,{line:4,endLine:7});
 expect(architecture(r).classes[0]).toMatchObject({methods:[],wmc:null,cbo:null,rfc:null});
 expect(architecture(r).dsm).toBeNull();
});
it('rejects overlapping assignments, duplicate keys and untrusted snapshots',()=>{
 const r=example(['lib/a.ts','lib/b.ts','lib/c.ts'],[[0,1]]);
 (r.verdicts[0]!.chunk.scipEdges as ScipEdge[]).push(site('2',0));
 expect(architecture(r).dsm).toBeNull();
 const s=example(['x','y'],[[0,1]]);s.verdicts.push(s.verdicts[1]!);expect(architecture(s).evidence).toEqual([]);
 expect(architecture({...r,stats:{...r.stats,semantic:undefined}}).communities).toBeNull();
});
it('rejects sparse ranges even when the missing coordinate would pass relational checks',()=>{
 const r=example(['a','b'],[]),edges=r.verdicts[0]!.chunk.scipEdges as ScipEdge[];
 for(const length of [3,4])for(let hole=0;hole<length;hole++){
  const range=length===3?[0,0,1]:[0,0,0,1];delete range[hole];
  edges.push({...site('1',0),range});
 }
 const a=architecture(r);expect(a.evidence).toEqual([]);expect(a.dsm).toBeNull();expect(a.limitations.join('')).toContain('排除 7 条');
});
it('counts distinct conflicting records, not repeated copies, and retains unrelated sites',()=>{
 const r=example(['a','b','c'],[[0,1]]),edges=r.verdicts[0]!.chunk.scipEdges as ScipEdge[];
 edges.push(site('2',0));expect(architecture(r).limitations.join('')).toContain('排除 2 条');
 edges.push(site('1',0),site('2',0),site('1',1));
 const a=architecture(r);expect(a.limitations.join('')).toContain('排除 2 条');expect(a.evidence.map(e=>e.range)).toEqual([[0,1,0,2]]);
 edges.push({...site('1',0),symbol:'new-conflicting-symbol'});
 expect(architecture(r).limitations.join('')).toContain('排除 3 条');
});
it('verifies class measurement units against the independent .NET fixture',async()=>{
 const root='scripts/precision-check/cs';const a=architecture(await scanProject(root,{scip:join(root,'index.scip')}));
 expect(a.classes.map(c=>[c.name,c.wmc,c.cbo,c.rfc])).toEqual([['Pricing',2,1,2],['Receipt',3,1,4]]);
 expect(a.dsm!.cells.find(c=>c.from==='Receipt.cs'&&c.to==='Pricing.cs')!.sites).toBe(1);
});
