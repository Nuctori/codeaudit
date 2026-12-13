import {inspectorClient,inspectorStyle} from './inspector';
import {projectView} from './projection-view';
import {behaviorClient} from './behavior';
export const studioStyle=inspectorStyle+String.raw`
#studio{display:none}body.atlasMode:not([data-screen=brief]) #brief,body.atlasMode:not([data-screen=guide]) #guide,body.atlasMode:not([data-screen=atlas]) #atlas{display:none!important}
body.atlasMode[data-screen=studio] #studio{display:grid;grid-template-columns:145px minmax(0,1fr) clamp(248px,21vw,340px);gap:0;width:100%;max-width:none;margin:0;padding:0;height:calc(100dvh - 58px);min-height:490px;background:#f5f7fa;color:#19354a;overflow:hidden}
body.atlasMode .bar{width:100%;max-width:none;padding:0 18px;height:56px;gap:14px;background:white}body.atlasMode .bar .offline,body.atlasMode .bar #toDesk{display:none!important}body.atlasMode .bar #hintMode{margin-left:auto}body.atlasMode:not([data-screen=studio]) #atlasHome{display:inline-flex!important}body.atlasMode[data-screen=studio] #atlasHome{display:none!important}
#studio *{box-sizing:border-box}#studio button,#studio select,#studio input{font:inherit;font-size:13px;line-height:1.45;min-width:0;max-width:100%;border:1px solid #d9e1e9;border-radius:7px;background:white;color:#274457;padding:7px 10px;cursor:pointer;overflow-wrap:anywhere;text-align:left}#studio button:hover,#studio button[aria-pressed=true]{background:#e2f3ef;border-color:#88c8b6;color:#07594d}#studio button:focus-visible{outline:2px solid #1668aa}#studio section,#studio aside,#studio nav{min-width:0;min-height:0;position:static;box-shadow:none;border:0;border-radius:0;margin:0;max-height:none}
#studio #rail{display:flex;flex-direction:column;align-items:stretch;gap:2px;padding:10px 7px;background:#142e40;overflow:auto}#rail .railHead{font-size:11px;color:#a6c2ce;padding:8px 9px 2px;letter-spacing:2px}#studio #rail button{display:flex;height:auto;min-height:34px;align-items:center;gap:8px;background:transparent;color:#d5e5ed;border-color:transparent;font-size:13px;padding:5px 7px;white-space:nowrap;flex-shrink:0}#rail button svg{width:19px;height:19px;flex:none}#studio #rail button:hover,#studio #rail button[aria-pressed=true]{background:#215967;color:white}#studio #rail button[aria-pressed=true]{box-shadow:inset 3px 0 #60dec0}#rail .sep{margin-top:auto;padding-top:15px;border-top:1px solid #406071}
#studio #board{padding:18px;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto;gap:10px;background:none;overflow:hidden}#studio .studioHead,#studio .controls,#studio .keyline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#studio #board h1{margin:0;font-size:23px;line-height:1.3;letter-spacing:0}#studio .scopeTag{color:#326b6b;font-size:12px;margin-left:auto;background:#dfefef;border-radius:5px;padding:4px 8px}#studio .controls,.studioHead,.keyline{min-width:0}#studio .controls select{max-width:48%}#studio .controls input{width:clamp(120px,18vw,260px);cursor:text}#studio .controls .zoom{display:flex;gap:3px;margin-left:auto}#studio .zoom button{font-size:14px;padding:5px 10px;text-align:center}#studio #surface{min-height:0;position:relative;overflow:hidden;background:white;border:1px solid #dae4ea;border-radius:13px;touch-action:none}#surface>svg{display:block;width:100%;height:100%;cursor:grab;user-select:none;font:13px system-ui,'Microsoft YaHei',sans-serif}#surface>svg:active{cursor:grabbing}#surface [role=button]{cursor:pointer}#surface [role=button]:hover,#surface [role=button]:focus-visible{filter:brightness(.91);outline:none}#surface [role=button]:focus-visible>:first-child,#surface [aria-pressed=true]>:first-child{stroke:#142e40;stroke-width:3}#studio .keyline{min-height:24px;font-size:12px;line-height:1.5;color:#486476}#studio .keyline span{display:inline-flex;gap:5px;align-items:center}#studio .keyline i{width:9px;height:9px;border-radius:3px;display:inline-block}#studio #selection{background:white;border-left:1px solid #dce5eb;padding:18px;overflow:auto;overflow-wrap:anywhere}#studio #selection h2{font-size:18px;line-height:1.35;margin:7px 0 10px}#studio #selection h3{font-size:13px;margin:18px 0 7px}#studio #selection p{font-size:13px;color:#435d70;margin:8px 0;line-height:1.55}#studio #selection small{font-size:12px;color:#587385}#studio #selection button{display:block;margin:5px 0;width:100%}#studio #selection .primary{background:#086c5d;color:white;border-color:#086c5d}#studio #selection .statLine{font-size:13px;border-bottom:1px solid #e8eef2;padding:9px 0;display:flex;justify-content:space-between;gap:8px}#studio #selection .statLine b{font-variant-numeric:tabular-nums;color:#095f56}#studio .noteBox{background:#fff5e9;border-left:3px solid #dc884b;padding:9px}#studio .emptyStudio{position:absolute;inset:20%;display:flex;justify-content:center;align-items:center;text-align:center;font-size:15px;color:#536f80}
@media(max-width:1080px){body.atlasMode[data-screen=studio] #studio{grid-template-columns:116px minmax(0,1fr) 225px}#studio #board,#studio #selection{padding:11px}#studio #rail{padding:12px 5px}#studio #rail button{gap:5px;font-size:13px}#studio .controls select{max-width:60%}}
@media(max-width:820px){body.atlasMode[data-screen=studio] #studio{height:auto;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto;overflow:visible}#studio #rail{flex-direction:row;padding:6px;overflow:auto;gap:3px}#studio #rail button{padding:7px}#rail .railHead,#rail .sep{display:none}#studio #board{grid-template-rows:auto auto clamp(320px,56dvh,610px) auto;padding:9px;gap:7px}#studio #board h1{font-size:19px}#studio #selection{border-top:1px solid #dce5eb;padding:14px}#studio .controls{gap:4px}#studio .controls select{max-width:100%}#studio .controls input{flex:1}body.atlasMode .bar{gap:5px;padding:0 8px;flex-wrap:wrap}body.atlasMode .bar .brand{font-size:15px}}
`;
export const studioMobile=String.raw`
#studio .readingHint{flex:1 0 100%;font-size:13px;line-height:1.5;background:#e4f3f1;color:#214e53;padding:8px 12px;border-radius:7px}#studio #analysisRange{width:100%;background:#234559;color:white;border-color:#476476;flex-shrink:0}#studio #analysisRange option{background:#234559} @media(max-width:820px){#studio #analysisRange{width:130px}}#studio #surface:focus-within{outline:2px solid #3674b8;outline-offset:2px}#studio #surface [role=button]:focus-visible{outline:2px solid #1649ac;outline-offset:2px}#studio #selection{scroll-margin-top:60px}#studio .jumpPane{display:none}
@media(max-width:820px){#studio #surface{touch-action:pan-y}#studio #surface.manual{touch-action:none}#studio #surface>svg{cursor:default}#studio .jumpPane{display:block}#studio #board{grid-template-rows:auto auto clamp(335px,51dvh,440px) auto}#studio .zoom button,#studio #selection button,#studio #rail button{min-height:40px}#studio .controls select{flex:1 1 130px;max-width:100%;min-height:40px}#studio .controls input{min-height:40px;flex:1 1 105px}#studio .controls .zoom{margin-left:0}#studio #selection{padding-bottom:36px}#studio .zoom{flex-wrap:wrap}#studio #selection button{font-size:14px}}
`;
export const studioClient=String.raw`
(()=>{
 const original=d,project=${projectView.toString()};
 const choices={total:'开发全仓',business:'仅业务代码',verification:'验证与测试',editor:'编辑器与工具',runtime:'独立发布配置'};
 let teardown=()=>{};
 function mount(range,chart){
 const d=project(original,range),root=$('studio'),q=d.quality;if(!q)return;
 teardown();root.replaceChildren();root.dataset.range=range;
 const lifecycle=new AbortController(),signal=lifecycle.signal;
 teardown=()=>lifecycle.abort();
 const sym=new Map(d.symbols.map(x=>[x.key,x])),entities=new Map(d.ir.entities.map(x=>[x.id,x]));
 const nameOf=id=>person(entities.get(id)||sym.get(id));
 const editsById=new Map(d.evolution.symbols.map(x=>[x.id,x]));
 const metricMap=new Map(d.scopes.metrics.map(x=>[x.path,x]));
 const legacy=range==='total';
 const rail=el(root,'nav');rail.id='rail';rail.setAttribute('aria-label','图形工作台');el(rail,'div','审计工作台','railHead');
 const board=el(root,'section');board.id='board';const head=el(board,'div',null,'studioHead'),heading=el(head,'h1'),tag=el(head,'span',null,'scopeTag');
 const controls=el(board,'div',null,'controls'),surface=el(board,'div');surface.id='surface';const footer=el(board,'div',null,'keyline');
 const pane=el(root,'aside');pane.id='selection';pane.setAttribute('aria-label','选中对象与证据');
 const r=q.recovery,mods=(r?.modules||[]).slice().sort((a,b)=>b.files.length-a.files.length),owner=new Map(),ids=new Map(),short=p=>p.split('/').at(-1),cut=(v,n=20)=>v.length>n?v.slice(0,n-1)+'…':v;
 const label=m=>m.name.split(' · ')[0]+' #'+(mods.indexOf(m)+1);
 for(const m of mods){ids.set(m.id,m);for(const f of m.files)owner.set(f,m)}
 const links=r?.links||[],scope=choices[range];
 const callset=d.release?.calls??d.edges,refs=d.release?.dependencies??d.dependencies??[];
 const facts=new Map(),incoming=new Map(),outgoing=new Map(),groups=new Map();
 for(const m of mods){incoming.set(m.id,[]);outgoing.set(m.id,[]);groups.set(m.id,[])}
 const pair=(a,b)=>JSON.stringify([a,b]);for(const e of links){incoming.get(e.to).push(e);outgoing.get(e.from).push(e);facts.set(pair(e.from,e.to),[])}
 for(const e of [...callset,...refs]){const a=owner.get(e.from),b=owner.get(e.to);if(a&&b&&a!==b)facts.get(pair(a.id,b.id))?.push(e)}
 const ranked=mods.slice().sort((a,b)=>incoming.get(b.id).length-incoming.get(a.id).length||b.incoming-a.incoming);
 const changes=d.evolution.symbols.slice().filter(x=>x.steps?.length).sort((a,b)=>b.complexityTrend-a.complexityTrend||b.touches-a.touches);
 const growth=new Map(changes.map(x=>[x.id,x])),activity=new Map(d.evolution.files.map(x=>[x.path,x]));
 for(const g of q.regress){const m=owner.get(editsById.get(g.id)?.path);if(m)groups.get(m.id).push(g)}
 const byCaller=new Map();for(const e of d.edges){if(!byCaller.has(e.caller))byCaller.set(e.caller,[]);byCaller.get(e.caller).push(e)}
 const functions=d.symbols.filter(x=>x.kind==='function'&&!x.parseError),entry=q.entry?.file;
 const starts=d.symbols.filter(x=>byCaller.has(x.key)).sort((a,b)=>Number(b.file===entry)-Number(a.file===entry)||byCaller.get(b.key).length-byCaller.get(a.key).length);
 const init=starts.find(x=>x.file===entry&&/(?:^|\.)_Ready$/.test(x.name))||starts[0];
 const titles=['项目结构','模块依赖','调用关系','维护难点','复杂度变化','提交变更','原始依据','循环依赖','执行路径','间接影响','数据读写'];
 const questions=[
  ['项目由哪些部分组成？','按代码之间的实际联系分组，不一定等同于目录或业务划分。箭头指向被使用的一方。','模块恢复'],
  ['哪些模块互相依赖？','从左边一行读向上面一列。橙色格表示两个方向都有关联，不代表同一对函数互调。','依赖矩阵'],
  ['谁调用它，它又调用谁？','左边是上游，右边是下游。橙色回路意味着沿调用可以绕回来，并非每次都会执行。','双向调用图'],
  ['哪些函数值得先读？','越高说明分支越多。橙色说明观察到复杂度净增；改得频繁本身不是质量问题。','圈复杂度与文件变更'],
  ['代码从哪次修改开始变复杂？','每个点是一次可比版本，横向间隔不是天数。点击变化点看对应提交。','函数演化'],
  ['一次提交改了哪些文件？','柱高是变更路径数，不是错误数量。选择一根柱子查看能对照的函数。','首父版本对比'],
  ['这条关系是从哪行得出的？','选择一条记录，核对来源、目标和关系类型。使用常量不等于调用函数。','静态关系证据'],
  ['哪些代码互相绕在一起？','一组中任意两个成员都能沿箭头互相到达。图里的一圈只是一个例子。把整组折叠成一个点，就能看清它与外部的联系。','强连通分量 SCC · 缩点 DAG'],
  ['下一步可能执行到哪里？','每个方块是一段连续执行的代码。左边是可能从哪里来，右边是可能到哪里去。','控制流图 CFG'],
  ['调用它还可能发生什么？','函数可能借别人的代码修改状态、读写文件或获取时间。顺着调用找来源，反向看谁可能受影响。可到达不代表一定发生。','副作用传播'],
  ['谁在修改或读取这个数据？','左侧写入，右侧读取。相同声明可能用于不同对象，图中没有先后顺序。','状态读写']
 ];
 const help=button(head,'ⓘ 怎么读',()=>{hint.hidden=!hint.hidden;help.setAttribute('aria-expanded',String(!hint.hidden))});
 const hint=el(head,'div',null,'readingHint');hint.hidden=true;help.setAttribute('aria-expanded','false');
 const icons=['M4 5h5v5H4zM15 4h5v5h-5zM10 15h5v5h-5zM9 7h6M7 10l5 5 5-6','M3 3h18v18H3zM9 3v18m6 0V3M3 9h18M3 15h18','M3 4h7v5H3zM14 15h7v5h-7zM6 9v8h8M11 14l3 3-3 3','M3 3v18h18M7 14a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0','M3 4v17h18M6 15l4-6 4 3 6-8','M4 20V8m5 12V3m5 17v-7m5 7V6','M16 16l5 5M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0'];
 icons.push('M19 9a8 8 0 1 0 0 6M19 3v6h-6','M12 2v7M4 20v-7l8-4 8 4v7M9 4h6','M4 18h16M6 14l6-8 6 8M12 6v15','M4 5h16v14H4zM4 12h16M9 5v14');
 const teal='#087d70',blue='#3674b8',amber='#cb5b2d',ink='#193549',muted='#608092',light='#e0e9ef';
 let active=0,svg,width,height,view,chosen,marks=[],focusNode,drag,suppress=false,brush=false,points=[];
 const narrow=matchMedia('(max-width:820px)');let pan=false,anchor=null;
 pane.tabIndex=-1;pane.setAttribute('aria-live','polite');
 function jumpPane(){pane.focus({preventScroll:true});pane.scrollIntoView({block:'nearest'})}
 function manualMode(){surface.classList.toggle('manual',pan||active===3&&brush)}
 const state=titles.map(()=>({query:'',offset:0,choice:'',selected:'',view:null}));
 const ns='http://www.w3.org/2000/svg';function shape(parent,type,attrs={},value){const o=document.createElementNS(ns,type);for(const [k,v] of Object.entries(attrs))o.setAttribute(k,String(v));if(value!=null)o.textContent=value;parent.append(o);return o}
 const txt=(parent,x,y,value,color=ink,size=14,anchor='start',weight=450)=>shape(parent,'text',{x,y,fill:color,'font-size':size,'text-anchor':anchor,'font-weight':weight,'pointer-events':'none'},value);
 const rect=(p,x,y,w,h,fill,rx=7)=>shape(p,'rect',{x,y,width:w,height:h,fill,rx});
 function line(x,y,X,Y,color=light,w=1){return shape(svg,'line',{x1:x,y1:y,x2:X,y2:Y,stroke:color,'stroke-width':w})}
 function begin(w=880,h=560){width=w;height=h;surface.replaceChildren();svg=shape(surface,'svg',{viewBox:'0 0 '+w+' '+h,role:'group','aria-label':heading.textContent});view=state[active].view||[0,0,w,h];apply();}
 function apply(){svg.setAttribute('viewBox',view.join(' '));state[active].view=view}
 function legend(...items){footer.replaceChildren();for(const a of items){const row=el(footer,'span');if(Array.isArray(a)){el(row,'i').style.background=a[0];el(row,'span',a[1])}else row.textContent=a}}
 function detail(title,sub){delete pane.dataset.symbol;delete pane.dataset.sha;pane.replaceChildren();pane.scrollTop=0;el(pane,'small',titles[active]+'　/　选中对象');el(pane,'h2',title);if(sub)el(pane,'p',sub)}
 const para=(v,cls)=>el(pane,'p',v,cls),stat=(name,value)=>{const a=el(pane,'div',name,'statLine');el(a,'b',value)},action=(name,fn,primary=false)=>{const b=button(pane,name,fn);if(primary)b.className='primary';return b};
 function empty(reason){begin();el(surface,'div',reason,'emptyStudio');detail('没有可绘制的记录',reason);legend('缺少证据时不补零。')}
 function mark(key,caption,draw,open){const n=shape(svg,'g',{role:'button',tabindex:-1,'aria-label':caption,'data-pick':key});explain.attach(n,['',caption,'']);const pick=()=>{for(const old of marks)old.n.setAttribute('tabindex','-1');n.setAttribute('tabindex','0');chosen?.setAttribute('aria-pressed','false');chosen=n;n.setAttribute('aria-pressed','true');state[active].selected=key;draw()};n.onclick=pick;n.onkeydown=e=>{
   const i=marks.findIndex(m=>m.n===n);
   if(['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();const ix=e.key==='Home'?0:e.key==='End'?marks.length-1:Math.max(0,Math.min(marks.length-1,i+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1)));
    const next=marks[ix];next.pick();next.n.focus({preventScroll:true});return;
   }
   if(e.key==='Enter'||e.key===' '){e.preventDefault();pick();if(active===3&&brush){const at=points[i];if(!anchor){anchor=at;para('已定第一个角，方向键移到对角后再按回车。')}else{selectArea(anchor.cx,anchor.cy,at.cx,at.cy);anchor=null;jumpPane()}}}
  };if(open)n.ondblclick=open;marks.push({key,pick,n});return n}
 function pickDefault(key){(marks.find(x=>x.key===state[active].selected)||marks.find(x=>x.key===key)||marks[0])?.pick()}
 function screen(key){explain.hide();document.body.classList.add('atlasMode');document.body.dataset.screen=key;drawer(false);scrollTo(0,0);if(key==='studio')focusNode?.focus({preventScroll:true})}
 function evidence(fn){if(!legacy){para('完整原始记录按开发全仓存放。请用上方范围切回开发全仓核对，当前范围未变。','noteBox');return}focusNode=chosen;$('toDesk').click();fn();drawer(true)}
 function symbol(key){if(sym.has(key))evidence(()=>locate(key))}
 ${inspectorClient}
 function exact(e){if(pack||!legacy)return inspectCode(e.from,e.line??e.range[0]+1,e.caller);if(e.caller&&legacy)evidence(()=>jump(1,3,'',{edge:e}));else{detail(typesText([e.kind||'CALLS']),scope);para(e.from+':'+(e.line??e.range[0]+1)+':'+(e.column??e.range[1]+1));para('→ '+e.to+(e.targetLine?':'+e.targetLine:''));action('返回图中选择',()=>{if(chosen)chosen.dispatchEvent(new MouseEvent('click',{bubbles:true}))})}}
 function showSites(a){let off=0;const box=el(pane,'div');const more=action('再看 8 处',append);function append(){for(const e of a.slice(off,off+8))button(box,typesText([e.kind||'CALLS'])+' · '+short(e.from)+':'+(e.line??e.range[0]+1)+' → '+short(e.to),()=>exact(e));off+=8;more.hidden=off>=a.length}append()}
 function change(i,choice,selection=''){if(active!==i){brush=false;pan=false}if(choice!==undefined){state[i].choice=choice;state[i].selected=selection;state[i].view=null;state[i].query='';state[i].offset=0}active=i;paint()}
 const rangeMenu=el(rail,'select');rangeMenu.id='analysisRange';rangeMenu.setAttribute('aria-label','分析范围');
 for(const [id,text] of Object.entries(choices)){const option=el(rangeMenu,'option',text);option.value=id;option.disabled=id==='runtime'&&!original.release}
 rangeMenu.value=range;if(original.sourcePack)el(head,'small','含私有代码 · 仅限本地');rangeMenu.onchange=()=>mount(rangeMenu.value,active);
 const menu=titles.map((v,i)=>{const b=button(rail,'',()=>change(i));const icon=shape(b,'svg',{viewBox:'0 0 24 24','aria-hidden':'true'});shape(icon,'path',{d:icons[i],stroke:'currentColor',fill:'none','stroke-width':1.7,'stroke-linejoin':'round','stroke-linecap':'round'});el(b,'span',v);b.dataset.chart=i;b.title=questions[i][0];return b});
 rail.replaceChildren(rangeMenu);for(const [title,indices] of [['看懂项目',[0,1,7]],['读懂代码',[2,8,9,10]],['排查变化',[3,4,5]],['核对',[6]]]){el(rail,'div',title,'railHead');for(const i of indices)rail.append(menu[i])}
 el(rail,'div',null,'sep');if(original.knowledge?.annotations.length)button(rail,'项目知识',()=>inspectCode('',1));if(legacy){for(const [key,v] of [['atlas','目录全景'],['brief','接手问答'],['guide','问题清单']])button(rail,v,()=>screen(key));button(rail,'全部记录 ↗',()=>$('toDesk').click())}else button(rail,'返回全仓记录',()=>mount('total',active));
 function reset(){state[active].selected='';state[active].view=null;state[active].offset=0;paint()}
 function select(items,caption){const b=el(controls,'select');b.setAttribute('aria-label',caption);for(const [k,v] of items)el(b,'option',v).value=k;const st=state[active];if(items.some(x=>x[0]===st.choice))b.value=st.choice;st.choice=b.value;b.onchange=()=>{st.choice=b.value;reset()};return b.value}
 function search(placeholder){const st=state[active],field=el(controls,'input');field.type='search';field.placeholder=placeholder;field.setAttribute('aria-label',placeholder);field.value=st.query;field.oninput=()=>{const pos=field.selectionStart;st.query=field.value;reset();const f=controls.querySelector('input');if(f){f.focus({preventScroll:true});f.setSelectionRange(pos,pos)}};return st.query.trim().toLowerCase()}
 function page(rows,n){const st=state[active];if(st.offset>=rows.length)st.offset=0;if(rows.length>n){const back=button(controls,'‹',()=>{st.offset-=n;st.selected='';st.view=null;paint()});back.disabled=!st.offset;back.setAttribute('aria-label','上一页');el(controls,'small',1+st.offset+'–'+Math.min(st.offset+n,rows.length)+' / '+rows.length);const next=button(controls,'›',()=>{st.offset+=n;st.selected='';st.view=null;paint()});next.disabled=st.offset+n>=rows.length;next.setAttribute('aria-label','下一页')}return rows.slice(st.offset,st.offset+n)}
 function zoom(k,x=.5,y=.5){const [a,b,w,h]=view,s=Math.max(.2,Math.min(2,w*k/width))*width/w;view=[a+w*x*(1-s),b+h*y*(1-s),w*s,h*s];apply()}
 function paint(){anchor=null;manualMode();drag=null;suppress=false;explain.hide();marks=[];points=[];chosen=null;focusNode=null;controls.replaceChildren();pane.replaceChildren();footer.replaceChildren();const [question,meaning,term]=questions[active];heading.textContent=question;hint.textContent=meaning+'　专业名称：'+term;hint.hidden=true;help.setAttribute('aria-expanded','false');help.title=hint.textContent;tag.textContent=active===5?'提交规模为整次提交 · 函数按范围':scope;menu.forEach((b,i)=>b.setAttribute('aria-pressed',String(active===i)));
  [overview,matrix,bilateral,bubbles,historyChart,commits,proofChart,sccView,control,effects,stateGraph][active]();const z=el(controls,'div',null,'zoom');button(z,'−',()=>zoom(1.25));button(z,'＋',()=>zoom(.8));button(z,'复位',()=>{view=[0,0,width,height];apply()});if(narrow.matches){const move=button(z,pan?'结束平移':'平移',()=>{pan=!pan;brush=false;paint();controls.querySelector('[data-pan]')?.focus({preventScroll:true})});move.dataset.pan='';move.setAttribute('aria-pressed',String(pan));button(z,'详情 ↓',jumpPane)}
  if(range==='runtime'&&!d.symbols.length&&[2,3,4,8,9,10].includes(active))empty('本发布快照仅保存了文件关系。请重建发布索引或切换范围，未借用开发符号。');
  surface.setAttribute('aria-label','方向键选图中对象，Tab 前往详情');root.dataset.chart=active;
 }
 const tracked=new Map();for(const x of changes){const m=owner.get(x.path);if(m)tracked.set(m.id,1+(tracked.get(m.id)||0))}
 function moduleInfo(m){
  const ins=incoming.get(m.id).length,outs=outgoing.get(m.id).length;
  const rank=1+ranked.filter(x=>incoming.get(x.id).length>ins).length;
  detail(label(m),ins?'被 '+ins+' 个不同组使用 · 按使用组数排第 '+rank+'（# 是编号）':'未见其他组直接使用，不据此判断是否废弃。');
  stat('文件 / 对外依赖组',m.files.length+' / '+outs);
  const growthRows=groups.get(m.id).slice().sort((a,b)=>b.growth-a.growth||b.depth-a.depth);
  if(growthRows.length){
   const g=growthRows[0],x=growth.get(g.id),f=sym.get(g.id),first=x.steps[0],last=x.steps.at(-1);
   const value=g.growth>0?'复杂度 '+first.before+' → '+last.after:'嵌套 '+first.nestingBefore+' → '+last.nestingAfter;
   el(pane,'h3','本组先看 · '+growthRows.length+' 个函数仍有增长');
   const next=action(x.name+'　'+value,()=>change(4,x.id),true);next.dataset.priority=x.id;inspectButton(x.path,f?.line,x.id);
   el(pane,'small',short(x.path)+(f?':'+f.line:'')+' · 按复杂度净增、嵌套增量排序');
  }else para(tracked.has(m.id)?'有连续历史的函数中未见净增长。':'本组缺少可比函数历史，不判断增长。');
  if(state[0].choice!==m.id||active!==0)action('以此为中心',()=>change(0,m.id),true);action('展开所在矩阵',()=>{state[1].offset=Math.floor(mods.indexOf(m)/12)*12;state[1].choice='matrix';state[1].query='';state[1].selected='';state[1].view=null;change(1)});
  const paths=el(pane,'details');el(paths,'summary','查看组内源码 · '+m.files.length+' 文件');paths.ontoggle=()=>{if(paths.open&&paths.children.length===1)for(const path of m.files)button(paths,path,()=>inspectCode(path,1))};
  el(pane,'h3','跨组连接 · 不同文件对');const a=[...incoming.get(m.id),...outgoing.get(m.id)].sort((a,b)=>b.edges-a.edges);let off=0;const box=el(pane,'div'),next=action('更多连接',add);function add(){for(const e of a.slice(off,off+6))button(box,(e.from===m.id?'→ '+label(ids.get(e.to)):'← '+label(ids.get(e.from)))+' · '+e.edges,()=>edgeInfo(e,m));off+=6;next.hidden=off>=a.length}add();
 }
 function edgeInfo(e,m){const sites=facts.get(pair(e.from,e.to))||[];detail(label(ids.get(e.from))+' → '+label(ids.get(e.to)),e.edges+' 对文件 · '+sites.length+' 个位置');action('← 返回模块',()=>moduleInfo(m));showSites(sites)}
 function compactOverview(center){
  begin(320,370);
  const a=incoming.get(center.id).slice().sort((x,y)=>y.edges-x.edges),b=outgoing.get(center.id).slice().sort((x,y)=>y.edges-x.edges);
  function band(items,top){const y=top?35:275,color=top?blue:teal;
   txt(svg,160,y-10,(top?'使用它的 ':'它依赖的 ')+items.length+' 组 · 显示前两组',color,15,'middle',650);
   items.slice(0,2).forEach((e,i)=>{const m=ids.get(top?e.from:e.to),x=i*156+6;const g=mark('mini'+top+i,m.name,()=>moduleInfo(m));rect(g,x,y,150,55,top?'#e3effe':'#def4ee');txt(g,x+75,y+22,cut(label(m),15),ink,14,'middle',650);txt(g,x+75,y+43,e.edges+' 对文件',color,13,'middle');
    const p=top?'M'+(x+75)+' 90 L'+(x+75)+' 129':'M'+(x+75)+' 215 L'+(x+75)+' 247';shape(svg,'path',{d:p,fill:'none',stroke:color,'stroke-width':2});txt(svg,x+75,top?131:248,'▼',color,12,'middle')});
  }
  band(a,true);band(b,false);const c=mark('center',center.name,()=>moduleInfo(center));rect(c,30,133,260,82,'#15394d',12);txt(c,160,165,cut(label(center),25),'white',17,'middle',700);txt(c,160,193,center.files.length+' 文件 · '+a.length+' 组使用它','#adede1',14,'middle');
  txt(svg,160,355,'箭头向下 · 点模块后选「详情」',muted,14,'middle');pickDefault('center');legend('默认上下滑动页面，打开平移后可拖图。')
 }
 function overview(){if(!mods.length)return empty('没有可核验的跨文件关系。请打开技术债地图查看语法复杂度。');const filter=search('搜索模块或文件');const hit=ranked.filter(m=>!filter||[m.name,...m.files].some(x=>x.toLowerCase().includes(filter)));if(!hit.length)return empty('没有匹配模块');const st=state[0];if(!hit.some(m=>m.id===st.choice))st.choice=hit[0].id;const center=ids.get(select(hit.map(x=>[x.id,label(x)]),'中心模块'));
  if(narrow.matches)return compactOverview(center);
  begin(900,600);const left=incoming.get(center.id).slice().sort((a,b)=>b.edges-a.edges),right=outgoing.get(center.id).slice().sort((a,b)=>b.edges-a.edges);const peak=Math.max(1,left[0]?.edges||0,right[0]?.edges||0);
  const defs=shape(svg,'defs');for(const [k,c] of [['in',blue],['out',teal]]){const marker=shape(defs,'marker',{id:'viz'+k,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:10,markerHeight:10,orient:'auto',markerUnits:'userSpaceOnUse'});shape(marker,'path',{d:'M0 0 L10 5 L0 10Z',fill:c})}
  txt(svg,30,37,'谁在使用它  /  '+left.length,blue,16,'start',700);txt(svg,450,37,left.length&&left.length===incoming.get(ranked[0].id).length?'使用范围最广 · 非启动顺序':'所选模块 · 非启动顺序',muted,14,'middle');txt(svg,870,37,'它依赖谁  /  '+right.length,teal,16,'end',700);
  function side(rows,input){const color=input?blue:teal,visible=rows.slice(0,6),x=input?26:669;visible.forEach((e,i)=>{const y=303+(i-(visible.length-1)/2)*82,m=ids.get(input?e.from:e.to),port=303+(i-(visible.length-1)/2)*17;
   const path=input?'M231 '+y+' C290 '+y+' 280 '+port+' 338 '+port:'M562 '+port+' C620 '+port+' 612 '+y+' 668 '+y;
   const edge=mark('line'+input+i,label(ids.get(e.from))+' → '+label(ids.get(e.to))+' · '+e.edges+' 对文件',()=>edgeInfo(e,center));shape(edge,'path',{d:path,fill:'none',stroke:color,opacity:.65,'stroke-width':1+6*Math.sqrt(e.edges/peak),'marker-end':'url(#viz'+(input?'in':'out')+')'});shape(edge,'path',{d:path,stroke:'transparent','stroke-width':16,fill:'none'});
   const g=mark('node'+input+i,m.name,()=>moduleInfo(m),()=>change(0,m.id));rect(g,x,y-30,205,60,input?'#e8f2ff':'#def4ee',10);txt(g,x+12,y-4,cut(label(m),19),ink,15,'start',650);txt(g,x+12,y+17,e.edges+' 对文件',color,13);if(groups.get(m.id).length)shape(g,'circle',{cx:x+188,cy:y+13,r:5,fill:amber});
  });if(!rows.length)txt(svg,x+100,300,'未观察到连接',muted,15,'middle')}
  side(left,true);side(right,false);const g=mark('center',center.name,()=>moduleInfo(center));rect(g,338,236,224,134,'#13394c',16);txt(g,450,276,cut(label(center),19),'white',18,'middle',700);txt(g,450,308,center.files.length+' 文件 · '+center.directories.length+' 目录','#b7ddd9',14,'middle');txt(g,450,341,left.length+' 组调入    /    '+right.length+' 组调出','#fff',15,'middle',600);
  txt(svg,450,572,q.entry?.file?'主场景：'+short(q.entry.scene)+' → '+short(q.entry.file):q.entry?.status==='failed'?'入口核验失败，未据此推断启动顺序':'没有已核验启动配置 · 线宽表示不同文件对数',muted,14,'middle');pickDefault('center');legend([blue,'上游'],[teal,'下游'],[amber,'组内存在净增长'],'每侧最多 6 组 · 选线看证据，双击节点换中心')
 }
 function matrix(){const mode=select([['matrix','模块依赖矩阵'],['calls','方法调用环'],['all','多关系环']],'图形');if(!r)return empty('没有关系索引');if(mode!=='matrix')return cycleMap(r.cycles[mode]);
  const term=search('模块筛选');const rows=page(mods.filter(m=>label(m).toLowerCase().includes(term)),12);if(!rows.length)return empty('没有匹配模块');begin(820,650);const n=rows.length,size=Math.min(45,510/n),peak=links.reduce((p,e)=>Math.max(p,e.edges),1),map=new Map(links.map(e=>[pair(e.from,e.to),e]));let best=0,key;
  rows.forEach((a,i)=>{const y=65+i*size;txt(svg,206,y+size*.64,cut(label(a),22),ink,14,'end');txt(svg,218+(i+.5)*size,49,'#'+(mods.indexOf(a)+1),muted,13,'middle');rows.forEach((b,j)=>{const e=map.get(pair(a.id,b.id)),x=218+j*size,other=map.has(pair(b.id,a.id));if(i===j||!e){rect(svg,x,y,size-3,size-3,i===j?'#cddae4':'#f1f5f7',4);return}const id=i+':'+j;if(e.edges>best){key=id;best=e.edges}const g=mark(id,label(a)+' → '+label(b)+' · '+e.edges,()=>edgeInfo(e,a));const f=Math.log1p(e.edges)/Math.log1p(peak);rect(g,x,y,size-3,size-3,other?'hsl(27 78% '+(93-51*f)+'%)':'hsl(172 61% '+(93-60*f)+'%)',4);txt(g,x+size*.46,y+size*.6,e.edges,f>.66?'white':ink,13,'middle',650)})});
  txt(svg,215,628,'从左侧行读到顶部列 · 数字是不同文件对数',muted,15);pickDefault(key);if(!marks.length)detail('本页未见跨组连接','换页或从模块协作查看跨页连接。');legend([teal,'单向'],[amber,'双向'],['#cddae4','组内不计'],'仅当前页模块之间 · 点格子看来源')
 }
 function cycleMap(cycles){if(!cycles.length)return empty('未观察到多文件环组');const st=state[active],picker=el(controls,'select');picker.setAttribute('aria-label','强连通组');cycles.forEach((c,i)=>el(picker,'option','环组 '+(i+1)+' · '+c.size+' 文件').value=i);picker.selectedIndex=Math.min(st[st.choice]||0,cycles.length-1);picker.onchange=()=>{st[st.choice]=picker.selectedIndex;reset()};const c=cycles[picker.selectedIndex];begin(900,590);const n=c.steps.length,N=Math.min(10,n);txt(svg,450,35,c.size+' 个成员文件 · '+c.internal+' 对有向连接',ink,17,'middle',650);
  const coords=Array.from({length:N},(_,i)=>{const a=2*Math.PI*i/N-Math.PI/2;return [450+310*Math.cos(a),298+211*Math.sin(a)]});
  const defs=shape(svg,'defs'),marker=shape(defs,'marker',{id:'loopArrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto'});shape(marker,'path',{d:'M0 0 L10 5 L0 10Z',fill:teal});
  for(let i=0;i<N;i++){
   if(i===N-1&&n>N)break;
   const [x,y]=coords[i],[X,Y]=coords[(i+1)%N],dx=X-x,dy=Y-y,ratio=Math.min(.46,1/Math.max(Math.abs(dx)/100,Math.abs(dy)/37)),bend=N===2?(i===0?-210:210):0;
   shape(svg,'path',{d:'M'+x+' '+y+' Q'+((x+X)/2+bend)+' '+((y+Y)/2)+' '+(X-dx*ratio+(N===2?bend*.32:0))+' '+(Y-dy*ratio),fill:'none',stroke:teal,'stroke-width':3,'marker-end':'url(#loopArrow)'});
   if(N<=5)txt(svg,(x+X)/2+bend*.71,(y+Y)/2-9,cut(typesText(c.steps[i].kinds),12),teal,14,'middle',600);
  }
  c.steps.slice(0,N).forEach((e,i)=>{const [x,y]=coords[i];const g=mark('step'+i,e.from+' → '+e.to,()=>{detail(short(e.from)+' → '+short(e.to),typesText(e.kinds));para(e.from);para('→ '+e.to);memberList(c);inspectButton(e.from,1);const sites=[...callset,...(state[active].choice==='all'?refs:[])].filter(x=>x.from===e.from&&x.to===e.to);showSites(sites)});rect(g,x-98,y-31,196,62,'#dff3ed',10);txt(g,x,y-3,cut(short(e.from),22),ink,14,'middle',650);txt(g,x,y+18,(i+1)+' / '+n+' · '+cut(typesText(e.kinds),13),muted,12,'middle')});
  txt(svg,450,566,n>N?'仅展示前 10 跳 · 完整路径见问题清单':'这条闭合路径共 '+n+' 跳，点节点看它指向谁',teal,16,'middle',650);pickDefault();legend('每个强连通组展示一条闭合路径，不等于函数递归')
 }
 ${behaviorClient}
 function axes(xTitle,yTitle,top,bottom,left,right,maxY){const yOf=v=>bottom-(bottom-top)*v/maxY;for(let i=0;i<=4;i++){const y=yOf(maxY*i/4);line(left,y,right,y);txt(svg,left-12,y+4,fmt(maxY*i/4),muted,13,'end')}txt(svg,left,top-23,yTitle,muted);txt(svg,right,bottom+49,xTitle,muted,14,'end');return yOf}
 function bubbles(){const term=search('搜索函数或文件');const data=functions.filter(x=>x.complexity!=null&&(!term||(x.name+' '+x.file).toLowerCase().includes(term))).sort((a,b)=>b.complexity-a.complexity);if(!data.length)return empty('未找到可测函数');const a=page(data,420),has=d.commits.length>0;const axis=x=>has?activity.get(x.file)?.touches:x.nesting;const maxX=a.reduce((n,x)=>Math.max(n,axis(x)||0),1),maxY=Math.ceil(a[0].complexity/4)*4||4;begin();const yOf=axes(has?'文件涉及的提交数 →':'嵌套层数 →','圈复杂度 ↑',64,484,102,822,maxY);
  for(let i=0;i<=4;i++)txt(svg,144+i*165,508,fmt(maxX*i/4),muted,13,'middle');if(has)txt(svg,105,508,'未知',muted,12,'middle');
  const brushBtn=button(controls,brush?'退出框选':'框选',()=>{brush=!brush;pan=false;paint();const target=chosen||controls.querySelector('button');target?.focus({preventScroll:true})});brushBtn.setAttribute('aria-pressed',String(brush));
  function show(x){detail(x.name,x.file+':'+x.line);pane.dataset.symbol=x.key;stat('圈复杂度',x.complexity);stat('嵌套',fmt(x.nesting));stat('文件变更',fmt(activity.get(x.file)?.touches));const y=growth.get(x.key);stat('复杂度净变化',fmt(y?.complexityTrend));stat('文件调用方',fmt(metricMap.get(x.file)?.[q.focus+'FanIn']));inspectButton(x.file,x.line,x.key);if(y)action('查看演化曲线',()=>change(4,x.key),true);linksTo(x)}
  const buckets=new Map();for(const x of a){const key=JSON.stringify([axis(x),x.complexity]);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(x)}
  function trendOrder(v){const n=growth.get(v.key)?.complexityTrend;return n>0?0:n<0?1:2}
  for(const xs of buckets.values()){
   xs.sort((a,b)=>trendOrder(a)-trendOrder(b)||Math.abs(growth.get(b.key)?.complexityTrend||0)-Math.abs(growth.get(a.key)?.complexityTrend||0));
   const x=xs[0],cx=axis(x)==null?105:144+660*axis(x)/maxX,cy=yOf(x.complexity);const values=xs.map(v=>growth.get(v.key)?.complexityTrend),color=values.some(v=>v>0)?amber:values.some(v=>v<0)?teal:'#799ab8';const radius=5+Math.min(14,Math.sqrt(metricMap.get(x.file)?.[q.focus+'FanIn']||0));const g=mark(x.key,x.name+' · 复杂度 '+x.complexity+' · 同坐标 '+xs.length+' 项',()=>{show(x);if(xs.length>1){el(pane,'h3','同坐标 '+xs.length+' 项');for(const v of xs)action(v.name+' · Δ '+fmt(growth.get(v.key)?.complexityTrend),()=>show(v))}},()=>symbol(x.key));shape(g,'circle',{cx,cy,r:radius,fill:color,'fill-opacity':.79,stroke:'white'});points.push({cx,cy,xs,show});if(xs.includes(a[0]))txt(g,cx>570?cx-radius-6:cx+radius+6,cy-3,cut(x.name,32),ink,14,cx>570?'end':'start',600)}pickDefault();legend([amber,'含净增长'],[teal,'含下降且无增长'],['#799ab8','持平或未知'],brush?'拖出矩形，或方向键选点、回车确定两个对角。':'同点优先显示增长最大者 · 半径按代表文件的调用方数')
 }
 function historyChart(){const term=search('函数、路径或提交');const hits=changes.filter(x=>!term||(x.name+x.path+x.steps.map(v=>d.commits[v.at].sha).join(' ')).toLowerCase().includes(term));if(!hits.length)return empty(d.commits.length?'没有匹配的可比函数版本':'此快照没有 Git 对比，无法绘制函数变化。');const key=select(hits.map(x=>[x.id,x.name+' · '+(x.complexityTrend>0?'+':'')+x.complexityTrend]),'函数');const x=editsById.get(key),arr=x.steps,series=[arr[0].before,...arr.map(e=>e.after)],max=Math.max(4,Math.ceil(Math.max(...series)/4)*4);begin();const yOf=axes('按函数变更顺序 →','复杂度',90,460,82,836,max);txt(svg,82,36,cut(x.name,61),ink,20,'start',650);let last;const retained=q.regress.find(g=>g.id===key)?.retained||[];
  series.forEach((v,i)=>{const e=arr[i-1],delta=e?e.after-e.before:0,c=delta>0?amber:delta<0?teal:blue,X=112+690*i/arr.length,Y=yOf(v);if(last)line(last.X,last.Y,X,Y,c,3);last={X,Y};const g=mark('rev'+i,(e?d.commits[e.at].sha.slice(0,10):'可比起点')+' · '+v,()=>{detail(x.name,x.path);pane.dataset.symbol=x.id;stat('复杂度',e?e.before+' → '+e.after:v);if(e){const rev=d.commits[e.at];pane.dataset.sha=rev.sha;stat('嵌套',e.nestingBefore+' → '+e.nestingAfter);stat('仍保留的增量',retained.find(t=>t.at===e.at)?.points||0);para(rev.date.slice(0,10)+' · '+rev.sha);action('查看本次提交',()=>change(5,String(e.at)),true)}if(x.partial)para('只覆盖可核验的连续后缀。','noteBox');inspectButton(x.path,sym.get(x.id)?.line,x.id,e&&d.commits[e.at].sha);action('打开当前函数',()=>symbol(x.id))});if(e)g.dataset.sha=d.commits[e.at].sha;shape(g,'circle',{cx:X,cy:Y,r:7,fill:c});if(i%Math.ceil(series.length/8)===0||i===arr.length){txt(g,X,Y-18,String(v)+(delta?' ('+(delta>0?'+':'')+delta+')':''),c,15,'middle',650);txt(g,X,482,e?d.commits[e.at].sha.slice(0,7):'起点',muted,12,'middle')}});pickDefault('rev'+(arr.findIndex(e=>e.after-e.before===Math.max(...arr.map(t=>t.after-t.before)))+1));legend([amber,'增加'],[teal,'下降'],[blue,'持平或基线'],'等距表示修改顺序，不是时间跨度')
 }
 function commits(){if(!d.commits.length)return empty('此快照没有提交历史，不能展示提交影响。');const term=search('搜索提交或日期');const all=d.commits.map((c,i)=>({...c,i})).filter(x=>(x.sha+x.date).includes(term));if(!all.length)return empty('没有匹配提交');const st=state[5];if(st.choice&&st.selected===''){const ix=all.findIndex(c=>String(c.i)===st.choice);if(ix>=0){st.offset=Math.floor(ix/100)*100;st.selected=st.choice}st.choice=''}const a=page(all,100),max=Math.max(4,Math.ceil(a.reduce((n,c)=>Math.max(n,c.count),0)/4)*4);begin();const yOf=axes('提交顺序 →','变更路径数',68,460,72,840,max);const w=755/a.length,delta=new Map();for(const row of changes)for(const e of row.steps){if(!delta.has(e.at))delta.set(e.at,[]);delta.get(e.at).push({row,e})}
  a.forEach((c,j)=>{const x=78+j*w,items=delta.get(c.i)||[],h=460-yOf(c.count),color=items.some(v=>v.e.after>v.e.before)?amber:blue;const g=mark(String(c.i),c.sha.slice(0,10)+' · '+c.count+' 路径',()=>{detail(c.sha.slice(0,12),c.date.slice(0,10));pane.dataset.sha=c.sha;stat('变更路径',c.count);stat('可追踪函数',items.length);action('打开完整提交记录',()=>evidence(()=>jump(5,0,c.sha)),true);for(const {row,e} of items.sort((a,b)=>b.e.after-b.e.before-(a.e.after-a.e.before)))action(row.name+' · '+e.before+' → '+e.after,()=>change(4,row.id,'rev'+(row.steps.indexOf(e)+1))).dataset.symbol=row.id;if(!items.length)para('未取得可比函数，不表示没有变化。');const patches=pack?.diffs.filter(v=>v.sha===c.sha&&allowed.has(v.path))||[];if(patches.length){el(pane,'h3','已附文件差异 · '+patches.length);for(const v of patches)action(v.path,()=>inspectCode(v.path,1,undefined,c.sha)).dataset.patch=c.sha}else if(pack)para('本次提交没有匹配的已打包差异。')});g.dataset.sha=c.sha;g.dataset.functions=items.length;rect(g,x,460-h,Math.max(2,Math.min(60,w-2)),h,color,2);rect(g,x,460-Math.max(28,h),Math.min(w,62),Math.max(28,h),'transparent',0);if(j%Math.ceil(a.length/6)===0)txt(g,x,482,c.date.slice(5,10),muted,12)});pickDefault(st.selected||String(a.at(-1).i));legend([amber,'含复杂度增加'],[blue,'其他提交'],'柱高为路径数，不代表质量')
 }
 function proofChart(){const term=search('文件名或路径');const filter=select([['*','全部关系'],['CALLS','方法调用'],...[...new Set((d.dependencies||[]).map(e=>e.kind))].sort().map(k=>[k,typesText([k])])],'关系类型');const data=[];for(const e of [...d.edges,...(d.dependencies||[])]){if(filter!=='*'&&filter!==(e.kind||'CALLS'))continue;if(term&&!(e.from+' '+e.to).toLowerCase().includes(term))continue;data.push(e)}if(!data.length)return empty('没有匹配的已核验关系。');const rows=page(data,8);begin(920,570);txt(svg,34,39,'引用方',muted);txt(svg,460,39,'关系',muted,14,'middle');txt(svg,610,39,'提供方',muted);
  rows.forEach((e,i)=>{const y=65+61*i,k=e.kind||'CALLS',c=k==='CALLS'?blue:teal,from=e.caller?nameOf(e.caller):short(e.from),to=e.callee?nameOf(e.callee):short(e.to),at=e.line??e.range[0]+1;const g=mark('proof'+i,from+' → '+to,()=>{detail(typesText([k]),from+' → '+to);para(e.from+':'+at);para('→ '+e.to+(e.targetLine?':'+e.targetLine:''));if(e.caller){action('查看原始调用',()=>exact(e),true);action('展开调用链',()=>change(2,e.caller))}else action('查看来源文件',()=>evidence(()=>jump(1,0,'',{path:e.from})));inspectButton(e.from,at,e.caller);stat('证据类型',e.caller?'SCIP':'Roslyn')});rect(g,25,y,870,52,i%2?'#f4f8fb':'#eaf2f6');txt(g,38,y+22,cut(from,31),ink,14,'start',600);txt(g,38,y+41,cut(short(e.from),29)+':'+at,muted,12);txt(g,460,y+31,'── '+typesText([k])+' →',c,15,'middle',650);txt(g,603,y+30,cut(to,30),ink,14,'start',600)});pickDefault();legend([blue,'方法调用'],[teal,'编译期静态引用'],'按来源位置逐条显示')
 }
 function selectArea(x1,y1,x2,y2){const selected=points.filter(v=>(v.cx-x1)*(v.cx-x2)<=0&&(v.cy-y1)*(v.cy-y2)<=0);detail('框选结果',selected.reduce((n,v)=>n+v.xs.length,0)+' 个函数');for(const v of selected)for(const x of v.xs){const row=action(x.name+' · '+x.complexity,()=>{v.show(x);pane.querySelector('button')?.focus()});row.dataset.key=x.key}}
 const coords=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
 surface.addEventListener('wheel',e=>{if(!svg||narrow.matches&&!surface.classList.contains('manual'))return;e.preventDefault();const p=coords(e);zoom(e.deltaY>0?1.15:1/1.15,(p.x-view[0])/view[2],(p.y-view[1])/view[3])},{passive:false});
 surface.onpointerdown=e=>{if(e.button!==0||!svg||narrow.matches&&e.pointerType==='touch'&&!surface.classList.contains('manual'))return;suppress=false;drag={p:coords(e),id:e.pointerId,x:e.clientX,y:e.clientY,box:null}};
 surface.onpointermove=e=>{if(!drag||e.pointerId!==drag.id)return;if(!suppress&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;suppress=true;surface.setPointerCapture(e.pointerId);const p=coords(e);if(active===3&&brush){drag.box?.remove();drag.box=rect(svg,Math.min(p.x,drag.p.x),Math.min(p.y,drag.p.y),Math.abs(p.x-drag.p.x),Math.abs(p.y-drag.p.y),'#427eda33',1);drag.box.setAttribute('stroke',blue)}else{view=[view[0]+drag.p.x-p.x,view[1]+drag.p.y-p.y,view[2],view[3]];apply()}};
 surface.onpointerup=e=>{if(drag?.box){const p=coords(e),a=drag.p;drag.box.remove();selectArea(a.x,a.y,p.x,p.y)}drag=null};surface.onpointercancel=()=>{drag?.box?.remove();drag=null;suppress=false};surface.addEventListener('click',e=>{if(suppress&&e.detail){e.stopImmediatePropagation();suppress=false}},true);
 document.addEventListener('keydown',e=>{if(e.defaultPrevented)return;if(e.key==='Escape'&&document.body.dataset.screen==='studio'&&document.body.classList.contains('atlasMode')){chosen?.setAttribute('aria-pressed','false');chosen=null;anchor=null;state[active].selected='';detail('选择一个图形','点击节点、连线或数据点查看证据。')}},{signal});
 $('atlasHome').onclick=()=>screen('studio');$('atlasHome').textContent='← 图形工作台';document.querySelector('.brand').onclick=e=>{e.preventDefault();screen('studio')};
 document.addEventListener('click',e=>{const b=e.target.closest?.('button');if(!b||!document.body.classList.contains('atlasMode'))return;const text=b.textContent;if(b.closest('#brief,#guide')&&/看架构|查看架构/.test(text))screen('atlas');else if(b.closest('#brief')&&(/查技术证据/.test(text)||b.closest('#moduleAnswer,#directAnswer')&&/全部文件|逐边查看|提交对比|逐提交|全部净增长|引用候选|展开方法群/.test(text)))screen('guide')},{capture:true,signal});
 narrow.addEventListener('change',()=>{pan=false;brush=false;for(const st of state)st.view=null;paint()},{signal});
 active=chart??(mods.length?0:3);screen('studio');paint();root.dataset.ready='true';
 }
 mount('total');
})();
`;
