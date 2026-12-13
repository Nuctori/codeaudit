export const takeoverStyle=String.raw`
#brief{display:none}.atlasMode #brief{display:block;margin:auto;max-width:1640px;padding:16px 2.5vw 4px;color:#173046}#brief h1{font-size:22px;margin:0}#brief h2{font-size:16px;margin:0 0 8px}#brief p{font-size:13px;line-height:1.55;margin:5px 0}#brief .intro{display:flex;gap:10px;align-items:center;flex-wrap:wrap}#brief .intro button{margin-left:auto}#brief .caption{color:#526c7f;font-size:12px}#brief .answers{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:12px;margin-top:10px}#brief section{min-width:0;overflow-wrap:anywhere;border:1px solid #d7e4e9;border-radius:12px;background:white;padding:12px}#brief .ask{display:grid;width:100%;grid-template-columns:155px 1fr;gap:6px;align-items:center;text-align:left;color:#254259;padding:7px 6px;border:none;border-bottom:1px solid #edf1f4;background:white;border-radius:4px;font-size:12px;line-height:1.38}#brief .ask b{font-size:13px}#brief .ask:hover,#brief button[aria-pressed=true]{background:#e0f3ed;color:#075d50}#brief .ask span{min-width:0;overflow-wrap:anywhere}#brief .phase{margin:6px 0 2px;font-size:11px;color:#24685c;font-weight:650;letter-spacing:1px}#brief .trace{border-left:3px solid #25786d;padding:5px 9px;margin:5px 0;font-size:13px;background:#f1f8f6;overflow-wrap:anywhere}#brief .trace.warn{border-color:#d98a47;background:#fff6eb}#brief .trace small{display:block;font-size:12px;line-height:1.45;color:#536875;margin:3px 0}#brief button,#brief select{font-size:12px;max-width:100%;padding:5px 7px;margin:2px 0;white-space:normal;overflow-wrap:anywhere}#brief select{width:100%;font-size:14px}#brief .side{align-self:start;position:sticky;top:60px;max-height:calc(100vh - 75px);overflow:auto}#brief .mod{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:5px}#brief .mod button{text-align:left;min-width:0}#brief .mod b{display:block}#brief .mod i{display:block;background:#348478;height:4px;margin:6px 0 2px}#brief .answer{border-bottom:1px solid #dae5e7;margin-bottom:12px;padding-bottom:10px}#brief .answer h2{color:#095b53}#guide{scroll-margin-top:62px}@media(max-width:850px){#brief .answers{grid-template-columns:100%}#brief .ask{grid-template-columns:118px minmax(0,1fr)}#brief .side{position:static;max-height:none;scroll-margin-top:60px}#brief .intro button{margin-left:0}#brief section{padding:8px}}
`;
export const takeoverClient=String.raw`
function takeover(go){
 const host=$('brief'),q=d.quality;if(!q)return;
 const failure=q.entry?.status==='failed'?q.entry:null;
 const r=q.recovery,entry=failure?null:q.entry,base=p=>p.split('/').at(-1),func=d.symbols.filter(x=>x.kind==='function'&&!x.parseError);
 const mods=(r?.modules||[]).map(m=>({...m})).sort((a,b)=>b.files.length-a.files.length),owner=new Map(),byId=new Map();
 const title=m=>m.name.split(' · ')[0]+' #'+m.idx;
 mods.forEach((m,i)=>{m.idx=i+1;byId.set(m.id,m);for(const f of m.files)owner.set(f,m)});
 const member=p=>!r||owner.has(p),fn=func.filter(x=>member(x.file)),scope=d.release?'发布配置代理':q.focus==='business'?'业务候选':'全仓';
 const trace=new Map(),allCalls=d.edges;
 for(const e of allCalls){if(!sym.has(e.caller)||!sym.has(e.callee))continue;if(!trace.has(e.caller))trace.set(e.caller,[]);trace.get(e.caller).push(e)}
 const callbacks=failure?[]:fn.filter(f=>/^(Main|main|_Ready|_EnterTree|Awake|Start)$/.test(f.name.split('.').at(-1))).sort((a,b)=>(trace.get(b.key)?.length||0)-(trace.get(a.key)?.length||0));
 const starts=entry?func.filter(x=>x.file===entry.file&&/(?:^|\.)(?:_Ready|_EnterTree|_Process|_PhysicsProcess|_Input)$/.test(x.name)):callbacks;
 function paths(start){const queue=[{key:start.key,path:[]}],seen=new Set([start.key]);let best=[];
  for(let i=0;i<queue.length&&i<160;i++){const v=queue[i];if(v.path.length>best.length)best=v.path;if(best.length===5)break;
   if(queue.length>=160)continue;
   for(const e of trace.get(v.key)||[]){if(seen.has(e.callee)||!member(e.to))continue;seen.add(e.callee);queue.push({key:e.callee,path:v.path.concat(e)});if(queue.length>=160)break}
  }return best;
 }
 const routes=starts.slice(0,16).map(x=>({x,steps:paths(x)}));
 if(!entry)routes.sort((a,b)=>b.steps.length-a.steps.length);
 const route=routes.find(v=>v.steps.length);
 const impacts=new Map(),down=new Map(),changes=new Map(),grouped=new Map();
 for(const m of mods){impacts.set(m.id,[]);down.set(m.id,[]);changes.set(m.id,new Set());grouped.set(m.id,[])}
 for(const link of r?.links||[]){impacts.get(link.to).push(link);down.get(link.from).push(link)}
 for(const arr of [...impacts.values(),...down.values()])arr.sort((a,b)=>b.edges-a.edges);
 for(const x of d.evolution.files){const m=owner.get(x.path);if(m)for(const at of x.evidence)changes.get(m.id).add(at)}
 for(const x of fn){const m=owner.get(x.file);if(m)grouped.get(m.id).push(x)}
 const incoming=m=>impacts.get(m.id).length,links=(r?.links||[]).slice().sort((a,b)=>b.edges-a.edges),core=mods.filter(m=>incoming(m)).sort((a,b)=>incoming(b)-incoming(a)||b.incoming-a.incoming)[0];
 const pair=links[0],ring=r?.cycles.calls[0],cls=q.findings.find(x=>x.kind==='method-groups'),klass=cls&&q.roles.classes[cls.index];
 const growth=q.regress.filter(x=>member(editsById.get(x.id).path));
 const sustained=growth.filter(x=>{const a=editsById.get(x.id).steps;return a.length>=2&&a.slice(-2).every(s=>s.after>s.before)});
 const complex=q.findings.filter(x=>x.kind==='nested-branches'),keys=new Set(complex.map(x=>x.key));
 const priorities=growth.filter(x=>keys.has(x.id)&&(x.growth>=5||x.depth>=2));
 const priority=priorities[0],focus=priority&&sym.get(priority.id),hard=complex[0],unused=q.roles.unreferenced.filter(x=>x.reachability==='unknown'&&member(x.file));
 const affected=core&&impacts.get(core.id)[0];
 const header=el(host,'div',null,'intro');el(header,'h1',entry?.project||'项目接手地图');button(header,'查看架构全景 ↓',()=>$('atlas').scrollIntoView());button(header,'查技术证据 ↓',()=>$('guide').scrollIntoView());
 const summary=r?scope+' · '+owner.size+' 个文件。'+(core?'共享范围最广的是 '+title(core)+'。':'未见跨组连接。')+(focus?' 先读 '+focus.name+'：复杂且仍有新增负担。':ring?' 先查最大调用环组的 '+ring.size+' 个文件。':' 先从成员最多的逻辑组入手。'):'仅有语法证据，不能恢复调用与逻辑边界。';
 el(host,'p',summary);el(host,'p','结构采用'+scope+'；函数、调用链和 Git 对比来自开发快照。'+(d.release?'发布输入有 '+fmt(d.release.errors)+' 个文件涉及编译诊断。':''),'caption');
 const grid=el(host,'div',null,'answers'),questions=el(grid,'section'),side=el(grid,'section',null,'side'),answer=el(side,'div',null,'answer');answer.id='directAnswer';
 const heading=el(side,'h2','选一个模块，看协作与改动范围'),select=el(side,'select');select.id='moduleLens';select.setAttribute('aria-label','逻辑模块');const lens=el(side,'div');lens.id='moduleAnswer';
 for(const m of mods)el(select,'option',title(m)+' · '+m.files.length+' 文件').value=m.id;
 const card=(box,text,why='',warn=false)=>{const row=el(box,'div',text,warn?'trace warn':'trace');if(why)el(row,'small',why);return row};
 function follow(box,label,index,query=''){button(box,label,()=>go(index,query))}
 function inspectFn(box,x){button(box,x.name+' :'+x.line,()=>{$('toDesk').click();locate(x.key)})}
 function choose(m){if(!m)return;select.value=m.id;refresh()}
 function refresh(){const m=byId.get(select.value);lens.replaceChildren();if(!m){select.hidden=true;heading.hidden=true;return}
  const ins=impacts.get(m.id),outs=down.get(m.id),fs=grouped.get(m.id),local=fs.slice().sort((a,b)=>b.complexity-a.complexity)[0];
  const role=ins.length>=3*Math.max(1,outs.length)?'共享提供方':outs.length>=3*Math.max(1,ins.length)?'协调候选':ins.length&&outs.length?'同时提供与使用功能':ins.length?'被其他组使用':outs.length?'使用其他组':'未见跨组连接';
  el(lens,'p',role+' · '+fs.length+' 个开发快照函数 · 来自 '+m.directories.length+' 个目录');
  const impact=card(lens,'改这里，先看 '+ins.length+' 个直接依赖组',ins.slice(0,3).map(e=>title(byId.get(e.from))+' → '+title(m)+' · '+e.edges+' 对文件').join('；')||'未看到外部组指向这里。');
  const seen=new Set([m.id]),queue=[m.id];for(let i=0;i<queue.length;i++)for(const edge of impacts.get(queue[i]))if(!seen.has(edge.from)){seen.add(edge.from);queue.push(edge.from)}
  el(impact,'small','再向上游查，还有 '+(seen.size-1-ins.length)+' 个间接可达组。按模块连接估算，不代表一定受影响。');
  const area=el(lens,'div',null,'mod');for(const e of ins.slice(0,2))button(area,'← '+title(byId.get(e.from)),()=>choose(byId.get(e.from)));for(const e of outs.slice(0,2))button(area,'→ '+title(byId.get(e.to)),()=>choose(byId.get(e.to)));
  const samples=[];for(const collection of [d.release?.calls??d.edges,d.release?.dependencies??d.dependencies??[]]){const e=collection.find(x=>owner.get(x.to)===m&&owner.has(x.from)&&owner.get(x.from)!==m);if(e)samples.push(base(e.from)+':'+(e.line??e.range[0]+1)+' → '+base(e.to)+' · '+(e.kind?typesText([e.kind]):'调用'))}
  if(samples.length)card(lens,'跨组证据',samples.join('；'));
  const count=changes.get(m.id).size,reg=growth.filter(g=>owner.get(editsById.get(g.id).path)===m);
  const stat=card(lens,d.commits.length?count+' 次提交涉及本组 · '+reg.length+' 个函数仍有净增长':'没有可比较的 Git 记录',local?'组内最高复杂度 '+fmt(local.complexity)+' · '+base(local.file):'未观察到可测函数');
  if(local)inspectFn(stat,local);follow(lens,'查看组内全部文件 →',1,m.name);
 }
 select.onchange=refresh;
 const items=[];function ask(question,text,detail){items.push({question,text,detail})}
 const noGraph='未提供可核验的关系图',noHistory='没有可比的 Git 历史';
 ask('项目有多大？',fmt(s.scanned)+' 文件 · '+fmt(d.symbols.length)+' 符号 · '+fmt(func.length)+' 可解析函数',()=>{for(const [origin,label] of Object.entries(labels)){const n=d.graph.modules.filter(m=>byPath.get(m.path)?.origin===origin).length;if(n)card(answer,label+' · '+n+' 个当前文件')} });
 ask('主要模块有哪些？',mods.length?mods.slice(0,3).map(m=>title(m)+' ('+m.files.length+')').join('、'):noGraph,()=>{const bar=el(answer,'div',null,'mod');for(const m of mods.slice(0,6)){const b=button(bar,'',()=>choose(m));el(b,'b',title(m));el(b,'small',m.files.length+' 文件 · '+m.directories.length+' 目录');el(b,'i').style.width=m.files.length*100/mods[0].files.length+'%'}el(answer,'p','组名是目录提示，编号用于区分同名组。按调用和引用连接恢复，不推测业务含义。')});
 ask('模块怎样协作？',pair?title(byId.get(pair.from))+' → '+title(byId.get(pair.to))+' · '+pair.edges+' 对文件':r?'未见跨组关系':noGraph,()=>{for(const e of links.slice(0,5))button(answer,title(byId.get(e.from))+' → '+title(byId.get(e.to))+'　'+e.edges+' 对文件',()=>choose(byId.get(e.from)));if(pair)choose(byId.get(pair.from))});
 ask('哪些是核心？',core?title(core)+' 被 '+incoming(core)+' 个组使用':r?'没有可区分的跨组使用关系':noGraph,()=>{el(answer,'p','按不同使用方模块数排序，优先找公共接口。共享面广不等于业务最重要。');for(const m of mods.filter(x=>incoming(x)).sort((a,b)=>incoming(b)-incoming(a)).slice(0,4))button(answer,title(m)+' · '+incoming(m)+' 个上游',()=>choose(m));choose(core)});
 if(failure){
  const why=failure.stage+'：'+failure.reason;
  ask('从哪里启动？','入口解析失败 · '+why,()=>card(answer,'未启用名称候选','请核对当前提交的 Git 对象和文件编码后重新生成报告。',true));
  ask('主要执行链路？','入口未核验，已停止追踪',()=>card(answer,why,'不会用其他同名回调替代入口。',true));
 }else{
 ask('从哪里启动？',entry?base(entry.scene)+' → '+base(entry.file):'没有启动配置见证；'+callbacks.length+' 个命名候选',()=>{if(entry){card(answer,'project.godot → '+entry.scene,entry.key+' · '+entry.sha.slice(0,10));card(answer,'根节点脚本',entry.file);choose(owner.get(entry.file))}else el(answer,'p','没有可核对的根场景或启动清单。下列名称仅用于寻找回调，不能认定为启动入口。');for(const x of starts.slice(0,4))inspectFn(answer,x)});
 ask( '主要执行链路？',route?.steps.length?(entry?'静态样例：':'候选样例：')+route.x.name+' → '+sym.get(route.steps[0].callee).name+' …':'没有逐跳连续的已核验调用',()=>{el(answer,'p','从'+(entry?'主场景根脚本回调':'命名候选')+'出发，抽样最多 5 跳。每步按相同符号衔接，不代表实际运行顺序。');for(const v of routes.slice(0,entry?5:2)){
   const label=({_Ready:'场景就绪',_Process:'每帧更新',_Input:'输入事件',_PhysicsProcess:'物理更新',_EnterTree:'进入场景树'})[v.x.name.split('.').at(-1)];
   const exits=trace.get(v.x.key)||[];const row=card(answer,label||'入口候选',exits.length+' 个直接调用位置');inspectFn(row,v.x);
   if(exits.length>1){const branches=el(row,'details');el(branches,'summary','查看所有直接分支');for(const e of exits)button(branches,':'+(e.range[0]+1)+' → '+sym.get(e.callee).name,()=>{$('toDesk').click();jump(1,3,'',{edge:e});drawer(true)})}for(const e of v.steps){const a=card(answer,'↓ '+sym.get(e.callee).name,base(e.from)+':'+(e.range[0]+1)+' → '+base(e.to));button(a,'查调用位置',()=>{$('toDesk').click();jump(1,3,'',{edge:e});drawer(true)})}if(!v.steps.length)el(answer,'p','此处没有可继续的已核验边。')}});
 }
 ask('职责是否分散？',klass?klass.name+'：'+klass.methods+' 个方法分成 '+klass.lcom4+' 群':'未发现满足分群判据的类',()=>{if(klass){card(answer,klass.file,'按共享实例状态或类内调用连接。先检查各群是否各自维护不同状态。');choose(owner.get(klass.file));follow(answer,'展开方法群',6,klass.name)}});
 ask('哪些耦合值得查？',ring?ring.size+' 文件形成调用环组 · '+ring.internal+' 对连接':r?'未观察到多文件方法调用环':noGraph,()=>{if(ring){card(answer,ring.path.map(base).join(' → '),'同一强连通组内的一条闭合路径，不等于所有文件相互直接调用。',true);choose(owner.get(ring.path[0]));follow(answer,'逐边查看',2)}if(r)el(answer,'p','纳入类型、字段等静态关系后共有 '+r.cycles.all.length+' 个多文件环组。')});
 ask('哪里最难改？',hard?sym.get(hard.key).name+' · 复杂度 '+hard.complexity+' / 嵌套 '+hard.nesting+' 层':'未见高分支且深嵌套的组合',()=>{for(const x of complex.slice(0,3)){const f=sym.get(x.key);const a=card(answer,base(x.file)+' · 复杂度 '+x.complexity+'，嵌套 '+x.nesting+' 层','复杂度 ≥15 且嵌套 ≥3。修改次数 '+fmt(byPath.get(x.file)?.touches)+'，不用于判定缺陷。');inspectFn(a,f)}if(hard)choose(owner.get(hard.file))});
 ask('哪里持续恶化？',!d.commits.length?noHistory:!d.evolution.symbols.length?'没有连续的函数版本证据':sustained.length+' 个函数最近两次改动复杂度都增加',()=>{el(answer,'p','要求当前仍有净增长，且最近两次可比修改连续增加。只有单期依赖图，不能判定架构耦合趋势。');for(const x of sustained.slice(0,4)){const a=editsById.get(x.id),steps=a.steps.slice(-2);card(answer,a.name,[steps[0].before,...steps.map(v=>v.after)].join(' → '));follow(answer,'逐提交核查',3,a.name)}if(growth.length)follow(answer,'全部净增长（不等于持续恶化）',3)});
 ask('改模块会影响谁？',affected?title(core)+' ← '+title(byId.get(affected.from))+' 等 '+incoming(core)+' 组':r?'未观察到跨组依赖':noGraph,()=>{choose(core);el(answer,'p','在下方选择你准备修改的模块。← 是依赖它的组，→ 是它使用的组。点击可沿关系继续检查。')});
 ask('优先重构哪里？',focus?focus.name+' · 复杂度 '+focus.complexity+(priority.growth>0?'，净增 '+priority.growth:'，嵌套增加 '+priority.depth+' 层'):hard?'先审查 '+sym.get(hard.key).name+'，尚无增长交叉证据':'暂无足够的交叉证据',()=>{el(answer,'p','优先看同时满足深嵌套、高复杂度和明显净增长的函数。若没有历史，先读复杂函数，不推断增长。');for(const g of priorities.slice(0,3)){const x=editsById.get(g.id);card(answer,x.name+' · '+x.steps[0].before+' → '+x.complexity,'增长仍可见的提交：'+g.retained.map(v=>d.commits[v.at].sha.slice(0,10)).join('、'),true);follow(answer,'打开提交对比',3,x.name)}if(focus)choose(owner.get(focus.file));else if(hard)inspectFn(answer,sym.get(hard.key))});
 ask('哪些可能已废弃？',r?unused.length+' 项未见内部引用，不能确认废弃':'缺少核验过的定义和引用',()=>{el(answer,'p','排除常见入口名称后，仍需人工核对反射、场景、配置和外部调用。没有可据此直接删除的结论。');for(const x of unused.slice(0,4))inspectFn(answer,x);follow(answer,'查看未见引用候选',6,'未见内部引用')});
 ask('整体架构健康吗？',r?(ring?'先核查循环边界':'未见调用环')+'；'+(priorities.length?priorities.length+' 项复杂度与增长重叠':'暂无复杂度与增长重叠'):'证据不足，不能判断架构健康',()=>{if(!r)return;card(answer,'变更影响面',core?title(core)+' 的修改需优先核对 '+incoming(core)+' 个直接使用组。':'未观察到外部组调用。');card(answer,'边界',ring?'最大环组涉及 '+ring.size+' / '+owner.size+' 个文件，先复核跨组回边。':'未见多文件调用环；仍应检查其他引用。');card(answer,'演化',d.commits.length?priorities.length+' 个函数同时满足复杂度和增长条件。缺少第二份可比架构图，不评价整体趋势。':noHistory)});
 function show(i){const x=items[i];for(const b of questions.querySelectorAll('.ask'))b.setAttribute('aria-pressed',String(+b.dataset.question===i));answer.replaceChildren();el(answer,'h2',x.question);el(answer,'p',x.text);x.detail();side.scrollTop=0}
 items.forEach((x,i)=>{if([0,4,6,10].includes(i))el(questions,'div',({0:'01　认识项目',4:'02　找到起点',6:'03　找出维护负担',10:'04　决定从哪里动手'})[i],'phase');const b=button(questions,'',()=>{show(i);if(innerWidth<=850)side.scrollIntoView()});b.className='ask';b.dataset.question=i;el(b,'b',x.question);el(b,'span',x.text)});
 refresh();show(focus?11:1);host.dataset.ready='true';
}
`;
