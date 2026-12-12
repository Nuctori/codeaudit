import {semanticRuntime} from './semantic';
import {reviewHtml,reviewCss,reviewRuntime} from './review';
import {atlasCss,atlasRuntime} from './atlas';
import {edgesCss,edgesRuntime} from './edges';
import {sliceRuntime} from './slice';
import {explorerHtml,explorerCss,explorerRuntime} from './explorer';
// The document and chart runtime are deliberately self-contained for file:// use.
export function page(data:string){return `<!doctype html><html lang="zh-CN"><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>CodeAudit · 项目体检</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#1d3344;background:#f3f6f8;font:14px/1.5 system-ui,'Microsoft Yahei',sans-serif;--pos:#007966;--neg:#bd432d;--muted:#586e81;--line:#dae3e9}button,select,input{font:inherit;color:inherit}button,select{cursor:pointer;border:1px solid var(--line);background:white;border-radius:8px;padding:7px 12px}button:hover,button:focus-visible,select:focus-visible{outline:2px solid #2a9f92;outline-offset:1px}header{background:#102b3a;color:white}header>div,main{max-width:1520px;margin:auto;padding:0 3vw}header>div,.row,.tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header>div{min-height:60px;padding-block:8px}header b{letter-spacing:.5px;font-size:18px}header b:before{content:'◩';color:#61e0c3;margin-right:9px}header button{background:#203e4f;border-color:#4b6675;color:white}.push{margin-left:auto}main{padding-block:18px 48px}h1,h2,p{margin:0}h1{font-size:23px;letter-spacing:-.5px}h2{font-size:16px}small,.muted{color:var(--muted);font-size:12px}.panel,.card{background:white;border:1px solid var(--line);border-radius:13px;padding:15px 18px;min-width:0}.panel{margin-top:12px}.cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:12px}.card{text-align:left;padding:12px 15px;position:relative}.card strong{font:600 25px/1.3 ui-monospace,Consolas,monospace}.card .row{gap:5px}.card svg{width:39%;max-width:140px;height:35px;margin-left:auto}.card.on,.on{border-color:#008378;background:#effbf8}.bad{color:var(--neg)}.good{color:var(--pos)}.tag{padding:2px 7px;border-radius:5px;background:#eaf0f5;font-size:12px;font-weight:600}.tag.bad{background:#ffebe6}.tag.good{background:#ddf6ef}.timeline{display:flex;gap:3px;margin:12px 0 4px}.tick{position:relative;flex:1;padding:0;height:58px;min-width:0;background:linear-gradient(transparent 49%,#cfdce4 49%,#cfdce4 51%,transparent 51%);border:0;border-radius:4px}.tick i{position:absolute;left:17%;width:66%;bottom:50%;background:#e17151;border-radius:3px 3px 0 0}.tick i+b{position:absolute;left:17%;width:66%;top:50%;background:#239888;border-radius:0 0 3px 3px}.tick.on{background-color:#e7f2fa;outline:2px solid #245978}.tick.zero:after{content:'';position:absolute;background:#98afbd;width:6px;height:6px;border-radius:50%;top:calc(50% - 3px);left:calc(50% - 3px)}.split{display:grid;grid-template-columns:1fr 1fr;gap:12px}.cut{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}.subject{flex:1;min-width:100px;font-size:15px}.mono{font-family:Consolas,monospace}.line{display:flex;align-items:center;gap:9px;padding:8px 0;border-top:1px solid #edf1f4}.line:first-child{border:0}.list{max-height:340px;overflow:auto;margin-top:9px;overflow-wrap:anywhere}.line>div{min-width:0;flex:1}.bar{height:8px;background:#eaf0f3;border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;background:#347c92}.map{width:100%;text-align:left;border:0;padding:8px;border-radius:5px}.map .bar{margin-top:5px}.map.on .bar i{background:#0a907b}.map:hover{background:#edf7f8}select{max-width:100%}.tools{margin-top:13px}.note{padding:10px 0 0;overflow-wrap:anywhere}.focus{font-weight:600}.focus:hover{text-decoration:underline}details summary{cursor:pointer}dialog{width:96vw;max-width:none;height:94vh;max-height:none;border:none;border-radius:12px;padding:12px}dialog::backdrop{background:#0d2437aa}iframe{width:100%;height:calc(100% - 48px);border:0}.trend{display:flex;gap:3px;align-items:end;height:74px;margin:12px 0 5px}.trend button{flex:1;min-width:0;padding:0;border-radius:3px 3px 0 0;background:#7a9db3;border:0}.trend .on{background:#00796c}.trend button.missing{background:transparent;border:1px dashed #6a8090}.tools input{min-width:100px;border:1px solid var(--line);border-radius:7px;padding:7px;width:190px}.legend{display:flex;gap:12px;flex-wrap:wrap}.legend span{white-space:nowrap}footer{margin-top:15px}#headline{overflow-wrap:anywhere}button:disabled{opacity:.38;cursor:default}button:disabled:hover{outline:none}@media(max-width:950px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.split{grid-template-columns:1fr}.panel{padding:12px}h1{font-size:20px}}@media(max-width:550px){header .muted{display:none}.card{padding:9px}.card svg{width:100%;max-width:none;height:24px}.card strong{font-size:20px}.card .row{font-size:12px}.timeline,.trend{gap:1px}.tools{gap:6px}.tools input{width:100%}.subject{flex-basis:100%;white-space:normal;overflow-wrap:anywhere}.row{gap:6px}.cards{gap:6px}header button{font-size:12px}h2{font-size:15px}}
${atlasCss}\n${edgesCss}\n${explorerCss}
${reviewCss}
#capabilities{padding:10px 14px;border-left:4px solid #258383;overflow-wrap:anywhere;font-size:13px;color:#345468} [hidden]{display:none!important}
</style>
<header><div><b>CodeAudit</b><span style="color:#b8d4dc"> / 项目体检</span><span id="name" class="cut"></span><button id="evo" class="push" hidden>文件演化与共同变化 ↗</button><button class="push" id="open">最新快照 · 深度报告 ↗</button></div></header>
<main><div class="row"><h1 id="headline"></h1><b class="bad" id="warnings"></b><span id="scope" class="push muted"></span></div>
<section class="panel" id="capabilities"></section>
<section class="panel"><div class="row"><button id="prev" aria-label="上一次提交">←</button><button id="next" aria-label="下一次提交">→</button><b id="sha" class="mono"></b><small id="date"></small><b class="subject cut" id="subject"></b><button id="latest">回到最新</button></div>
<div id="timeline" class="timeline"></div><div class="row muted"><span id="start"></span><div class="legend push"><span class="bad">↑ 新增信号</span><span class="good">↓ 消失信号</span><span>· 无变化</span></div><span id="end" class="push"></span></div><div id="delta" class="row note"></div></section>
${reviewHtml}
${explorerHtml}
<div class="tools"><h2>项目指标 · 全库</h2><small>相对父提交 · 折线为窗口走势，圆点为所选提交</small><button id="expand" class="push"></button></div><div class="cards" id="cards"></div>
<div class="split"><section class="panel"><div class="row"><h2>优先关注</h2><small class="push">先新增，再看存量 · 按文件信号数</small></div><div class="list" id="focus"></div></section>
<section class="panel"><div class="row"><h2>模块分布</h2><select id="mapMode" class="push" aria-label="模块排序"><option>信号数量</option><option>每百符号信号</option><option>符号规模</option></select><button id="clear">全部目录</button></div><div id="map" class="list"></div></section></div>
<section class="panel" id="inspect"><div class="row"><h2>指标透视</h2><select id="metric" aria-label="选择指标"></select><b id="value"></b></div><p class="note muted" id="help"></p><div id="trend" class="trend"></div><div class="row muted" id="range"></div><details id="sources" class="note"><summary id="sourceCount"></summary><div id="sourceList" class="list mono"></div></details></section>
<section class="panel" id="evidence"><div class="row"><h2>提交与代码证据</h2><span id="filter" class="muted"></span><button id="reset" class="push">重置筛选</button></div><div class="tools"><select id="kind" aria-label="证据类型"><option>新增信号</option><option>消失信号</option><option>当前存量</option><option>变更文件</option><option>可能受影响的调用者</option></select><select id="category" aria-label="信号类别"></select><input type=search id="search" placeholder="搜索文件或符号" aria-label="搜索文件或符号"><span id="count"></span></div><div class="list" id="list"></div></section>
<footer class="muted">第一父链 · 合并按相对第一父提交的净变化展示。信号为静态分析线索，不等于缺陷；删除、改名和重新归类也会导致信号消失或新增。仅在有调用图时展示静态调用影响，按位置与名称去重，并非运行时覆盖。</footer></main>
<dialog id="detail"><button id="close">← 返回项目体检</button><iframe title="最新快照深度报告" sandbox="allow-scripts"></iframe></dialog>
<script type="application/json" id="payload">${data}</script><script>${semanticRuntime}\n${reviewRuntime}\n${sliceRuntime}\n${atlasRuntime}\n${edgesRuntime}\n${explorerRuntime}\n${runtime}</script></html>`}

