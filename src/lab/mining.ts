import {evolution,type Revision} from '../history/evolution';
import type {ScanReport} from '../core/types';
import {symbolHistory,safePath} from './miningGit';

// Decay is per first-parent comparison, not wall-clock time (rebases may reorder timestamps).
const HALF_LIFE=10;
function weight(i:number,n:number){return 2**((i+1-n)/HALF_LIFE)}
function activity(evidence:readonly number[],n:number){
 const bins=Array<number>(Math.min(n,4)).fill(0);
 let decayedTouches=0;
 for(const i of evidence){const b=Math.floor(i*bins.length/n);bins[b]=bins[b]!+1;decayedTouches+=weight(i,n)}
 const first=bins[0]??0,last=bins.at(-1)??0,active=bins.filter(Boolean).length;
 const lifecycle=n<4?'insufficient':evidence.length===1?'one-off':active===4?'persistent':
  first===0&&last>0?'emerging':first>0&&last===0?'cooling':active>=2?'intermittent':'burst';
 return {bins,decayedTouches,lifecycle};
}
function associations(model:ReturnType<typeof evolution>){
 const n=model.commits.length,eligible=n-model.bulk;
 const buckets=Math.min(4,Math.floor(eligible/2));
 const periods=new Map<number,number>();
 model.commits.forEach((c,i)=>{if(!c.wide)periods.set(i,Math.floor(periods.size*buckets/eligible))});
 return model.pairs.map(p=>{
  const lift=p.together*eligible/(p.denA*p.denB);
  const stability=buckets<2?null:new Set(p.evidence.map(i=>periods.get(i))).size/buckets;
  return {...p,lift,pmi:Math.log2(lift),jaccard:p.together/(p.denA+p.denB-p.together),stability,
   decayedTogether:p.evidence.reduce((sum,i)=>sum+weight(i,n),0),smallSample:p.together<3};
 });
}

/** No subjects, raw blobs, source text, or untrusted Git errors are included in the result. */
export async function mining(root:string,report:ScanReport,window:readonly Revision[]){
 const limitations=[
  '首父链按路径计数；同改不是调用或因果关系。超过 30 个路径的提交不参与配对，至少两次同改才展示。',
  'Lift 与 PMI 使用全部合格对比作基线。衰减半衰期 10 次提交；稳定性为有同改的合格窗口比例（最多四段，少于四次合格对比不可用）。',
  '生命周期按最多四个时间段描述活动，不预测缺陷。复杂度来自当前语法快照，文件与符号均非运行时测量。',
 ];
 if(!window.length)limitations.push('无相邻提交，不能评估趋势与共变。');
 if(window.length>500)limitations.push('仅保留最近 500 次对比。');
 let dropped=false;
 const clean=window.slice(-500).map(r=>{
  const seen=new Set<string>();
  const changes=r.changes.filter(c=>{
   if(!safePath(c.path)||seen.has(c.path)){dropped=true;return false}
   seen.add(c.path);return true;
  });
  return {sha:/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(r.sha)?r.sha:'',subject:'',date:'',changes};
 });
 if(dropped)limitations.push('已跳过不安全路径或重复路径。');
 const model=evolution(clean);
 const complexity=new Map<string,number>();
 for(const {chunk:c} of report.verdicts)if(!c.parseError&&c.kind==='function'&&c.complexity!==undefined&&Number.isFinite(c.complexity))
  complexity.set(c.file,(complexity.get(c.file)??0)+c.complexity);
 const files=model.files.map(f=>({...f,...activity(f.evidence,clean.length),complexity:complexity.get(f.path)??null}));
 const {renames,symbols}=await symbolHistory(root,report,clean,limitations);
 // Use an independent population for symbols: unknown/ambiguous transitions do not count as edits.
 const edits=clean.map(({sha})=>({sha,date:'',subject:'',changes:[] as Revision['changes']}));
 for(const s of symbols)for(const i of s.evidence)edits[i]!.changes.push({path:s.id,added:null,removed:null});
 const eligibleEdits=edits.filter((_,i)=>!model.commits[i]!.wide);
 const eligibleIndices=clean.map((_,i)=>i).filter(i=>!model.commits[i]!.wide);
 const symbolPairs=associations(evolution(eligibleEdits)).map(p=>({...p,evidence:p.evidence.map(i=>eligibleIndices[i]!)}));
 return {files,pairs:associations(model),renames,symbols,symbolPairs,limitations,bulk:model.bulk,
  commits:model.commits.map(({sha,count,wide})=>({sha,count,wide})),halfLife:HALF_LIFE};
}
