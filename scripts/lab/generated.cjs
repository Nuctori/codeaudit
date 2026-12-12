'use strict';
const {writeFileSync,mkdirSync}=require('node:fs');
const {join}=require('node:path');
const {create,toBinary}=require('@bufbuild/protobuf');
const {compare}=require('./metrics.cjs');
const {verifySites}=require('./compiler.cjs');

const extensions={typescript:'ts',javascript:'js',tsx:'tsx',python:'py',go:'go',csharp:'cs'};
const seeds={development:1933,holdout:202613};
const id=c=>`${c.file}:${c.line}:${c.name}`;
const edge=(a,b)=>a+' -> '+b;
const caller=x=>x.split(' -> ')[0];

function projectFacts(report){
 const methods=report.verdicts.filter(v=>v.chunk.kind==='function');
 const ids=new Map(methods.map(v=>[v.chunk.key,id(v.chunk)]));
 if(new Set(ids.values()).size!==ids.size)throw Error('Ambiguous file:line:name identity; split fixture onto separate lines');
 const pairs=methods.flatMap(({chunk:c})=>[...c.calls].filter(k=>ids.has(k)).map(k=>edge(id(c),ids.get(k))));
 const sites=methods.flatMap(({chunk:c})=>(c.scipEdges??[]).map(e=>edge(id(c)+' @ '+e.range.join(':'),ids.get(e.target))));
 return {methods,sites,definitions:[...ids.values()],calls:pairs,io:methods.filter(v=>v.chunk.direct.has('io')).map(v=>id(v.chunk))};
}
function random(seed){return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed}}

