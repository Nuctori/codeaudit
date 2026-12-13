import type {Study} from './study';

/** Serialized verbatim by the offline viewer. Keep all executable dependencies local.
 * Always start from the original study, never a previously projected view. */
export function projectView(d:Study,scope:string):Study{
 if(!['total','business','verification','editor','runtime'].includes(scope))throw Error('未知分析范围: '+scope);
 type Sym=Study['symbols'][number];
 type Arc={from:string;to:string};
 type Graph=Map<string,Set<string>>;
 type Recovery=NonNullable<Study['quality']['recovery']>;
 type Loops=Study['quality']['loops'];
 type Step=Loops['pairs'][number]['steps'][number];
 const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
 const ordered=(s:Iterable<string>)=>[...s].sort(cmp);
 const pair=(a:string,b:string)=>JSON.stringify([a,b]);
 const undirected=(a:string,b:string)=>a<b?pair(a,b):pair(b,a);
 const dir=(p:string)=>p.includes('/')?p.slice(0,p.lastIndexOf('/')):'.';
 const base=(p:string)=>p.slice(p.lastIndexOf('/')+1);
 const runtime=scope==='runtime',total=scope==='total',notes:string[]=[];
 const r=runtime?d.release:null;
 const release=r?.mode==='explicit-static-projection'&&Array.isArray(r.files)&&Array.isArray(r.calls)&&Array.isArray(r.dependencies)?r:null;
 const origins=new Map(d.hotspots.map(h=>[h.path,h.origin]));
 const matches=(origin:string)=>total||(scope==='business'?origin==='production':scope==='editor'?origin==='tooling':origin==='verification'||origin==='test');
 const files=new Set(runtime?release?.files??[]:d.hotspots.filter(x=>matches(x.origin)).map(x=>x.path));
 const verified=new Set(runtime?files:d.ir.verifiedFiles.filter(f=>files.has(f)));
 const semantic=runtime?!!release:d.snapshot.mode==='scip';
 const measured=(path:string)=>semantic&&verified.has(path);
 const nodes=semantic?ordered(verified):[];
 const both=({from,to}:Arc)=>measured(from)&&measured(to);
 const raw:Sym[]=runtime?(Array.isArray(release?.symbols)?release.symbols:[]):d.symbols.filter(s=>files.has(s.file));
 const index=new Map(raw.map(s=>[s.key,s]));
 const identified=(e:Study['edges'][number])=>index.get(e.caller)?.file===e.from&&index.get(e.callee)?.file===e.to&&!!e.symbol;
 const independent=release?.symbols!==undefined&&Array.isArray(release.symbols)&&raw.length===index.size&&raw.every(s=>files.has(s.file)&&!!s.key&&Array.isArray(s.direct))&&release.calls.every(e=>both(e)&&identified(e));
 if(runtime&&!release)notes.push('缺少可核验的独立发布快照；发布图不可用，不回退到开发图。');
 else if(runtime&&!independent)notes.push('发布快照缺少可核验的独立符号身份；仅展示发布文件关系，符号图不可用。');
 if(runtime)notes.push('发布配置是独立静态投影，不是运行轨迹。直接效应与复杂度来自语法扫描，可能含未激活分支。未记录发布版控制流、职责分析或符号历史，不复用开发结果。');
 if(!total)notes.push('提交窗口与源码指纹沿用原始工作区；仅筛选当前范围的历史路径，不重新定义宽提交。');
 const edges:Study['edges']=runtime?(independent?release.calls:[]):semantic?d.edges.filter(e=>both(e)&&identified(e)):[];
 function sanitizedRelease():Study['release']{
  if(!release)return null;
  const dependencies=release.dependencies.filter(both);
  if(independent&&release.symbols!==undefined)return {...release,dependencies};
  const {symbols:_symbols,calls,...metadata}=release;
  return {...metadata,dependencies,calls:calls.filter(both).map(({from,to,line,column,range})=>({from,to,line,column,range}))};
 }
 const projectedRelease=sanitizedRelease();
 const calls=runtime?projectedRelease?.calls??[]:edges;
 const dependencies=runtime?projectedRelease?.dependencies:d.dependencies?.filter(both);
 if(!semantic&&!runtime)notes.push('缺少已核验调用，无法计算调用闭包或文件图。');
 if(runtime&&!independent)index.clear();
 // Multi-source reverse propagation. Each effect is inserted once per symbol; the first
 // predecessor gives a shortest witness. Bound path materialization on deep call chains.
 function connect(g:Graph,a:string,b:string){let row=g.get(a);if(!row)g.set(a,row=new Set());row.add(b)}
 const parents:Graph=new Map();
 for(const e of edges)connect(parents,e.callee,e.caller);
 const effects:Graph=new Map(),prev=new Map<string,string>(),queue:string[]=[];
 for(const s of index.values())if(semantic&&verified.has(s.file)&&!s.parseError){
  effects.set(s.key,new Set(s.direct));if(s.direct.length)queue.push(s.key);
 }
 for(let i=0;i<queue.length;i++){
  const key=queue[i]!;
  for(const p of parents.get(key)??[]){
   const dest=effects.get(p);if(!dest)continue;
   const n=dest.size;for(const effect of effects.get(key)!)dest.add(effect);
   if(!n)prev.set(p,key);
   if(n!==dest.size)queue.push(p);
  }
 }
 let omitted=0;
 const symbols:Sym[]=[...index.values()].map(s=>{
  const set=effects.get(s.key),chain:string[]=[];
  if(set?.size)for(let p:string|undefined=s.key;p!==undefined&&chain.length<=128;p=prev.get(p))chain.push(p);
  if(chain.length>128)omitted++;
  return {...s,observed:set?ordered(set):null,chain:set&&chain.length<=128?chain.reverse():null,throws:total||runtime?s.throws:[]};
 });
 if(omitted)notes.push(`${omitted} 条效应路径超过 128 个符号，省略路径但保留闭包。`);
 if(!runtime&&!total)notes.push('仅含范围内两端；未记录直接异常和捕获边界，异常传播不可用。');
 const byKey=new Map(symbols.map(s=>[s.key,s]));
 // Iterative Kosaraju: no dependency on browser recursion depth.
 function components(vertices:string[],g:Graph){
  const seen=new Set<string>(),finish:string[]=[],reverse:Graph=new Map(),parts:string[][]=[];
  for(const [u,row] of g)for(const v of row)connect(reverse,v,u);
  for(const root of vertices){
   if(seen.has(root))continue;
   const stack:[string,boolean][]=[[root,false]];
   while(stack.length){
    const [u,done]=stack.pop()!;
    if(done){finish.push(u);continue}
    if(seen.has(u))continue;
    seen.add(u);stack.push([u,true]);for(const v of g.get(u)??[])if(!seen.has(v))stack.push([v,false]);
   }
  }
  seen.clear();
  for(const start of finish.reverse()){
   if(seen.has(start))continue;
   const part=[start];seen.add(start);
   for(const u of part)for(const v of reverse.get(u)??[])if(!seen.has(v)){seen.add(v);part.push(v)}
   parts.push(part.sort(cmp));
  }
  return parts;
 }
 const direct:Graph=new Map(),incoming:Graph=new Map(),all:Graph=new Map(),adj:Graph=new Map(),kinds:Graph=new Map();
 const sites=new Map<string,Step>(),observed=new Set<string>(),depKinds:Graph=new Map();
 function link(a:string,b:string,kind:string){
  if(a===b)return;
  connect(all,a,b);connect(adj,a,b);connect(adj,b,a);connect(kinds,pair(a,b),kind);
 }
 for(const {from,to,range} of calls){
  if(from===to)continue;
  link(from,to,'CALLS');connect(direct,from,to);connect(incoming,to,from);observed.add(undirected(from,to));
  const id=pair(from,to),line=range[0]!+1;
  const step:Step=sites.get(id)??{from,to,sites:0,line,origin:{status:d.commits.length?'unavailable':'noHistory'}};
  step.sites++;step.line=Math.min(step.line,line);sites.set(id,step);
 }
 for(const e of dependencies??[]){link(e.from,e.to,e.kind);connect(depKinds,undirected(e.from,e.to),e.kind)}
 const pairs=d.pairs.filter(p=>files.has(p.a)&&files.has(p.b)).map(p=>({...p,observed:measured(p.a)&&measured(p.b)?observed.has(undirected(p.a,p.b)):null}));
 const callParts=components(nodes,direct);
 function cycles(parts:string[][],g:Graph,mixed:boolean):Recovery['cycles']['calls']{
  return parts.filter(x=>x.length>1).map(files=>{
   const members=new Set(files),start=files[0]!,bfs=[start],parent=new Map([[start,start]]);
   let internal=0,last:string|undefined;
   for(const u of bfs)for(const v of ordered(g.get(u)??[]))if(members.has(v)){
    internal++;if(v===start)last??=u;
    if(!parent.has(v)){parent.set(v,u);bfs.push(v)}
   }
   const path=[start];for(let u=last!;u!==start;u=parent.get(u)!)path.push(u);
   path.push(start);path.reverse();
   const steps=path.slice(1).map((to,i)=>({from:path[i]!,to,kinds:mixed?ordered(kinds.get(pair(path[i]!,to))!):['CALLS']}));
   return {files,size:files.length,internal,path,steps};
  }).sort((a,b)=>b.size-a.size||cmp(a.files[0]!,b.files[0]!));
 }
 const owner=new Map<string,Recovery['modules'][number]>();
 function recover():Recovery|null{
  if(!nodes.length)return null;
  // Same unweighted modularity objective as the scanner. Labels can disconnect after a
  // move, so enumerate connected subgroups before assigning stable module identities.
  const labels=new Map(nodes.map(u=>[u,u])),vol=new Map(nodes.map(u=>[u,adj.get(u)?.size??0]));
  const sum=[...vol.values()].reduce((n,k)=>n+k,0);
  const order=nodes.filter(u=>adj.has(u)).sort((a,b)=>vol.get(a)!-vol.get(b)!||cmp(a,b));
  let changed=false;
  for(let round=0;round<12;round++){
   changed=false;
   for(const u of order){
    const old=labels.get(u)!,neighbors=adj.get(u)!,degree=neighbors.size,counts=new Map<string,number>();
    vol.set(old,vol.get(old)!-degree);
    for(const v of neighbors){const k=labels.get(v)!;counts.set(k,(counts.get(k)??0)+1)}
    const score=(k:string)=>(counts.get(k)??0)*sum-degree*vol.get(k)!;
    let best=old,max=score(old);
    for(const k of counts.keys()){
     const n=score(k);if(n>max||n===max&&best!==old&&k<best){best=k;max=n}
    }
    if(best!==old){changed=true;labels.set(u,best)}
    vol.set(best,vol.get(best)!+degree);
   }
   if(!changed)break;
  }
  const modules:Recovery['modules']=[],dirs=new Map<string,string[]>(),seen=new Set<string>();
  for(const id of nodes){
   if(seen.has(id))continue;
   const files=[id],counts=new Map<string,number>();seen.add(id);
   for(const u of files){
    const path=dir(u);counts.set(path,(counts.get(path)??0)+1);
    for(const v of adj.get(u)??[])if(!seen.has(v)&&labels.get(v)===labels.get(u)){files.push(v);seen.add(v)}
   }
   const directories=Array.from(counts,([path,files])=>({path,files})).sort((a,b)=>b.files-a.files||cmp(a.path,b.path));
   for(const {path} of directories){if(!dirs.has(path))dirs.set(path,[]);dirs.get(path)!.push(id)}
   const main=directories[0]!.path,name=(files.length>1&&main!=='.'?base(main)+' · ':'')+base(id);
   const m={id,name,files:files.sort(cmp),directories,internal:0,incoming:0,outgoing:0,crossDirectory:0,cochanges:0,crossChanges:0};
   modules.push(m);for(const f of files)owner.set(f,m);
  }
  const links:Recovery['links']=[],cross=new Map<string,Recovery['cochangeLinks'][number]>();
  for(const m of modules){
   const counts=new Map<string,number>();
   for(const u of m.files)for(const v of all.get(u)??[]){
    const target=owner.get(v)!;
    if(target===m){m.internal++;if(dir(u)!==dir(v))m.crossDirectory++}
    else{m.outgoing++;target.incoming++;counts.set(target.id,(counts.get(target.id)??0)+1)}
   }
   for(const to of ordered(counts.keys()))links.push({from:m.id,to,edges:counts.get(to)!});
  }
  for(const p of pairs){
   const x=owner.get(p.a),y=owner.get(p.b);if(!x||!y)continue;
   if(x===y){x.cochanges+=p.together;continue}
   x.crossChanges+=p.together;y.crossChanges+=p.together;
   const a=x.id<y.id?x.id:y.id,b=x.id<y.id?y.id:x.id,key=pair(a,b);
   const row=cross.get(key)??{a,b,together:0};row.together+=p.together;cross.set(key,row);
  }
  const splitDirectories=ordered(dirs.keys()).filter(path=>dirs.get(path)!.length>1).map(path=>({path,modules:dirs.get(path)!}));
  const cochangeLinks=[...cross.values()].sort((a,b)=>b.together-a.together||cmp(a.a,b.a)||cmp(a.b,b.b));
  const limitations=['仅按范围内已核验文件的调用及静态依赖分组；同改不建边。每个多文件强连通分量展示一条示例回路。'];
  if(changed)limitations.push('模块度优化达到 12 轮上限，分组可能未稳定。');
  return {modules,links,cochangeLinks,splitDirectories,cycles:{calls:cycles(callParts,direct,false),all:cycles(components(nodes,all),all,true)},limitations};
 }
 const recovery=recover();
 function coupling():Loops{
  const pairs:Loops['pairs']=[],concentrated:Loops['concentrated']=[],cycles:Loops['cycles']=[];
  for(const step of sites.values()){
   const {from:a,to:b}=step,back=sites.get(pair(b,a));
   if(a<b&&back)pairs.push({a,b,ab:step.sites,ba:back.sites,sites:step.sites+back.sites,steps:[step,back]});
  }
  for(const [from,targets] of direct){
   const rows=[...targets].map(to=>sites.get(pair(from,to))!).sort((a,b)=>b.sites-a.sites||cmp(a.to,b.to));
   const total=rows.reduce((n,s)=>n+s.sites,0),top=rows[0]!;
   if(total>=5&&top.sites*2>=total)concentrated.push({from,to:top.to,sites:top.sites,total,share:top.sites/total,targets:targets.size});
  }
  for(const c of recovery?.cycles.calls??[])if(c.steps.length>=3){
   const steps=c.steps.map(e=>sites.get(pair(e.from,e.to))!);
   cycles.push({files:steps.map(s=>s.from),steps,sites:steps.reduce((n,s)=>n+s.sites,0)});
  }
  pairs.sort((a,b)=>b.sites-a.sites||cmp(a.a,b.a)||cmp(a.b,b.b));
  concentrated.sort((a,b)=>b.sites-a.sites||b.share-a.share||cmp(a.from,b.from));
  return {pairs,cycles,concentrated,provenance:{checked:0,added:0,limit:0},limitations:['按当前范围重算互调；长环仅列强连通分量代表路径，不重新追溯提交。']};
 }
 const componentsByFile=new Map<string,string>();
 for(const part of callParts)for(const f of part)componentsByFile.set(f,part[0]!);
 const modules=ordered(files).map(path=>{
  const known=measured(path),fanIn=known?incoming.get(path)?.size??0:null,fanOut=known?direct.get(path)?.size??0:null;
  const instability=fanIn!==null&&fanOut!==null&&fanIn+fanOut?fanOut/(fanIn+fanOut):null;
  return {path,fanIn,fanOut,instability,component:componentsByFile.get(path)??null,impact:null,harmonicIn:null,community:null};
 });
 const metricsByPath=new Map(modules.map(m=>[m.path,m]));
 const counts=new Map<string,{n:number;max:number;sum:number}>();
 for(const s of symbols)if(s.kind==='function'&&!s.parseError&&s.complexity!==null){
  const row=counts.get(s.file)??{n:0,max:0,sum:0};row.n++;row.max=Math.max(row.max,s.complexity);row.sum+=s.complexity;counts.set(s.file,row);
 }
 const hotspots=d.hotspots.filter(h=>files.has(h.path)).map(h=>{
  const m=metricsByPath.get(h.path)!,c=counts.get(h.path);
  return {...h,verified:measured(h.path),fanIn:m.fanIn,fanOut:m.fanOut,complexity:c?.max??null,functions:c?.n??0,frontier:false};
 });
 function frontier(rows:typeof hotspots){
  const best=new Set<string>();let max=-Infinity,prior:number|null=null,ceiling=-Infinity;
  for(const h of rows.filter(x=>x.touches!==null&&x.complexity!==null).sort((a,b)=>b.touches!-a.touches!||b.complexity!-a.complexity!)){
   if(h.touches!==prior){prior=h.touches;ceiling=max}
   if(h.complexity!>ceiling&&h.complexity!>=max)best.add(h.path);
   max=Math.max(max,h.complexity!);
  }
  return best;
 }
 const best=frontier(hotspots);for(const h of hotspots)h.frontier=best.has(h.path);
 hotspots.sort((a,b)=>Number(b.frontier)-Number(a.frontier)||(b.touches??-1)-(a.touches??-1)||cmp(a.path,b.path));
 const functions=runtime?[]:d.flow.functions.filter(f=>byKey.has(f.key)).map(f=>{
  const s=byKey.get(f.key)!;return {...f,summary:{...f.summary,observed:s.observed??s.direct,throws:s.throws}};
 });
 const count=symbols.filter(s=>s.kind==='function').length,bodies=functions.flatMap(f=>[f,...f.additionalBodies]);
 const flow=total?{...d.flow,functions}:{functions,skipped:count-functions.length,skipReasons:{},nextOffset:null,
  limitations:['仅列当前范围内已记录的函数内分析，未区分未分析原因。'],coverage:{total:count,bodyless:0,eligible:count,analyzed:functions.length,
  unknown:count-functions.length,ratio:count?functions.length/count:null,bodies:bodies.length,expressionBodies:bodies.filter(b=>b.bodyKind==='expression').length}};
 const groups=d.origins.groups.map(({origin})=>{
  const local=hotspots.filter(h=>h.origin===origin),inGroup=(p:string)=>origins.get(p)===origin,syms=symbols.filter(s=>inGroup(s.file));
  return {origin,files:local.length,represented:new Set(syms.map(s=>s.file)).size,verified:local.filter(x=>x.verified).length,
   functions:syms.filter(s=>s.kind==='function').length,analyzed:functions.filter(f=>inGroup(f.file)).length,
   calls:semantic?calls.filter(e=>inGroup(e.from)).length:null,measured:local.filter(x=>x.touches!==null&&x.complexity!==null).length,
   activeUnmeasured:local.filter(x=>x.touches!==null&&x.complexity===null).length,frontier:[...frontier(local)]};
 }).filter(g=>g.files);
 const originPairs=new Map<string,Study['origins']['coupling'][number]>();
 for(const e of calls){
  const from=origins.get(e.from)??'unknown',to=origins.get(e.to)??'unknown',key=pair(from,to),row=originPairs.get(key)??{from,to,sites:0};
  row.sites++;originPairs.set(key,row);
 }
 const hasHistory=(key:string)=>!runtime&&byKey.has(key);
 const evolution={...d.evolution,files:d.evolution.files.filter(f=>files.has(f.path)).map(f=>({...f,complexity:counts.get(f.path)?.sum??null})),
  symbols:d.evolution.symbols.filter(s=>hasHistory(s.id)),symbolPairs:d.evolution.symbolPairs.filter(p=>hasHistory(p.a)&&hasHistory(p.b)),
  renames:d.evolution.renames.filter(e=>files.has(e.from)&&files.has(e.to))};
 const q=d.quality,regress=q.regress.filter(x=>hasHistory(x.id));
 const roles=runtime?{classes:[],duplicates:[],unreferenced:[],limitations:['未生成独立发布职责证据。']}:{...q.roles,
  classes:q.roles.classes.filter(c=>files.has(c.file)),unreferenced:q.roles.unreferenced.filter(x=>byKey.has(x.key)),
  duplicates:q.roles.duplicates.map(g=>({...g,members:g.members.filter(x=>byKey.has(x.key))})).filter(g=>g.members.length>1)};
 const findings:Study['quality']['findings']=[
  ...regress.filter(x=>x.growth>=5||x.depth>=2).map(x=>({kind:'retained-growth' as const,key:x.id,file:byKey.get(x.id)!.file,points:x.growth,levels:x.depth,changes:x.retained})),
  ...(recovery?.cycles.calls??[]).map((x,index)=>({kind:'call-scc' as const,index,files:x.size,edges:x.internal})),
  ...roles.classes.flatMap((c,index)=>c.lcom4!==null&&c.lcom4>=2&&c.methods>=8?[{kind:'method-groups' as const,index,file:c.file,methods:c.methods,groups:c.lcom4}]:[]),
  ...symbols.flatMap(s=>!s.parseError&&s.kind==='function'&&s.complexity!==null&&s.complexity>=15&&s.nesting>=3?[{kind:'nested-branches' as const,key:s.key,file:s.file,complexity:s.complexity,nesting:s.nesting}]:[])
 ];
 const entry=!runtime&&(q.entry?.status==='failed'||q.entry?.status==='resolved'&&files.has(q.entry.file))?q.entry:null;
 const quality={focus:scope,entry,regress,roles,recovery,loops:coupling(),findings};
 const evidence=edges.map(e=>({path:e.from,targetPath:e.to,from:e.caller,to:e.callee,range:e.range,symbol:e.symbol}));
 const graph:Study['graph']=total&&semantic?d.graph:{...d.graph,modules,directories:[],classes:[],symbols:[],dsm:null,evidence,communities:null,directoryDeviation:null,
  limitations:['仅重算文件调用度、强连通分量和静态模块；其他架构度量仅全仓可用。']};
 const entities=runtime?symbols.map(s=>({id:s.key,file:s.file,line:s.line,name:s.name,kind:s.kind})):d.ir.entities.filter(x=>files.has(x.file));
 const ids=new Set(entities.map(x=>x.id));
 const relations=runtime?edges.map(e=>({kind:'CALLS',from:e.caller,to:e.callee,file:e.from,line:e.range[0]!+1,range:e.range,provider:'scip',certainty:'exact'})):
  d.ir.relations.filter(x=>files.has(x.file)&&ids.has(x.from)&&ids.has(x.to));
 const ir=runtime?{entities,relations,verifiedFiles:nodes,limitations:['发布 IR 仅有独立调用及声明。'],defects:{ambiguousChunkKeys:0,unindexedFiles:0,rejectedDocuments:0,invalidRanges:0,ambiguousDefinitions:0,excludedCalls:0,unknownSites:symbols.reduce((n,s)=>n+s.unknownSites,0)}}:
  {...d.ir,verifiedFiles:nodes,entities,relations};
 const native=d.project?.native;
 const project=total?d.project:runtime||!d.project?null:{...d.project,links:[],assemblies:[],native:native&&{...native,
  functions:native.functions.filter(f=>verified.has(f.file)),possible:native.possible.filter(p=>verified.has(p.file)).map(p=>({...p,candidates:p.candidates.filter(c=>verified.has(c.file))})).filter(p=>p.candidates.length)}};
 const possible=new Set(project?.native?.possible.flatMap(p=>p.candidates.map(c=>undirected(p.file,c.file))));
 const pairEvidence:Study['scopes']['pairEvidence']=pairs.map(({a,b,observed})=>{
  const k=undirected(a,b),kinds=ordered(depKinds.get(k)??[]);
  const kind=observed===null?'insufficient':observed?'call':kinds.length?'dependency':possible.has(k)?'possible':'history';
  return {a,b,kind,kinds,runtime:release?{kind,kinds}:null};
 });
 const rankings:Study['scopes']['rankings']={total:[],business:[],verification:[],editor:[],withoutVerification:[],isolation:[],withoutIsolation:[],verificationOnly:[],test:[],runtime:release?[]:null};
 const key=scope as keyof typeof rankings;
 const depIn:Graph=new Map(),depOut:Graph=new Map(),byKind=new Map<string,Map<string,{fanIn:number;fanOut:number}>>();
 const distinct=new Set<string>();
 for(const {from,to,kind} of dependencies??[]){
  const id=JSON.stringify([from,to,kind]);if(from===to||distinct.has(id))continue;
  distinct.add(id);connect(depIn,to,from);connect(depOut,from,to);
  for(const path of [from,to]){
   if(!byKind.has(path))byKind.set(path,new Map());
   const table=byKind.get(path)!,degree=table.get(kind)??{fanIn:0,fanOut:0};
   if(path===from)degree.fanOut++;else degree.fanIn++;
   table.set(kind,degree);
  }
 }
 const metrics=d.scopes.metrics.filter(m=>files.has(m.path)).map(m=>{
  const row={...m};
  for(const k of Object.keys(rankings) as (keyof typeof rankings)[]){
   row[`${k}FanIn`]=row[`${k}FanOut`]=row[`${k}Rank`]=null;
   row[`${k}DependencyFanIn`]=row[`${k}DependencyFanOut`]=row[`${k}DependencyByKind`]=null;
  }
  const f=metricsByPath.get(row.path)!;row[`${key}FanIn`]=f.fanIn;row[`${key}FanOut`]=f.fanOut;
  if(dependencies&&measured(row.path)){
   row[`${key}DependencyFanIn`]=depIn.get(row.path)?.size??0;row[`${key}DependencyFanOut`]=depOut.get(row.path)?.size??0;
   row[`${key}DependencyByKind`]=Object.fromEntries(byKind.get(row.path)??[]);
  }
  return row;
 });
 const eligible=metrics.filter(m=>m.origin==='production'&&measured(m.path)).sort((a,b)=>b[`${key}FanIn`]!-a[`${key}FanIn`]!||b[`${key}FanOut`]!-a[`${key}FanOut`]!||cmp(a.path,b.path));
 let rank=0;
 for(const [i,m] of eligible.entries()){
  if(!i||m[`${key}FanIn`]!==eligible[i-1]![`${key}FanIn`])rank=i+1;
  m[`${key}Rank`]=rank;rankings[key]!.push(m.path);
 }
 const snapshot=runtime?{...d.snapshot,mode:release?'scip' as const:'syntax' as const,tool:release?.producer,scanned:nodes.length,documents:release?.inputs??0,matched:nodes.length,
  calls:calls.length,bound:calls.length,verifiedCalls:undefined,stale:0,unverified:0,skipped:0,parseErrors:symbols.filter(s=>s.parseError).length,...release?.semantic,warnings:[...notes,...(release?.semantic?.warnings??[])]}:d.snapshot;
 return {...d,snapshot,release:projectedRelease,dependencies,hotspots,symbols,edges,graph,quality,ir,project,flow,evolution,pairs,
  origins:{groups,coupling:[...originPairs.values()]},scopes:{metrics,rankings,pairEvidence},context:runtime?undefined:d.context,
  conditional:runtime?release?.conditional:d.conditional,inter:total?d.inter:null,limitations:[...notes,...(runtime?[]:d.limitations)]};
 }
