import {posix} from 'node:path';
import {compareCodepoints as cmp} from '../core/determinism';
import {tarjan} from '../core/tarjan';

type Arc={from:string;to:string};
type Graph=Map<string,Set<string>>;
type Kinds=Map<string,Map<string,Set<string>>>;
type Cycle={files:string[];size:number;internal:number;path:string[];steps:(Arc&{kinds:string[]})[]};
const ordered=(values:Iterable<string>)=>[...values].sort(cmp);
const rounds=12;

// Bounded one-level modularity moves on the undirected, unweighted projection. A move
// can disconnect a previous label; split it into connected pieces before publishing.
function clusters(nodes:string[],adj:Graph){
 const labels=new Map<string,string>(),volumes=new Map<string,number>();let total=0;
 for(const u of nodes){const k=adj.get(u)!.size;labels.set(u,u);volumes.set(u,k);total+=k}
 const order=nodes.filter(u=>adj.get(u)!.size).sort((a,b)=>adj.get(a)!.size-adj.get(b)!.size||cmp(a,b));
 let converged=true;
 for(let pass=0;pass<rounds;pass++){
  converged=true;
  for(const u of order){
   const prev=labels.get(u)!,neighbors=adj.get(u)!,deg=neighbors.size;
   volumes.set(prev,volumes.get(prev)!-deg);
   const ties=new Map<string,number>();
   for(const v of neighbors){const key=labels.get(v)!;ties.set(key,(ties.get(key)??0)+1)}
   const score=(key:string)=>(ties.get(key)??0)*total-deg*volumes.get(key)!;
   let best=prev,max=score(prev);
   for(const key of ties.keys()){
    const value=score(key);
    if(value>max||(value===max&&best!==prev&&cmp(key,best)<0)){best=key;max=value}
   }
   if(best!==prev){converged=false;labels.set(u,best)}
   volumes.set(best,volumes.get(best)!+deg);
  }
  if(converged)break;
 }
 const parts:string[][]=[],seen=new Set<string>();
 for(const u of nodes){
  if(seen.has(u))continue;
  const members=[u];seen.add(u);
  for(let i=0;i<members.length;i++)for(const v of adj.get(members[i]!)!){
   if(!seen.has(v)&&labels.get(v)===labels.get(u)){members.push(v);seen.add(v)}
  }
  parts.push(members.sort(cmp));
 }
 return {parts,converged};
}

// A single BFS per disjoint SCC finds a shortest cycle through its canonical first
// vertex, not necessarily the shortest cycle in the whole component. No all-pairs search.
function cycles(nodes:string[],graph:Graph,kinds?:Kinds):Cycle[]{
 const result:Cycle[]=[];
 for(const files of tarjan(nodes,graph)){
  if(files.length<2)continue;
  files.sort(cmp);
  const members=new Set(files),start=files[0]!,queue=[start],parent=new Map([[start,start]]);
  let internal=0,last:string|undefined;
  for(let i=0;i<queue.length;i++){
   const u=queue[i]!;
   for(const v of graph.get(u)??[]){
    if(!members.has(v))continue;
    internal++;
    if(v===start&&last===undefined)last=u;
    if(!parent.has(v)){queue.push(v);parent.set(v,u)}
   }
  }
  if(last===undefined)throw Error('强连通分量缺失回路');
  const path=[start];
  for(let v=last;v!==start;v=parent.get(v)!)path.push(v);
  path.push(start);path.reverse();
  const steps=path.slice(1).map((to,i)=>{
   const from=path[i]!;
   return {from,to,kinds:kinds?ordered(kinds.get(from)!.get(to)!):['CALLS']};
  });
  result.push({files,size:files.length,internal,path,steps});
 }
 return result.sort((a,b)=>b.size-a.size||cmp(a.files[0]!,b.files[0]!));
}

/** Recover only within the supplied file universe. Direction and evidence kinds survive
 * grouping; neither directory names nor changes can invent a structural relationship. */
