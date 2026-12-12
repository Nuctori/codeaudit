import {posix} from 'node:path';
import type {Chunk,ScanReport} from '../core/types';
import {compareCodepoints as cmp} from '../core/determinism';
import {tarjan} from '../core/tarjan';

// Measured in vertex/edge visits, not elapsed time: the same input always gets the same budget decision.
const BFS_BUDGET=5_000_000, COMMUNITY_ROUNDS=16, COMMUNITY_BUDGET=12_000_000;
import {callEvidence,type Site} from './callEvidence';
type Graph=Map<string,Set<string>>;
const ordered=(values:Iterable<string>)=>[...values].sort(cmp);

/** No chunk.calls, spelling or location heuristics. Repeated evidence counts once; contradictory sites count neither way. */
function observed(chunks:Chunk[],report:ScanReport,notes:string[]):Site[]{
 const {sites,rejected}=callEvidence(report,chunks);
 if(rejected)notes.push(`排除 ${rejected} 条无效、冲突或缺失目标的调用证据。`);
 return [...sites.values()].filter((e):e is Site=>e!==null).sort((a,b)=>cmp(a.path,b.path)||a.range[0]!-b.range[0]!||a.range[1]!-b.range[1]!||a.range[3]!-b.range[3]!);
}

/** Distinct-neighbour, loop-free directed projection. Diagonals are retained separately by the DSM. */
function project(nodes:string[],sites:Site[],ends:(site:Site)=>[string,string]){
 const incoming:Graph=new Map(),outgoing:Graph=new Map();let arcs=0;
 for(const e of sites){
  const [a,b]=ends(e);
  for(const n of [a,b])if(!outgoing.has(n)){outgoing.set(n,new Set());incoming.set(n,new Set())}
  if(a!==b&&!outgoing.get(a)!.has(b)){
   outgoing.get(a)!.add(b);incoming.get(b)!.add(a);arcs++;
  }
 }
 const component=new Map<string,string>();
 for(const group of tarjan(outgoing.keys(),outgoing)){
  const id=group.reduce((x,y)=>cmp(x,y)<0?x:y);
  for(const n of group)component.set(n,id);
 }
 const rows=nodes.map(path=>{
  const fanIn=incoming.get(path)?.size??null,fanOut=outgoing.get(path)?.size??null;
  const instability=fanIn!==null&&fanOut!==null&&fanIn+fanOut>0?fanOut/(fanIn+fanOut):null;
  return {path,fanIn,fanOut,instability,component:component.get(path)??null};
 });
 return {rows,incoming,outgoing,arcs};
}

function upstream(path:string,graph:Graph,withinBudget:boolean){
 if(!withinBudget||!graph.has(path))return {impact:null,harmonicIn:null};
 const distance=new Map([[path,0]]),queue=[path];let sum=0;
 for(let i=0;i<queue.length;i++){
  const key=queue[i]!,next=distance.get(key)!+1;
  for(const n of graph.get(key)!)if(!distance.has(n)){
   distance.set(n,next);sum+=1/next;queue.push(n);
  }
 }
 return {impact:queue.length-1,harmonicIn:graph.size>1?sum/(graph.size-1):null};
}

/** One local-moving phase of modularity maximisation on an unweighted undirected projection.
 * Compare integer scores after removing u. Keep the current label on ties, then lexical order.
 * This is a reproducible partition candidate, not an optimality or design-quality assertion. */
