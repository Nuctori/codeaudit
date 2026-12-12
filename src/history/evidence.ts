import type {Fact} from './facts';
import {definitions} from './metrics';
import {tarjan} from '../core/tarjan';

/** Per-metric source records. Keep these separate from risk signals: a pure function is not an issue. */
export function metricEvidence(nodes:Fact[], issues:{metric:string;file:string;line:number;label:string}[], metrics:Record<string,number|null>):Record<string,string[]> {
 const e:Record<string,string[]> = Object.fromEntries(Object.keys(definitions).map(k=>[k,[]]));
 const add=(key:string,line:string)=>{
  // Only registered metrics have evidence buckets; ignore unknown or inherited keys.
  if(!Object.hasOwn(e,key)) return;
  e[key]?.push(line);
 };
 for(const i of issues)add(i.metric,`${i.file}:${i.line} · ${i.label}`);
 const byId=new Map(nodes.map(n=>[n.id,n]));
 const label=(n:Fact)=>`${n.file}:${n.line} · ${n.name}`;
 const edges=new Map<string,Set<string>>();
 const files=new Set<string>(),errors=new Set<string>();
 for(const n of nodes){
  const text=label(n);
  if(!files.has(n.file)){files.add(n.file);add('files',n.file)}
  if(n.parseError&&!errors.has(n.file)){errors.add(n.file);add('parseErrors',text)}
  add('chunks',text);if(n.purity!=null)add(n.purity.toLowerCase(),text);
  if(n.purity==='UNKNOWN')add('proof',text+' · UNKNOWN');
  if(n.covered!=null)add('coverage',text+(n.covered?' · 可达':' · 未触达'));
  // Mirror the existing project-wide topology metric's overload exclusion.
  const targets=new Set(n.calls.filter(id=>{
   const to=byId.get(id);
   return to && id!==n.id && (!n.name||n.file!==to.file||to.name!==n.name);
  }));
  edges.set(n.id,targets);
 }
 for(const [key,size] of [['files',files.size],['parseErrors',errors.size],['skippedFiles',0]] as const){
  const count=metrics[key]??0;
  if(count>size)add(key,`扫描统计 · 另有 ${count-size} 个文件未提供符号位置`);
 }
 const comps=tarjan(byId.keys(),edges),membership=new Map<string,number>();
 comps.forEach((g,i)=>{for(const id of g)membership.set(id,i)});
 const depths:number[]=[],steps:{to:number;line:string}[]=[];
 let deepest=0;
 // Tarjan returns successors before predecessors, allowing a single longest-path pass.
 comps.forEach((group,i)=>{
  depths[i]=0;
  if(group.length>1)add('cycles',group.map(id=>label(byId.get(id)!)).join(' ｜ '));
  for(const id of group)for(const to of edges.get(id)!){
   const from=byId.get(id)!;
   const sites=(from.scipEdges??[]).filter(e=>e.target===to).map(e=>{
    const r=e.range;
    return 'SCIP · '+e.symbol+' · UTF-16 '+(r[0]!+1)+':'+(r[1]!+1)+'–'+((r.length===3?r[0]!:r[2]!)+1)+':'+(r[r.length-1]!+1);
   });
   const line=[label(from)+' → '+label(byId.get(to)!),...sites].join(' ｜ ');
   add('knownEdges',line);
   const j=membership.get(to)!;
   if(j===i)add('backEdges',line);
   else if(depths[j]!+1>depths[i]!){depths[i]=depths[j]!+1;steps[i]={to:j,line}}
  }
  if(depths[i]!>depths[deepest]!)deepest=i;
 });
 for(let i=deepest;steps[i];i=steps[i]!.to)add('dagDepth',steps[i]!.line);
 return e;
}
