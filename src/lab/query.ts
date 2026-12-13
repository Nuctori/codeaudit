import type {Study} from './study';

const filters={
  overview:[], modules:['path'], entrypoints:['path'], symbol:['id','path'],
  callers:['id','path'], callees:['id','path'], dependencies:['path'], cycles:['path'],
  effects:['id','path'], state:['id','path'], impact:['id','path'], complexity:['id','path'],
  history:['id','path','commit'], diff:['commit','path'], source:['path']
};
type Query=keyof typeof filters;
class QueryError extends Error {}
function parse(args:string[]){
  const query=args[0] as Query;
  if(!query||!Object.hasOwn(filters,query))throw new QueryError('unknown query');
  const allowed=new Set([...filters[query],'limit','cursor','max-bytes','format','include-evidence']);
  const values=new Map<string,string>();
  for(let i=1;i<args.length;i++){
    const arg=args[i]!, key=arg.slice(2);
    if(!arg.startsWith('--')||!allowed.has(key)||values.has(key))throw new QueryError('unsupported or duplicate option');
    const value=key==='include-evidence'?'true':args[++i];
    if(!value||value.startsWith('--')||value.includes('\0'))throw new QueryError('missing or invalid option value');
    values.set(key,value);
  }
  function integer(key:string,fallback:number,min:number,max:number){
    const raw=values.get(key);
    if(raw===undefined)return fallback;
    const n=Number(raw);
    if(!/^(0|[1-9]\d*)$/.test(raw)||!Number.isSafeInteger(n)||n<min||n>max)throw new QueryError(`invalid --${key}`);
    return n;
  }
  if((values.get('format')??'json')!=='json')throw new QueryError('expected --format json');
  const id=values.get('id'),path=values.get('path'),commit=values.get('commit');
  if(path&&(/[\\:\x00-\x1f]/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..')))throw new QueryError('invalid --path');
  if(['callers','callees','impact'].includes(query)&&!id&&!path)throw new QueryError('expected --id or --path');
  if(query==='source'&&!path)throw new QueryError('expected --path');
  if(query==='diff'&&!commit)throw new QueryError('expected --commit');
  return {query,id,path,commit,evidence:values.has('include-evidence'),limit:integer('limit',50,1,1000),
    cursor:integer('cursor',0,0,Number.MAX_SAFE_INTEGER),bytes:integer('max-bytes',65536,128,1048576)};
}

// Preserve terminators so concatenating pages reconstructs the exact packed string.
function* lines(text:string){
  for(let i=0,line=1;i<text.length;line++){
    const newline=text.indexOf('\n',i),end=newline<0?text.length:newline+1;
    yield {line,text:text.slice(i,end)};
    i=end;
  }
}

// Reverse BFS uses exact symbol keys OR file paths, never a name-based join.
function* impact(edges:Study['edges'],root:string,byId:boolean,evidence:boolean){
  const incoming=new Map<string,Study['edges']>();
  for(const edge of edges){
    const target=byId?edge.callee:edge.to;
    if(!incoming.has(target))incoming.set(target,[]);
    incoming.get(target)!.push(edge);
  }
  const seen=new Set([root]),queue=[{node:root,distance:0}];
  for(const {node,distance} of queue){
    for(const edge of incoming.get(node)??[]){
      const next=byId?edge.caller:edge.from;
      if(seen.has(next))continue;
      seen.add(next);
      queue.push({node:next,distance:distance+1});
      yield {path:edge.from,id:byId?next:undefined,distance:distance+1,via:node,range:evidence?edge.range:undefined};
    }
  }
}

function* rows(d:Study,{query,id,path,commit,evidence}:ReturnType<typeof parse>):Generator<object>{
  const matches=(key:string,file:string)=>(!id||key===id)&&(!path||path===file);
  if(id&&!d.symbols.some(s=>matches(s.key,s.file)))throw new QueryError('symbol not found');
  switch(query){
    case 'overview':{
      const {mode,stamp,history,scanned,parseErrors}=d.snapshot;
      yield {mode,stamp,history,scanned:d.quality.focus==='total'?scanned:d.hotspots.length,parseErrors:d.quality.focus==='total'?parseErrors:d.symbols.filter(s=>s.parseError).length,modules:d.hotspots.length,symbols:d.symbols.length,
        calls:mode!=='scip'?null:d.quality.focus==='runtime'?(d.release?.calls.length??null):d.edges.length,dependencies:d.dependencies?.length??null,commits:d.commits.length,limitations:d.limitations.slice(0,2)};
      return;
    }
    case 'modules':
      for(const m of d.hotspots)if(!path||path===m.path){
        const {origin,verified,functions,complexity,touches,fanIn,fanOut}=m;
        yield {path:m.path,origin,verified,functions,complexity,touches,fanIn,fanOut};
      }
      return;
    case 'entrypoints':{
      const e=d.quality.entry;
      if(e?.status==='failed')throw new QueryError('entrypoint analysis failed');
      if(e&&(!path||e.file===path))yield {status:e.status,path:e.file,scene:e.scene,sha:evidence?e.sha:undefined};
      return;
    }
    case 'callers':case 'callees':
      for(const {caller,callee,from,to,range} of d.edges){
        if(query==='callers'?matches(callee,to):matches(caller,from))yield {caller,callee,from,to,range:evidence?range:undefined};
      }
      return;
    case 'impact':
      yield* impact(d.edges,id??path!,!!id,evidence);
      return;
    case 'dependencies':
      if(!d.dependencies)throw new QueryError('dependencies unavailable');
      for(const {from,to,kind,line,column,targetLine} of d.dependencies)if(!path||path===from||path===to)
        yield {from,to,kind,...(evidence?{line,column,targetLine}:{})};
      return;
    case 'cycles':{
      const {pairs,cycles}=d.quality.loops;
      for(const {a,b,sites,steps} of pairs)if(!path||path===a||path===b)yield {files:[a,b],sites,steps:evidence?steps:undefined};
      for(const {files,sites,steps} of cycles)if(!path||files.includes(path))yield {files,sites,steps:evidence?steps:undefined};
      return;
    }
    case 'history':{
      const edits=id?d.evolution.symbols.find(s=>s.id===id):path?d.evolution.files.find(f=>f.path===path):undefined;
      const indices=id||path?new Set(edits?.evidence):null;
      for(const [i,{sha,date,count}] of d.commits.entries())if((!commit||sha===commit)&&(!indices||indices.has(i)))
        yield {sha,date,count,index:evidence?i:undefined};
      return;
    }
    case 'source':case 'diff':{
      const pack=d.sourcePack;
      if(!pack)throw new QueryError('source pack unavailable');
      if(query==='source'){
        const hash=Object.hasOwn(pack.files,path!)?pack.files[path!]:undefined;
        const source=hash&&Object.hasOwn(pack.blobs,hash)?pack.blobs[hash]:undefined;
        if(typeof source!=='string')throw new QueryError('source not packed');
        for(const row of lines(source))yield {path,...row,hash:evidence?hash:undefined};
      }else{
        let found=false;
        for(const diff of pack.diffs){
          if(diff.sha!==commit||path&&diff.path!==path)continue;
          found=true;
          const {sha,parent,oldPath}=diff;
          for(const {line,text} of lines(diff.patch))yield {sha,path:diff.path,line,patch:text,...(evidence?{parent,oldPath}:{})};
        }
        if(!found)throw new QueryError('diff not packed');
      }
      return;
    }
    default:
      for(const s of d.symbols){
        if(!matches(s.key,s.file))continue;
        const base={id:s.key,path:s.file,name:s.name,line:s.line,end:s.end,kind:s.kind};
        if(query==='effects')yield {...base,direct:s.direct,observed:s.observed,throws:s.throws,unknown:s.unknown,chain:evidence?s.chain:undefined};
        else if(query==='state')yield {...base,reads:s.reads,writes:s.writes,scopes:evidence?s.scopes:undefined};
        else if(query==='complexity')yield {...base,complexity:s.complexity,nesting:s.nesting,parseError:s.parseError};
        else yield {...base,complexity:s.complexity,parseError:s.parseError,unknownSites:evidence?s.unknownSites:undefined};
      }
  }
}

/** No disk/Git fallback. Count the whole result, but retain only a bounded page. */
export function runQuery(d:Study,args:string[]):string{
  try{
    const options=parse(args),{query,cursor,limit,bytes}=options;
    const items:string[]=[];
    let total=0,used=0,full=false;
    for(const row of rows(d,options)){
      if(total++<cursor||items.length===limit||full)continue;
      const encoded=JSON.stringify(row);
      const size=Buffer.byteLength(encoded)+(items.length?1:0);
      if(used+size>bytes){full=true;continue}
      used+=size;
      items.push(encoded);
    }
    if(cursor>total)throw new QueryError('cursor out of range');
    // Budget the envelope too. Never split a JSON token or skip an oversized row.
    do{
      const nextCursor=cursor+items.length<total?cursor+items.length:null;
      if(!items.length&&nextCursor!==null)break;
      const meta=JSON.stringify({schema:'codeaudit.query/1',ok:true,query,scope:d.quality.focus,total,cursor,nextCursor,truncated:nextCursor!==null});
      const prefix=meta.slice(0,-1)+',"items":[';
      if(Buffer.byteLength(prefix)+used+2<=bytes)return prefix+items.join(',')+']}';
      if(!items.length)break;
      used-=Buffer.byteLength(items.pop()!)+(items.length?1:0);
    }while(items.length);
    throw new QueryError(bytes<1048576?'increase --max-bytes (up to 1048576)':
      'row exceeds 1048576 bytes; omit evidence or narrow filters');
  }catch(error){
    return JSON.stringify({ok:false,error:error instanceof QueryError?error.message:'invalid study'});
  }
}
