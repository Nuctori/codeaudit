import {it,expect} from 'vitest';
import {runInNewContext} from 'node:vm';
import {dashboard,timeline} from '../../src/history/dashboard';
import {facts} from '../../src/history/facts';
import {measure} from '../../src/history/metrics';
import type {Frame} from '../../src/history/git';
function frame(mode?:'syntax'|'scip'):Frame{
 const semantic=mode?{mode,tool:'test-index',documents:4,matched:2,stale:1,unverified:1,calls:3,bound:2,warnings:['</script>stale']}:undefined;
 const chunks=['caller','callee','phantom'].map((key,i)=>({chunk:{key,id:key,name:key,file:key+'.ts',kind:'function',line:1,endLine:2,complexity:i===0?14:2,unknownSites:5,unknownCalls:[],calls:new Set(i===0?['phantom']:[]),direct:new Set(i===0?['io']:[]),stateWrites:i===0?['foo']:[],stateReads:[],scipEdges:i===0?[{target:'callee',symbol:'lib/run()',range:[0,3,6]},{target:'callee',symbol:'lib/run()',range:[1,2,1,5]},{target:'missing',symbol:'x',range:[0,2,4]}]:[]},purity:0,chain:1,chainDev:1,chainPath:[],chainCertain:true,provenance:'static',stateDeps:[],throwsTypes:[],effects:new Set(['fs'])}));
 return {sha:'test',subject:'audit',date:'2025',files:[],report:{root:'/test',mode:'audit',stats:{files:3,pure:3,unknown:0,impure:0,parseErrors:0,skippedFiles:0,cycles:0,semantic},verdicts:chunks}} as unknown as Frame;
}
function payload(f:Frame){const html=dashboard([f],'test');expect(html.includes('</script>stale')).toBe(false);return JSON.parse(html.split('id="payload">')[1]!.split('</script>')[0]!)}
it('keeps syntax facts but never claims inferred calls, coverage or purity',()=>{
 const f=frame('syntax');const m=measure(f.report);
 for(const name of ['knownEdges','cycles','dead','coverage','uncovered','pure','unknown','impure','proof','stateCoupling','unknownSites'])expect(m.metrics[name],name).toBeNull();
 expect(m.metrics.effectSources).toBe(1);expect(m.metrics.highComplexity).toBe(1);
 expect(facts(f.report)[0]).toMatchObject({purity:null,calls:[],effects:[],chain:null,covered:null,cycle:null});
 expect(facts(f.report).find(x=>x.name==='caller')).toMatchObject({direct:['io'],state:['foo']});
 expect(payload(f).detail).toBeNull();
 expect(timeline([f,{...f,files:['phantom.ts']}])[1]!.callers).toEqual([]);
});
it('uses only observed SCIP targets and retains each UTF16 site in evidence',()=>{
 const f=frame('scip');const data=payload(f),row=data.rows[0];
 expect(row.semantic).toEqual(f.report.stats.semantic);expect(data.detail).toBeNull();
 expect(row.metrics).toMatchObject({knownEdges:1,dead:null,coverage:null,pure:null,proof:null});
 const caller=data.pool.find((x:any)=>x.name==='caller');
 expect(caller.calls).toEqual([data.pool.find((x:any)=>x.name==='callee').id]);expect(caller.scipEdges).toHaveLength(2);
 const line=data.locations[data.records[0].knownEdges[0]];
 expect(line).toContain('lib/run()');expect(line).toContain('1:4');expect(line).toContain('2:3');
});
it('leaves metadata-free facts on the previous graph contract',()=>{
 const f=frame();expect(measure(f.report).metrics.pure).toBe(3);expect(facts(f.report).find(x=>x.name==='caller')?.calls).toHaveLength(1);
});
it('renders capability and warning text safely, without misleading counts',()=>{
 for(const mode of ['syntax','scip'] as const){
 const f=frame(mode),html=dashboard([f],'test');
 const elements=new Map<string,any>();
 const getElementById=(id:string)=>{if(!elements.has(id))elements.set(id,{children:[],querySelectorAll:()=>[],textContent:'',innerHTML:'',value:'',options:[],style:{}});return elements.get(id)};
 const data=payload(f);delete data.snapshots;getElementById('payload').textContent=JSON.stringify(data);
 runInNewContext(html.split('<script>')[1]!.split('</script>')[0]!,{document:{getElementById}});
 const text=getElementById('capabilities').innerHTML;
 expect(text).toContain(mode==='syntax'?'语法':'SCIP');expect(text).not.toContain('</script>');
 if(mode==='scip'){expect(text).toContain('2 / 4');expect(text).toContain('2 / 3');expect(text).toContain('stale')}
 expect(getElementById('cards').innerHTML).not.toMatch(/疑似死代码|测试盲区|纯符号/);
 expect(getElementById('open').hidden).toBe(true);
 }
});

import {sliceRuntime} from '../../src/history/slice';
it('does not mix historical edge assumptions into observed or syntax diffs',()=>{
 const slice=runInNewContext(sliceRuntime+';projectSlice');
 const old=facts(frame().report);
 for(const mode of ['syntax','scip'] as const){
 const now=facts(frame(mode).report);
 const part=slice([old,now],1,{path:[],query:'',filter:'',layer:'complex',only:false});
 expect(part.links.filter((e:any)=>e.status!=='same')).toHaveLength(0);
 expect(part.items.every((x:any)=>x.status==='same')).toBe(true);
 }
});
for(const mode of ['syntax','scip'] as const)it('keeps a private '+mode+' definition readable in absence of observed edges',()=>{
 const f=frame(mode);
 if(mode==='scip'){
  for(const v of f.report.verdicts)Object.assign(v.chunk,{scipEdges:[]});
  Object.assign(f.report.stats.semantic!,{matched:0,bound:0});
 }
 const id=facts(f.report).find(n=>n.name==='caller')!.id;
 const html=dashboard([f],'project',{definitions:{[id]:'function test(){return 1}'},history:{count:1,edits:{},excluded:[],head:'abc'}} as any);
 const els=new Map<string,any>();
 function getElementById(k:string){if(!els.has(k))els.set(k,{innerHTML:'',textContent:'',value:k==='grain'?'2':'',options:[],style:{},classList:{add(){},remove(){}},children:['views','modes'].includes(k)?Array.from({length:4},()=>({setAttribute(){}})):[],querySelectorAll:()=>[],showModal(){this.open=true}} as any);return els.get(k)}
 getElementById('payload').textContent=html.split('id="payload">')[1]!.split('</script>')[0]!;
 runInNewContext(html.split('<script>')[1]!.split('</script>')[0]!,{document:{getElementById,body:{classList:{add(){}}}}});
 if(mode==='syntax')expect(getElementById('views').children[0].hidden).toBe(true);
 else expect(getElementById('overview').innerHTML).toContain('未观测');
 if(mode==='syntax')expect(getElementById('modes').children[1].hidden).toBe(true);
 expect(getElementById('overview').innerHTML).not.toMatch(/入边|盲区|调用环/);
 expect(getElementById('reviewList').innerHTML).toContain('可读定义');
 getElementById('reviewList').onclick({target:{closest:()=>({hasAttribute:()=>false,dataset:{i:'0'}})}});
 expect(getElementById('definition').innerHTML).toContain('function test()');
 expect(getElementById('readerBody').innerHTML).not.toMatch(/PURE|null|谁调用/);
});
