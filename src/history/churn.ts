import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,extname} from 'node:path';
import {scanProject} from '../index';
import {facts,type Fact} from './facts';

// Only compare adjacent blobs of the same path. Never execute a checkout or read the index.
export async function churn(root:string,nodes:Fact[],limit:number){
 const git=(...args:string[])=>execFileSync('git',['--no-replace-objects',...args],{cwd:root,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
 const edits:Record<string,string[]>=Object.create(null);
 const result={count:0,head:'',edits,excluded:[] as string[]};
 if(!Number.isSafeInteger(limit)||limit<1||limit>500)throw Error('历史窗口需为 1–500');
 try{result.head=git('rev-parse','--verify','HEAD').toString().trim()}catch{return result}
 const commits=git('rev-list','--first-parent','--max-count='+(limit+1),result.head).toString().trim().split('\n');
 result.count=commits.length-1;
 const files=new Set(nodes.map(n=>n.file));
 const versions=new Map<string,string>();
 const changes:{sha:string;file:string;a:string;b:string}[]=[];
 const ended=new Set<string>();
 for(let i=1;i<commits.length;i++){
  const sha=commits[i-1]!;
  const diff=git('diff-tree','--relative','--no-ext-diff','--no-textconv','--raw','-r','--no-abbrev','--no-renames','-z',commits[i]!,sha,'--','.').toString().split('\0');
  for(let j=0;j+1<diff.length;j+=2){
   const file=diff[j+1]!;
   if(!files.has(file)||ended.has(file))continue;
   const match=/^:100(?:644|755) 100(?:644|755) ([a-f0-9]+) ([a-f0-9]+) M$/.exec(diff[j]!);
   if(!match){ended.add(file);continue}
   const ext=extname(file);if(!/^\.[a-z0-9]+$/i.test(ext))continue;
   const [a,b]=[match[1]!,match[2]!].map(oid=>{const key=oid+ext;versions.set(key,oid);return key});
   if(a!==b)changes.push({sha,file,a:a!,b:b!});
  }
 }
 if(!changes.length)return result;
 const temp=mkdtempSync(join(tmpdir(),'ca-blobs-'));
 try{
  for(const [key,oid] of versions)writeFileSync(join(temp,key),git('cat-file','blob',oid),{flag:'wx',mode:0o600});
  const blobs=new Map<string,Map<string,string>>(),invalid=new Set<string>();
  for(const n of facts(await scanProject(temp,{useCache:false}))){
   if(n.parseError)invalid.add(n.file);
   if(!blobs.has(n.file))blobs.set(n.file,new Map());
   const m=blobs.get(n.file)!;
   const k=JSON.stringify([n.kind,n.name]);
   m.set(k,m.has(k)?'':n.hash);
  }
  const byFile=new Map<string,Fact[]>();
  for(const n of nodes){if(!byFile.has(n.file))byFile.set(n.file,[]);byFile.get(n.file)!.push(n)}
  for(const [file,ns] of byFile){
   const identity=(n:Fact)=>JSON.stringify([n.kind,n.name]);
   const seen=new Set<string>(),ambiguous=new Set<string>();
   for(const n of ns){const k=identity(n);if(seen.has(k))ambiguous.add(k);seen.add(k)}
   const active=ns.filter(n=>!n.parseError&&!ambiguous.has(identity(n))&&n.kind!=='module');
   for(const change of changes){
    if(change.file!==file)continue;
    const {a,b,sha}=change;
    if(invalid.has(a)||invalid.has(b)||!blobs.has(a)||!blobs.has(b)){result.excluded.push(file);break}
    for(let i=active.length-1;i>=0;i--){
     const n=active[i]!,k=identity(n),before=blobs.get(a)!.get(k),after=blobs.get(b)!.get(k);
     if(!before||!after){active.splice(i,1);continue}
     if(before!==after)(edits[n.id]??=[]).push(sha);
    }
   }
  }
  return result;
 }finally{rmSync(temp,{force:true,recursive:true})}
}