// Construct truth from a graph first. Rendering then produces coordinates straight
// from token offsets, never by querying the scanner or reusing its syntax rules.
function graph(seed){
 const next=random(seed), nodes=Array.from({length:21},(_,i)=>({i,io:i===0||i===9,out:new Set()}));
 for(let i=1;i<18;i++){
  const out=nodes[i].out;out.add(i-1);
  // Edges inside blocks and to previous blocks produce both SCCs and DAG depth.
  out.add(next()%(Math.floor(i/3)*3+3));if(i>=3)out.add(next()%i);
 }
 nodes[0].out.add(1);nodes[18].out.add(19);nodes[19].out.add(18);
 return nodes;
}
function render(language,seed,style='base'){
 const ext=extensions[language],file='cases.'+ext,nodes=graph(seed);
 if(style==='mutant')nodes[20].out.add(0);
 const py=ext==='py',cs=ext==='cs',go=ext==='go';
 const lines=[],occurrences=[],labels=new Map(),sites=[];
 const prefix=style==='renamed'?'renamed':'task';
 const name=i=>prefix+i;
 const symbol=i=>`lab fixture sample 1 ${file}/${name(i)}().`;
 const body=cs?'  ':'';
 const io=py?'print(1)':cs?'System.Console.WriteLine(1);':go?'fmt.Println(1)':'console.log(1);';
 const annotate=(i,definition,indent,tail)=>{
  const token=name(i),range=[lines.length,indent.length,indent.length+token.length];
  occurrences.push({range,symbol:symbol(i),symbolRoles:definition?1:0});lines.push(indent+token+tail);
  return [range[0],range[1],range[0],range[2]];
 };
 if(go)lines.push('package ledger','import "fmt"');
 if(cs)lines.push('class Batch {');
 if(style==='trivia')lines.push(py?'# 变形🌱':'// 变形🌱','');
 for(const n of style==='reordered'?[...nodes].reverse():nodes){
  const indent=body+(style==='trivia'?'        ':'    ');
  labels.set(n.i,`${file}:${lines.length+1}:${cs?'Batch.':''}${name(n.i)}`);
  annotate(n.i,true,body+(py?'def ':cs?'static void ':go?'func ':'function '),py?'():':'() {');
  if(n.io)lines.push(indent+io);
  for(const j of n.out)sites.push([n.i,j,annotate(j,false,indent,py||go?'()':'();')]);
  if(!py)lines.push(body+'}');else if(!n.io&&!n.out.size)lines.push(indent+'pass');
 }
 if(cs)lines.push('}');
 const text=lines.join(style==='trivia'?'\r\n':'\n')+'\n';
 return {nodes,sites,labels,document:{relativePath:file,text,positionEncoding:2,occurrences}};
}
// Independent reachability closure; do not rely on production SCC or chain routines.
function closure(nodes){
 const reach=nodes.map(({i,out})=>nodes.map(n=>n.i===i?0:out.has(n.i)?1:Infinity));
 for(const k of nodes)for(const i of nodes)for(const j of nodes)
  reach[i.i][j.i]=Math.min(reach[i.i][j.i],reach[i.i][k.i]+reach[k.i][j.i]);
 // Report.chain measures SCC hops, not raw call depth: make mutually reachable pairs free.
 for(const i of nodes)for(const j of nodes)if(isFinite(reach[i.i][j.i])&&isFinite(reach[j.i][i.i]))reach[i.i][j.i]=0;
 for(const k of nodes)for(const i of nodes)for(const j of nodes)
  reach[i.i][j.i]=Math.min(reach[i.i][j.i],reach[i.i][k.i]+reach[k.i][j.i]);
 const distance=reach.map(row=>Math.min(...nodes.filter(n=>n.io).map(n=>row[n.i])));
 const cycles=new Set(reach.map((row,i)=>row.flatMap((d,j)=>isFinite(d)&&isFinite(reach[j][i])?[j]:[])).filter(c=>c.length>1).map(c=>c.join(','))).size;
 return {distance,cycles};
}
function mutationStudy(expected,actual){
 const [a,b]=expected;const inputs={
  remove:actual.filter(p=>p!==a),inject:actual.concat('phantom -> fictitious'),
  reverse:actual.filter(p=>p!==a).concat(a.split(' -> ').reverse().join(' -> ')),
  retarget:actual.filter(p=>p!==a).concat(edge(caller(a),'foreign')),
  moveSite:actual.filter(p=>p!==b).concat(edge('other',b.split(' -> ')[1])),
  dropAll:[],denyRange:actual.map(p=>p.replace(/:\d+:/,':0:'))
 };
 const detected=Object.entries(inputs).map(([change,pairs])=>{
  const {fp,fn}=compare(expected,pairs).counts;return {change,fp,fn,killed:!!(fp||fn)};
 });
 return {scope:'scorer edge-set fault injection; not product-source mutation coverage',total:detected.length,killed:detected.filter(m=>m.killed).length,detected};
}
async function generated(base,scanProject,lab){
 const {IndexSchema}=await import('@scip-code/scip');
 const index=(scip,docs)=>writeFileSync(scip,toBinary(IndexSchema,create(IndexSchema,{documents:docs})));
 let mutations;
 const inputs=[];
 for(const [language,ext] of Object.entries(extensions))for(const [split,seed] of Object.entries(seeds)){
  const key=`${language}.${split}`;
  const dir=join(base,key);mkdirSync(dir);
  const scip=join(dir,'index.scip');
  const {document,nodes,labels,sites}=render(language,seed);
  const put=d=>{writeFileSync(join(dir,d.relativePath),d.text);index(scip,[d])};
  put(document);
  const report=await scanProject(dir,{scip}),facts=projectFacts(report);
  const meta=type=>({source:'generated',language,split,type});
  const truth=sites.map(([i,j])=>edge(labels.get(i),labels.get(j)));
  lab.score(meta('definition'),key+'.definitions',[...labels.values()],facts.definitions);
  lab.score(meta('directCall'),key+'.calls',truth,facts.calls);
  const expectedSites=sites.map(([i,j,span])=>edge(labels.get(i)+' @ '+span.join(':'),labels.get(j)));
  lab.score(meta('callSite'),key+'.sites',expectedSites,facts.sites,{anchor:caller});
  if(ext==='ts'||ext==='js'||ext==='tsx')verifySites(lab,key,join(dir,document.relativePath),expectedSites,facts.sites);
  lab.score(meta('directIO'),key+'.io',nodes.filter(n=>n.io).map(n=>labels.get(n.i)),facts.io,{negatives:nodes.filter(n=>!n.io).map(n=>labels.get(n.i))});
  const {distance,cycles}=closure(nodes);
  const outages=facts.methods.filter(v=>v.effects.has('io')).map(v=>id(v.chunk));
  lab.score(meta('transitiveIO'),key+'.effects',nodes.filter(n=>isFinite(distance[n.i])).map(n=>labels.get(n.i)),outages);
  const byId=new Map(facts.methods.map(v=>[id(v.chunk),v]));
  const mismatched=nodes.filter(n=>distance[n.i]!==byId.get(labels.get(n.i))?.chain).map(n=>n.i);
  lab.check('differential',key+'.floyd-warshall',!mismatched.length&&report.stats.cycles===cycles,{cycles,observedCycles:report.stats.cycles,mismatched});
  const signature=(data,observed)=>{
   const ids=new Map([...data.labels].map(([i,k])=>[k,i]));
   const mapped=observed.calls.map(pair=>pair.split(' -> ').map(x=>ids.get(x)).join(':')).sort();
   return JSON.stringify([mapped,observed.io.map(x=>ids.get(x)).sort(),observed.definitions.map(x=>ids.get(x)).sort()]);
  };
  const expectedSignature=signature({labels},facts);
  for(const style of ['trivia','renamed','reordered']){
   const transformed=render(language,seed,style);put(transformed.document);
   const result=projectFacts(await scanProject(dir,{scip}));
   lab.check('metamorphic',key+'.'+style,signature(transformed,result)===expectedSignature);
  }
  // Positive control: one previously pure leaf now invokes an IO source.
  // Kill only when the precise new edge AND the propagated effect are observed.
  const mutant=render(language,seed,'mutant');put(mutant.document);
  const changed=projectFacts(await scanProject(dir,{scip}));
  const mismatches=compare(truth,changed.calls);
  const before=byId.get(labels.get(20)),after=changed.methods.find(v=>id(v.chunk)===labels.get(20));
  const killed=!!(before&&after&&!before.effects.has('io')&&after.effects.has('io')&&!mismatches.missing.length&&mismatches.extra.length===1&&mismatches.extra[0]===edge(labels.get(20),labels.get(0)));
  inputs.push({language,split,change:'add caller and observe IO propagation',killed});
  lab.check('mutation',key+'.source',killed);
  put(document);
  const syntax=await scanProject(dir);
  lab.check('counterexample',key+'.syntax',syntax.stats.semantic.mode==='syntax'&&!projectFacts(syntax).calls.length);
  const target=join(dir,document.relativePath);
  writeFileSync(target,document.text+'\n');
  const stale=await scanProject(dir,{scip});
  lab.check('counterexample',key+'.stale',stale.stats.semantic.stale===1&&!projectFacts(stale).calls.length);
  put(document);
  const calls=document.occurrences.filter(o=>o.symbolRoles===0);
  const conflicted={...document,occurrences:document.occurrences.concat({...calls[0],symbol:calls.find(o=>o.symbol!==calls[0].symbol).symbol})};
  index(scip,[conflicted]);
  const ambiguity=projectFacts(await scanProject(dir,{scip}));
  const diff=compare(truth,ambiguity.calls);
  lab.check('counterexample',key+'.ambiguous',!diff.extra.length&&diff.missing.length===1&&diff.missing[0]===truth[0]);
  if(!mutations){mutations=mutationStudy(truth,facts.calls);lab.check('mutation',key+'.score',mutations.killed===mutations.total)}
 }
 return {...mutations,scope:'scorer edge-set fault injection plus source-input mutations; no product-source mutation score',inputs,total:mutations.total+inputs.length,killed:mutations.killed+inputs.filter(m=>m.killed).length};
}
function* publicSources(){
 for(const language of Object.keys(extensions))for(const seed of Object.values(seeds))
  for(const style of ['base','renamed','trivia','reordered','mutant'])yield render(language,seed,style).document.text;
}
module.exports={extensions,seeds,projectFacts,id,edge,caller,generated,publicSources};
