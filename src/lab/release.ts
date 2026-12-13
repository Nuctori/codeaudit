import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {scanProject} from '../index';
import {scanWitness} from '../scip/bindings';
import {prepareProjection} from '../scip/projection';
import {projectEvidence} from '../scip/project';
import type {SemanticStatus} from '../core/types';
import {callEvidence} from './callEvidence';

export type ReleaseOptions={root:string;scip:string;config:string};
/** An independent, user-supplied build input set, never inferred from the debug call graph. */
export async function releaseGraph(options:ReleaseOptions,full:SemanticStatus,fullIndex?:string){
 const {scip,config}=options,root=resolve(options.root),native=scip+'.native.json';
 const all=scanWitness(full);
 if(!all?.roslyn||!fullIndex||resolve(scip)===resolve(fullIndex))throw Error('发布投影需要全仓及独立的 Roslyn 索引');
 const scope=prepareProjection(scip,native,config);
 const settings=JSON.parse(readFileSync(config,'utf8'));
 for(const unit of [settings,...(settings.assemblies??[])])if(unit.defines?.some((x:string)=>x==='DEBUG'||x==='TOOLS'))throw Error('发布配置不应包含 DEBUG 或 TOOLS');
 const report=await scope.run(()=>scanProject(root,{scip,useCache:false}));
 const meta=report.stats.semantic!,witness=scanWitness(meta);
 if(!witness?.roslyn||!witness.files.size)throw Error('发布索引或源码未通过核验');
 for(const [path,hash] of witness.files)if(all.files.get(path)!==hash)throw Error('发布输入不是当前源码的同内容子集');
 const {sites,rejected}=callEvidence(report,report.verdicts.map(v=>v.chunk));
 if(rejected)throw Error('发布调用证据不完整');
 const calls=[];
 for(const e of sites.values()){
  if(!e||!witness.verifyCall(e.path,e.to,e.symbol,e.range))throw Error('发布调用位置不一致');
  calls.push({from:e.path,to:e.targetPath,line:e.range[0]!+1,column:e.range[1]!+1,range:e.range});
 }
 const project=projectEvidence(meta,scip,config,calls,native);
 if(!project?.native||!project.configChecked)throw Error('未核验发布编译输入');
 const conditional=scope.verify(project.native.digest);
 return {mode:'explicit-static-projection' as const,files:[...witness.verified.keys()].sort(),inputs:witness.files.size,
  calls,dependencies:project.native.relations,errors:project.diagnostics?.filesWithErrors??null,conditional,
  truncated:project.native.truncatedDependencies,index:witness.sha256,sdk:project.sdk,fingerprint:project.fingerprint,producer:project.native.producer};
}
