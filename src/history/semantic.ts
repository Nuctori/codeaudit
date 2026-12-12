import type {ScanReport, Verdict} from '../core/types';

/** Never let fallback/legacy caller guesses enter an index-backed or syntax-only view. */
export function observed(report:ScanReport):Verdict[]{
 const semantic=report.stats.semantic;
 if(!semantic)return report.verdicts;
 const keys=new Set(report.verdicts.map(v=>v.chunk.key));
 return report.verdicts.map(v=>{
  const c=v.chunk;
  const scipEdges=semantic.mode==='scip'?(c.scipEdges??[]).filter(e=>{
   if(!e||typeof e.symbol!=='string'||!e.symbol||!keys.has(e.target)||!Array.isArray(e.range))return false;
   const r=e.range;
   if(!r.every((i:number)=>Number.isSafeInteger(i)&&i>=0))return false;
   return r.length===3?r[1]!<r[2]!:r.length===4&&(r[0]!<r[2]!||(r[0]===r[2]&&r[1]!<r[3]!));
  }):[];
  return {...v,chunk:{...c,scipEdges,calls:new Set(scipEdges.map(e=>e.target))}};
 });
}

export const semanticRuntime=String.raw`
function semanticMode(){return rows[at].semantic?.mode||'legacy'}
function hasGraph(){return semanticMode()!=='syntax'}
function projected(){return semanticMode()!=='legacy'}
function siteInfo(from,to){
 const sites=from.scipEdges?.filter(e=>e.target===to.id)||[];
 if(!sites.length)return '';
 return '<small>SCIP · UTF-16（行列从 1 开始，结束位置不含）<br>'+sites.map(e=>{
  const r=e.range;
  return esc(from.file+':'+(r[0]+1)+':'+(r[1]+1)+'–'+(r.length===3?r[0]+1:r[2]+1)+':'+(r[r.length-1]+1)+' · '+e.symbol);
 }).join('<br>')+'</small>';
}
function capabilityPanel(r){
 const s=r.semantic;
 const ratio=(a,b)=>fmt(a)+' / '+fmt(b)+(b?'（'+fmt(a/b*100)+'%）':'（无样本）');
 const info=!s?'<b>历史口径</b> · 此快照没有语义元数据，调用关系与传播结果采用原分析器口径。':
 s.mode==='scip'?'<b>SCIP · 已观测调用</b> '+esc(s.tool||'')+' · 文档匹配 '+ratio(s.matched,s.documents)+' · 已核验文档内绑定 '+ratio(s.bound,s.verifiedCalls??s.calls)+' · 全部语法调用点 '+fmt(s.calls)+' · 过期 '+fmt(s.stale)+' · 未验证 '+fmt(s.unverified)+'<br>仅呈现索引中可绑定的项目内调用边，重复调用点合并为符号对。缺边不代表没有调用；不推断运行时派发、纯度、死代码或测试覆盖。':
 '<b>语法快照 · 无调用图</b> · 可审查定义、复杂度、直接效应、状态写入和版本变化。无可用索引，不推断调用、传播纯度、死代码或测试可达性。';
 $('capabilities').innerHTML=info+(s?.warnings||[]).map(w=>'<div class="bad">⚠ '+esc(w)+'</div>').join('');
 $('open').hidden=!detail||projected();
}
`;