function partition(incoming:Graph,outgoing:Graph,notes:string[]){
 const adj:Graph=new Map(),label=new Map<string,string>(),vol=new Map<string,number>();let total=0;
 for(const [p,ins] of incoming){
  const set=new Set([...ins,...outgoing.get(p)!]);if(!set.size)continue;
  adj.set(p,set);total+=set.size;label.set(p,p);vol.set(p,set.size);
 }
 if(!total)return null;
 if((total+adj.size)*COMMUNITY_ROUNDS>COMMUNITY_BUDGET){notes.push('社区移动超出遍历预算，未计算分区和目录偏差。');return null}
 const order=[...adj.keys()].sort((a,b)=>adj.get(a)!.size-adj.get(b)!.size||cmp(a,b));
 let converged=false;
 for(let round=0;round<COMMUNITY_ROUNDS;round++){
  let changed=false;
  for(const u of order){
   const prev=label.get(u)!,neighbors=adj.get(u)!,k=neighbors.size,links=new Map<string,number>();
   vol.set(prev,vol.get(prev)!-k);
   for(const v of neighbors){const id=label.get(v)!;links.set(id,(links.get(id)??0)+1)}
   const score=(id:string)=>(links.get(id)??0)*total-k*vol.get(id)!;
   let best=prev,high=score(prev);
   for(const id of links.keys()){
    const s=score(id);
    if(s>high||s===high&&best!==prev&&cmp(id,best)<0){best=id;high=s}
   }
   if(best!==prev){label.set(u,best);changed=true}
   vol.set(best,vol.get(best)!+k);
  }
  if(!changed){converged=true;break}
 }
 if(!converged)notes.push(`社区分区达到 ${COMMUNITY_ROUNDS} 轮上限，仅展示当前候选。`);
 const groups=new Map<string,string[]>();
 for(const path of ordered(adj.keys())){
  const id=label.get(path)!;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id)!.push(path);
 }
 const directories=new Map<string,Set<string>>();
 const communities=[...groups.values()].map(members=>{
  const id=members[0]!,paths=ordered(new Set(members.map(p=>posix.dirname(p))));
  for(const path of members)label.set(path,id);
  for(const dir of paths){if(!directories.has(dir))directories.set(dir,new Set());directories.get(dir)!.add(id)}
  return {id,members,directories:paths};
 });
 const split=ordered(directories.keys()).filter(path=>directories.get(path)!.size>1).map(path=>({path,communities:ordered(directories.get(path)!)}));
 const mixed=communities.filter(c=>c.directories.length>1).map(c=>c.id);
 return {label,communities,deviation:{mixedCommunities:mixed.length,splitDirectories:split.length,mixed,split,converged}};
}

function matrix(sites:Site[],order:string[]){
 const index=new Map<string,{from:string,to:string,sites:number,evidence:number[]}>();
 sites.forEach(({path:from,targetPath:to},i)=>{
  const pair=JSON.stringify([from,to]);
  let cell=index.get(pair);if(!cell){cell={from,to,sites:0,evidence:[]};index.set(pair,cell)}
  cell.sites++;cell.evidence.push(i);
 });
 return {order,cells:[...index.values()].sort((a,b)=>cmp(a.from,b.from)||cmp(a.to,b.to))};
}

function classMetrics(chunks:Chunk[],sites:Site[]){
 const ids=new Map<string,Chunk|null>(),owners=new Map<string,string>();
 const classes=chunks.filter(c=>c.kind==='class'&&!c.parseError);
 const groups=new Map<string,{methods:Chunk[],neighbours:Set<string>,responses:Set<string>,observed:boolean}>();
 for(const c of classes){
  const id=JSON.stringify([c.file,c.name]);ids.set(id,ids.has(id)?null:c);owners.set(c.key,c.key);
  groups.set(c.key,{methods:[],neighbours:new Set(),responses:new Set(),observed:false});
 }
 for(const c of chunks){
  const dot=c.name.lastIndexOf('.');if(c.kind!=='function'||dot<0||c.parseError)continue;
  const declaration=ids.get(JSON.stringify([c.file,c.name.slice(0,dot)]));
  if(!declaration||c.line<declaration.line||c.endLine>declaration.endLine)continue;
  const owner=declaration.key;
  owners.set(c.key,owner);groups.get(owner)!.methods.push(c);groups.get(owner)!.responses.add(c.key);
 }
 for(const e of sites){
  const a=owners.get(e.from),b=owners.get(e.to);
  if(a){const row=groups.get(a)!;row.observed=true;row.responses.add(e.to);if(b&&a!==b)row.neighbours.add(b)}
  if(b){const row=groups.get(b)!;row.observed=true;if(a&&a!==b)row.neighbours.add(a)}
 }
 return classes.map(c=>{
  const g=groups.get(c.key)!,methods=g.methods.map(m=>m.key);
  const wmc=methods.length&&g.methods.every(m=>Number.isFinite(m.complexity))?g.methods.reduce((n,m)=>n+m.complexity!,0):null;
  const enabled=g.observed&&methods.length>0;
  return {key:c.key,name:c.name,path:c.file,line:c.line,methods,wmc,cbo:enabled?g.neighbours.size:null,rfc:enabled?g.responses.size:null,
   coupledClasses:enabled?ordered(g.neighbours):null,responseKeys:enabled?ordered(g.responses):null};
 });
}

