'use strict';

// Micro-aggregate only WITHIN a source, language, type and split. A wrong
// target counts as both FP and FN; an unanswered slot is still a FN.
function ratio(x,y){return y?x/y:null}
function summarize({tp,fp,fn,abstained,negatives=0,negativeFp=0}){
 const samples=tp+fn;
 const coverage=abstained===null?null:ratio(samples-abstained,samples);
 // A prediction outside the explicitly reviewed negative panel still lowers
 // precision, but must not be divided by the size of an unrelated panel.
 return {samples,negatives,tp,fp,fn,negativeFp,tn:negatives?negatives-negativeFp:null,
   fpr:ratio(negativeFp,negatives),fnr:ratio(fn,samples),precision:ratio(tp,tp+fp),recall:ratio(tp,samples),
  f1:ratio(2*tp,2*tp+fp+fn),abstained,coverage,abstention:abstained===null?null:ratio(abstained,samples)};
}
function compare(expected,predicted,anchor=x=>x){
 const truth=new Set(expected),actual=new Set(predicted);
 if(truth.size!==expected.length)throw Error('Repeated truth label');
 const missing=[...truth].filter(x=>!actual.has(x)).sort();
 const extra=[...actual].filter(x=>!truth.has(x)).sort();
 const answered=new Set([...actual].map(anchor));
 const counts={tp:truth.size-missing.length,fp:extra.length,fn:missing.length,
  abstained:missing.filter(x=>!answered.has(anchor(x))).length};
 return {counts,missing,extra};
}
function ledger(){
 const totals=new Map(),checks=[];
 function check(kind,id,ok,details={}){checks.push({kind,id,ok:!!ok,...details})}
 function add(meta,counts){
  const key=JSON.stringify(meta);
  if(!totals.has(key))totals.set(key,{meta,counts:{tp:0,fp:0,fn:0,abstained:0,negatives:0,negativeFp:0}});
  const row=totals.get(key).counts;
  for(const k of Object.keys(row))row[k]=counts[k]===null||row[k]===null?null:row[k]+(counts[k]??0);
 }
 function score(meta,id,expected,predicted,options={}){
  const {counts,missing,extra}=compare(expected,predicted,options.anchor);
  const panel=options.negatives??[];
  if(!Array.isArray(panel))throw Error('Expected explicit negative labels');
  const negatives=new Set(panel);
  if(negatives.size!==panel.length)throw Error('Repeated negative label');
  if(expected.some(x=>negatives.has(x)))throw Error('Positive/negative overlap');
  const negativeHits=extra.filter(x=>negatives.has(x));
  const measured={...counts,negatives:negatives.size,negativeFp:negativeHits.length};
  add(meta,measured);
  const exact=!counts.fp&&!counts.fn;
  check('truth',id,exact,{...meta,exact,...summarize(measured),
    ...(!options.redact&&negativeHits.length?{negativeHits:negativeHits.slice(0,8)}:{}),
    ...(!options.redact&&!exact?{missing:missing.slice(0,8),extra:extra.slice(0,8)}:{})});
 }
 return {check,score,checks,add,rows:()=>[...totals.values()].map(x=>({...x.meta,...summarize(x.counts)}))};
}
module.exports={compare,ledger,summarize};
