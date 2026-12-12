'use strict';
const fs=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');

// The deterministic synthetic index is a workload, NOT an accuracy oracle.
// Each file is independent and has up to 20 functions in a chain.
async function fixture(dir,lines){
 const {IndexSchema,PositionEncoding}=await import('@scip-code/scip');
 const {create,toBinary}=require('@bufbuild/protobuf');
 const root=join(dir,'sources'),scip=join(dir,'index.scip');
 fs.mkdirSync(root);
 const documents=[];
 let edges=0;
 for(let offset=0;offset<lines;offset+=100){
  const relativePath=`unit${offset}.ts`,source=[],occurrences=[];
  const count=Math.min(lines-offset,100);
  const symbol=n=>`bench npm generated 1 ${relativePath}/fn${n}().`;
  for(let n=0;source.length+5<=count;n++){
   const row=source.length,name=`fn${n}`,prev=`fn${n-1}`;
   const header=`export function ${name}(x:number){`;
   const body=n?`  return ${prev}(x - 1);`:'  return x + 1;';
   source.push(header,'  if (x < 0) return 0;',body,'}','');
   const start=header.indexOf(name);
   occurrences.push({range:[row,start,start+name.length],symbol:symbol(n),symbolRoles:1});
   if(n){
    const col=body.indexOf(prev);
    occurrences.push({range:[row+2,col,col+prev.length],symbol:symbol(n-1)});edges++;
   }
  }
  while(source.length<count)source.push('// padding');
  const text=source.join('\n')+'\n';
  documents.push({relativePath,text,occurrences,positionEncoding:PositionEncoding.UTF16CodeUnitOffsetFromLineStart});
  fs.writeFileSync(join(root,relativePath),text);
 }
 const bytes=toBinary(IndexSchema,create(IndexSchema,{documents,metadata:{toolInfo:{name:'bench-synthetic'}}}));
 fs.writeFileSync(scip,bytes);
 const first=documents[0];
 return {root,scip,files:documents.length,edges,indexBytes:bytes.length,
  reset(changed){fs.writeFileSync(join(root,first.relativePath),changed?first.text.replace('return x + 1','return x + 2'):first.text)}};
}

function ring(size){
 return Array.from({length:size},(_,i)=>({chain:Infinity,chainCertain:true,
  chunk:{key:String(i),file:'bench.ts',name:`node${i}`,unknownSites:0,
   calls:new Set([String((i+1)%size),String((i+2)%size)])}}));
}

// Keep git operations out of the user's worktree even with inherited GIT_DIR,
// hooks, global signing settings, alternate object directories or templates.
function repository(dir){
 const root=join(dir,'repo'),empty=join(dir,'empty');
 fs.mkdirSync(root);fs.mkdirSync(empty);
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
 Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(empty,'no-config'),GIT_TEMPLATE_DIR:empty,
  GIT_AUTHOR_NAME:'Bench',GIT_AUTHOR_EMAIL:'bench@example.invalid',GIT_COMMITTER_NAME:'Bench',GIT_COMMITTER_EMAIL:'bench@example.invalid'});
 const git=(...args)=>execFileSync('git',args,{cwd:root,env,stdio:'pipe',windowsHide:true});
 git('init','-q');
 for(let i=0;i<=4;i++){
  env.GIT_AUTHOR_DATE=env.GIT_COMMITTER_DATE=`2020-01-0${i+1}T00:00:00Z`;
  fs.writeFileSync(join(root,'entry.lua'),`return ${i}\n`);
  if(i%2===0)fs.writeFileSync(join(root,'data.cfg'),`n=${i}\n`);
  git('add','--all');git('commit','-q','-m',`sample ${i}`);
 }
 return root;
}
module.exports={fixture,ring,repository};