export function architecture(report:ScanReport){
 const limitations:string[]=[];
 const chunks=report.verdicts.map(v=>v.chunk).sort((a,b)=>cmp(a.file,b.file)||a.line-b.line||cmp(a.key,b.key));
 const evidence=observed(chunks,report,limitations);
 const paths=ordered(new Set(chunks.map(c=>c.file)));
 const files=project(paths,evidence,e=>[e.path,e.targetPath]);
 const dirs=project(ordered(new Set(paths.map(p=>posix.dirname(p)))),evidence,e=>[posix.dirname(e.path),posix.dirname(e.targetPath)]);
 const symbolsByKey=project(chunks.map(c=>c.key),evidence,e=>[e.from,e.to]);
 const symbols=symbolsByKey.rows.map(({path:key,...stats},i)=>({key,...stats,path:chunks[i]!.file,name:chunks[i]!.name,line:chunks[i]!.line}));
 const n=files.incoming.size,withinBudget=n*(n+files.arcs)<=BFS_BUDGET;
 if(!withinBudget)limitations.push(`反向可达性与调和中心性超过 ${BFS_BUDGET} 次遍历预算，未计算。`);
 if(!n)limitations.push('没有有效的 SCIP 调用证据，图指标不可用；语法复杂度仍可独立查看。');
 else limitations.push(`图只覆盖已观测边的端点文件 ${n}/${paths.length}，不含动态猜测；零仅代表当前投影中未观测到关系。`);
 const groups=partition(files.incoming,files.outgoing,limitations);
 const modules=files.rows.map(row=>({...row,...upstream(row.path,files.incoming,withinBudget),community:groups?.label.get(row.path)??null}));
 const order=modules.filter(m=>m.fanIn!==null).sort((a,b)=>cmp(a.community??a.path,b.community??b.path)||cmp(a.component!,b.component!)||cmp(a.path,b.path)).map(m=>m.path);
 limitations.push('类指标仅聚合文件内唯一声明对应的限定名方法；无方法或缺复杂度时 WMC 不可用。不推断运行时类型、继承深度或真实对象身份。');
 return {modules,directories:dirs.rows,symbols,classes:classMetrics(chunks,evidence),dsm:n?matrix(evidence,order):null,evidence,
  communities:groups?.communities??null,directoryDeviation:groups?.deviation??null,limitations,
  definitions:{degree:'扇入/扇出按同一尺度的不同外部邻居去重。I = 扇出 / (扇入 + 扇出)，零分母不可用。component 为该尺度强连通分量中的最小键。',
   dsm:'稀疏矩阵：行调用列，对角线保留文件内调用，evidence 为零基证据下标，range 为 UTF-16 零基半开区间。',
   impact:'沿文件图反向遍历可到达的其他文件数；harmonicIn = 反向最短距离倒数之和 / (覆盖文件数 − 1)。这不是符号级传播证明。',
   community:'文件图忽略方向及重数，按模块度增益局部移动；无外部邻居不分区。偏差仅列跨目录社区与分散到多个社区的目录，不判断好坏。',
   classes:'WMC 为已提取方法的圈复杂度之和，CBO 为直接互调的不同其他类数，RFC 为方法与其直接调用目标的并集大小（仅观测代理）。'}};
}