export function recover(files:readonly string[],calls:readonly Arc[],deps:readonly (Arc&{kind:string})[],pairs:readonly {a:string;b:string;together:number}[]){
 const nodes=ordered(new Set(files)),adj:Graph=new Map(),direct:Graph=new Map(),all:Graph=new Map(),kinds:Kinds=new Map();
 for(const u of nodes)adj.set(u,new Set());
 function add({from,to}:Arc,kind:string,call:boolean){
  if(from===to||!adj.has(from)||!adj.has(to)||!kind)return;
  adj.get(from)!.add(to);adj.get(to)!.add(from);
  let row=kinds.get(from);if(!row)kinds.set(from,row=new Map());
  let set=row.get(to);if(!set)row.set(to,set=new Set());set.add(kind);
  if(call){if(!direct.has(from))direct.set(from,new Set());direct.get(from)!.add(to)}
 }
 for(const e of calls)add(e,'CALLS',true);
 for(const e of deps)add(e,e.kind,false);
 for(const [u,row] of kinds)all.set(u,new Set(ordered(row.keys())));
 for(const [u,row] of direct)direct.set(u,new Set(ordered(row)));
 const {parts,converged}=clusters(nodes,adj);
 const dirs=new Map<string,string[]>(),directory=new Map<string,string>();
 const modules=parts.map(members=>{
  const id=members[0]!,counts=new Map<string,number>();
  for(const u of members){const dir=posix.dirname(u);directory.set(u,dir);counts.set(dir,(counts.get(dir)??0)+1)}
  const directories=Array.from(counts,([path,files])=>({path,files})).sort((a,b)=>b.files-a.files||cmp(a.path,b.path));
  for(const {path} of directories){if(!dirs.has(path))dirs.set(path,[]);dirs.get(path)!.push(id)}
  const anchor=posix.basename(id),main=directories[0]!.path;
  const name=members.length===1||main==='.'?anchor:posix.basename(main)+' · '+anchor;
  return {id,name,files:members,directories,internal:0,incoming:0,outgoing:0,crossDirectory:0,cochanges:0,crossChanges:0};
 });
 const owner=new Map<string,typeof modules[number]>();
 for(const m of modules)for(const f of m.files)owner.set(f,m);
 const splitDirectories=ordered(dirs.keys()).filter(path=>dirs.get(path)!.length>1).map(path=>({path,modules:dirs.get(path)!}));
 const links:(Arc&{edges:number})[]=[];
 for(const m of modules){
  const targets=new Map<string,number>();
  for(const u of m.files)for(const v of all.get(u)??[]){
   const target=owner.get(v)!;
   if(target===m){m.internal++;if(directory.get(u)!==directory.get(v))m.crossDirectory++}
   else{m.outgoing++;target.incoming++;targets.set(target.id,(targets.get(target.id)??0)+1)}
  }
  for(const to of ordered(targets.keys()))links.push({from:m.id,to,edges:targets.get(to)!});
 }
 const changes=new Map<string,{a:string;b:string;together:number}>(),cross=new Map<string,{a:string;b:string;together:number}>();
 const limitations=[
  '范围只含输入文件；忽略文件自环和越界关系。静态连接按有向文件对去重，不是调用次数。',
  '按全部静态关系的无向邻接做局部模块度优化，最多 12 轮，再拆分不连通部分。孤立文件单列；候选不是设计意图。',
  '目录按直接父目录统计；同改独立计量，无向文件对去重后按次数相加，不是独立提交数。相同目录或同改本身不建边。',
  '每个多文件强连通分量列出一条经过首文件的闭合路径；其余成员不一定经过该路径。全类型包含调用，不应与纯调用循环相加。',
 ];
 if(!converged)limitations.push('分组达到迭代上限，当前划分可能未稳定。');
 const conflicts=new Set<string>();
 for(const p of pairs){
  if(!owner.has(p.a)||!owner.has(p.b)||p.a===p.b||!Number.isSafeInteger(p.together)||p.together<=0)continue;
  const [a,b]=cmp(p.a,p.b)<0?[p.a,p.b] as const:[p.b,p.a] as const;
  const key=JSON.stringify([a,b]),previous=changes.get(key);
  if(previous&&previous.together!==p.together)conflicts.add(key);
  else changes.set(key,{a,b,together:p.together});
 }
 if(conflicts.size)limitations.push(`排除 ${conflicts.size} 对同改计数冲突的文件。`);
 for(const [key,p] of changes){
  if(conflicts.has(key))continue;
  const x=owner.get(p.a)!,y=owner.get(p.b)!;
  if(x===y){x.cochanges+=p.together;continue}
  x.crossChanges+=p.together;y.crossChanges+=p.together;
  const [a,b]=[x.id,y.id].sort(cmp) as [string,string];
  const pairKey=JSON.stringify([a,b]);
  if(!cross.has(pairKey))cross.set(pairKey,{a,b,together:0});
  cross.get(pairKey)!.together+=p.together;
 }
 const cochangeLinks=[...cross.values()].sort((x,y)=>y.together-x.together||cmp(x.a,y.a)||cmp(x.b,y.b));
 return {modules,links,cochangeLinks,splitDirectories,cycles:{calls:cycles(nodes,direct),all:cycles(nodes,all,kinds)},limitations};
}
