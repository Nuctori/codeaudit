import {readFileSync} from 'node:fs';
import type {Study} from './study';
import {projectView} from './projection-view';
import {runQuery} from './query';
import {publish} from './publish';
import {knowledge,knowledgeGaps} from './knowledge';
import {renderStudy} from './view';

function option(args:string[],flag:string){
 const i=args.indexOf(flag);
 if(i<0)return;
 const value=args[i+1];
 if(!value||value.startsWith('--')||args.lastIndexOf(flag)!==i)throw Error('缺失或重复参数 '+flag);
 args.splice(i,2);return value;
}
function snapshot(file?:string):Study{
 if(!file)throw Error('需要 --snapshot <study.json>');
 const d=JSON.parse(readFileSync(file,'utf8'));
 if(d?.schema!=='codeaudit.study/1'||!d.snapshot?.stamp||!Array.isArray(d.symbols)||!d.quality)throw Error('需要完整的 CodeAudit study/1 快照');
 return d;
}
function scoped(raw:Study,scope:string){
 if(scope==='runtime'&&!raw.release)throw Error('没有独立发布证据');
 const d=projectView(raw,scope);
 if(scope!=='total'&&raw.sourcePack){
  const allowed=new Set(d.hotspots.map(f=>f.path));
  const files=Object.fromEntries(Object.entries(raw.sourcePack.files).filter(([file])=>allowed.has(file)));
  const hashes=new Set(Object.values(files));
  const blobs=Object.fromEntries(Object.entries(raw.sourcePack.blobs).filter(([key])=>hashes.has(key)));
  d.sourcePack={files,blobs,diffs:raw.sourcePack.diffs.filter(e=>allowed.has(e.path)&&allowed.has(e.oldPath)),warnings:[]};
 }
 return d;
}
export function offline(command:string,args:string[]){
 const d=snapshot(option(args,'--snapshot'));
 if(command==='query'){
  const scope=option(args,'--scope')??'total';
  const projected=scoped(d,scope);
  if(scope==='runtime'&&!projected.symbols.length&&!['overview','dependencies','source','diff','cycles','modules'].includes(args[0]??''))throw Error('此快照无独立发布符号，请重新生成');
  const result=runQuery(projected,args);
  if(!JSON.parse(result).ok)process.exitCode=1;
  process.stdout.write(result);return;
 }
 if(d.knowledge)d.knowledge=knowledge(d,d.knowledge);
 if(command==='knowledge'){
  const op=args.shift();
  const input=option(args,'--input'),out=option(args,'--out');
  const limit=Number(option(args,'--limit')??50),cursor=Number(option(args,'--cursor')??0);
  if(args.length||!op||!['import','validate','stale','gaps'].includes(op)||!Number.isSafeInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(cursor)||cursor<0)throw Error('knowledge import|validate|stale|gaps 参数无效');
  const k=input?knowledge(d,JSON.parse(readFileSync(input,'utf8'))):d.knowledge;
  if(op==='import'){
   if(!input||!k||!out||!/.+\.json$/i.test(out))throw Error('需要 --input <注解> --out <新快照.json>');
   publish([{path:out,text:JSON.stringify({...d,knowledge:k})}]);
  }else if(out)throw Error('仅 import 支持 --out');
  if(!k&&op==='validate')throw Error('没有可校验的知识层');
  const stale=k?.annotations.filter(x=>x.stale)??[];
  const list=op==='gaps'?knowledgeGaps(d,k):op==='stale'?stale:[];
  if(op!=='import'&&cursor>list.length)throw Error('cursor 超出范围');
  console.log(JSON.stringify({ok:true,snapshotStamp:d.snapshot.stamp,annotations:k?.annotations.length??0,stale:stale.length,total:list.length,items:list.slice(cursor,cursor+limit),nextCursor:cursor+limit<list.length?cursor+limit:null}));return;
 }
 const html=option(args,'--html');
 if(!html||!/.+\.html?$/i.test(html)||args.length)throw Error('visualize --snapshot <快照> --html <新报告.html>');
 if(d.sourcePack)console.error('报告含私有源码或 Git 差异，仅供本地审计。');
 publish([{path:html,text:renderStudy(d)}]);
}
