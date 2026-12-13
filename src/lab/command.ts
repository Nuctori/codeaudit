import {existsSync,realpathSync} from 'node:fs';
import {basename,dirname,resolve} from 'node:path';
import {publish} from './publish';
import {study,type Study,type StudyOptions} from './study';
import {buildSourcePack} from './source-pack';
import {renderStudy} from './view';
function canonical(path:string){
 const abs=resolve(path);
 const real=existsSync(abs)?realpathSync(abs):resolve(realpathSync(dirname(abs)),basename(abs));
 return process.platform==='win32'?real.toLowerCase():real;
}
export async function runStudy(argv:string[]){
 const args=argv.slice(),root=resolve(args[0]&&!args[0].startsWith('-')?args.shift()!:'.');
 const release:Partial<import('./release').ReleaseOptions>={};
 const options:StudyOptions={},seen=new Set<string>();let html='',json='';
 while(args.length){
  const flag=args.shift()!;
  if(flag==='--include-source'||flag==='--include-diff'){
   if(seen.has(flag))throw Error('重复参数: '+flag);
   seen.add(flag);continue;
  }
  if(flag==='--conditional'&&!options.conditional){options.conditional=true;continue}
  if(flag==='--inter'||flag==='--inter-deep'){
   if(options.inter)throw Error('跨过程选项重复');
   options.inter=flag==='--inter-deep'?'deep':true;continue;
  }
  const value=args.shift();
  if(seen.has(flag)||!value||value.startsWith('-'))throw Error('缺失或重复参数: '+flag);
  seen.add(flag);
  if(flag==='--scip')options.scip=resolve(value);
  else if(flag==='--release-root')release.root=resolve(value);
  else if(flag==='--release-scip')release.scip=resolve(value);
  else if(flag==='--release-config')release.config=resolve(value);
  else if(flag==='--context')options.context=resolve(value);
  else if(flag==='--native')options.native=resolve(value);
  else if(flag==='--roslyn-config')options.roslynConfig=resolve(value);
  else if(flag==='--flow-cache')(options.flow??={}).cacheDir=resolve(value);
  else if(['--flow-offset','--flow-batch','--flow-files','--flow-functions','--flow-blocks'].includes(flag)&&/^\d+$/.test(value)){
   const fields={'--flow-offset':'offset','--flow-batch':'batchSize','--flow-files':'maxFiles','--flow-functions':'maxFunctions','--flow-blocks':'maxBlocks'} as const;
   const n=Number(value);
   if(!Number.isSafeInteger(n)||(!n&&flag!=='--flow-offset'))throw Error('无效预算: '+flag);
   (options.flow??={})[fields[flag as keyof typeof fields]]=n;
  }
  else if(flag==='--limit'&&/^\d+$/.test(value))options.limit=Number(value);
  else if(flag==='--html'&&/\.html?$/i.test(value))html=value;
  else if(flag==='--json'&&/\.json$/i.test(value))json=value;
  else throw Error('无效参数: '+flag);
 }
 if(!html&&!json)throw Error('study 需要 --html <报告.html> 或 --json <报告.json>');
 if(Object.keys(release).length){
  if(!release.root||!release.config||!release.scip)throw Error('请同时提供 --release-root、--release-scip 和 --release-config');
  options.release={root:release.root,config:release.config,scip:release.scip};
 }
 const paths=[html,json,release.scip,release.config,release.scip&&release.scip+'.native.json',release.scip&&release.scip+'.sha256.json',options.context,options.native,options.roslynConfig,options.scip,options.scip?options.scip+'.sha256.json':undefined].filter((s):s is string=>!!s).map(canonical);
 if(new Set(paths).size!==paths.length)throw Error('报告输出不得覆盖输入索引、哈希清单或其他报告');
 for(const out of [html,json])if(out&&existsSync(out))throw Error('study 只写入新报告，请选择未使用的输出路径：'+out);
 const data:Study=await study(root,options);
 const source=seen.has('--include-source'),diff=seen.has('--include-diff');
 if(source||diff){
  data.sourcePack=buildSourcePack(root,data,{source,diff});
  console.error('此报告及 JSON 可能包含私有源码或 Git 变更，请勿公开分享。');
  for(const message of data.sourcePack.warnings)console.error(message);
 }
 const outputs=[];
 if(json)outputs.push({path:json,text:JSON.stringify(data)});
 if(html)outputs.push({path:html,text:renderStudy(data)});
 publish(outputs);
 console.log(`CodeAudit · ${data.snapshot.mode} · ${data.snapshot.scanned} 文件 · ${data.symbols.length} 符号 · ${data.edges.length} 绑定点 · ${data.commits.length} 次对比`);
}
