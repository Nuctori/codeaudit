import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {safePath} from './miningGit';

/** Resolve only an explicit main scene and a literal script reference on its root. No scene execution. */
export function startup(root:string,sha:string|undefined,verified:ReadonlyMap<string,string>){
 if(!sha||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)||!verified.size)return null;
 const env:NodeJS.ProcessEnv={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
 for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete env[k];
 function git(args:string[],input?:string){return execFileSync('git',['--no-replace-objects','--literal-pathspecs',...args],{cwd:root,env,stdio:['pipe','pipe','pipe'],timeout:6000,maxBuffer:24*1024*1024,input})}
 try{
  const cfg=git(['cat-file','blob',sha+':project.godot']).toString('utf8');
  const application=cfg.split(/^\[application\]\s*$/m);if(application.length!==2)return null;
  const section=application[1]!.split(/^\[/m)[0]!;
  const scenes=[...section.matchAll(/^run\/main_scene="([^"]+)"\s*$/gm)];if(scenes.length!==1)return null;
  const key=scenes[0]![1]!;
  const entries=git(['ls-tree','-r','-z','-l',sha]).toString().split('\0').flatMap(row=>{
   const m=/^100(?:644|755) blob ([a-f0-9]{40,64}) +([0-9]+)\t([^\n]+\.tscn)$/.exec(row);
   return m&&safePath(m[3]!)&&(key.startsWith('uid://')||key==='res://'+m[3])?[{oid:m[1]!,size:Number(m[2]),path:m[3]!}]:[];
  });
  if(!entries.length||entries.length>2000||entries.reduce((n,e)=>n+e.size,0)>22*1024*1024)return null;
  const data=git(['cat-file','--batch'],entries.map(x=>x.oid).join('\n')+'\n');let offset=0;
  const hits=[];
  for(const e of entries){
   const end=data.indexOf(10,offset);if(end<0||data.toString('ascii',offset,end)!==e.oid+' blob '+e.size)return null;
   const text=data.toString('utf8',end+1,end+1+e.size);offset=end+2+e.size;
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
  const bytes=git(['cat-file','blob',sha+':'+file]);
  const matches=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')===verified.get(file);
  if(!matches(bytes)){
   const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
   if(text.includes('\r')||!matches(text.replaceAll('\n','\r\n')))return null;
  }
  return {sha,scene,file,key,project:/^config\/name="([^"]+)"/m.exec(section)?.[1]};
 }catch{return null}
}
