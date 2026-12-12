// All project data is inserted as text; no remote resources or eval.
export const client=String.raw`
'use strict';
const $=id=>document.getElementById(id),d=JSON.parse($('model').textContent),s=d.snapshot;
$('model').textContent='';
const sym=new Map(d.symbols.map(x=>[x.key,x])),byPath=new Map(d.hotspots.map(x=>[x.path,x])),entities=new Map(d.ir.entities.map(x=>[x.id,x]));
const fmt=x=>x==null?'—':typeof x==='number'?x.toLocaleString('zh-CN',{maximumFractionDigits:3}):String(x);
const pct=x=>x==null?'—':fmt(x*100)+'%',ratio=(x,y)=>y?fmt(x)+' / '+fmt(y):'—';
function el(root,tag,text,cls){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;root.append(node);return node}
const proof=$('proof');
function more(label,value,open=false){const det=el(proof,'details');det.open=open;el(det,'summary',label);const load=()=>{if(det.open&&det.children.length===1)el(det,'pre',JSON.stringify(value,null,2))};det.ontoggle=load;load()}
function button(parent,text,action){const b=el(parent,'button',text);b.onclick=action;return b}
const views=['概览','架构','程序流','热点','演化','变更','证据'];
const groups=[['观察范围','来源分层','跨来源调用','编译单元'],['文件','目录','类','调用点','社区','结构偏差','依赖矩阵'],['函数','符号效应','编译器 CFG','可能派发','跨过程依赖','跨过程切片'],['频率 × 复杂度','前沿','共同变化','未观察到直接边','有修改但无复杂度'],['路径','函数演化','函数同改','重命名'],['提交'],['分析边界','语义关系','实体','未知来源','索引缺口','编译器读写','诊断与弃判']];
const titles=['哪些结论有足够证据？','代码怎样连接？','控制与数据如何流动？','复杂且频繁变化的文件','哪些路径与函数一起修改？','提交改变了哪些路径？','依据与缺口'];
const notes=['将工作区结构与 Git 提交分开看。展示的是分析范围，不是合格率或缺陷分数。','仅把经核验的调用点用于图度量。扇入、扇出按外部邻居去重；社区是局部优化结果。','语句级函数内模型。点击基本块查看 def-use、活跃变量与前后向切片。动态行为与不支持的路径不可证明。','横轴：单文件最高函数复杂度；纵轴：窗口内修改次数。绿色点为两轴均不被其他文件支配的前沿，非缺陷判定。','第一父链。共同变化比例以各自合格提交为分母，Lift = 1 是独立基线。小样本不能判定因果。','仅已提交的相邻版本。编号从旧到新；不显示作者、提交消息或源码。','展开事实查看提供器、证据类型和位置。缺少证明不等于没有依赖。'];
const life={'one-off':'一次性',persistent:'持续',emerging:'新兴',cooling:'降温',intermittent:'间歇',burst:'集中',insufficient:'样本不足'};
const labels={production:'业务',framework:'框架',generated:'生成',vendor:'第三方',test:'测试',verification:'验证',tooling:'工具',legacy:'历史',unknown:'未分类'};
const originFilter=document.createElement('select');originFilter.setAttribute('aria-label','代码来源');originFilter.id='origin';$('query').after(originFilter);
el(originFilter,'option','全部来源').value='';
const localBest=new Map();for(const g of d.origins.groups){el(originFilter,'option',labels[g.origin]).value=g.origin;localBest.set(g.origin,new Set(g.frontier))}
originFilter.onchange=()=>{page=0;render()};
const person=x=>x?.name||x?.path||x?.file||'—';
let tab=0,group=0,page=0;const N=12;
$('scope').textContent=(s.mode==='scip'?'SCIP · 已核验文档 '+ratio(s.matched,s.documents):'语法模式 · 无调用图')+'　/　'+d.schema;
function jump(t,g=0,q=''){tab=t;group=g;page=0;originFilter.value='';$('query').value=q;$('group').replaceChildren();groups[t].forEach((a,i)=>{const o=el($('group'),'option',a);o.value=i});$('group').value=g;$('group').hidden=groups[t].length<2;render()}
views.forEach((name,i)=>button($('tabs'),name,()=>jump(i)).setAttribute('role','tab'));
for(const [name,value,t,g] of [['扫描文件',s.scanned,1,0],['语法符号',d.symbols.length,2,1],['程序流函数',d.flow.functions.length,2,0],['调用点绑定',s.mode==='scip'?s.bound:null,1,3],['提交对比',s.history==='observed'?d.commits.length:null,5,0],['文件同改组',d.commits.length?d.pairs.length:null,3,2]]){
 const card=button($('stats'),name,()=>jump(t,g));card.className='stat';el(card,'strong',fmt(value));
}
function steps(ids){if(!ids?.length)return;el(proof,'h3','首父链证据');for(const i of [...ids].reverse()){const c=d.commits[i];if(c)el(proof,'article',c.date.slice(0,10)+' · '+c.sha+' · '+c.count+' 个路径')}}
function openPath(path){button(proof,'查看符号',()=>jump(2,1,path));button(proof,'调用点',()=>jump(1,3,path));button(proof,'关联文件',()=>jump(3,2,path));const h=byPath.get(path);if(h)more('文件摘要',h,true);const row=d.evolution.files.find(f=>f.path===path);steps(row?.evidence)}
const native=d.project?.native;
function flow(decl,index=0){
 const bodies=[decl,...(decl.additionalBodies||[])];
 const f=bodies[index];
 if(bodies.length>1){const menu=el(proof,'div');bodies.forEach((b,i)=>button(menu,b.role+' · L'+b.bodyLine,()=>{proof.replaceChildren();el(proof,'h2',decl.name);flow(decl,i)}))}
 if(f.role&&f.role!=='function')el(proof,'p','当前执行体：'+f.role+' · L'+f.bodyLine,'accent');
 el(proof,'p',decl.file+':'+(f.bodyLine??decl.line)+'　'+f.blocks.length+' 块 · '+f.defUse.length+' 条定义使用链');
 for(const l of f.limitations)el(proof,'p',l,'hint');more('声明级效应（含所有执行体）',decl.summary);
 const holder=el(proof,'div'),out=el(proof,'div');
 for(const b of f.blocks){button(holder,'#'+b.id+' '+b.kind+' L'+b.line+(b.reachable?'':' · 不可达'),()=>{
  out.replaceChildren();const slice=f.slices.find(v=>v.block===b.id);
  el(out,'h3','块 '+b.id+' · 控制后继');el(out,'p',f.edges.filter(e=>e.from===b.id).map(e=>e.kind+' → '+e.to).join(' / ')||'—');
  el(out,'p','前向切片 '+(slice?.forward.join(', ')||'—')+'　后向切片 '+(slice?.backward.join(', ')||'—'));
  el(out,'pre',JSON.stringify({block:b,controlDeps:f.controlDeps.filter(x=>x.from===b.id||x.to===b.id),defUse:f.defUse.filter(x=>x.from===b.id||x.to===b.id)},null,2));
 })}
 holder.firstChild?.click();more('控制边',f.edges);more('定义与使用',f.defUse);
}
const editsById=new Map(d.evolution.symbols.map(x=>[x.id,x]));
const editLabel=id=>{const x=editsById.get(id);return x?x.path+' · '+x.name:id};
const nameOf=id=>person(entities.get(id)||sym.get(id));
function describe(x){
 if(tab===0)return [x.label,x.desc];
 if(tab===1){if(group===3)return [nameOf(x.caller)+' → '+nameOf(x.callee),x.from+':'+(x.range[0]+1)+' → '+x.to];
 if(group===2)return [x.name+' · '+x.path,'WMC '+fmt(x.wmc)+' · CBO '+fmt(x.cbo)+' · RFC '+fmt(x.rfc)];
 if(group===6)return [x.from+' → '+x.to,x.sites+' 个调用点 · 行调用列'];
 if(group>=4)return [x.label,x.desc];
 return [x.path,'扇入 '+fmt(x.fanIn)+'　扇出 '+fmt(x.fanOut)+'　不稳定性 '+fmt(x.instability)+(group===0?'　反向影响 '+fmt(x.impact):'')];}
 if(tab===2&&group===2)return [x.name+' · '+x.file+':'+x.line,(x.role||'method')+' · '+x.blocks.length+' 个原生块 · '+x.edges.length+' 条控制边'];
 if(tab===2&&group===3)return [x.target+' · '+x.file+':'+x.line+':'+x.column,x.kind+' · '+x.candidates.length+' 个候选'+(x.truncated?' · 已截断':'')];
 if(tab===2&&group===4)return [nameOf(x.from.key)+' → '+nameOf(x.to.key),x.kind+' · '+sym.get(x.caller)?.file+':'+(x.range[0]+1)+' · 块 '+x.from.block+' → '+x.to.block];
 if(tab===2&&group===5)return [nameOf(x.seed.key)+' · 块 '+x.seed.block,sym.get(x.seed.key)?.file+' · 前向 '+x.forward.length+' · 后向 '+x.backward.length];
 if(tab===2)return [x.name+' · '+x.file+':'+x.line,group===0?x.blocks.length+' 个块 · '+x.defUse.length+' 条定义使用链':'复杂度 '+fmt(x.complexity)+' · 直接效应 '+(x.direct.join(', ')||'未观察到')+' · 未解析 '+fmt(x.unknownSites)];
 if(tab===3&&(group<2||group===4))return [(x.frontier?'◆ ':'')+x.path,labels[x.origin]+' · '+'最高复杂度 '+fmt(x.complexity)+' · 修改 '+fmt(x.touches)+' 次 · 趋势 '+fmt(x.trend)+' · '+(life[x.lifecycle]||'—')];
 if(tab===3||tab===4&&group===2)return [tab===4?editLabel(x.a)+' ↔ '+editLabel(x.b):x.a+' ↔ '+x.b,'同改 '+x.together+' 次 · Lift '+fmt(x.lift)+' · Jaccard '+fmt(x.jaccard)+(x.smallSample?' · 小样本':'')+(tab===3?' · '+(x.observed===null?'静态证据不足':x.observed?'已观察到调用':'未观察到直接调用'):'')];
 if(tab===4&&group===3)return [x.from+' → '+x.to,x.sha];
 if(tab===4)return [(x.name?x.name+' · ':'')+x.path,'修改 '+x.touches+' 次 · '+(group===0?'趋势 '+fmt(x.trend)+' · '+(life[x.lifecycle]||'—'):'复杂度变化 '+fmt(x.complexityTrend))];
 if(tab===5)return [x.date.slice(0,10)+' · '+x.sha,x.count+' 个路径'+(x.count>30?' · 不参与配对':'')];
 if(group===0)return [x,'分析边界'];if(group===4||group===6)return [x.label,x.desc];
 if(group===1||group===5)return [x.kind+' · '+nameOf(x.from)+' → '+nameOf(x.to),x.file+':'+x.line+' · '+x.provider+' · '+x.certainty];
 return [x.name+' · '+x.file+':'+x.line,group===2?x.kind:'未解析 '+x.unknownSites+' · '+JSON.stringify(x.unknown)];
}
function inspect(x){proof.replaceChildren();const [title,detail]=describe(x);el(proof,'h2',title);el(proof,'p',detail,'muted');
 if(tab===0&&group!==0){if(group===1)button(proof,'打开此来源热点',()=>{jump(3,0);originFilter.value=x.origin;render()});more('口径与证据',x.data,true);return}
 if(tab===0){button(proof,'打开对应视图 →',()=>jump(x.t,x.g));more('范围与定义',x.data,true);return}
 if(tab===2&&group===0){flow(x);return}
 if(tab===2&&group===2){
  const menu=el(proof,'div'),out=el(proof,'div');
  for(const b of x.blocks)button(menu,'#'+b.id+' '+b.kind+(b.reachable?'':' · 不可达'),()=>{
   out.replaceChildren();el(out,'pre',JSON.stringify({block:b,incoming:x.edges.filter(e=>e.to===b.id),outgoing:x.edges.filter(e=>e.from===b.id)},null,2));
  });menu.firstChild?.click();return
 }
 if(tab===2&&group===3)el(proof,'p','仅为类型层次候选；不增加已核验调用，不能据此断言已执行。','hint');
 if(tab===5){const i=d.commits.indexOf(x);for(const f of d.evolution.files.filter(f=>f.evidence.includes(i)))button(proof,f.path,()=>jump(4,0,f.path));return}
 if(tab===1&&group===6){for(const i of x.evidence){const e=d.graph.evidence[i];el(proof,'article',nameOf(e.from)+' → '+nameOf(e.to)+' · '+e.path+':'+(e.range[0]+1)+':'+(e.range[1]+1))}return}
 if(tab===1&&group===3){el(proof,'p','SCIP · 调用标识符，UTF-16 零基半开区间');for(const key of [x.caller,x.callee]){const a=sym.get(key);if(a)button(proof,a.file+':'+a.line+' '+a.name,()=>jump(2,1,a.name))}}
 if(tab===3&&(group===2||group===3)||tab===4&&group===2){el(proof,'p','A → B '+pct(x.fromA)+' ('+x.together+'/'+x.denA+')　B → A '+pct(x.fromB)+' ('+x.together+'/'+x.denB+')');el(proof,'p','稳定性 '+pct(x.stability)+' · PMI '+fmt(x.pmi)+' · 衰减同改 '+fmt(x.decayedTogether));if(tab===3)for(const p of [x.a,x.b])button(proof,p,()=>jump(1,0,p));steps(x.evidence);return}
 if(tab===2&&group===1){button(proof,'查看程序流',()=>jump(2,0,x.name));button(proof,'查询关系',()=>jump(6,1,x.name))}
 if(tab===1&&group===0||tab===3&&(group<2||group===4)||tab===4&&group===0)openPath(x.path);
 if(tab===4&&group===1)steps(x.evidence);
 more('事实记录',x,true);
}
function source(){
 if(tab===0&&group===1)return d.origins.groups.map(g=>({origin:g.origin,label:labels[g.origin]+' · '+g.files+' 条路径',desc:g.represented+' 个含符号文件 · '+g.functions+' 个函数 · 观测调用 '+fmt(g.calls)+' · 未测量活跃路径 '+g.activeUnmeasured,data:g}));
 if(tab===0&&group===2)return d.origins.coupling.map(e=>({label:labels[e.from]+' → '+labels[e.to],desc:e.sites+' 个调用点',data:e}));
 if(tab===0&&group===3)return d.project?[...d.project.assemblies.map(u=>({label:u.name,desc:u.files+' 个文件 · 项目引用 '+(u.projectReferences.join(', ')||'—'),data:u})),...d.project.links.map(e=>({label:e.from+' → '+e.to,desc:e.sites+' 个跨程序集调用点',data:e}))]:[];
 if(tab===0)return [
 ...(d.conditional?[{label:'条件编译重试',desc:d.conditional.files.length+' 份语法异常文件按指定配置恢复 · 非全分支证明',t:6,g:6,data:d.conditional}]:[]),
 ...(d.context?[{label:'工程快照已复核',desc:d.context.assemblies+' 个程序集 · '+d.context.gaps+' 项已知缺口',t:6,g:6,data:d.context}]:[]),
 {label:'原生控制流与可能派发',desc:native?native.functions.length+' 个原生执行体 · '+native.possible.length+' 个候选派发点':'未提供原生证据',t:2,g:2,data:native?{producer:native.producer,skipped:native.skipped,excludedFiles:native.excludedFiles,truncatedFiles:native.truncatedFiles,limitations:native.limitations}:null},
 {label:'跨过程数据依赖',desc:d.inter?ratio(d.inter.projected,d.inter.sites)+' 个调用点可投影':'未启用跨过程分析',t:2,g:4,data:d.inter?{skipped:d.inter.skipped,reasons:d.inter.skipReasons,limitations:d.inter.limitations}:null}, {label:'来源与口径',desc:'单独查看业务、生成物、第三方及未分类路径。分层统计不删除任何原始调用。',t:0,g:1,data:d.origins.groups.map(({frontier,...row})=>row)}, {label:'01　证据覆盖',desc:'核验文档 '+ratio(s.matched,s.documents)+' · 核验文档内绑定 '+ratio(s.bound,s.verifiedCalls)+' · 解析异常 '+s.parseErrors,t:6,g:0,data:s},
 {label:'02　模块与类',desc:'按已核验调用点构建文件、目录与符号图，不根据同名猜测',t:1,g:0,data:d.graph.definitions},
 {label:'03　程序流',desc:'可测覆盖 '+ratio(d.flow.functions.length,d.flow.coverage.eligible)+' · 已确认无体 '+fmt(d.flow.coverage.bodyless)+' · 跳过共 '+fmt(d.flow.skipped),t:2,g:0,data:{coverage:d.flow.coverage,skipReasons:d.flow.skipReasons,nextOffset:d.flow.nextOffset,limits:d.flow.limitations}},
 {label:'04　交叉热点',desc:'修改频率与复杂度均有样本的前沿文件 '+d.hotspots.filter(x=>x.frontier).length+' 个',t:3,g:1,data:d.hotspots.filter(x=>x.frontier).slice(0,10)},
 {label:'05　历史关联',desc:d.commits.length?'同改至少两次 · 排除 '+d.evolution.bulk+' 次批量配对':'没有可用历史',t:4,g:0,data:d.evolution.limitations},
 {label:'06　变更窗口',desc:'第一父链 · '+s.history,t:5,g:0,data:d.commits.slice(-3)},
 {label:'07　证据检查',desc:'指标可用不等于已达到准入标准；质量门禁需独立真值集。',t:6,g:1,data:d.limitations}];
 if(tab===1){const a=d.graph;if(group===6)return a.dsm?.cells||[];if(group===4)return (a.communities||[]).map((v,i)=>({label:'社区 '+(i+1),desc:JSON.stringify(v).slice(0,160),...v}));if(group===5)return a.directoryDeviation?Object.entries(a.directoryDeviation).map(([label,data])=>({label,data,desc:'目录与社区不一致处'})):[];return [a.modules,a.directories,a.classes,d.edges][group]}
 if(tab===2)return [d.flow.functions,d.symbols,native?.functions,native?.possible,d.inter?.relations,d.inter?.slices][group]||[];
 if(tab===3){
  if(group===2||group===3)return group===2?d.pairs:d.pairs.filter(x=>x.observed===false);
  const o=originFilter.value,items=o?d.hotspots.filter(x=>x.origin===o).map(x=>({...x,frontier:localBest.get(o).has(x.path)})):d.hotspots;
  return group===4?items.filter(x=>x.touches!=null&&x.complexity==null):group===1?items.filter(x=>x.frontier):items;
 }
 if(tab===4)return [d.evolution.files,d.evolution.symbols,d.evolution.symbolPairs,d.evolution.renames][group];
 if(tab===5)return d.commits.slice().reverse();
 if(group===5)return d.ir.relations.filter(x=>x.provider==='scip'&&(x.kind==='READS'||x.kind==='WRITES'));
 if(group===6)return d.project?[{label:'编译器诊断与弃判',desc:d.project.configChecked?'已复核配置与依赖内容；SDK 为生成时记录':'未复核当前配置、依赖与 SDK',sdk:d.project.sdk,context:d.context,conditional:d.conditional,diagnostics:d.project.diagnostics,fingerprint:d.project.fingerprint}]:[];
 if(group===4)return Object.entries(d.ir.defects).map(([label,value])=>({label,desc:fmt(value)}));
 return [d.limitations,d.ir.relations,d.ir.entities,d.symbols.filter(x=>x.unknownSites)][group];
}
function scatter(rows){
 const points=rows.filter(x=>x.complexity!=null&&x.touches!=null);if(!points.length)return;
 const canvas=el($('plot'),'canvas');canvas.width=900;canvas.height=300;canvas.setAttribute('aria-label','修改频率 × 复杂度；也可从下方列表选择文件');const ctx=canvas.getContext('2d');ctx.font='17px system-ui';
 const mx=points.reduce((m,x)=>Math.max(m,x.complexity),1),my=points.reduce((m,x)=>Math.max(m,x.touches),1);
 for(let i=0;i<=4;i++){const y=252-55*i;ctx.fillStyle='#546d7a';ctx.fillText(fmt(my*i/4),4,y+4);ctx.fillText(fmt(mx*i/4),54+i*200,282);ctx.fillStyle='#dce6eb';ctx.fillRect(54,y,800,1)}
 const dots=points.map(x=>({x:54+800*x.complexity/mx,y:252-220*x.touches/my,item:x}));
 for(const p of dots){ctx.beginPath();ctx.arc(p.x,p.y,p.item.frontier?8:5,0,Math.PI*2);ctx.fillStyle=p.item.frontier?'#00765c':'#4376ad99';ctx.fill()}
 canvas.onclick=e=>{const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*900/r.width,y=(e.clientY-r.top)*300/r.height;let near=18;for(const p of dots){const delta=Math.hypot(x-p.x,y-p.y);if(delta<near){near=delta;inspect(p.item)}}};
}
function render(){
 Array.from($('tabs').children).forEach((b,i)=>b.setAttribute('aria-selected',String(tab===i)));
 $('title').textContent=titles[tab];$('note').textContent=notes[tab];$('plot').replaceChildren();proof.replaceChildren();const q=$('query').value.trim().toLowerCase();
 const canFilter=(tab===1&&[0,2,3,6].includes(group))||tab===2||tab===3||tab===4||tab===6&&[1,2,3,5].includes(group);
 originFilter.hidden=!canFilter;
 const o=originFilter.value;
 const pathOf=x=>x.file??x.path??sym.get(x.caller??x.seed?.key)?.file??(tab===4&&group===2?editsById.get(x.a)?.path:x.a??x.from);
 const all=canFilter&&o&&!(tab===3&&(group<2||group===4))?source().filter(x=>byPath.get(pathOf(x))?.origin===o):source(),rows=q?all.filter(x=>describe(x).join(' ').toLowerCase().includes(q)):all;
 if(tab===2&&group>=2)$('note').textContent=group===2?'Roslyn 原生 CFG · 不与语法块编号混用；无目标边可表示抛出等终止行为。':group===3?'只显示当前程序集及显式直接源码引用的可能实现，不计入调用图。':'仅投影经核验调用上的参数或返回依赖；切片是近似，不代表必然执行。';
 if(tab===3&&group<2)scatter(rows);
 if(tab===3&&(group===2||group===3))$('note').textContent='至少同改两次。即使两个文件均已核验，未观察到直接边也不代表没有间接依赖。';
 if(tab===3&&group===4)$('note').textContent='有修改记录，但没有可测量函数复杂度。可能是资源、已删除路径、语法错误或无函数体，不能计为零。';
 if(o&&canFilter)$('note').textContent+=' 来源按文件路径或头部推断。调用及同改按起点或 A 端筛选；架构度数仍基于原图。';
 const list=$('list');list.replaceChildren();$('back').disabled=!page;$('next').disabled=(page+1)*N>=rows.length;
 $('count').textContent=rows.length?'第 '+(page+1)+' / '+Math.ceil(rows.length/N)+' 页　'+fmt(rows.length)+' 项':'没有符合条件的证据';
 if(!rows.length){el(list,'p',q?'请调整筛选条件。':'本窗口没有可展示的记录，不能据此推断没有问题。','hint');button(proof,'查看证据边界',()=>jump(6,0));return}
 for(const x of rows.slice(page*N,page*N+N)){
  const [t,v]=describe(x);const b=button(list,t,()=>{for(const a of list.children)a.setAttribute('aria-pressed',String(a===b));inspect(x)});el(b,'span',v);
 }
 list.firstChild.click();
}
$('back').onclick=()=>{page--;render()};$('next').onclick=()=>{page++;render()};$('clear').onclick=()=>jump(tab,group);$('query').oninput=()=>{page=0;render()};$('group').onchange=()=>jump(tab,Number($('group').value));jump(0);
`;
