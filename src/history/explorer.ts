export const explorerHtml=`
<section id="workbench" class="panel">
 <div class="row"><nav id="modes" aria-label="分析视图"><button>全景地图</button><button>调用依赖</button><button>性质分布</button><button>提交差异</button></nav>
 <input id="scopeSearch" class="push" type="search" placeholder="查找路径或符号" aria-label="过滤四个视图">
 <label><input id="only" type="checkbox"> 仅变化</label><button id="scopeReset">重置</button></div>
 <div class="row crumbs"><div id="trail" class="row"></div><button hidden id="bin"></button><span class="muted push" id="totals"></span><select id="layer" aria-label="地图图层"></select></div>
 <div class="deck"><div class="stage"><div id="canvas"></div><div class="note muted" id="legend"></div></div>
 <aside><div class="row"><h2 id="railTitle">定位</h2><span class="push muted" id="sourceRef"></span></div><div id="ledger"></div></aside></div>
</section>`;

export const explorerCss=`
#workbench{padding:16px;box-shadow:0 3px 12px #14394a08}#workbench nav{display:flex;background:#eff4f7;border-radius:10px;padding:3px;gap:2px}
#modes button{background:transparent;border:0;font-weight:600;color:#486275}#modes button.on{background:#123c4c;color:white;box-shadow:0 2px 5px #0b3b4720}
#workbench button,#workbench select,#scopeSearch{font-size:13px}#scopeSearch{border:1px solid var(--line);border-radius:8px;padding:8px 10px;width:17em;max-width:100%}#workbench input{accent-color:#00796c}#workbench label{font-size:13px}
.crumbs{margin:12px 0}.crumbs button{padding:4px 7px;color:#11655f;border:0;background:#edf7f6;overflow-wrap:anywhere;max-width:100%}#trail{gap:5px;min-width:0;max-width:100%}#bin{background:#fff1d8;color:#964811}
.deck{display:grid;grid-template-columns:minmax(0,1fr) minmax(275px,26%);gap:18px}.stage,aside{min-width:0}#canvas{height:382px;overflow:auto;position:relative;border-radius:9px;background:#f4f7fa}aside{border-left:1px solid var(--line);padding-left:16px}#ledger{height:392px;overflow:auto;margin-top:8px;overflow-wrap:anywhere}#ledger button,.entry{display:block;text-align:left;width:100%;background:none;border:0;border-radius:0;border-bottom:1px solid #e6edf1;padding:9px 6px;overflow-wrap:anywhere}#ledger button:hover,.entry:hover{outline:none;background:#eef7f7}#ledger small,.entry small{display:block;margin-top:3px}#ledger strong{color:#155873}#ledger .tag,.entry .tag{float:right;font-size:11px;margin-left:5px}#ledger .fact{background:#f1f6f9;border-radius:10px;padding:12px;line-height:1.9}#ledger h3{font-size:13px;margin:10px 0 2px}#legend{line-height:1.6}#legend i{display:inline-block;width:65px;height:8px;border-radius:8px;background:linear-gradient(90deg,#83d8c1,#f8ce79,#e26958);margin:0 6px}
.props{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:8px}.props section{background:white;border-radius:8px;padding:10px}.props h3{margin:0 0 6px;font-size:13px}.props button{display:grid;grid-template-columns:76px minmax(10px,1fr) 80px;align-items:center;gap:5px;width:100%;padding:4px 3px;border:0;text-align:left}.props em{background:#edf1f4;border-radius:4px}.props i{display:block;background:#187e80;border-radius:4px;height:9px}.props span{text-align:right;font:12px Consolas,monospace}.empty{padding:28px 16px;color:#607689}.feed{padding:6px 12px}.feed h3{font-size:14px;margin:8px 0}.feed .entry{font:13px/1.55 system-ui}.feed details{background:white;margin:8px 0;padding:10px;border-radius:9px}.feed summary{font-weight:600}.timeline{margin:8px 0 2px}.tick{height:39px}#delta button{padding:4px 8px;font-size:12px}#delta{padding-top:6px}.panel{margin-top:10px}main{padding-top:12px}header>div{min-height:52px}
@media(max-width:1000px){.deck{grid-template-columns:1fr}aside{border:0;padding:0}#ledger{height:auto;max-height:310px}}@media(max-width:720px){.props{grid-template-columns:1fr}#workbench{padding:9px}#scopeSearch{margin:0;width:46%}#modes{width:100%}#modes button{flex:1;padding:7px 0;font-size:12px}.crumbs{gap:6px}#canvas{height:360px}#workbench .muted{font-size:11px}}`;

