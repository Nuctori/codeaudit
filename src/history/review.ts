import {relationsCss,relationsRuntime} from './relations';
import {hotspotsCss,hotspotsRuntime} from './hotspots';

export const reviewHtml=`<section class="panel" id="auditBoard">
<div class="row"><h2 id="reviewCaption">架构与腐化线索</h2><span id="privateMark"></span><small id="auditSpan" class="push"></small></div>
<div class="row" id="quick"></div>
<div class="row"><nav id="views"><button>架构流向</button><button>依赖矩阵</button><button>腐化热点</button><button>频改排行</button></nav>
<select id="grain" class="push" aria-label="架构分组"><option value="2">二级模块</option><option value="1">顶层目录</option><option value="3">三级模块</option><option value="service">服务 / 类型</option></select></div>
<div id="boardGrid"><div style="min-width:0"><div id="overview"></div><small id="meaning"></small></div>
<div id="queue"><div class="row"><b>优先审查</b><button id="allGroups" class="push">所有模块</button></div>
<div class="row"><select id="rule" aria-label="审查条件"><option value="all">重点审查</option><option value="any">所有符号</option><option value="partial">解析待核</option><option value="repeatRisk">频改且叠加</option><option value="hot">风险叠加</option><option value="complex">高复杂度</option><option value="coupled">连接过多</option><option value="cycle">调用环</option><option value="churn">反复修改</option><option value="unknown">未解析调用</option><option value="untested">测试未触达</option><option value="state">共享状态</option></select><input id="findDef" type="search" placeholder="搜符号或路径" aria-label="搜索审查对象"></div>
<small id="queueInfo"></small><div id="reviewList"></div></div></div>
<details id="legacyRules" class="note muted"><summary>如何判断优先级？哪些情况不可靠？</summary>优先展示频改且有结构风险的符号。先看调用环、圈复杂度超过 10、出边不少于 10（高入边仅在反复修改时参与叠加）、共享状态写入、至少两次内容修改等线索是否叠加；仅当含结构或定义问题时才计作热点。文件解析不完整的符号不计入热点，另选「解析待核」查看。再按命中项数、修改次数、直接调用者数和圈复杂度排序。静态测试未触达、无法解析及无已解析调用者（待核）只供核查。频繁改动不是缺陷；服务视角按服务型文件名与静态调用归组，不代表运行时服务通信。历史按路径和唯一限定名比较相邻第一父提交；不计新增、删除和未提交编辑。重载歧义、改名、解析异常可能少计。扫描范围外的测试与调用不可见。</details>
</section>
<dialog id="reader"><div class="row"><button id="backDef">← 上一个符号</button><b id="readerTitle"></b><button id="exitDef" class="push">关闭 ×</button></div><div id="readerBody"></div></dialog>`;

export const reviewCss=relationsCss+'\n'+hotspotsCss+`
#auditBoard{padding:16px}#boardGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(310px,30%);gap:16px;margin-top:12px}#overview{height:420px;overflow:auto;background:#f5f8fa;border-radius:10px;position:relative}#quick{margin:12px 0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}#quick button{text-align:left;background:#f5f8fa;border:1px solid #e3eaef}#quick b{font:600 21px Consolas,monospace;margin-right:8px;color:#184456}#quick button:first-child{background:#fff2ed}#quick button:first-child b{color:#b74128}#views{display:flex;flex-wrap:wrap;gap:4px}#views .on{background:#103c4c;color:#fff}#queue{min-width:0;border-left:1px solid #dde7ec;padding-left:14px}#queue .row{margin-bottom:6px;gap:5px}#queue select,#queue input,#queue button,#views button,#grain{font-size:13px;padding:6px 9px}#queue input{flex:1;min-width:60px;border:1px solid var(--line);border-radius:6px}#queueInfo,#readerTitle{overflow-wrap:anywhere}#reviewList{height:340px;overflow:auto}#reviewList button,#readerBody button,#overview .auditItem{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid #dde7ec;border-radius:0;padding:9px;overflow-wrap:anywhere}#reviewList button:hover,#readerBody button:hover,#overview .auditItem:hover{background:#ecf6f7;outline:0}#reviewList small,#readerBody small,#overview .auditItem small{display:block;overflow-wrap:anywhere}#reader{max-width:1450px;color:#1d3344;padding:18px}#readerBody{margin-top:14px;overflow-wrap:anywhere}#readerBody .codeGrid{display:grid;grid-template-columns:minmax(0,1fr) 29%;gap:12px}#definition{background:#102936;color:#e2eff8;overflow:auto;padding:14px;border-radius:9px;height:64vh;white-space:pre;tab-size:4;font:14px/1.7 Consolas,monospace;margin:0;user-select:text}#definition i{display:inline-block;color:#91afbc;width:5em;text-align:right;padding-right:14px;user-select:none;font-style:normal}#readerBody h3{margin:8px 0;font-size:14px}#neighbors{overflow:auto;height:64vh}#readerBody .flags{background:#fff1e6;color:#86371c;padding:10px;border-radius:8px;margin:10px 0}#meaning{display:block;padding-top:6px}#privateMark{color:#97391e;font-weight:600;font-size:12px}#auditBoard .tag{float:right}#auditBoard .note{line-height:1.8}#readerTitle{flex:1}#reviewList b{color:#164a60}.single #timeline,.single #timeline+.row,.single #prev,.single #next,.single #latest{display:none}.single #delta button:not(:nth-child(3)){display:none}.single #headline{font-size:19px}
@media(max-width:1000px){#boardGrid,#readerBody .codeGrid{grid-template-columns:1fr}#queue{border:0;padding:0}#quick{grid-template-columns:1fr 1fr}#readerBody #neighbors{height:auto}#definition{height:46vh}}@media(max-width:540px){#auditBoard{padding:9px}#quick button{font-size:12px;padding:6px}#quick b{font-size:16px}#views button{font-size:12px;padding:5px}#reader{padding:10px}#readerTitle{order:3;flex-basis:100%}}`;

