import {execFileSync} from 'node:child_process';
import {compareCodepoints as cmp} from '../core/determinism';

export type Change={path:string,added:number|null,removed:number|null};
export type Revision={sha:string,date:string,subject:string,changes:Change[]};
const BULK=30, MAX_WINDOW=500;
function git(root:string,...args:string[]){
 return execFileSync('git',['--no-replace-objects','--literal-pathspecs',...args],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,LC_ALL:'C'},windowsHide:true,maxBuffer:64*1024*1024});
}
/** All paths are relative to the requested directory. No checkout, external diff or textconv. */
export function readWindow(root:string,limit=100,pinned?:string):Revision[]{
 if(!Number.isSafeInteger(limit)||limit<1||limit>MAX_WINDOW)throw Error('演化窗口必须在 1–500 之间');
 if(pinned&&!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(pinned))throw Error('无效快照');
 const head=pinned??git(root,'rev-parse','--revs-only','HEAD').trim();
 if(!head)return [];
 const log=git(root,'log','--first-parent','--no-show-signature',`-n${limit+1}`,'-z','--format=%H%x00%cI%x00%s',head,'--').split('\0');
 const out:Revision[]=[];
 for(let i=log.length-7;i>=0;i-=3){
  const sha=log[i]!,parent=log[i+3]!;
  const raw=git(root,'diff-tree','--no-commit-id','-r','--relative','-z','--numstat','--no-renames','--no-ext-diff','--no-textconv',parent,sha,'--','.');
  const changes=raw.split('\0').filter(Boolean).map(record=>{
   const fields=/^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(record);
   if(!fields)throw Error('无法读取 Git numstat：'+sha);
   return {path:fields[3]!,added:fields[1]==='-'?null:Number(fields[1]),removed:fields[2]==='-'?null:Number(fields[2])};
  });
  out.push({sha,date:log[i+1]!,subject:log[i+2]!,changes});
 }
 return out;
}
type HotFile={path:string,touches:number,eligible:number,added:number|null,removed:number|null,trend:number|null,evidence:number[]};
/** Compare equally sized halves; an odd middle revision belongs to neither trend denominator. */
export function evolution(window:readonly Revision[]){
 const files=new Map<string,HotFile>(),pairs=new Map<string,{a:string,b:string,evidence:number[]}>();
 let bulk=0;
 const half=Math.floor(window.length/2);
 const commits=window.map(({sha,date,subject,changes},i)=>{
  const wide=changes.length>BULK;
  if(wide)bulk++;
  const names:string[]=[];
  for(const c of changes){
   const path=c.path;
   let f=files.get(path);
   if(!f){f={path,touches:0,eligible:0,added:0,removed:0,trend:half?0:null,evidence:[]};files.set(path,f)}
   f.touches++;f.evidence.push(i);
   if(f.trend!==null)f.trend+=i<half?-1:i>=window.length-half?1:0;
   for(const k of ['added','removed'] as const){const prev=f[k],next=c[k];f[k]=prev===null||next===null?null:prev+next}
   if(!wide){f.eligible++;names.push(path)}
  }
  // At most 435 candidate pairs per revision. Sorted tuples avoid separator collisions.
  names.sort(cmp);
  names.forEach((a,j)=>{for(const b of names.slice(j+1)){
   const key=JSON.stringify([a,b]);let pair=pairs.get(key);
   if(!pair){pair={a,b,evidence:[]};pairs.set(key,pair)}
   pair.evidence.push(i);
  }});
  return {sha,date,subject,wide,count:changes.length};
 });
 const related=[...pairs.values()].filter(p=>p.evidence.length>=2).map(p=>{
  const together=p.evidence.length,denA=files.get(p.a)!.eligible,denB=files.get(p.b)!.eligible;
  return {...p,together,denA,denB,fromA:together/denA,fromB:together/denB};
 }).sort((x,y)=>y.together-x.together||cmp(x.a,y.a)||cmp(x.b,y.b));
 return {commits,bulk,threshold:BULK,half,pairs:related,files:[...files.values()].sort((a,b)=>b.touches-a.touches||cmp(a.path,b.path))};
}
export type Evolution=ReturnType<typeof evolution>;
