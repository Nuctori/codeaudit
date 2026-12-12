import {randomUUID} from 'node:crypto';
import {closeSync,fstatSync,linkSync,lstatSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
type OwnedFile={path:string,dev:bigint,ino:bigint};
function cleanup(files:OwnedFile[],errors:unknown[]){
 for(const {path,dev,ino} of files.reverse()){
  try{
   const current=lstatSync(path,{bigint:true});
   if(current.dev===dev&&current.ino===ino)unlinkSync(path);
  }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')errors.push(e)}
 }
}
/** Stage all bytes before publishing. A hard link creates a new name without replacing a competing writer. */
export function publish(outputs:{path:string,text:string|Uint8Array}[]){
 const staged:OwnedFile[]=[],published:OwnedFile[]=[],errors:unknown[]=[];
 try{
  for(const {path,text} of outputs){
   const temp=join(dirname(resolve(path)),`.codeaudit-${randomUUID()}.tmp`);
   const fd=openSync(temp,'wx',0o600);
   try{
    const {dev,ino}=fstatSync(fd,{bigint:true});
    staged.push({path:temp,dev,ino});
    writeFileSync(fd,text,'utf8');
   }catch(primary){
    const failures=[primary];
    try{closeSync(fd)}catch(close){failures.push(close)}
    // Exclusive creation succeeded, but fstat can fail before the file enters staged.
    if(staged.at(-1)?.path!==temp){
     try{unlinkSync(temp)}catch(remove){failures.push(remove)}
    }
    if(failures.length>1)throw new AggregateError(failures,'暂存报告及清理均失败');
    throw primary;
   }
   closeSync(fd);
  }
  for(const [i,file] of staged.entries()){
   const path=resolve(outputs[i]!.path);
   linkSync(file.path,path);
   published.push({...file,path});
  }
 }catch(primary){errors.push(primary)}
 cleanup(staged,errors);
 if(errors.length){
  cleanup(published,errors);
  if(errors.length===1)throw errors[0];
  throw new AggregateError(errors,'报告集发布或回滚失败，请检查输出目录');
 }
}
