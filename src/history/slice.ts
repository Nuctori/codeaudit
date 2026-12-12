// Pure browser projection. IDs, not source lines, join adjacent snapshots.
export const sliceRuntime=String.raw`
function projectSlice(frames,at,state){
 const {path,query,filter,layer,only}=state;
 const parent=frames[Math.max(0,at-1)], current=frames[at];
 const modality=x=>x?.cycle===null?'syntax':x?.scipEdges?'scip':'legacy';
 const comparable=state.comparable??(!parent.length||!current.length||modality(parent[0])===modality(current[0]));
 const byId=xs=>new Map(xs.map(x=>[x.id,x]));
 const old=byId(parent),now=byId(current);
 const names=['dir','file','id'], level=Math.min(2,path.length);
 const inside=x=>path.every((v,i)=>v===x[names[i]]);
 const group=x=>x[names[level]];
 const search=query.trim().toLowerCase();
 const groups=new Map();
 // Using the same footprint for the entire window makes every layer comparable.
 for(const frame of frames){
  const sizes=new Map();
  for(const x of frame){
   if(!inside(x)) continue;
   const id=group(x);
   sizes.set(id,(sizes.get(id)||0)+1);
   if(!groups.has(id)) groups.set(id,{id,label:level===2?x.name:level===1?x.file.split('/').pop():id,size:0,total:0,changed:0,added:0,removed:0,score:null,active:path[2]===id});
  }
  for(const [id,n] of sizes){const g=groups.get(id);g.size=Math.max(g.size,n)}
 }
 const items=[], selected=new Set(), scores=new Map();
 const fan=new Map();
 for(const x of current) for(const to of x.calls)fan.set(to,(fan.get(to)||0)+1);
 function bins(x){
  const d=x.complexity;
  return [x.purity, x.direct.length?'直接效应':x.effects.length?'传播效应':'无已知效应',
   x.kind==='class'?'类汇总':d==null?'未测量':d<=5?'0–5':d<=10?'6–10':d<=20?'11–20':'21+',
   x.covered==null?'不适用':x.covered?'可达':'未触达',x.cycle==null?null:x.cycle?'环内':x.purity==null?'未观测到环':'环外',
   x.state.length?'写入状态':'无已知写入'];
 }
 const score=x=>{
  switch(layer){
   case 'complex':return x.kind==='class'||x.complexity==null?null:Number(x.complexity>5);
   case 'purity':return x.purity==null||x.purity==='UNKNOWN'?null:Number(x.purity==='IMPURE');
   case 'effects':return Number(x.direct.length>0);
   case 'unknown':return x.unknown==null?null:Number(x.unknown>0);
   case 'cycle':return x.cycle==null?null:Number(x.cycle);
   case 'coverage':return x.covered==null?null:Number(!x.covered);
   case 'state':return Number(x.state.length>0);
   case 'coupling':return x.cycle===null?null:Math.min(1,((fan.get(x.id)||0)+x.calls.length)/10);
   case 'size':return 1;
   default:return Number(x.status!=='same');
  }
 };
 for(const [id,x] of new Map([...old,...now])){
  if(!inside(x))continue;
  const prev=old.get(id);
  const status=!now.has(id)?'removed':!prev?'added':x.hash!==prev.hash?'edited':
   comparable&&(x.purity!==prev.purity||x.unknown!==prev.unknown||x.covered!==prev.covered||x.cycle!==prev.cycle||
   ['calls','effects'].some(k=>JSON.stringify(x[k])!==JSON.stringify(prev[k])))||
   ['direct','state'].some(k=>JSON.stringify(x[k])!==JSON.stringify(prev[k]))?'derived':'same';
  const tags=bins(x);
  if(only&&status==='same'||search&&!(x.file+' '+x.name).toLowerCase().includes(search)||filter&&!tags.includes(filter))continue;
  const item={...x,status,tags};items.push(item);selected.add(id);
  const g=groups.get(group(x));
  if(status!=='same')g.changed++;
  if(status==='added')g.added++;
  if(status==='removed'){g.removed++;if(layer!=='changes')continue}else g.total++;
  const v=score(item);
  if(v!=null){const a=scores.get(g.id)||[0,0];a[0]+=v;a[1]++;scores.set(g.id,a)}
 }
 const max=Math.max(1,...Array.from(groups.values(),g=>g.total));
 for(const g of groups.values()){
  const value=scores.get(g.id);
  if(value)g.score=layer==='size'?g.total/max:value[0]/value[1];
 }
 const pairs=new Map(),links=[];
 for(const x of items){
  const a=old.get(x.id),b=now.get(x.id),was=new Set(comparable?a?.calls:b?.calls),is=new Set(b?.calls);
  for(const id of new Set([...was,...is])){
   const from=is.has(id)?b:a,to=(is.has(id)?now:old).get(id);
   if(!from||!to)continue;
   const status=!is.has(id)?'removed':!was.has(id)?'added':'same';
   const link={from,to,status}; links.push(link);
   if(!selected.has(id)||group(from)===group(to))continue;
   const key=JSON.stringify([group(from),group(to)]);
   if(!pairs.has(key))pairs.set(key,{from:group(from),to:group(to),count:0,added:0,removed:0,links:[]});
   const e=pairs.get(key);e.links.push(link);
   if(status!=='removed')e.count++;
   if(status!=='same')e[status]++;
  }
 }
 return {groups:[...groups.values()],items,edges:[...pairs.values()],links,old,now};
}
// END SLICE
`;
