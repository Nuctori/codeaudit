import {readFileSync} from 'node:fs';
import type {Study} from './study';
import {projectView} from './projection-view';
import {runQuery} from './query';
import {publish} from './publish';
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
 const html=option(args,'--html');
 if(!html||!/.+\.html?$/i.test(html)||args.length)throw Error('visualize --snapshot <快照> --html <新报告.html>');
 if(d.sourcePack)console.error('报告含私有源码或 Git 差异，仅供本地审计。');
 publish([{path:html,text:renderStudy(d)}]);
}
