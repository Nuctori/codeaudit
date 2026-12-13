import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {safePath} from './miningGit';

/** Resolve only an explicit main scene and a literal script reference on its root. No scene execution. */
export function startup(root:string,sha:string|undefined,verified:ReadonlyMap<string,string>){
 if(!sha||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)||!verified.size)return null;
 const env:NodeJS.ProcessEnv={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
 for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete env[k];
 function git(args:string[],input?:string){return execFileSync('git',['--no-replace-objects','--literal-pathspecs',...args],{cwd:root,env,stdio:['pipe','pipe','pipe'],timeout:6000,maxBuffer:24*1024*1024,input})}
 let stage='检查工程清单';
 const decode=(bytes:Buffer)=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 try{
  // A non-Godot repository is a normal miss, not a failed cat-file command.
  if(!git(['ls-tree','-z',sha,'--','project.godot']).length)return null;
  stage='读取工程配置';
  const cfg=decode(git(['cat-file','blob',sha+':project.godot']));
  const application=cfg.split(/^\[application\]\s*$/m);if(application.length!==2)return null;
  const section=application[1]!.split(/^\[/m)[0]!;
  const scenes=[...section.matchAll(/^run\/main_scene="([^"]+)"\s*$/gm)];if(scenes.length!==1)return null;
  const key=scenes[0]![1]!;
  stage='读取场景目录';
  const entries=decode(git(['ls-tree','-r','-z','-l',sha])).split('\0').flatMap(row=>{
   const m=/^100(?:644|755) blob ([a-f0-9]{40,64}) +([0-9]+)\t([^\n]+\.tscn)$/.exec(row);
   return m&&safePath(m[3]!)&&(key.startsWith('uid://')||key==='res://'+m[3])?[{oid:m[1]!,size:Number(m[2]),path:m[3]!}]:[];
  });
  if(!entries.length)return null;
  if(entries.length>2000||entries.reduce((n,e)=>n+e.size,0)>22*1024*1024)return {status:'failed' as const,stage,reason:'场景数量或大小超过读取预算'};
  stage='读取场景内容';
  const data=git(['cat-file','--batch'],entries.map(x=>x.oid).join('\n')+'\n');let offset=0;
  const hits=[];
  for(const e of entries){
   const end=data.indexOf(10,offset);
   if(end<0||data.toString('ascii',offset,end)!==e.oid+' blob '+e.size||data[end+1+e.size]!==10)
    return {status:'failed' as const,stage,reason:'Git 批量对象响应不完整或不匹配'};
   const text=decode(data.subarray(end+1,end+1+e.size));offset=end+2+e.size;
   const header=text.split('\n',1)[0]!;
   if(!header.startsWith('[gd_scene ')||key.startsWith('uid://')&&!header.includes(' uid="'+key+'"'))continue;
   hits.push({text,scene:e.path});
  }
  if(hits.length!==1)return null;
  const {text,scene}=hits[0]!,nodes=text.split(/^\[node /m);
  const first=nodes[1]?.split(/^\[/m)[0];if(!first||/\bparent=/.test(first.split('\n')[0]!))return null;
  const ids=[...first.matchAll(/^script\s*=\s*ExtResource\("([^"]+)"\)\s*$/gm)];if(ids.length!==1)return null;
  const refs=nodes[0]!.split('\n').filter(line=>line.startsWith('[ext_resource ')&&line.includes(' type="Script"')&&line.includes(' id="'+ids[0]![1]+'"'));
  if(refs.length!==1)return null;
  const file=/ path="res:\/\/([^"]+)"/.exec(refs[0]!)?.[1];if(!file||!safePath(file)||!verified.has(file))return null;
  stage='核验根脚本';
  const bytes=git(['cat-file','blob',sha+':'+file]);
  const matches=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')===verified.get(file);
  if(!matches(bytes)){
   const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
   if(text.includes('\r')||!matches(text.replaceAll('\n','\r\n')))return null;
  }
  return {status:'resolved' as const,sha,scene,file,key,project:/^config\/name="([^"]+)"/m.exec(section)?.[1]};
 }catch(error){
  // Preserve diagnostic codes, never serialize Git stderr, input bytes or local paths.
  const e=error as {code?:string;status?:number;signal?:string};
  const code=typeof e?.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:undefined;
  const reason=code==='ETIMEDOUT'?'Git 命令超时':code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'UTF-8 解码失败':
   code?'Git 执行失败：'+code:Number.isInteger(e?.status)?'Git 退出码 '+e.status:
   e?.signal&&/^SIG[A-Z]+$/.test(e.signal)?'Git 被中断：'+e.signal:'入口解析异常';
  return {status:'failed' as const,stage,reason};
 }
}