export const explorerRuntime=String.raw`
function explorer(pool,snapshots){
 const frames=snapshots.map(ids=>ids.map(i=>pool[i]));
 const layers={complex:['高复杂度','非类符号中，圈复杂度 > 5 的占比'],purity:['非纯度','已判定符号中 IMPURE 的占比，排除 UNKNOWN'],effects:['直接效应','有直接效应的符号占比'],state:['状态写入','写入状态的符号占比'],unknown:['未解析调用','包含未解析调用的符号占比'],coverage:['测试盲区','生产符号中测试调用链未触达的占比'],cycle:['调用环','处于调用环中的符号占比'],coupling:['连接密度','每个符号的入边与出边总数除以 10，单项封顶 100% 后取平均'],changes:['变化占比','变更符号占前后并集的比例，含删除'],size:['符号规模','当前符号数量相对最大分组的比例']};
 const state={path:[],query:'',filter:'',layer:'complex',only:false};
 const statusName={added:'新增',removed:'删除',edited:'内容变化',derived:'性质变化',same:'未变'};
 const color=s=>s==='added'?'good':s==='removed'?'bad':'';
 const badge=s=>'<span class="tag '+color(s)+'">'+statusName[s]+'</span>';
 const host=$('canvas'),rail=$('ledger');let mode=0,model;
 const loc=x=>x.file+':'+x.line+(x.end>x.line?'–'+x.end:'');
 const ref=x=>short(rows[x.status==='removed'?Math.max(0,at-1):at]);
 const text=x=>'<strong>'+esc(x.name)+'</strong><small>'+esc(loc(x))+'</small>';
 const access=x=>x.status==='removed'?'前一提交':'当前提交';
 const describe=x=>(x.purity?x.purity+' · ':'')+'复杂度 '+(x.complexity??'—')+(x.unknown==null?'':' · 未知调用 '+x.unknown);
 function list(target,items,html,action){
  target.innerHTML=items.map(x=>'<button class="entry">'+html(x)+'</button>').join('')||'<div class="empty">当前范围没有记录。</div>';
  [...target.querySelectorAll('button')].forEach((b,i)=>b.onclick=()=>action(items[i]));target.scrollTop=0;
 }
 function symbol(x){
  pick('railTitle','符号证据');pick('sourceRef',ref(x));
  const f=x.status==='removed'?model.old:model.now;
  const callers=[...f.values()].filter(y=>y.calls.includes(x.id));
  const destinations=x.calls.map(id=>f.get(id)).filter(Boolean);
  const before=model.old.get(x.id);
  rail.innerHTML='<div class="fact">'+badge(x.status)+text(x)+'<p>'+esc(describe(x))+'</p>直接效应：'+esc(x.direct.join(', ')||'无')+(projected()?'':'<br>传播后：'+esc(x.effects.join(', ')||'无已知效应'))+'<br>状态写入：'+esc(x.state.join(', ')||'无已知写入')+(projected()?'':'<br>测试：'+esc(x.tags[3]))+(hasGraph()?' · '+esc(x.tags[4]):'')+(x.parseError?'<p class="bad">解析异常，结果可能不完整</p>':'')+(before&&x.status!=='same'&&x.status!=='removed'?'<hr>此前 '+esc(short(rows[at-1]))+'<br>'+esc(loc(before))+'<br>'+esc(describe(before)):'')+'</div>';
  if(!hasGraph()){rail.scrollTop=0;return}
  rail.innerHTML+='<h3>已观测调用者 · '+callers.length+'</h3><div id="incoming"></div><h3>已观测目标 · '+destinations.length+'</h3><div id="outgoing"></div>';
  list($('incoming'),callers,y=>text(y)+siteInfo(y,x),go);list($('outgoing'),destinations,y=>text(y)+siteInfo(x,y),go);rail.scrollTop=0;
 }
 function go(x){state.path=[x.dir,x.file,x.id];state.query='';state.filter='';state.only=false;render()}
 function select(id){state.path=[...state.path.slice(0,2),id];render()}
 function inspectEdge(e){
  pick('railTitle','依赖证据 · '+e.links.length);pick('sourceRef',short(rows[at]));
  list(rail,e.links,l=>badge(l.status)+text(l.from)+' → '+text(l.to)+siteInfo(l.from,l.to)+'<small>'+ref(l)+'</small>',l=>go(l.from));
 }
 function trail(){
  const names=['整个项目',...state.path.map((v,i)=>i===2?(model.now.get(v)||model.old.get(v))?.name||'此前符号':v)];
  $('trail').innerHTML=names.map(n=>'<button>'+esc(n)+'</button>').join(' / ');
  [...$('trail').children].forEach((b,i)=>b.onclick=()=>{state.path.length=i;render()});
  $('bin').hidden=!state.filter;pick('bin',state.filter+' ×');
 }
 function properties(current){
  const sets=[['纯度','PURE','UNKNOWN','IMPURE'],['效应来源','直接效应','传播效应','无已知效应'],['圈复杂度','0–5','6–10','11–20','21+','未测量','类汇总'],['测试静态可达性','可达','未触达','不适用'],['结构','环内','环外'],['状态','写入状态','无已知写入']];
  if(projected()){
   sets[0]=[];sets[1]=['局部效应','直接效应','无已知效应'];sets[3]=[];
   sets[4]=hasGraph()?['已观测结构','环内','未观测到环']:[];
  }
  const labels=[];
  host.innerHTML='<div class="props">'+sets.map(([title,...bins],i)=>!title?'':'<section><h3>'+title+'</h3>'+bins.map(label=>{
   const n=current.filter(x=>x.tags[i]===label).length;
   const pct=current.length?100*n/current.length:0;labels.push(label);
   return '<button class="'+(label===state.filter?'on':'')+'">'+label+'<em><i style="width:'+pct+'%"></i></em><span>'+n+' · '+(current.length?Math.round(pct)+'%':'—')+'</span></button>';
  }).join('')+'</section>').join('')+'</div>';
  [...host.querySelectorAll('button')].forEach((b,i)=>b.onclick=()=>{state.filter=state.filter===labels[i]?'':labels[i];render()});
 }
 function differences(){
  if(!at){host.innerHTML='<div class="empty">这是最早的快照，没有可对比的父提交。</div>';return}
  const changed=model.items.filter(x=>x.status!=='same'),edges=model.links.filter(x=>x.status!=='same');
  host.innerHTML='<div class="feed"><h3>'+esc(short(rows[at-1]))+' → '+esc(short(rows[at]))+'</h3><details '+(hasGraph()?'open':'hidden')+'><summary>已观测调用关系变化 · '+edges.length+'</summary><div id="diffEdges"></div></details><details open><summary>符号变化 · '+changed.length+'</summary><div id="diffFacts"></div></details></div>';
  list($('diffEdges'),edges,l=>badge(l.status)+esc(l.from.name)+' → '+esc(l.to.name)+'<small>'+ref(l)+' · '+esc(loc(l.from))+' → '+esc(loc(l.to))+'</small>',l=>inspectEdge({links:[l]}));
  list($('diffFacts'),changed,x=>badge(x.status)+text(x),symbol);
 }
 let prior;
 function render(){
  if(prior!==semanticMode()){
   prior=semanticMode();state.filter='';
   const activeLayers=Object.entries(layers).filter(([k])=>!(projected()&&['unknown','purity','coverage'].includes(k))&&!(!hasGraph()&&['cycle','coupling'].includes(k)));
   if(!activeLayers.some(([k])=>k===state.layer))state.layer='complex';
   $('layer').innerHTML=activeLayers.map(([k,v])=>'<option value="'+k+'">'+v[0]+'</option>').join('');$('layer').value=state.layer;
   $('modes').children[1].hidden=!hasGraph();if(!hasGraph()&&mode===1)mode=0;
  }
  state.comparable=!at||rows[at-1].semantic?.mode===rows[at].semantic?.mode;
  model=projectSlice(frames,at,state);
  $('only').checked=state.only;$('scopeSearch').value=state.query;$('layer').hidden=mode!==0;
  [...$('modes').children].forEach((b,i)=>{b.className=mode===i?'on':'';b.setAttribute('aria-pressed',String(mode===i))});
  const {groups,items,edges}=model,current=items.filter(x=>x.status!=='removed');
  const changed=items.filter(x=>x.status!=='same').length;
  pick('totals',current.length+' 当前符号 · '+changed+' 变化（含删除）');trail();
  const ctx={groups,edges,layer:layers[state.layer][0],select,inspectEdge,esc};
  host.innerHTML='';host.className='';host.scrollTop=0;
  if(!groups.length) host.innerHTML='<div class="empty">该范围在历史窗口内无符号。</div>';
  else if(mode===0)drawAtlas(host,ctx);
  else if(mode===1)drawEdges(host,{...ctx,groups:groups.filter(g=>g.total||g.removed)});
  else if(mode===2)properties(current);
  else differences();
  $('legend').innerHTML=['低<i></i>高 · '+layers[state.layer][1]+'。灰色无可用值，边框提示变化。面积按窗口内峰值符号数固定。','箭头为已解析调用方向。仅绘制范围内观测到的跨组关系，缺边不代表没有调用；点边查出处，单个符号的上下游见证据栏。','以当前筛选内符号为分母。点条形可联动筛选，点标签 × 取消。未提供的性质不参与分布。','相对第一父提交，仅在有图时展示观测到的调用；改名和移动可能显示为删除及新增。'][mode];
  pick('sourceRef',short(rows[at]));pick('railTitle',['目录 · 模块','文件','符号','符号证据'][state.path.length]);
  if(state.path.length===3&&items.length) symbol(items[0]);
  else if(state.path.length>=2)list(rail,items,x=>badge(x.status)+text(x),x=>select(x.id));
  else list(rail,groups.filter(g=>g.total||g.removed).sort((a,b)=>b.changed-a.changed||b.total-a.total),g=>'<span class="tag">'+g.total+' 符号</span><strong>'+esc(g.label)+'</strong><small>'+g.changed+' 变化 · 新增 '+g.added+' / 删除 '+g.removed+'</small>',g=>select(g.id));
 }
 $('layer').innerHTML=Object.entries(layers).map(([k,v])=>'<option value="'+k+'">'+v[0]+'</option>').join('');
 $('layer').onchange=e=>{state.layer=e.target.value;render()};
 $('bin').onclick=()=>{state.filter='';render()};
 $('scopeSearch').oninput=e=>{state.query=e.target.value;render()};
 $('only').onchange=e=>{state.only=e.target.checked;render()};
 $('scopeReset').onclick=()=>{Object.assign(state,{path:[],only:false,query:'',filter:''});render()};
 [...$('modes').children].forEach((b,i)=>b.onclick=()=>{mode=i;render()});
 let width=host.clientWidth;
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(width!==host.clientWidth){width=host.clientWidth;render()}}).observe(host);
 return render;
}
`;