export const reviewRuntime=relationsRuntime+'\n'+hotspotsRuntime+String.raw`
function reviewModel(xs,edits,grain,issues=[]){
 const byId=new Map(xs.map(x=>[x.id,x])),incoming=new Map(),groups=new Map(),pairs=new Map();
 const labels=new Map();
 for(const i of issues){const k=JSON.stringify([i.file,i.line]);if(!labels.has(k))labels.set(k,new Set());labels.get(k).add(i.metric)}
 function group(x){
  if(grain!=='service')return x.dir.split('/').slice(0,+grain).join('/');
  const file=x.file.split('/').pop().replace(/\.[^.]+$/,'');
  return /(Service|Manager|System|Controller|Provider|Repository|Coordinator|Facade|Dispatcher|Gateway|Handler|Client|Server|Store|Adapter)(Impl|Base)?$/i.test(file)?x.file:'其他 · '+x.dir.split('/').slice(0,2).join('/');
 }
 for(const x of xs){
  const id=group(x);
  if(!groups.has(id))groups.set(id,{id,label:grain==='service'&&!id.startsWith('其他 · ')?id.split('/').pop():id,total:0,hot:0,complex:0,cycle:0,coupled:0,untested:0,testable:0,unknown:0,fanIn:0});
 }
 for(const x of xs)for(const id of x.calls){
  const y=byId.get(id);if(!y||x.id===id)continue;
  if(!incoming.has(id))incoming.set(id,[]);incoming.get(id).push(x);
  const from=group(x),to=group(y);if(from===to)continue;
  const key=JSON.stringify([from,to]);if(!pairs.has(key))pairs.set(key,{from,to,count:0,pairs:[]});
  const link=pairs.get(key);link.count++;link.pairs.push([x,y]);groups.get(to).fanIn++;
 }
 const ranked=xs.map(x=>{
  const g=groups.get(group(x)),ins=incoming.get(x.id)||[],history=edits[x.id]||[];
  const tags=labels.get(JSON.stringify([x.file,x.line]))||new Set();
  const complex=x.kind!=='class'&&x.complexity>10,coupled=ins.length>=10||x.calls.length>=10,cycle=x.cycle===true,state=tags.has('stateCoupling')&&x.state.length>0;
  const flags={writes:x.state.length>0,direct:x.direct?.length>0,partial:!!x.parseError,complex,coupled,cycle,state,churn:history.length>=2,untested:x.covered===false,unknown:x.unknown>0};
  const reasons=[];
  if(cycle)reasons.push('调用环');if(complex)reasons.push('复杂度 '+x.complexity);
  if(coupled)reasons.push('入 '+ins.length+' / 出 '+x.calls.length);
  if(state)reasons.push('同作用域读写');if(flags.churn)reasons.push('修改 '+history.length+' 次');
  // Stable fan-in signals reuse, not deterioration. Count it only with repeated edits.
  const count=reasons.length-Number(coupled&&x.calls.length<10&&!flags.churn);
  const hot=!x.parseError&&count>=2&&(complex||coupled||cycle||state);
  flags.repeatRisk=hot&&flags.churn;
  if(!complex&&x.kind!=='class'&&x.complexity>5)reasons.push('复杂度 '+x.complexity);
  if(tags.has('duplicates'))reasons.push('重复组');if(tags.has('dead'))reasons.push('无已解析调用者（待核）');
  if(x.purity===null){
   if(flags.writes)reasons.push('状态写入');
   if(flags.direct)reasons.push('直接效应 '+x.direct.join(', '));
  }
  if(flags.unknown)reasons.push('未解析 '+x.unknown);if(flags.untested)reasons.push('静态测试路径未识别');
  if(x.parseError)reasons.unshift('文件解析不完整 · 需复核');
  g.total++;if(x.covered!=null)g.testable++;if(hot)g.hot++;for(const key of ['complex','cycle','coupled','untested','unknown'])if(flags[key])g[key]++;
  return {x,group:g.id,incoming:ins,history,flags,hot,count,reasons};
 });
 ranked.sort((a,b)=>Number(b.flags.repeatRisk)-Number(a.flags.repeatRisk)||Number(b.hot)-Number(a.hot)||Number(!!a.x.parseError)-Number(!!b.x.parseError)||b.count-a.count||b.history.length-a.history.length||b.incoming.length-a.incoming.length||(b.x.complexity||0)-(a.x.complexity||0));
 return {ranked,nodes:[...groups.values()],links:[...pairs.values()],byId};
}
// END REVIEW MODEL
function makeBoard(frames,privateData){
 const root=$('overview'),rail=$('reviewList'),stack=[];
 let mode='flow',chosen='',data,lookup,limit=60,activeEdge=null;
 const tabs=['flow','matrix','hotspots','churn'];
 const where=x=>x.file+':'+x.line+'–'+x.end;
 const title=x=>'<b>'+esc(x.name)+'</b><small>'+esc(where(x))+'</small>';
 const historyAt=i=>{
  if(privateData)return privateData.history;
  const edits=Object.create(null);let old=new Map();
  for(let t=0;t<=i;t++){
   const now=new Map(frames[t].map(x=>[x.id,x]));
   for(const [id,x] of now)if(x.kind!=='module'&&old.has(id)&&x.hash!==old.get(id).hash)(edits[id]??=[]).push(rows[t].sha);
   old=now;
  }
  return {count:i,edits,excluded:[]};
 };
 function lines(el,items,markup,click,max=60){
  const draw=n=>{
   el.innerHTML=items.slice(0,n).map((x,i)=>'<button class="auditItem" data-i="'+i+'">'+markup(x)+'</button>').join('')||(items.length?'':'<div class="empty">没有匹配记录</div>');
   if(items.length>n)el.insertAdjacentHTML('beforeend','<button class="auditItem" data-more>再显示 '+Math.min(60,items.length-n)+' 条</button>');
   el.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-more'))draw(n+60);else click(items[+b.dataset.i])};
  };draw(max);el.scrollTop=0;
 }
 function read(x,back=false){
  const a=lookup.get(x.id);if(!a)return;
  if(!back)stack.push(x);$('backDef').disabled=stack.length<2;
  const code=privateData?.definitions[x.id];
  const kindNames={standard:'标准库候选',external:'外部包',project:'项目内',local:'局部/自身',dynamic:'动态',unclassified:'未分类',parameter:'参数',closure:'闭包',instance:'实例槽位',module:'模块',unknown:'归属未知'};
  const reasonText=projected()?'':Object.entries(x.unknownReasons||{}).map(([k,v])=>(kindNames[k]||k)+' '+v).join(' · ');
  const scopes={...kindNames,external:'运行时全局',local:'局部变量'};
  const ownership=x.state.map(w=>w+' ['+(scopes[x.writeKinds?.[w]]||'归属未知')+']').join(', ');
  pick('readerTitle',x.name+' · '+where(x));
  const targets=x.calls.map(id=>data.byId.get(id)).filter(Boolean);
  $('readerBody').innerHTML='<div class="muted">'+esc(short(rows[at]))+' · '+esc(x.kind)+(projected()?'':' · '+esc(x.purity))+' · 圈复杂度 '+(x.complexity??'—')+' · 直接效应 '+esc(x.direct.join(', ')||'无')+' · 状态写入 '+esc(ownership||'无')+(reasonText?'<br>未解析来源：'+esc(reasonText):'')+'</div><div class="flags">'+esc(a.reasons.join('　/　')||'未命中当前规则')+'</div><div class="codeGrid"><div><h3>定义 · '+(code?'本地扫描镜像':'未嵌入')+'</h3><pre id="definition"></pre></div><div id="neighbors"><h3>定义修改 · '+(history.count?a.history.length:'—')+'</h3><small>'+esc(a.history.map(s=>s.slice(0,9)).join(' · ')||'无可列举的变更')+'</small>'+(hasGraph()?'<h3>观测到的调用者 · '+a.incoming.length+'</h3><div id="ins"></div><h3>观测到的目标 · '+targets.length+'</h3><div id="outs"></div>':'<p class="muted">语法快照 · 调用关系不可用</p>')+'</div></div>';
  $('definition').innerHTML=code?code.split(/\r?\n/).map((l,i)=>'<i>'+Number(x.line+i)+'</i>'+esc(l)).join('\n'):(privateData?'仅收录有问题信号或改动记录、且范围可核对的定义。':'普通报告不含定义。请对当前源码使用 review --private-source。');
  if(hasGraph())for(const [key,xs] of [['ins',a.incoming],['outs',targets]])lines($(key),xs,y=>title(y)+(key==='ins'?siteInfo(y,x):siteInfo(x,y))+'<small>'+esc(lookup.get(y.id).reasons.slice(0,2).join(' · '))+'</small>',y=>read(y));
  if(!$('reader').open)$('reader').showModal();$('reader').scrollTop=0;
 }
 const open=x=>{stack.length=0;read(x)};
 $('exitDef').onclick=()=>$('reader').close();$('backDef').onclick=()=>{if(stack.length>1){stack.pop();read(stack[stack.length-1],true)}};
 const card=a=>'<span class="tag '+(a.hot?'bad':'')+'">'+(!hasGraph()?'复杂度 '+(a.x.complexity??'—'):a.hot?'叠加 '+a.count:a.incoming.length+' 观测入边')+'</span>'+title(a.x)+'<small>'+(privateData?(privateData.definitions[a.x.id]?'可读定义 · ':'仅位置 · '):'')+esc(a.reasons.join(' · '))+'</small>';
 function queue(){
  const rule=$('rule').value,q=$('findDef').value.trim().toLowerCase();
  $('allGroups').textContent=chosen||activeEdge?'取消聚焦':'所有模块';
  if(activeEdge){
   const matches=activeEdge.pairs.filter(pair=>pair.some(x=>(!q||(x.file+' '+x.name).toLowerCase().includes(q))&&(rule==='all'||rule==='any'||(rule==='hot'?lookup.get(x.id).hot:lookup.get(x.id).flags[rule]))));
   pick('queueInfo',matches.length+' 个调用对 · 依次列出两端，可分别审查');
   lines(rail,matches.flatMap(([x,y],i)=>[{x,i,role:'调用方 →',target:y},{x:y,i,role:'被调用'}]),p=>'<span class="tag">'+(p.i+1)+' · '+p.role+'</span>'+title(p.x)+(p.target?siteInfo(p.x,p.target):''),p=>open(p.x));return;
  }
  const list=data.ranked.filter(a=>(!chosen||a.group===chosen)&&(rule==='all'||rule==='any'||(rule==='hot'?a.hot:a.flags[rule]))&&(!q?(rule!=='all'||(!a.x.parseError&&(a.count||a.history.length||(projected()&&a.reasons.length)))||!!privateData?.definitions[a.x.id]):(a.x.file+' '+a.x.name).toLowerCase().includes(q)));
  pick('queueInfo',(chosen||'全项目')+' · '+list.length+' 项');lines(rail,list,card,a=>open(a.x),limit);
 }
 function clear(){chosen='';activeEdge=null;$('findDef').value='';$('rule').value='all'}
 function focus(){queue();if(innerWidth<=1000)$('queue').scrollIntoView()}
 let history;
 function localTable(){
  const map=new Map(data.nodes.map(n=>[n.id,{label:n.label,id:n.id,total:n.total,complex:n.complex,changes:0,writes:0,direct:0}]));
  for(const a of data.ranked){const g=map.get(a.group);if(a.history.length)g.changes++;if(a.flags.writes)g.writes++;if(a.flags.direct)g.direct++}
  const groups=[...map.values()].sort((a,b)=>b.complex-a.complex||b.changes-a.changes||b.total-a.total);
  lines(root,groups,g=>'<span class="tag">'+g.total+' 符号</span><b>'+esc(g.label)+'</b><small>高复杂度 '+g.complex+' · 直接效应 '+g.direct+' · 状态写入 '+g.writes+(history.count?' · 有修改 '+g.changes:'')+'</small><div class="bar"><i style="width:'+100*g.complex/Math.max(1,g.total)+'%"></i></div>',g=>{clear();chosen=g.id;focus()});
 }
 function draw(){
  const ctx={...data,mode,esc,onGroup:id=>{clear();chosen=id;focus()},onEdge:e=>{clear();activeEdge=data.links.find(l=>l.from===e.from&&l.to===e.to);focus()}};
  root.innerHTML='';root.className='';root.scrollTop=0;
  [...$('views').children].forEach((b,i)=>b.className=tabs[i]===mode?'on':'');
  if(mode==='hotspots'&&projected())localTable();
  else if(mode==='hotspots')drawHotspots(root,ctx);
  else if(mode==='churn'){
   const changed=data.ranked.filter(a=>a.history.length).sort((a,b)=>b.history.length-a.history.length);
   lines(root,changed,a=>'<span class="tag">'+a.history.length+' 次</span>'+title(a.x)+'<div class="bar"><i style="width:'+100*a.history.length/Math.max(1,history.count)+'%"></i></div><small>'+esc(a.history.map(s=>s.slice(0,8)).join(' · '))+'</small>',a=>open(a.x));
   if(!changed.length)root.innerHTML='<div class="empty">'+(history.count?'未观察到可匹配的符号内容变化':'无历史对照，请在 Git 仓库中使用 review 或 history')+'</div>';
  }else if(projected()&&!data.links.length)root.innerHTML='<div class="empty">未观测到跨组调用。索引缺失或范围不足时也可能出现，不能据此推断独立。</div>';
  else drawRelations(root,ctx);
  pick('meaning',mode==='churn'?'每次提交最多记一次。排除仅行号移动；历史不完整时是下限。':mode==='hotspots'?(projected()?'条形为复杂度 > 10 的非类符号占全组比例。直接效应和写入是局部事实，不代表缺陷。':'按符号占比比较，不是质量总分。小样本请同时看数量。'):'仅展示观测到的跨组调用。选关系核查证据，缺边不代表没有调用。');
  queue();
 }
 const baseRules=$('rule').innerHTML;
 let previous;
 function refresh(){
  if(previous!==semanticMode()){
   previous=semanticMode();mode=hasGraph()?'flow':'hotspots';
   pick('reviewCaption',hasGraph()?'架构与审查线索':'定义与局部性质');
   $('legacyRules').hidden=projected();
   $('views').children[0].hidden=$('views').children[1].hidden=!hasGraph();
   $('views').children[2].textContent=projected()?'模块概览':'腐化热点';
   $('rule').innerHTML=baseRules+(projected()?'<option value="writes">状态写入</option><option value="direct">直接效应</option>':'');
   for(const o of $('rule').options)o.hidden=(projected()&&['untested','unknown','state'].includes(o.value))||(!hasGraph()&&['cycle','coupled','hot','repeatRisk'].includes(o.value));
   $('rule').value='all';
  }
  history=historyAt(at);data=reviewModel(frames[at],history.edits,$('grain').value,rows[at].issues);lookup=new Map(data.ranked.map(a=>[a.x.id,a]));
  activeEdge=null;if(!data.nodes.some(g=>g.id===chosen))chosen='';
  pick('privateMark',privateData?'私有 · 内含源码，请勿转发':'');
  pick('auditSpan',data.nodes.length+' 组 · '+(hasGraph()?data.links.length+' 条已观测跨组关系 · ':'')+(history.count?'近 '+history.count+' 次提交对比':'无历史对照')+(history.head?' · '+history.head.slice(0,8):'')+(history.excluded.length?' · '+history.excluded.length+' 文件历史不完整':''));
  const groups=!hasGraph()?[['高复杂度','complex'],['反复修改','churn'],['直接效应','direct'],['状态写入','writes']]:[['频改且叠加','repeatRisk'],['反复修改','churn'],['风险叠加','hot'],['调用环成员','cycle']];
  $('quick').innerHTML=groups.map(([label,k])=>'<button><b>'+((k==='churn'||k==='repeatRisk')&&!history.count?'—':data.ranked.filter(a=>k==='hot'?a.hot:a.flags[k]).length)+'</b>'+label+'</button>').join('');
  [...$('quick').children].forEach((b,i)=>b.onclick=()=>{clear();$('rule').value=groups[i][1];if(i===1)mode='churn';else if(mode==='churn')mode='hotspots';draw();focus()});draw();
 }
 $('grain').onchange=()=>{clear();refresh()};$('allGroups').onclick=()=>{clear();queue()};$('rule').onchange=$('findDef').oninput=queue;
 [...$('views').children].forEach((b,i)=>b.onclick=()=>{mode=tabs[i];activeEdge=null;draw()});
 let width=root.clientWidth;if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(width!==root.clientWidth){width=root.clientWidth;draw()}}).observe(root);
 return refresh;
}
`;
