import {takeoverClient} from './takeover';
export const qualityStyle=String.raw`
#guide{display:none}.atlasMode #guide{display:block;max-width:1640px;margin:auto;padding:14px 2.5vw 4px;color:#172f42}.atlasMode #atlas{padding-top:10px;scroll-margin-top:62px}#guide h1{font-size:21px;margin:0}#guide h2{font-size:16px;margin:0 0 7px}#guide h3{font-size:13px;margin:10px 0 4px;color:#376276}
#guide .qHead,#guide .qNav,#guide .qActions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}#guide .qHead{justify-content:space-between}#guide small,#guide p{font-size:12px;line-height:1.6;margin:4px 0;color:#4b6474}#guide button{font-size:13px;padding:5px 9px;line-height:1.45;border:1px solid #d5e2e6;background:white;color:#154968;border-radius:6px;overflow-wrap:anywhere;min-width:0}#guide button:hover,#guide button[aria-pressed=true]{background:#e2f2ee;color:#085847;border-color:#90c8ba}#guide .qNav{margin:10px 0 8px}#guide .qNav button[aria-pressed=true]{background:#095b53;color:#fff;border-color:#095b53}#guide input{padding:6px 8px;font-size:13px;min-width:0;max-width:100%;margin-left:auto}#guide .qLayout{display:grid;grid-template-columns:minmax(0,1fr) minmax(310px,.85fr);gap:10px}#guide section{padding:14px;background:white;min-width:0;border:1px solid #dbe6ec;border-radius:12px;overflow-wrap:anywhere;max-height:430px;overflow:auto}#guide .qList button.rowQ{display:grid;grid-template-columns:1fr auto;width:100%;align-items:center;text-align:left;padding:7px 9px;gap:3px 10px;margin:4px 0;border-color:#e1e9ed}#guide .rowQ b{min-width:0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}#guide .rowQ span{font-size:12px;color:#98501c;font-weight:600}#guide .rowQ small{grid-column:1/-1;margin:0;line-height:1.4}#guide .qNum{font-size:18px;font-weight:650;color:#975018;letter-spacing:.3px}#guide .qLine{padding:5px 0;border-bottom:1px solid #eaf0f3;font-size:13px;line-height:1.55}#guide .qLine b{color:#095b53}#guide .qLine button{margin-right:5px}#guide summary{cursor:pointer;font-size:13px;color:#095b53;margin:6px 0}#guide .barQ{display:block;height:4px;background:#cd8142;border-radius:4px;margin:3px 0}#guide .qActions{margin:7px 0}#guide .qAside{background:#fafffe}#guide .qSub{font-weight:500;color:#446171;font-size:12px}
@media(max-width:820px){#guide .qLayout{grid-template-columns:100%}#guide .qList{max-height:270px}#guide .qAside{max-height:370px}#guide input{margin-left:0;width:100%}#guide section{padding:10px}#guide .qNav{gap:4px}#guide .qNav button{padding:4px 6px;font-size:12px}}
`;
export const qualityClient=String.raw`
${takeoverClient}
const metricMap=new Map((d.scopes?.metrics||[]).map(x=>[x.path,x]));
const typeNames={CALLS:'方法调用',READ_CONSTANT:'读常量',READ_FIELD:'读字段',READ_PROPERTY:'读属性',WRITE_FIELD:'写字段',WRITE_PROPERTY:'写属性',TYPE:'引用类型',IMPLEMENTS:'实现接口',INHERITS:'继承',SUBSCRIBE:'订阅事件',UNSUBSCRIBE:'取消订阅',DELEGATE:'委托引用'};
const typesText=a=>a.map(k=>typeNames[k]||k).join('、');
const pairMap=new Map(d.pairs.map((x,i)=>[x,d.scopes?.pairEvidence[i]]));
function reason(x){const v=pairMap.get(x);if(/\.(?:md|rst|txt)$/i.test(x.a)&&/\.(?:md|rst|txt)$/i.test(x.b))return '文档同步 · 不计代码依赖';if(!v)return x.observed===null?'证据不足':x.observed?'调用':'未见直接调用';return ({call:'方法调用',dependency:'静态引用',possible:'仅候选派发',history:'仅观察到同改',insufficient:'证据不足'})[v.kind]+(v.kinds.length?' · '+typesText(v.kinds):'')}
function fileDegrees(parent,path){
 const m=metricMap.get(path);if(!m)return;
 el(parent,'h3','方法调用方 / 被调方 · 按文件去重');
 for(const [k,label] of [['runtime','发布配置'],['business','业务内部'],['verification','验证与测试来源'],['editor','工具来源'],['total','全仓']]){
  el(parent,'div',label+'　'+fmt(m[k+'FanIn'])+' / '+fmt(m[k+'FanOut'])+(m[k+'Rank']?'　业务文件中第 '+m[k+'Rank']+' 名':''),'qLine');
 }
 if(m.isolationFanIn)el(parent,'p','其中隔离验证目录贡献 '+m.isolationFanIn+' 个调用方。只剔除该目录后：'+m.withoutIsolationFanIn+' 个'+(m.withoutIsolationRank?'，业务文件中第 '+m.withoutIsolationRank+' 名。':'。'));
}
function guide(){
 const root=$('guide'),q=d.quality;if(!q)return;
 const r=q.recovery,roles=q.roles,focus=q.focus,scopeName={runtime:'发布配置 · 静态代理',business:'业务候选 · 两端均为业务',total:'全仓'}[focus];
 const name=p=>p.split('/').at(-1),eligible=m=>m&&m[focus+'FanIn']!=null;
 const inScope=p=>!r||eligible(metricMap.get(p));
 const files=[...metricMap.values()].filter(eligible),growth=q.regress.filter(a=>inScope(editsById.get(a.id).path));
 const rel=d.release?.dependencies??d.dependencies??[],hist=d.evolution.symbols;
 const head=el(root,'div',null,'qHead');el(head,'h1','接手项目');
 el(head,'small','全仓 '+fmt(s.scanned)+' 文件 · '+fmt(d.symbols.filter(x=>x.kind==='function').length)+' 函数 · '+d.commits.length+' 次对比');
 button(head,'看架构图 ↓',()=>$('atlas').scrollIntoView());
 const info=el(root,'p',scopeName+'　'+(r?fmt(files.length)+' 个已核验文件 · '+r.modules.filter(x=>x.files.length>1).length+' 个多文件逻辑组 · '+r.cycles.calls.length+' 个调用环组':'未提供可核验调用，先看语法结构')+(d.release?' · '+fmt(d.release.errors)+' 个文件有编译诊断，关系可能缺失':''));
 explain.attach(info,['统计范围','结构按此范围独立计算。复杂度与历史来自开发快照，只筛选同范围路径。','工作台保留全仓证据。逻辑分组根据调用和静态引用，不使用目录或提交建立连接。'],true);
 const summary=el(root,'div',null,'qActions');
 const nav=el(root,'div',null,'qNav'),layout=el(root,'div',null,'qLayout'),list=el(layout,'section',null,'qList'),panel=el(layout,'section',null,'qAside');
 panel.id='qEvidence';list.id='qFindings';
 const line=(text,at=panel)=>el(at,'div',text,'qLine'),note=text=>el(panel,'p',text),sub=text=>el(panel,'h3',text);
 const big=text=>el(panel,'div',text,'qNum');
 const action=(text,fn)=>button(panel,text,fn);
 function desk(fn){$('toDesk').click();fn();drawer(true)}
 function commit(parent,i){const c=d.commits[i];if(c)button(parent,c.sha.slice(0,10),()=>desk(()=>jump(5,0,c.sha)))}
 function openFile(path){action('打开全仓文件证据 →',()=>desk(()=>jump(1,0,'',{path})));}
 function fn(key){const a=sym.get(key);if(a)action(a.name+' :'+a.line,()=>desk(()=>locate(key)))}
 function fold(title,items,render){if(!items.length)return;const det=el(panel,'details');el(det,'summary',title+' · '+items.length);let n=0;const box=el(det,'div'),more=button(det,'再看 20 项',add);function add(){for(const x of items.slice(n,n+20))render(box,x);n+=20;more.hidden=n>=items.length}det.ontoggle=()=>{if(det.open&&!n)add()}}
 function describeFile(m){
  note(m.path);fileDegrees(panel,m.path);openFile(m.path);
  const mentions=rel.filter(e=>e.to===m.path&&inScope(e.from)||e.from===m.path&&inScope(e.to));
  fold('静态引用位置 · '+scopeName,mentions,(box,x)=>line(x.from+':'+x.line+' → '+x.to+':'+x.targetLine+'　'+typesText([x.kind]),box));
  const calls=(d.release?.calls??d.edges).filter(e=>e.from!==e.to&&e.to===m.path&&inScope(e.from));
  fold('改动接口先核查这些调用位置',calls,(box,e)=>line(e.from+':'+(e.line??e.range[0]+1),box));
 }
 function showGrowth(g){
  const x=editsById.get(g.id),a=x.steps[0],z=x.steps.at(-1);
  note(x.path);big('复杂度 '+a.before+' → '+z.after+'　嵌套 '+a.nestingBefore+' → '+z.nestingAfter);
  sub('哪次提交增加了负担？');
  const max=x.steps.reduce((v,e)=>Math.max(v,e.after),a.before);
  for(const e of x.steps){const box=line('');commit(box,e.at);const kept=g.retained.find(v=>v.at===e.at);
   el(box,'span',d.commits[e.at].date.slice(0,10)+'　'+e.before+' → '+e.after+'　嵌套 '+e.nestingBefore+' → '+e.nestingAfter);
   if(kept)el(box,'b','　仍高出 '+[kept.points?'复杂度 '+kept.points:'',kept.levels?'嵌套 '+kept.levels+' 层':''].filter(Boolean).join('、'));
   const bar=el(box,'i',null,'barQ');bar.style.width=100*e.after/Math.max(1,max)+'%';bar.style.background=kept?'#cb7337':'#92b2ae';
  }
  note((g.partial?'仅最近连续可比区间。':'')+'只计算新增后没有再降回去的数值区间，不等同于具体分支一直没变。');fn(g.id);
 }
 function cycle(c){
  big(c.size+' 个文件 · '+c.internal+' 对有向连接');
  note('以下是一条闭合路径。沿箭头逐条检查，先找能改为参数传递或抽取接口的连接。');
  const step=(box,e)=>{const node=line(e.from+' → '+e.to+'　'+typesText(e.kinds),box);
   const sites=e.kinds.includes('CALLS')?(d.release?.calls??d.edges):rel;
   const site=sites.find(a=>a.from===e.from&&a.to===e.to);
   if(site)el(node,'b','　来源行 '+(site.line??site.range[0]+1));
   const evidence=q.loops.pairs.find(p=>p.a===e.from&&p.b===e.to||p.b===e.from&&p.a===e.to)?.steps.find(v=>v.from===e.from);
   if(evidence?.origin.status==='added'&&e.kinds.includes('CALLS')){const i=d.commits.findIndex(c=>c.sha===evidence.origin.sha);el(node,'small',' 当前第 '+evidence.line+' 行文本出现于 ');commit(node,i)}
  };
  c.steps.slice(0,6).forEach(x=>step(panel,x));fold('继续沿环查看',c.steps.slice(6),step);
  fold('组内全部文件',c.files,(box,p)=>line(p,box));
 }
 const modules=(r?.modules||[]).slice().sort((a,b)=>b.files.length-a.files.length||b.internal-a.internal);
 const ids=new Map(modules.map(x=>[x.id,x]));
 const role=x=>!x.incoming&&!x.outgoing?'未见对外关系':x.incoming>=3*Math.max(x.outgoing,1)?'共享提供方':x.outgoing>=3*Math.max(x.incoming,1)?'协调候选':'双向协作';
 function moduleDetail(m){
  big(m.files.length+' 文件 · '+m.directories.length+' 个目录');
  note('有 '+m.internal+' 对组内连接，其中 '+m.crossDirectory+' 对跨目录。外部接入 '+m.incoming+' 对，向外依赖 '+m.outgoing+' 对。');
  note('同改按文件对累加：组内 '+m.cochanges+'，跨组 '+m.crossChanges+'。');
  const links=r.links.filter(e=>e.from===m.id||e.to===m.id).sort((a,b)=>b.edges-a.edges);
  sub('与谁协作 · 按不同文件对');
  for(const e of links.slice(0,4))line((e.from===m.id?'使用 → '+ids.get(e.to).name:'被使用 ← '+ids.get(e.from).name)+'　'+e.edges);
  const sorted=m.files.map(p=>metricMap.get(p)).filter(Boolean).sort((a,b)=>b[focus+'FanIn']-a[focus+'FanIn']);
  sub('从组内这些文件开始');for(const x of sorted.slice(0,3))action(name(x.path)+'　'+x[focus+'FanIn']+' 个调用方',()=>selectFile(x));
  fold('所有成员',sorted,(box,v)=>button(box,v.path,()=>selectFile(v)));
 }
 function selectFile(x){panel.replaceChildren();el(panel,'h2',name(x.path));describeFile(x);panel.scrollTop=0}
 const rows=[],push=(cat,title,n,why,draw,search='')=>rows.push({cat,title,n,why,draw,search});
 const graphTab='逻辑模块',hot='技术债',circles='循环依赖',growthTab='恶化与提交',ranking='核心与影响',hidden='同改解释',extra='更多线索';
 for(const m of modules)push(graphTab,m.name,m.files.length+' 文件',role(m)+' · '+m.directories.length+' 目录 · '+m.incoming+' 入 / '+m.outgoing+' 出',()=>moduleDetail(m),m.files.join(' '));
 const addGrowth=(category,g)=>{const x=editsById.get(g.id);push(category,x.name,[g.growth>0?'复杂度 +'+g.growth:'',g.depth>0?'嵌套 +'+g.depth:''].filter(Boolean).join(' · '),name(x.path)+' · '+g.retained.length+' 次增加仍可见 · 当前 '+x.complexity,()=>showGrowth(g),x.path+' '+x.steps.map(e=>d.commits[e.at].sha).join(' '))};
 for(const g of growth)addGrowth(growthTab,g);
 const addCycle=(category,c,label)=>push(category,name(c.path[0])+' → '+name(c.path[1])+' → …',c.size+' 文件',label+' · '+c.internal+' 对有向连接 · 点击查看闭合路径',()=>cycle(c),c.files.join(' '));
 for(const c of r?.cycles.calls||[])addCycle(circles,c,'仅方法调用');
 for(const c of r?.cycles.all||[])addCycle(circles,c,'调用与静态引用合并');
 const findings=k=>q.findings.filter(x=>x.kind===k);
 const cc=findings('method-groups').map(x=>roles.classes[x.index]);
 const addClass=(cat,c)=>push(cat,c.name,c.lcom4+' 群',c.methods+' 个方法，按共享状态或类内调用分开 · '+name(c.file),()=>{
  note(c.file);big('方法群 '+c.lcom4+'　共享状态的方法对 '+pct(c.tcc));note('先看各群是否处理独立状态。单文件代理，未合并分部类。'+(c.groups.length>12?'仅列前 12 群。':''));
  for(const [i,g] of c.groups.slice(0,12).entries())fold('第 '+(i+1)+' 群',g,(box,k)=>button(box,sym.get(k)?.name||k,()=>desk(()=>locate(k))));openFile(c.file);
 },c.file);
 const growthIndex=new Map(growth.map(g=>[g.id,g]));
 const substantial=findings('retained-growth').map(x=>growthIndex.get(x.key));
 for(const g of substantial.slice(0,2))addGrowth(hot,g);
 if(r?.cycles.calls.length)addCycle(hot,r.cycles.calls[0],'最大调用环组');
 if(cc.length)addClass(hot,cc[0]);
 const complex=findings('nested-branches').map(x=>sym.get(x.key));
 for(const x of complex)if(!substantial.slice(0,2).some(g=>g.id===x.key))push(hot,x.name,'复杂度 '+x.complexity,'嵌套 '+x.nesting+' 层 · '+name(x.file)+':'+x.line,()=>{note(x.file);big('复杂度 '+x.complexity+' · 嵌套 '+x.nesting+' 层');note('先沿多层判断检查状态转换和退出条件。');fn(x.key);const change=growthIndex.get(x.key);if(change)showGrowth(change)},x.file);
 for(const c of cc)addClass(extra,c);
 for(const g of roles.duplicates){const xs=g.members.filter(x=>inScope(x.file));if(xs.length<2)continue;push(extra,xs[0].name,xs.length+' 处','规范化函数声明相同，先比较能否合并',()=>{note('包含签名的整段指纹相同，也可能只是接口或短函数。最多展示 30 处。');for(const x of xs.slice(0,30))action(x.file+':'+x.line,()=>desk(()=>locate(x.key)))},xs.map(x=>x.file).join(' '))}
 for(const x of roles.unreferenced)if(inScope(x.file))push(extra,x.name,x.reachability==='external'?'入口命名候选':'未见内部引用',name(x.file)+':'+x.line+' · 外部可达性待核对',()=>{note(x.file);note('检查框架回调、反射、配置和其他程序集。仅凭这条记录不能删除。');fn(x.key)},x.file);
 const totals=[...metricMap.values()].filter(m=>m.totalFanIn!=null).sort((a,b)=>(b[focus+'FanIn']??-1)-(a[focus+'FanIn']??-1)||b.totalFanIn-a.totalFanIn);
 for(const m of totals)push(ranking,name(m.path),fmt(m[focus+'FanIn'])+' 个调用方','全仓 '+m.totalFanIn+' · 隔离验证 '+m.isolationFanIn+' · 仅业务 '+fmt(m.businessFanIn)+' · 发布 '+fmt(m.runtimeFanIn),()=>describeFile(m),m.path);
 const pairOrder=x=>({dependency:0,call:1,possible:2,history:3,insufficient:4})[pairMap.get(x)?.kind]??5;
 for(const x of d.pairs.slice().sort((a,b)=>pairOrder(a)-pairOrder(b)||b.together-a.together)){const v=pairMap.get(x);push(hidden,name(x.a)+' ↔ '+name(x.b),x.together+' 次',reason(x),()=>{
  note(x.a+' ↔ '+x.b);big(reason(x));note('全仓共同修改 '+x.together+' 次，排除涉及超过 30 条路径的提交。');
  if(v?.runtime)note('发布配置：'+(v.runtime.kind==='call'?'方法调用':typesText(v.runtime.kinds)||'未见直接关系'));
  const sites=(d.dependencies||[]).filter(e=>e.from===x.a&&e.to===x.b||e.to===x.a&&e.from===x.b);
  for(const k of v?.kinds||[]){const a=sites.filter(e=>e.kind===k);if(a.length)line(typesText([k])+' · '+a.length+' 处　'+name(a[0].from)+':'+a[0].line+' → '+name(a[0].to)+':'+a[0].targetLine)}
  fold('同改提交',x.evidence,commit);
 },x.a+' '+x.b)}
 const tips=new Map([[hot,'优先看仍增加 ≥5 点或 ≥2 层的前两项、最大调用环组、最大分群类，再看复杂度 ≥15 且嵌套 ≥3 层的函数。'],[graphTab,'从调用和静态引用恢复，不按目录划分。接入或向外连接达到另一方向的 3 倍且至少 3 对时提示角色。'],[circles,'每个多文件强连通组给出一条闭合路径。两种关系口径有重叠，不相加。'],[growthTab,'只列当前仍高于可比起点的函数。共追踪 '+hist.length+' 个函数，含 '+hist.filter(x=>x.partial).length+' 条部分历史。'],[ranking,'默认按'+scopeName+'的不同调用方文件数排序。— 表示不在范围中或证据未提供。'],[hidden,'按全仓同改交叉验证，先列只有静态引用而没有直接调用的文件对。文档同步不计入代码债。'],[extra,'方法 ≥8 且形成 ≥2 群的类、相同声明、入口与未见内部引用候选。']]);
 const tabs=new Map();let active=hot;
 for(const key of tips.keys()){const b=button(nav,key,()=>{active=key;query.value='';draw()});tabs.set(key,b)}
 const query=el(nav,'input');query.type='search';query.placeholder='搜文件、函数或提交';query.setAttribute('aria-label',query.placeholder);query.oninput=draw;
 function shortcut(label,cat,needle=''){button(summary,label,()=>{active=cat;query.value=needle;draw()})}
 if(modules.length){el(summary,'small','主要逻辑组');for(const m of modules.slice(0,3))shortcut(m.name.split(' · ')[0]+' · '+m.files.length,graphTab,m.name);}
 if(substantial.length)shortcut('增长明显 '+substantial.length+' 个函数',growthTab);
 if(cc.length)shortcut('职责分群 '+cc.length+' 个类',extra,'按共享状态');
 if(!rows.some(x=>x.cat===hot))active=rows[0]?.cat||hot;
 function draw(){
  explain.hide();list.replaceChildren();panel.replaceChildren();list.scrollTop=0;panel.scrollTop=0;
  const value=query.value.toLowerCase().trim();for(const [key,b] of tabs)b.setAttribute('aria-pressed',String(key===active));
  const hits=rows.filter(x=>x.cat===active&&(!value||(x.title+' '+x.why+' '+x.search).toLowerCase().includes(value)));
  el(list,'p',tips.get(active));if(!hits.length){note(value?'当前分类没有匹配项。':!d.commits.length&&[growthTab,hidden].includes(active)?'没有可比 Git 历史。':!r?'未提供可核验关系。':'当前范围没有满足判据的记录。');return}
  const group=el(list,'div'),next=button(list,'再看 30 条',append);let n=0,previous;
  function append(){for(const item of hits.slice(n,n+30)){
   const b=button(group,'',()=>{previous?.setAttribute('aria-pressed','false');previous=b;b.setAttribute('aria-pressed','true');panel.replaceChildren();el(panel,'h2',item.title);item.draw();panel.scrollTop=0});b.className='rowQ';el(b,'b',item.title);el(b,'span',item.n);el(b,'small',item.why);
  }n+=30;next.hidden=n>=hits.length}
  append();group.firstChild.click();
 }
 draw();root.dataset.ready='true';
 takeover((i,text)=>{active=[...tabs.keys()][i];query.value=text;draw();root.scrollIntoView()});
}
`;
