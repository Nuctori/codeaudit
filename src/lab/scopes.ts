import {compareCodepoints as cmp} from '../core/determinism';

type Edge={from:string;to:string};
type Dep=Edge&{kind:string};
type FileInfo={path:string;origin:string};
type Pair={a:string;b:string};
type Release={files:readonly string[];calls:readonly Edge[];dependencies:readonly Dep[]};
type Degree={fanIn:number;fanOut:number};
type Evidence={kind:'call'|'dependency'|'possible'|'history'|'insufficient';kinds:string[]};
const names=['total','business','verification','editor','withoutVerification','isolation','withoutIsolation','verificationOnly','test','runtime'] as const;
type Scope=typeof names[number];
type Field='FanIn'|'FanOut'|'Rank'|'DependencyFanIn'|'DependencyFanOut';
type Metric=FileInfo&Record<`${Scope}${Field}`,number|null>&Record<`${Scope}DependencyByKind`,Record<string,Degree>|null>;
const degree=():Degree=>({fanIn:0,fanOut:0});
const empty=()=>({calls:degree(),dependencies:degree(),kinds:new Map<string,Degree>()});
const pairKey=(x:string,y:string)=>JSON.stringify(x<y?[x,y]:[y,x]);

/** Collapse duplicate sites per directed neighbor before projecting. Candidate edges never enter degrees. */
function relations(inventory:Set<string>,calls:readonly Edge[],deps:readonly Dep[],possible:readonly Edge[]){
 const directed=new Map<string,Edge&{call:boolean;kinds:Set<string>}>();
 const observed=new Map<string,{call:boolean;possible:boolean;kinds:Set<string>}>();
 function record({from,to}:Edge,relation:'call'|'dependency'|'possible',kind?:string){
  if(from===to||!inventory.has(from)||!inventory.has(to))return;
  const key=pairKey(from,to);
  let pair=observed.get(key);
  if(!pair){pair={call:false,possible:false,kinds:new Set()};observed.set(key,pair)}
  if(relation==='possible'){pair.possible=true;return}
  const direction=JSON.stringify([from,to]);
  let edge=directed.get(direction);
  if(!edge){edge={from,to,call:false,kinds:new Set()};directed.set(direction,edge)}
  if(relation==='call'){edge.call=true;pair.call=true}
  else if(kind!==undefined){edge.kinds.add(kind);pair.kinds.add(kind)}
 }
 for(const e of calls)record(e,'call');
 for(const e of deps)record(e,'dependency',e.kind);
 for(const e of possible)record(e,'possible');
 function classify({a,b}:Pair):Evidence{
  if(a===b||!inventory.has(a)||!inventory.has(b))return {kind:'insufficient',kinds:[]};
  const found=observed.get(pairKey(a,b));
  const kinds=found?[...found.kinds].sort(cmp):[];
  return {kind:found?.call?'call':kinds.length?'dependency':found?.possible?'possible':'history',kinds};
 }
 return {inventory,directed,classify};
}

/** Incoming and outgoing counts are distinct external files, never sites. Unknown is not zero. */
export function scopes(files:readonly FileInfo[],calls:readonly Edge[],dependencies:readonly Dep[],release:Release|null,
 pairs:readonly Pair[],possible:readonly Edge[],verified:readonly string[]){
 const origins=new Map<string,string>();
 for(const {path,origin} of files){
  if(origins.has(path)&&origins.get(path)!==origin)throw Error('同一路径的来源冲突');
  origins.set(path,origin);
 }
 const full=relations(new Set(verified.filter(p=>origins.has(p))),calls,dependencies,possible);
 const runtime=release?relations(new Set(release.files),release.calls,release.dependencies,[]):null;
 for(const p of runtime?.inventory??[])if(!origins.has(p))origins.set(p,'unknown');
 const metrics=[...origins].map(([path,origin])=>({path,origin} as Metric));
 const rankings={} as Record<Exclude<Scope,'runtime'>,string[]>&{runtime:string[]|null};
 const isVerification=(p:string)=>origins.get(p)==='verification'||origins.get(p)==='test';
 const isolated=(p:string)=>p.startsWith('isolated_verification/');
 const production=(p:string)=>origins.get(p)==='production';
 const all=()=>true;
 // Source-only scopes intentionally retain every verified target. Exclusion scopes remove both ends.
 const source:Record<Scope,(p:string)=>boolean>={
  total:all,runtime:all,business:production,verification:isVerification,editor:p=>origins.get(p)==='tooling',
  verificationOnly:p=>origins.get(p)==='verification',test:p=>origins.get(p)==='test',isolation:isolated,
  withoutVerification:p=>!isVerification(p),withoutIsolation:p=>!isolated(p)
 };
 for(const scope of names){
  const graph=scope==='runtime'?runtime:full;
  const member=scope==='business'||scope==='withoutVerification'||scope==='withoutIsolation'?source[scope]:all;
  const values=new Map<string,ReturnType<typeof empty>>();
  if(graph){
   for(const path of graph.inventory)if(member(path))values.set(path,empty());
   for(const {from,to,call,kinds} of graph.directed.values()){
    if(!source[scope](from))continue;
    const a=values.get(from),b=values.get(to);
    if(!a||!b)continue;
    if(call){a.calls.fanOut++;b.calls.fanIn++}
    if(!kinds.size)continue;
    a.dependencies.fanOut++;b.dependencies.fanIn++;
    for(const kind of kinds){
     const out=a.kinds.get(kind)??degree(),into=b.kinds.get(kind)??degree();
     out.fanOut++;into.fanIn++;a.kinds.set(kind,out);b.kinds.set(kind,into);
    }
   }
  }
  for(const row of metrics){
   const v=values.get(row.path);
   row[`${scope}FanIn`]=v?.calls.fanIn??null;
   row[`${scope}FanOut`]=v?.calls.fanOut??null;
   row[`${scope}DependencyFanIn`]=v?.dependencies.fanIn??null;
   row[`${scope}DependencyFanOut`]=v?.dependencies.fanOut??null;
   row[`${scope}DependencyByKind`]=v?Object.fromEntries([...v.kinds].sort(([a],[b])=>cmp(a,b))):null;
   row[`${scope}Rank`]=null;
  }
  // Tie breakers stabilize presentation only. Equal inbound counts share the same competition rank.
  const eligible=metrics.filter(r=>production(r.path)&&values.has(r.path));
  const incoming=(r:Metric)=>r[`${scope}FanIn`]!;
  eligible.sort((a,b)=>incoming(b)-incoming(a)||b[`${scope}FanOut`]!-a[`${scope}FanOut`]!||cmp(a.path,b.path));
  let rank=0;
  eligible.forEach((row,i)=>{
   if(!i||incoming(row)!==incoming(eligible[i-1]!))rank=i+1;
   row[`${scope}Rank`]=rank;
  });
  if(scope==='runtime'&&!runtime)rankings.runtime=null;
  else rankings[scope]=eligible.map(r=>r.path);
 }
 const pairEvidence=pairs.map(({a,b})=>({a,b,...full.classify({a,b}),runtime:runtime?.classify({a,b})??null}));
 return {metrics,rankings,pairEvidence};
}