const runtime=String.raw`
const $=id=>document.getElementById(id), {name:project,rows,defs,detail,pool,snapshots,locations,records,privateData,evolutionPage}=JSON.parse($('payload').textContent);
const esc=x=>String(x).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const allKeys=Object.keys(defs),last=rows.length-1, fmt=v=>v==null?'—':Number(v.toFixed(2)).toLocaleString('zh-CN'), short=r=>r.sha.slice(0,8), date=r=>r.date.slice(0,10),dir=f=>f.includes('/')?f.slice(0,f.lastIndexOf('/')):'.';
let keys=allKeys,at=last,all=false,folder='',metric=keys[0];
const pick=(id,val)=>$(id).textContent=val;
function refreshKeys(r){
 keys=allKeys.filter(k=>!r.semantic||r.metrics[k]!=null);
 if(!keys.includes(metric))metric=keys[0];
 const previous=$('category').value;
 const options=keys.map(k=>'<option value="'+esc(k)+'">'+esc(defs[k].name)+'</option>').join('');
$('metric').innerHTML=options;$('category').innerHTML='<option value="">全部信号</option>'+options;
 if(keys.includes(previous))$('category').value=previous;
 $('expand').hidden=keys.length<=8;
 if($('kind').options?.[4])$('kind').options[4].hidden=!hasGraph();
 if(!hasGraph()&&$('kind').selectedIndex===4)$('kind').selectedIndex=2;
}
pick('name',project);pick('start',date(rows[0]));pick('end',date(rows[last]));
const changes=rows.map((r,i)=>{
 const old=i?rows[i-1].issues:[],a=new Set(old.map(x=>x.key)),b=new Set(r.issues.map(x=>x.key));
 return [i?r.issues.filter(x=>!a.has(x.key)):[],old.filter(x=>!b.has(x.key)),r.issues,r.files,r.callers];
});
const peak=Math.max(1,...changes.flatMap(c=>[c[0].length,c[1].length]));
function tab(i){return date(rows[i])+' · '+short(rows[i])+' · '+rows[i].subject}
function delta(k){if(at&&rows[at].semantic?.mode!==rows[at-1].semantic?.mode)return null;const v=rows[at].metrics[k],b=at?rows[at-1].metrics[k]:null;return v==null||b==null?null:+(v-b).toFixed(3)}
function tone(k){const d=delta(k),p=defs[k].direction;return !d||p==='neutral'?'':(d>0)===(p==='up')?'good':'bad'}
function spark(k){
 const vals=rows.map(r=>r.metrics[k]),nums=vals.filter(v=>v!=null),lo=Math.min(...nums),hi=Math.max(...nums),x=i=>last?4+i*112/last:60,y=v=>hi===lo?18:31-(v-lo)*26/(hi-lo);
 let path='';vals.forEach((v,i)=>{if(v!=null)path+=(vals[i-1]==null?'M':'L')+x(i)+' '+y(v)+' '});
 return '<svg viewBox="0 0 120 36" aria-hidden="true"><path d="'+path+'" fill="none" stroke="#6089a2" stroke-width="2"/>'+(vals[at]==null?'':'<circle cx="'+x(at)+'" cy="'+y(vals[at])+'" r="4" fill="#00796c"/>')+'</svg>'
}
function cards(){
 $('cards').innerHTML=keys.slice(0,all?keys.length:8).map(k=>{
 const d=delta(k),def=defs[k],v=rows[at].metrics[k];
 return '<button class="card '+(metric===k?'on':'')+'" title="'+esc(def.help)+'"><div class="row"><b>'+esc(def.name)+'</b><span class="push tag '+tone(k)+'">'+(d==null?'—':d===0?'持平':(d>0?'+':'')+fmt(d))+'</span></div><div class="row"><strong>'+fmt(v)+'</strong><small>'+esc(def.unit)+'</small>'+spark(k)+'</div></button>'
 }).join('');
 [...$('cards').children].forEach((b,i)=>b.onclick=()=>choose(keys[i]));pick('expand',all?'收起次要指标':'查看全部 '+keys.length+' 项 ↓');
}
function inspect(){
 const lines=records?.[at]?.[metric]||[];
 const hint={proof:' · UNKNOWN 候选，不代表已证明',dagDepth:' · 一条最长分量路径',coverage:' · 生产符号与可达性',unknownSites:' · 按符号合并',cycles:' · 每行一组，非路径顺序'};
 pick('sourceCount',short(rows[at])+' · 指标依据 '+lines.length+' 条'+(hint[metric]||''));
 $('sourceList').innerHTML=lines.map(id=>'<div class="line">'+esc(locations[id])+'</div>').join('')||'此快照无对应记录，请结合上方口径及扫描提示判断。';$('sourceList').scrollTop=0;
 const d=defs[metric],vals=rows.map(r=>r.metrics[metric]),ns=vals.filter(v=>v!=null),max=Math.max(...ns,0);
 $('metric').value=metric;pick('help',d.help+' · '+(d.direction==='neutral'?'只描述规模或分布，不判好坏':d.direction==='up'?'较高更好':'较低更好')+' · 虚线表示无数据');pick('value',fmt(vals[at])+' '+d.unit);
 $('trend').innerHTML=vals.map((v,i)=>'<button class="'+(i===at?'on ':'')+(v==null?'missing':'')+'" style="height:'+(v==null?12:Math.max(4,max?v/max*100:0))+'%" title="'+esc(tab(i)+' · '+fmt(v))+'" aria-label="'+esc(short(rows[i])+' '+fmt(v))+'"></button>').join('');
 [...$('trend').children].forEach((b,i)=>b.onclick=()=>jump(i));pick('range',ns.length?'窗口最低 '+fmt(Math.min(...ns))+'  /  最高 '+fmt(max)+'  ·  已选 '+short(rows[at]):'此范围没有可用数据');
}
function choose(k){metric=k;$('sources').open=true;$('category').value=k;$('kind').selectedIndex=2;folder='';$('search').value='';cards();inspect();evidence();map();$('inspect').scrollIntoView({block:'start'})}
function evidence(){
 const n=$('kind').selectedIndex,k=$('category').value,q=$('search').value.trim().toLowerCase();$('category').disabled=n>=3;
 const items=changes[at][n].filter(x=>{const f=n<3?x.file:x;return (!folder||(n===4?dir(f.split(/:\d+ · /)[0]):dir(f))===folder)&&(n>=3||!k||x.metric===k)&&(!q||(n<3?f+' '+x.label:f).toLowerCase().includes(q))});
 pick('filter',short(rows[at])+' / '+(folder||'全部目录'));pick('count',items.length+' 条');
 $('list').innerHTML=items.map(x=>'<div class="line">'+(n>=3?esc(x):'<span class="tag">'+esc(defs[x.metric].name)+'</span><div>'+esc(x.label)+'<br><small class="mono">'+esc(x.file)+':'+esc(x.line)+'</small></div>')+'</div>').join('')||'<p class="muted">'+(!at&&n!==2?'起点没有可比较的父快照。':'当前筛选没有定位记录。汇总型指标不一定有逐条证据。')+'</p>';
}
function reset(n=2){folder='';$('search').value='';$('category').value='';$('kind').selectedIndex=n;map();evidence()}
function map(){
 const r=rows[at],tot=new Map(),mode=$('mapMode').selectedIndex;
 for(const x of r.issues)tot.set(dir(x.file),(tot.get(dir(x.file))||0)+1);
 const ms=r.modules.map(m=>{const count=tot.get(m.name)||0;return {...m,count,v:mode===0?count:mode===1?count*100/Math.max(1,m.size):m.size}}).sort((a,b)=>b.v-a.v);
 $('map').innerHTML=ms.map(m=>'<button class="map '+(folder===m.name?'on':'')+'"><div class="row"><b class="cut">'+esc(m.name)+'</b><small class="push">'+m.count+' 信号 / '+m.size+' 符号'+(mode===1?' · '+fmt(m.v)+'/百':'')+'</small></div><div class="bar"><i style="width:'+100*m.v/(ms[0].v||1)+'%"></i></div></button>').join('')||'没有模块数据';
 [...$('map').children].forEach((b,i)=>b.onclick=()=>{reset();folder=ms[i].name;map();evidence();$('evidence').scrollIntoView()});
}
function focusList(){
 const group=new Map(),fresh=new Set(changes[at][0].map(x=>x.key));
 for(const x of rows[at].issues){if(!group.has(x.file))group.set(x.file,{file:x.file,count:0,added:0,types:new Set()});const g=group.get(x.file);g.count++;g.added+=Number(fresh.has(x.key));g.types.add(defs[x.metric].name)}
 const top=[...group.values()].sort((a,b)=>b.added-a.added||b.count-a.count).slice(0,3);
 $('focus').innerHTML=top.map((g,i)=>'<div class="line"><span class="mono muted">0'+(i+1)+'</span><div><button class="map focus cut">'+esc(g.file)+'</button><small>'+esc([...g.types].slice(0,3).join(' · '))+'</small></div><span class="tag '+(g.added?'bad':'')+'">'+(g.added?'新增 '+g.added:'存量 '+g.count)+'</span></div>').join('')||'没有可定位信号';
 [...$('focus').querySelectorAll('button')].forEach((b,i)=>b.onclick=()=>{const g=top[i];reset(g.added?0:2);$('search').value=g.file;evidence();$('evidence').scrollIntoView()});
}
function jump(i){at=i;const r=rows[i],c=changes[i];
 refreshKeys(r);capabilityPanel(r);
 pick('headline',i?keys.filter(k=>tone(k)==='bad').length+' 项走弱，'+keys.filter(k=>tone(k)==='good').length+' 项改善':(r.semantic?.mode==='syntax'?'语法分析':r.semantic?.mode==='scip'?'索引证据分析':'初始快照')+' · 暂无比较');
 pick('warnings',keys.filter(k=>tone(k)==='bad').map(k=>defs[k].name+' '+(delta(k)>0?'+':'')+fmt(delta(k))+(defs[k].unit==='%'?' 个百分点':'')).join(' · '));
 pick('scope',last+' 次对比 · '+fmt(r.metrics.files)+' 文件 · '+fmt(r.metrics.chunks)+' 符号 · '+r.modules.length+' 目录');
 pick('sha',short(r));pick('date',date(r));pick('subject',r.subject);$('subject').title=r.subject;$('prev').disabled=i===0;$('next').disabled=i===last;
 $('timeline').innerHTML=changes.map((a,j)=>{const t=tab(j)+(j?' · +'+a[0].length+' / −'+a[1].length:' · 基线');return '<button aria-label="'+esc(t)+'" title="'+esc(t)+'" class="tick '+(j===at?'on ':'')+(!a[0].length&&!a[1].length?'zero':'')+'"><i style="height:'+(a[0].length?Math.max(5,48*a[0].length/peak):0)+'%"></i><b style="height:'+(a[1].length?Math.max(5,48*a[1].length/peak):0)+'%"></b></button>'}).join('');
 [...$('timeline').children].forEach((b,j)=>b.onclick=()=>jump(j));
 $('delta').innerHTML=['新增信号','消失信号','存量信号','变更文件',projected()?'观测到的调用者':'潜在调用影响'].slice(0,hasGraph()?5:4).map((s,j)=>'<button class="'+(j===0?'bad':j===1?'good':'')+'" '+(!i&&j!==2?'disabled':'')+'>'+s+' <b>'+(!i&&j!==2?'—':c[j].length)+'</b></button>').join('');
 [...$('delta').children].forEach((b,j)=>b.onclick=()=>{reset(j);$('evidence').scrollIntoView()});
 if(r.metrics.parseErrors||r.metrics.skippedFiles)$('delta').insertAdjacentHTML('beforeend','<span class="tag bad">扫描不完整 · 解析错误 '+fmt(r.metrics.parseErrors)+' / 跳过 '+fmt(r.metrics.skippedFiles)+'</span>');
 cards();focusList();map();inspect();evidence();renderExplorer();renderBoard();
}
$('prev').onclick=()=>jump(at-1);$('next').onclick=()=>jump(at+1);$('latest').onclick=()=>jump(last);$('expand').onclick=()=>{all=!all;cards()};$('metric').onchange=e=>choose(e.target.value);$('mapMode').onchange=map;$('kind').onchange=$('category').onchange=$('search').oninput=evidence;$('reset').onclick=$('clear').onclick=()=>reset();
function showSheet(html,title){const f=document.querySelector('iframe');f.title=title;f.srcdoc=html;$('detail').showModal()}
$('evo').hidden=!evolutionPage;$('evo').onclick=()=>showSheet(evolutionPage,'文件演化');
$('open').onclick=()=>showSheet(detail,'最新快照深度报告');$('close').onclick=()=>$('detail').close();
const renderBoard=snapshots?makeBoard(snapshots.map(ids=>ids.map(id=>pool[id])),privateData):()=>{};
if(!last&&snapshots)document.body.classList.add('single');
const renderExplorer=snapshots?explorer(pool,snapshots):()=>{};
$('kind').selectedIndex=changes[last][0].length?0:2;jump(last);
`;
