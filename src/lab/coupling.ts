import {execFileSync} from 'node:child_process';
import {closeSync,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {relative,resolve,sep} from 'node:path';
import {compareCodepoints as cmp} from '../core/determinism';
import type {Revision} from '../history/evolution';

type Site={from:string;to:string;range:readonly number[]};
type Origin={status:'added'|'beforeWindow'|'ambiguous'|'changed'|'unavailable'|'budget'|'noHistory';sha?:string;date?:string;line?:number};
type Step={from:string;to:string;sites:number;line:number;origin:Origin};
const limit=32, maxBlob=2*1024*1024, budget=32*1024*1024;
const oid=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const rank=(a:Step,b:Step)=>b.sites-a.sites||cmp(a.from,b.from)||cmp(a.to,b.to);
const safe=(p:string)=>p.length<=512&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\\:\x00-\x1f]|[. ]$/.test(s)&&!/^(?:\.git|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s));

// Never consult a worktree-aware Git command: no checkout, index refresh, filters, or textconv.
function git(root:string,args:string[],input?:string){
 return execFileSync('git',['--no-replace-objects','--literal-pathspecs','-c','core.fsmonitor=false','-c','core.hooksPath=','-c','protocol.allow=never',...args],{
  cwd:root,input,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',LC_ALL:'C'},
  timeout:15000,maxBuffer:budget+1024*1024,stdio:['pipe','pipe','pipe'],windowsHide:true
 });
}
const text=(b:Buffer)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b).replace(/\r\n/g,'\n');
function currentText(base:string,file:string){
 const path=realpathSync(resolve(base,file));
 if(relative(base,path).split(sep).join('/')!==file)return;
 const entry=lstatSync(path,{bigint:true});
 if(!entry.isFile()||entry.size>maxBlob)return;
 const fd=openSync(path,'r');
 try{
  const check=(s:typeof entry)=>s.isFile()&&s.ino===entry.ino&&s.dev===entry.dev&&s.size===entry.size&&s.mtimeNs===entry.mtimeNs&&s.ctimeNs===entry.ctimeNs;
  if(!check(fstatSync(fd,{bigint:true})))return;
  const buf=Buffer.alloc(Number(entry.size));
  for(let pos=0;pos<buf.length;){
   const size=readSync(fd,buf,pos,buf.length-pos,pos);if(!size)return;
   pos+=size;
  }
  if(check(fstatSync(fd,{bigint:true}))&&check(lstatSync(path,{bigint:true})))return text(buf);
 }finally{closeSync(fd)}
}
function trace(root:string,steps:Step[],window:readonly Revision[]){
 const head=window.at(-1)?.sha;
 if(!steps.length||!head||window.length>500||!window.every(w=>oid.test(w.sha)))return;
 const base=realpathSync(root);
 // Pin the entire first-parent chain independently of user-supplied paths, subjects or change summaries.
 const history=text(git(base,['log','--no-show-signature','--first-parent','--format=%H %cI','-n'+(window.length+1),head,'--'])).trim().split('\n').reverse();
 if(history.length!==window.length+1)return;
 const chain=history.map(r=>r.split(' ')[0]!);
 if(!chain.every(sha=>oid.test(sha))||window.some((w,i)=>w.sha!==chain[i+1]))return;
 const paths=[...new Set(steps.map(s=>s.from).filter(safe))];if(!paths.length)return;
 // Query each exact path in each tree. 'missing' cannot distinguish absent files from
 // missing objects in partial clones, so a gap is never proof of an addition.
 const requests=paths.flatMap(file=>chain.map(sha=>sha+':./'+file));
 const infos=text(git(base,['cat-file','--batch-check=%(objectname) %(objecttype) %(objectsize) %(objectmode)'],requests.join('\n')+'\n')).trimEnd().split('\n');
 if(infos.length!==requests.length)return;
 const versions=new Map<string,(string|undefined)[]>(),selected=new Map<string,number>();let remaining=budget;
 for(const [i,file] of paths.entries()){
  const ids=chain.map((_,k)=>{
   const info=infos[i*chain.length+k]!,[id,type,size,mode]=info.split(' ');
   if(!id||!oid.test(id)||type!=='blob'||!size||!/^\d+$/.test(size)||!['100644','100755'].includes(mode??''))return undefined;
   if(selected.has(id))return id;
   if(Number(size)>Math.min(remaining,maxBlob))return '';
   remaining-=Number(size);selected.set(id,Number(size));return id;
  });
  versions.set(file,ids);
 }
 for(const step of steps)if(versions.get(step.from)?.at(-1)==='')step.origin={status:'budget'};
 if(!selected.size)return;
 const data=git(base,['cat-file','--batch'],[...selected.keys()].join('\n')+'\n'),blobs=new Map<string,string>();let pos=0;
 for(const [id,size] of selected){
  const end=data.indexOf(10,pos);
  if(end<0||data.toString('ascii',pos,end)!==id+' blob '+size||data[end+1+size]!==10)return;
  const raw=data.subarray(end+1,end+1+size);pos=end+2+size;
  if(raw.includes(0))continue;
  try{blobs.set(id,text(raw))}catch(error){
   // Bad content is local to this object; the validated byte length still frames the next blob.
   if((error as NodeJS.ErrnoException).code!=='ERR_ENCODING_INVALID_ENCODED_DATA')throw error;
  }
 }
 if(pos!==data.length)return;
 for(const step of steps){
  const ids=versions.get(step.from);if(!ids)continue;
  const now=ids.at(-1);
  const latest=now&&blobs.get(now);if(!latest)continue;
  let current:string|undefined;
  try{current=currentText(base,step.from)}catch{continue}
  if(current===undefined)continue;
  if(current!==latest){step.origin={status:'changed'};continue}
  const line=current.split('\n',step.line)[step.line-1];if(!line?.trim())continue;
  const needle='\n'+line+'\n';let last='',row=step.line;
  for(let k=ids.length-1;k>=0;k--){
   const id=ids[k];if(id===''){step.origin={status:'budget'};break}
   if(!id||!blobs.has(id))break;
   if(last!==id){
    const body='\n'+blobs.get(id)!+'\n',first=body.indexOf(needle);
    if(first<0){
     const sha=chain[k+1],date=history[k+1]?.split(' ')[1];
     if(sha&&date)step.origin={status:'added',sha,date,line:row};
     break;
    }
    if(body.indexOf(needle,first+1)>=0){step.origin={status:'ambiguous'};break}
    row=1;for(let i=0;i<first;i++)if(body.charCodeAt(i)===10)row++;
    last=id;
   }
   if(k===0)step.origin={status:'beforeWindow'};
  }
 }
}

