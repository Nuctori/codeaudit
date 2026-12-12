import type {Graph} from './cfg';
import type {SyntaxNode as Node} from '../../lang/pack';
import {transferOf} from './facts';

function closure(seed:number,adj:number[][]){
 const found=new Set([seed]);
 for(const n of found)for(const v of adj[n]!)found.add(v);
 return found;
}
function same<T>(a:Set<T>,b:Set<T>){return a.size===b.size&&[...a].every(x=>b.has(x))}
function sorted(ids:Set<number>){return [...ids].sort((a,b)=>a-b)}
/** Every transfer must converge or the entire function is omitted. No partial fixpoints. */
function settle(order:number[],update:(i:number)=>boolean){
 for(let round=0;round<order.length*2+4;round++){
  let changed=false;for(const i of order)if(update(i))changed=true;
  if(!changed)return;
 }
 throw new RangeError('flow fixed point budget');
}
function dominators(entry:number,pred:number[][],succ:number[][]){
 const all=closure(entry,succ),order=[...all];
 const sets=pred.map((_,i)=>i===entry?new Set([i]):all.has(i)?new Set(all):new Set<number>());
 settle(order,i=>{
  if(i===entry)return false;
  const parents=pred[i]!.filter(p=>all.has(p));
  const next=new Set([...sets[parents[0]!]!].filter(d=>parents.every(p=>sets[p]!.has(d))));
  next.add(i);if(same(sets[i]!,next))return false;sets[i]=next;return true;
 });
 return sets.map((set,i)=>{
  let best:number|null=null;
  for(const d of set)if(d!==i&&(best===null||sets[d]!.size>sets[best]!.size))best=d;
  return best;
 });
}

type Def={block:number,variable:string};
export function solve(g:Graph,fn:Node,notes:Set<string>){
 const {steps,edges,entry,exit}=g;
 const graph=()=>steps.map(()=>[] as number[]);
 const pred=graph(),succ=graph();
 for(const {from,to} of edges){pred[to]!.push(from);succ[from]!.push(to)}
 const reachable=closure(entry,succ),order=[...reachable];
 const idom=dominators(entry,pred,succ),post=dominators(exit,succ,pred);
 const declared=new Set<string>(),facts=steps.map(s=>transferOf(s,fn,notes,declared));
 if(facts.reduce((n,f)=>n+f.defs.length+f.uses.length,0)>768)throw new RangeError('variable budget');
 const generated=facts.map((f,block)=>f.defs.map(variable=>({block,variable})));
 const reaching=steps.map(()=>new Set<Def>()),out=steps.map(()=>new Set<Def>());
 settle(order,i=>{
  const input=new Set(pred[i]!.flatMap(p=>[...out[p]!]));reaching[i]=input;
  const result=new Set(generated[i]);
  for(const d of input)if(!facts[i]!.defs.includes(d.variable))result.add(d);
  if(same(result,out[i]!))return false;out[i]=result;return true;
 });
 const liveIn=steps.map(()=>new Set<string>()),liveOut=steps.map(()=>new Set<string>());
 settle([...order].reverse(),i=>{
  const after=new Set(succ[i]!.flatMap(s=>[...liveIn[s]!]));liveOut[i]=after;
  const before=new Set(facts[i]!.uses);
  for(const x of after)if(!facts[i]!.defs.includes(x))before.add(x);
  if(same(before,liveIn[i]!))return false;liveIn[i]=before;return true;
 });
 const env=steps.map(()=>new Map<string,string>());
 // Must-agree literal propagation. An absent value is unknown, never an implicit zero.
 const opaque=notes.size>0;
 if(!opaque)settle(order,i=>{
  const parents=pred[i]!.filter(p=>reachable.has(p));
  const map=new Map<string,string>(parents.length?env[parents[0]!]:undefined);
  for(const [key,value] of map)if(!parents.every(p=>env[p]!.get(key)===value))map.delete(key);
  const f=facts[i]!,val=f.literal??(f.copy?map.get(f.copy):undefined);
  for(const key of f.defs)map.delete(key);
  if(val!==undefined&&f.defs.length===1)map.set(f.defs[0]!,val);
  if(map.size===env[i]!.size&&[...map].every(([k,v])=>env[i]!.get(k)===v))return false;
  env[i]=map;return true;
 });
 const forward=graph(),backward=graph();
 const defUse:{from:number,to:number,variable:string}[]=[],controlDeps:{from:number,to:number}[]=[];
 function depend(from:number,to:number){forward[from]!.push(to);backward[to]!.push(from)}
 for(const i of order){
  for(const d of reaching[i]!)if(facts[i]!.uses.includes(d.variable)){
   defUse.push({from:d.block,to:i,variable:d.variable});depend(d.block,i);
  }
  if(succ[i]!.length<2)continue;
  const seen=new Set<number>();
  for(const child of succ[i]!){
   let j:number|null=child;
   while(j!==null&&j!==post[i]&&j!==i&&!seen.has(j)){
    seen.add(j);controlDeps.push({from:i,to:j});depend(i,j);j=post[j]??null;
   }
  }
 }
 const blocks=steps.map(({id,kind,line,endLine})=>{
  const {defs,uses,copy}=facts[id]!;
  return {id,kind,line,endLine,reachable:reachable.has(id),idom:idom[id]!,defs,uses,
   liveIn:[...liveIn[id]!].sort(),liveOut:[...liveOut[id]!].sort(),constants:[...env[id]!.keys()].sort(),
   aliases:copy&&reachable.has(id)?[{target:defs[0]!,source:copy}]:[]};
 });
 const slices=order.map(block=>({block,forward:sorted(closure(block,forward)),backward:sorted(closure(block,backward))}));
 return {blocks,edges,defUse,controlDeps,slices};
}