/** Current verified sites only. A path cycle is not evidence of recursive execution. */
export function coupling(root:string,edges:readonly Site[],window:readonly Revision[]){
 const sites=new Map<string,Site|null>();
 for(const e of edges){
  const r=e.range;
  if(!Array.isArray(r)||![3,4].includes(r.length)||!r.every(v=>Number.isSafeInteger(v)&&v>=0)||
     r.length===4&&r[0]!==r[2]||r[1]!>=r.at(-1)!)continue;
  const key=JSON.stringify([e.from,r[0],r[1],r.at(-1)]),prior=sites.get(key);
  sites.set(key,prior===undefined?e:prior?.to===e.to?prior:null);
 }
 const graph=new Map<string,Map<string,Step>>();
 for(const e of sites.values()){
  if(!e||e.from===e.to)continue;
  if(!graph.has(e.from))graph.set(e.from,new Map());
  const targets=graph.get(e.from)!,line=e.range[0]!+1;
  const row=targets.get(e.to)??{from:e.from,to:e.to,line,sites:0,origin:{status:window.length?'budget':'noHistory'}};
  row.sites++;row.line=Math.min(row.line,line);targets.set(e.to,row);
 }
 const pairs:{a:string;b:string;ab:number;ba:number;sites:number;steps:Step[]}[]=[],concentrated:{from:string;to:string;sites:number;total:number;share:number;targets:number}[]=[];
 const next=new Map<string,Step[]>(),all:Step[]=[];
 for(const [a,targets] of graph){
  const list=[...targets.values()].sort(rank);next.set(a,list);
  const total=list.reduce((n,x)=>n+x.sites,0),top=list[0]!;
  if(total>=5&&top.sites*2>=total)concentrated.push({from:a,to:top.to,sites:top.sites,total,share:top.sites/total,targets:list.length});
  for(const step of list){
   all.push(step);const b=step.to,back=graph.get(b)?.get(a);
   if(back&&cmp(a,b)<0)pairs.push({a,b,ab:step.sites,ba:back.sites,sites:step.sites+back.sites,steps:[step,back]});
  }
 }
 pairs.sort((a,b)=>b.sites-a.sites||cmp(a.a,b.a)||cmp(a.b,b.b));
 concentrated.sort((a,b)=>b.sites-a.sites||b.share-a.share||cmp(a.from,b.from)||cmp(a.to,b.to));
 const cycles:{files:string[];steps:Step[];sites:number}[]=[],seen=new Set<string>();let visits=0;
 for(const start of all.sort(rank)){
  if(cycles.length>=64||visits>=100000)break;
  const queue=[[start]],reached=new Set([start.from,start.to]);let local=0;
  search:for(const path of queue){
   for(const step of next.get(path.at(-1)!.to)??[]){
    if(++visits>100000||++local>512)break search;
    if(step.to===start.from&&path.length>=2){
     const loop=[...path,step];let pivot=0;
     loop.forEach((x,i)=>{if(cmp(x.from,loop[pivot]!.from)<0)pivot=i});
     const steps=[...loop.slice(pivot),...loop.slice(0,pivot)],files=steps.map(x=>x.from),key=JSON.stringify(files);
     if(!seen.has(key)){seen.add(key);cycles.push({files,steps,sites:steps.reduce((n,s)=>n+s.sites,0)})}
     break search;
    }
    if(path.length<5&&!reached.has(step.to)){queue.push([...path,step]);reached.add(step.to)}
   }
  }
 }
 cycles.sort((a,b)=>b.sites-a.sites||cmp(JSON.stringify(a.files),JSON.stringify(b.files)));
 const chosen=new Set<Step>();
 if(window.length)for(const row of [...pairs,...cycles].sort((a,b)=>b.sites-a.sites)){
  if(chosen.size>=limit)break;
  for(const step of row.steps)if(chosen.size<limit)chosen.add(step);
 }
 const selected=[...chosen];for(const step of selected)step.origin={status:'unavailable'};
 try{trace(root,selected,window)}catch{/* Optional history remains unavailable, not inferred from co-change. */}
 const provenance={checked:selected.length,added:selected.filter(s=>s.origin.status==='added').length,limit};
 return {pairs,cycles,concentrated,provenance,limitations:[
  '仅按已核验的跨文件调用位置计数，双向文件依赖不证明函数递归。长环为 3–6 个文件的有界样例，最多 64 条，不是完整枚举。',
  '集中依赖：调用方跨文件调用至少 5 处，单一目标占至少一半；并列仅列路径排序首项。不是质量裁决。',
  '按回路调用位置总数优先，最多尝试核验 32 个方向的首个调用行。仅检查首父链同路径下唯一整行文本的最近一次从无到有，不等于首次语义绑定或回路形成。缺文件、重名行、工作区差异与预算不足不归因。'
 ]};
}
