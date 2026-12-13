// Presentation only: directories partition the current files; only observed call sites are counted.
export const atlasStyle=String.raw`
#atlas{padding-top:14px;padding-bottom:36px;--muted:#516a7d}#atlas button{font-size:13px}.atlasHead,.atlasSwitch,.atlasNav,.atlasKey,.atlasInfo,.pair,.atlasButtons{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atlasHead{justify-content:space-between;margin-bottom:10px}.atlasHead p{color:var(--muted);margin-top:4px}.atlasSwitch{background:#e2eaf0;border-radius:10px;padding:4px;gap:2px}.atlasSwitch button{background:none;border:none;font-weight:600;color:var(--muted);padding:8px 16px}#atlas button[aria-pressed=true],#atlas .go,#atlasHome{background:#10695c;color:white;border-color:#10695c}#atlasHome{white-space:nowrap}.atlasGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(290px,24%);gap:14px;align-items:start}.atlasGrid section{padding:14px 16px}.atlasNav{border-bottom:1px solid var(--edge);padding-bottom:12px;overflow-wrap:anywhere}.atlasNav button{padding:4px 8px}.atlasNav .reset{margin-left:auto}.atlasNav select{max-width:220px}.atlasKey{color:var(--muted);font-size:12px;margin-top:10px;justify-content:space-between}.atlasKey b{color:var(--ink)}#atlasArt{overflow:auto;margin:10px 0 0;background:radial-gradient(#dbe4eb 0.7px,transparent 1px) 0 0/16px 16px;border-radius:8px}#atlasArt svg{display:block;width:100%;min-width:690px}#atlasArt [role=button]{cursor:pointer}#atlasArt [role=button]:hover rect,#atlasArt [role=button]:focus-visible rect{stroke:#103d67;stroke-width:2.5px}#atlasArt [role=button]:focus{outline:none}#atlasArt text{pointer-events:none}#atlasDetail{overflow-wrap:anywhere;max-height:78vh;overflow:auto}#atlasDetail h2{font-size:17px;margin:6px 0}#atlasDetail h3{border-top:1px solid var(--edge);padding-top:12px;margin-top:13px}#atlasDetail p{margin:6px 0;color:var(--muted);font-size:13px}#atlasDetail button{overflow-wrap:anywhere;text-align:left}.pair{margin:4px 0;flex-wrap:nowrap;gap:3px}.pair button:first-child{flex:1;border:0;color:#1a5268;background:#f2f7f9}.pair button:last-child{font:13px var(--mono);color:var(--green);white-space:nowrap}.atlasInfo{font-size:13px;background:#e8f4ef;border-left:3px solid #107566;padding:9px 14px;border-radius:4px;margin:0 0 10px;line-height:1.7;overflow-wrap:anywhere}.atlasFoot{font-size:12px;color:var(--muted);padding-top:14px}.atlasButtons{margin:12px 0}.atlasButtons button{max-width:100%}#atlasDetail .callSite{display:block;width:100%;margin-bottom:6px}#atlasDetail .callSite span{display:block;font-size:11px;color:var(--muted)}#atlasDetail .facts strong{font-size:16px}#atlasDetail .eyebrow{color:var(--green);font-size:12px;font-weight:650}body.atlasMode #tabs,body.atlasMode #top,body.atlasMode #atlasHome{display:none}body:not(.atlasMode) #atlas,body:not(.atlasMode) #toDesk{display:none}.bar{gap:clamp(10px,2vw,30px)}.bar .offline{order:2}.bar #toDesk{order:3;font-weight:600}.bar .brand{cursor:pointer}.atlasMode .bar .offline{display:block}#atlasDirectory{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}#atlasDirectory button{font-size:12px;padding:4px 8px}.atlasMode #loading{z-index:20}
@media(max-width:980px){.atlasGrid{grid-template-columns:1fr}#atlasDetail{max-height:none}.atlasGrid section{padding:12px}.atlasMode .bar{padding-bottom:10px}.atlasHead{gap:12px}#atlasArt svg{min-width:630px}.atlasNav select{max-width:100%}.atlasMode .bar .offline{display:none}#toDesk{margin-left:auto}}
@media(max-width:620px){#atlas{padding:13px 9px}.atlasSwitch{width:100%}.atlasSwitch button{flex:1}.atlasHead h1{font-size:21px}.atlasHead p{font-size:12px}.atlasKey{gap:3px}#atlasArt svg.map{min-width:0}.atlasNav .reset{margin-left:0}.atlasNav{gap:4px}.atlasMode .bar{height:55px}.atlasGrid section{padding:10px}#atlasDirectory{gap:3px}.bar #atlasHome{margin-left:auto}}
`;

export const atlas=String.raw`
(function(){
 const root=$('atlas'),indexed=s.mode==='scip',paths=d.graph.modules.map(x=>x.path),edges=indexed?d.edges:[];
 const ordered=(a,b)=>a<b?-1:a>b?1:0;
 const weight=(a,b)=>b.files.length-a.files.length||ordered(a.name,b.name);
 const modeButton=$('depMode'),mapButton=$('mapMode'),detail=$('atlasDetail'),art=$('atlasArt');
 const colors=['#d8e9ff','#e1e5fa','#d2efe9','#f8e8c9','#e2edcf','#f5dedc'];
 const palette=['#356cb1','#6559aa','#0b7563'];
 const levels=[{name:'整个项目',files:paths}];let mode=indexed?'dep':'map',picked=null,link=null,groups=[],pairs=[],scope,wide=false;
 const short=g=>g.name.split('/').filter(Boolean).at(-1)||g.name;
 function common(files){
  if(!files.length)return '';
  let head=files[0].split('/').slice(0,-1);
  for(const f of files){const bits=f.split('/');let i=0;while(i<head.length&&i<bits.length-1&&bits[i]===head[i])i++;head.length=i;if(!i)break}
  return head.length?head.join('/')+'/':'';
 }
 function divide(files,limit){
  const prefix=common(files),parts=new Map();
  for(const f of files){const part=f.slice(prefix.length).split('/')[0],key=prefix+part;if(!parts.has(key))parts.set(key,[]);parts.get(key).push(f)}
  const list=Array.from(parts,([name,files])=>({name,files})).sort(weight);
  if(list.length<=limit)return list;
  // Retain every file. Equal-size siblings are grouped into ordered ranges rather than lost.
  const big=list.filter(x=>x.files.length>1).length;
  const keep=Math.min(limit-1,big),tail=list.slice(keep),slots=limit-keep;
  const kept=list.slice(0,keep);
  for(let i=0;i<slots;i++){
   const chunk=tail.slice(Math.floor(i*tail.length/slots),Math.floor((i+1)*tail.length/slots));
   if(chunk.length===1)kept.push(chunk[0]);
   else {
    const parent=prefix.split('/').filter(Boolean).at(-1)||'根目录';
    const title=big?parent+' 其他 '+chunk.length+' 项':short(chunk[0]).slice(0,9)+'… 至 '+short(chunk.at(-1)).slice(0,9)+'…';
    kept.push({name:prefix+title+(slots>1?' #'+(i+1):''),files:chunk.flatMap(x=>x.files),bundle:true});
   }
  }
  return kept;
 }
 function aggregate(){
  scope=levels.at(-1);groups=divide(scope.files,12);
  // Split a dominant parent automatically while there is still room on the canvas.
  while(groups.length<10){
   const largest=groups.filter(g=>!g.bundle&&g.files.length>1&&g.files.length>=scope.files.length*.22&&g.files.some(f=>f.slice(g.name.length+1).includes('/'))).sort(weight)[0];
   if(!largest)break;const sub=divide(largest.files,13-groups.length);if(sub.length<2)break;
   groups.splice(groups.indexOf(largest),1,...sub);
  }
  groups.sort(weight);const owners=new Map(),links=new Map();
  groups.forEach((g,i)=>{Object.assign(g,{id:i,inside:0,incoming:0,outgoing:0,externalIn:0,externalOut:0});for(const f of g.files)owners.set(f,g)});
  for(const e of edges){
   const a=owners.get(e.from),b=owners.get(e.to);
   if(!a||!b){if(a)a.externalOut++;if(b)b.externalIn++;continue}
   if(a===b){a.inside++;continue}
   a.outgoing++;b.incoming++;const k=a.id+':'+b.id;
   if(!links.has(k))links.set(k,{a,b,sites:[]});links.get(k).sites.push(e);
  }
  pairs=Array.from(links.values()).sort((x,y)=>y.sites.length-x.sites.length);
  for(const p of pairs)p.reverse=links.get(p.b.id+':'+p.a.id);
  for(const g of groups){
   const delta=(g.outgoing-g.incoming)/(g.outgoing+g.incoming||1);
   g.band=delta>.25?0:delta<-.25?2:1;
   g.label=groups.filter(x=>short(x)===short(g)).length>1?g.name:short(g);
  }
  picked=null;link=null;wide=false;
 }
 function svg(parent,tag,attrs,text){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;parent.append(n);return n}
 function fit(text,w,size){let sum=0,res='';for(const c of text){sum+=c.charCodeAt(0)>255?size:.59*size;if(sum>w-10)return res+'…';res+=c}return res}
 function select(g){picked=g;link=null;paint();if(innerWidth<981)detail.scrollIntoView({block:'start'})}
 function openLink(p){link=p;picked=picked===p.b?p.b:p.a;paint();if(innerWidth<981)detail.scrollIntoView({block:'start'})}
 function moduleNote(g){
  const share=(100*g.files.length/scope.files.length).toFixed(1);
  const size='当前 '+fmt(scope.files.length)+' 个文件中，这里有 '+fmt(g.files.length)+' 个，占 '+share+'%。';
  const volume=indexed?' 其他组有 '+fmt(g.incoming)+' 处调用这里，这里有 '+fmt(g.outgoing)+' 处调用其他组。':' 没有可核验的调用索引，不能判断依赖。';
  return [g.name,size+volume,g.bundle?'为方便阅读合并显示，展开后再判断具体依赖。':mode==='map'?'面积表示文件数，不代表代码行数或工作量。':'调入和调出只统计当前范围内的跨组调用，不计组内调用。'];
 }
 function linkNote(p){
  return [p.a.label+' → '+p.b.label,p.a.label+' 的代码中，有 '+fmt(p.sites.length)+' 个位置调用 '+p.b.label+'。'+(p.reverse?'反过来也有 '+fmt(p.reverse.sites.length)+' 处。':'当前没有看到反方向的直接调用。'),'这是源码位置数，不是运行次数。改动 '+p.b.label+' 的接口时，可以先检查这些位置。'];
 }
 function interactive(n,caption,action){n.setAttribute('role','button');n.setAttribute('tabindex',0);n.setAttribute('aria-label',caption);svg(n,'title',{},caption);n.onclick=action;n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action()}}}
 function active(g){return !picked||picked===g||pairs.some(p=>p.a===g&&p.b===picked||p.b===g&&p.a===picked)}
 function flowMap(){
  const bands=[0,1,2].map(k=>groups.filter(g=>g.band===k).sort(weight));
  const count=Math.max(...bands.map(a=>a.length)),height=Math.max(418,90+count*70),width=990;
  const canvas=svg(art,'svg',{viewBox:'0 0 '+width+' '+height,'aria-label':'箭头从调用者指向被调用者，点击模块查看上下游'});
  const defs=svg(canvas,'defs',{});
  for(const [i,color] of ['#7391a8','#2165c3','#087763','#b86521'].entries()){
   const m=svg(defs,'marker',{id:'arr'+i,markerWidth:8,markerHeight:8,refX:7,refY:4,orient:'auto',markerUnits:'userSpaceOnUse'});svg(m,'path',{d:'M0 0 L8 4 L0 8 Z',fill:color});
  }
  const pos=new Map();
  bands.forEach((band,i)=>{
   const x=37+i*339;svg(canvas,'rect',{x:x-13,y:4,width:264,height:height-8,rx:12,fill:['#f1f6fd','#f3f3fb','#edf7f4'][i]});
   svg(canvas,'text',{x,y:31,fill:palette[i],'font-size':15,'font-weight':700},['以调用其他组为主','两者相近或无跨组调用','以被其他组调用为主'][i]+'  ·  '+band.length);
   if(!band.length)svg(canvas,'text',{x,y:85,fill:'#617489','font-size':14},'这个范围内没有对应模块');
   band.forEach((g,j)=>pos.set(g,{x,y:57+(height-93)/band.length*(j+.5)-30}));
  });
  const shown=link?[link]:picked?pairs.filter(p=>p.a===picked||p.b===picked):wide?pairs:pairs.slice(0,9);
  const ports=new Map();let longLane=0;
  for(const p of shown){for(const g of [p.a,p.b]){const arr=ports.get(g)||[];arr.push(p);ports.set(g,arr)}}
  function port(g,p){const arr=ports.get(g);return (arr.indexOf(p)+1)*44/(arr.length+1)-22}
  for(const [i,p] of shown.entries()){
   const a=pos.get(p.a),b=pos.get(p.b),dir=Math.sign(b.x-a.x),color=picked?(p.a===picked?2:1):p.reverse?3:0;
   const stroke=['#7391a8','#2165c3','#087763','#b86521'][color];
   const side=dir||((p.a.band===0||p.a.band===1&&a.y<b.y)?1:-1);
   const ax=a.x+(side===1?238:0),bx=b.x+(dir?dir===1?0:238:side===1?238:0);
   const ay=a.y+30+port(p.a,p),by=b.y+30+port(p.b,p);
   let path;
   if(!dir){const lane=ax+side*(19+i%4*4);path='M '+ax+' '+ay+' H '+lane+' V '+by+' H '+bx}
   else if(Math.abs(b.x-a.x)>340){const lane=longLane++%7,offset=30+lane*6,y=height-8-lane*4;path='M '+ax+' '+ay+' H '+(ax+dir*offset)+' V '+y+' H '+(bx-dir*offset)+' V '+by+' H '+bx}
   else path='M '+ax+' '+ay+' C '+(ax+dir*55)+' '+ay+' '+(bx-dir*55)+' '+by+' '+bx+' '+by;
   const edge=svg(canvas,'g',{'data-link':i});interactive(edge,p.a.name+' → '+p.b.name+' · '+p.sites.length+' 处调用',()=>openLink(p));explain.attach(edge,()=>linkNote(p));
   svg(edge,'path',{d:path,fill:'none',stroke,'stroke-width':1.25+2.6*Math.sqrt(p.sites.length/(pairs[0]?.sites.length||1)),'marker-end':'url(#arr'+color+')','stroke-linejoin':'round'});
   svg(edge,'path',{d:path,fill:'none',stroke:'transparent','stroke-width':10});
  }
  for(const [g,{x,y}] of pos){
   const n=svg(canvas,'g',{'data-module':g.id,opacity:active(g)?1:.48});interactive(n,g.name+' · '+g.files.length+' 个文件，调用其他模块 '+g.outgoing+' 处，被调用 '+g.incoming+' 处',()=>select(g));
   explain.attach(n,()=>moduleNote(g));const chosen=picked===g;
   svg(n,'rect',{x,y,width:238,height:60,rx:9,fill:chosen?'#143f50':'white',stroke:chosen?'#143f50':'#c7d6e3'});
   svg(n,'text',{x:x+12,y:y+24,'font-size':16,'font-weight':650,fill:chosen?'white':'#18364a'},fit(g.label,222,16));
   svg(n,'text',{x:x+12,y:y+45,'font-size':12.5,fill:chosen?'#ccece7':'#526e81'},fmt(g.files.length)+' 文件   ·   调出 '+fmt(g.outgoing)+'   /   调入 '+fmt(g.incoming));
  }
  return '显示 '+shown.length+' / '+pairs.length+' 条有向关系 · 线越粗，调用位置越多';
 }
 function tiles(){
  const small=innerWidth<620,W=small?360:920,H=small?510:460,canvas=svg(art,'svg',{class:'map',viewBox:'0 0 '+W+' '+H,'aria-label':'面积按文件数分配的模块地图'});
  function split(items,x,y,w,h){
   if(!items.length)return;
   if(items.length===1){
    const g=items[0],n=svg(canvas,'g',{'data-module':g.id}),i=g.id%colors.length,chosen=g===picked;
    interactive(n,g.name+' · '+g.files.length+' 个文件',()=>select(g));
    explain.attach(n,()=>moduleNote(g));const pad=Math.min(2,w/8,h/8);svg(n,'rect',{x:x+pad,y:y+pad,width:w-pad*2,height:h-pad*2,rx:Math.min(7,w/5,h/5),fill:chosen?'#123f50':colors[i],opacity:active(g)?1:.5,stroke:chosen?'#123f50':'white'});
    if(w>44&&h>25){const size=w>140&&h>80?18:12;
     svg(n,'text',{x:x+9,y:y+size+7,'font-size':size,fill:chosen?'white':'#163849','font-weight':680},fit(g.label,w-16,size));
     if(h>55)svg(n,'text',{x:x+9,y:y+size+28,fill:chosen?'#cff4ee':'#38576b','font-size':12},fit(fmt(g.files.length)+' 文件 · '+(100*g.files.length/scope.files.length).toFixed(1)+'%',w-12,12));
     if(h>93&&w>160&&picked&&picked!==g){const p=pairs.find(p=>p.a===picked&&p.b===g),q=pairs.find(p=>p.b===picked&&p.a===g);if(p||q)svg(n,'text',{x:x+9,y:y+h-17,fill:'#203e57','font-size':12},'调入 '+fmt(p?.sites.length||0)+' · 调出 '+fmt(q?.sites.length||0))}
    }return;
   }
   const sum=items.reduce((v,g)=>v+g.files.length,0);let cut=1,mass=items[0].files.length;
   while(cut<items.length-1&&Math.abs(mass+items[cut].files.length-sum/2)<Math.abs(mass-sum/2))mass+=items[cut++].files.length;
   const f=mass/sum;if(w>=h){split(items.slice(0,cut),x,y,w*f,h);split(items.slice(cut),x+w*f,y,w*(1-f),h)}else{split(items.slice(0,cut),x,y,w,h*f);split(items.slice(cut),x,y+h*f,w,h*(1-f))}
  }
  split(groups,0,0,W,H);return '面积按文件数分配，颜色只区分模块。小区域也可从下方选择。';
 }
 function descend(g){if(g.files.length===1){desk(1,0,g.files[0],{path:g.files[0]});return}levels.push(g);aggregate();paint();scrollTo(0,0)}
 function desk(t,g,q,state){document.body.classList.remove('atlasMode');jump(t,g,q,state);drawer(true)}
 function pairList(title,rows,other){
  el(detail,'h3',title+' · '+rows.length);
  for(const p of rows){const row=el(detail,'div',null,'pair');const g=other(p);button(row,g.label,()=>g.id==null?openLink(p):select(g)).title=g.name;button(row,fmt(p.sites.length)+' 处 ›',()=>openLink(p)).title='查看调用位置';for(const b of row.children)explain.attach(b,()=>linkNote(p))}
 }
 function showDetail(){
  detail.replaceChildren();detail.scrollTop=0;
  if(link){
   el(detail,'span','调用方向','eyebrow');el(detail,'h2',link.a.label+' → '+link.b.label);el(detail,'p',fmt(link.sites.length)+' 个调用位置 · 点击查看两端函数');
   button(detail,'← 返回模块',()=>{link=null;paint()});let i=0;
   const list=el(detail,'div');const next=button(detail,'再看 12 处',append);
   function append(){for(const e of link.sites.slice(i,i+12)){
    const btn=button(list,nameOf(e.caller)+' → '+nameOf(e.callee),()=>desk(1,3,'',{edge:e}));btn.className='callSite';el(btn,'span',e.from+':'+(e.range[0]+1)+' → '+e.to);
   }i+=12;next.hidden=i>=link.sites.length}
   append();return;
  }
  if(picked){
   const g=picked;el(detail,'span',g.bundle?'合并显示的目录或文件':g.files.length===1?'文件定位':'目录模块','eyebrow');el(detail,'h2',g.name);
   el(detail,'p',fmt(g.files.length)+' 个文件，占当前范围 '+(100*g.files.length/scope.files.length).toFixed(1)+'%');
   const controls=el(detail,'div',null,'atlasButtons');button(controls,g.files.length===1?'查看文件证据 →':'展开内部结构 →',()=>descend(g)).className='go';button(controls,'取消选择',()=>{picked=null;paint()});
   if(indexed){
    el(detail,'p','组内 '+fmt(g.inside)+' 处调用。下方只列同一范围内的其他模块，点数字看代码位置。');
    if(levels.length>1)el(detail,'p','范围外调用这里 '+fmt(g.externalIn)+' 处，调用范围外 '+fmt(g.externalOut)+' 处。');
    pairList('谁在用它',pairs.filter(p=>p.b===g),p=>p.a);pairList('它依赖谁',pairs.filter(p=>p.a===g),p=>p.b);
   }else el(detail,'p','没有核验过的调用索引，无法判断谁依赖谁。');
   return;
  }
  el(detail,'span','读图指南','eyebrow');el(detail,'h2','先从哪里看？');
  const largest=groups[0];if(!largest)return;
  const core=groups.slice().sort((a,b)=>b.incoming-a.incoming)[0];
  if(indexed&&core.incoming){el(detail,'h3','哪一组被调用的位置最多？');button(detail,core.label+'  ›',()=>select(core)).className='go';el(detail,'p','其他模块中有 '+fmt(core.incoming)+' 个位置调用它。改动接口时，先看这些调用方。')}
  el(detail,'h3','文件集中在哪里？');button(detail,largest.label+'  ›',()=>select(largest));el(detail,'p',fmt(largest.files.length)+' 个文件，占当前范围 '+(100*largest.files.length/scope.files.length).toFixed(1)+'%。');
  if(!indexed){el(detail,'p','只有文件结构，没有调用索引。无法判断模块依赖。','hint');return}
  const mutual=pairs.filter(p=>p.reverse&&p.a.id<p.b.id);
  el(detail,'h3','哪些模块互相调用？');
  if(!mutual.length)el(detail,'p','在当前分组中未观察到双向调用。');
  for(const p of mutual){const row=el(detail,'div',null,'pair');button(row,p.a.label+' ↔ '+p.b.label,()=>select(p.a));button(row,fmt(p.sites.length)+' / '+fmt(p.reverse.sites.length),()=>openLink(p)).title='前者调用后者 / 后者调用前者；点击看正向调用';for(const b of row.children)explain.attach(b,()=>linkNote(p))}
  if(mutual.length)el(detail,'p','数字依次为正向和反向的调用位置数。模块间双向调用不等于函数递归。');
  pairList('跨模块调用 · 全部方向',pairs,p=>({name:p.a.name+' → '+p.b.name,label:p.a.label+' → '+p.b.label}));
 }
 function paint(){
  explain.hide();const nav=$('atlasNav'),key=$('atlasKey'),directory=$('atlasDirectory');nav.replaceChildren();key.replaceChildren();directory.replaceChildren();art.replaceChildren();
  modeButton.disabled=!indexed;modeButton.setAttribute('aria-pressed',String(mode==='dep'));mapButton.setAttribute('aria-pressed',String(mode==='map'));
  levels.forEach((g,i)=>{if(i)el(nav,'span','/');const b=button(nav,g.name,()=>{levels.length=i+1;aggregate();paint()});b.disabled=i===levels.length-1});
  if(levels.length>1)button(nav,'↑ 上一级',()=>{levels.pop();aggregate();paint()});
  const reset=button(nav,'回到全景',()=>{levels.length=1;aggregate();paint()});reset.className='reset';
  const cross=pairs.reduce((sum,p)=>sum+p.sites.length,0),inside=groups.reduce((sum,g)=>sum+g.inside,0);
  $('atlasScope').textContent=fmt(scope.files.length)+' 个文件 · '+groups.length+' 个目录分组'+(indexed?' · '+fmt(inside)+' 处组内调用 · '+fmt(cross)+' 处跨组调用':' · 未提供调用索引');
  $('atlasInfo').textContent=!indexed?'没有可核验的调用关系，先看文件分布。':link?link.a.label+' 调用 '+link.b.label+'，共 '+fmt(link.sites.length)+' 处。':picked?picked.name+'：其他组有 '+fmt(picked.incoming)+' 处调用它，它有 '+fmt(picked.outgoing)+' 处调用其他组。':pairs.length?((pairs[0].a.bundle||pairs[0].b.bundle)?'合并分组之间的调用：':'跨组调用位置最多：')+pairs[0].a.label+' → '+pairs[0].b.label+'，共 '+fmt(pairs[0].sites.length)+' 个调用位置。':'当前分组没有观察到跨组调用，点模块继续展开。';
  explain.help($('atlasScope'),['组内调用和跨组调用怎么分？',indexed?'两端都在同一组的有 '+fmt(inside)+' 处；两端分属不同组的有 '+fmt(cross)+' 处。合计 '+fmt(inside+cross)+' 处。':'没有索引时只统计文件，不估算调用次数。','下钻后按新的分组重算，仅包含两端都在当前范围内的位置。'],'分组统计');
  if(!groups.length){el(art,'p','快照没有可展示的文件。');detail.replaceChildren();return}
  const caption=mode==='dep'?flowMap():tiles();el(key,'b',caption);
  if(mode==='dep'){
   el(key,'span',picked?'蓝色指向它 · 绿色从它出发':'箭头指向被调用方 · 橙色表示存在反向调用');
   if(!picked&&pairs.length>9)button(key,wide?'只看最密切的 9 条':'显示全部连线',()=>{wide=!wide;paint()});
  }
  for(const g of groups){const b=button(directory,g.label+' · '+g.files.length,()=>select(g));b.title=g.name;b.setAttribute('aria-pressed',String(g===picked));b.dataset.files=g.files.length;explain.attach(b,()=>moduleNote(g))}
  explain.help(key,mode==='dep'?['怎么读这张图？','箭头从使用方指向提供方。每个方向画一条线，线粗表示该方向的调用位置更多。橙色表示也有反向调用。','分层取决于调入与调出数量，不是作者指定的架构层。只显示部分连线时，右侧仍可查看全部方向。']:['颜色和面积表示什么？','面积表示这个模块在当前范围内的文件占比。颜色只用来区分模块，不代表风险。','小区域可从图下方的名称按钮选择。'],'图例');
  showDetail();
 }
 explain.attach(modeButton,['分层依赖图','从左到右看谁更常使用别人的代码、谁更常被使用。箭头指向提供功能的一方。','调用位置数不是运行次数。']);
 explain.attach(mapButton,['模块地图','每块面积代表文件占比。点击一个模块，可以查看内部目录和调用关系。','切换到依赖图时，仍保留当前选择。']);
 modeButton.onclick=()=>{mode='dep';paint()};mapButton.onclick=()=>{mode='map';paint()};
 $('atlasHome').onclick=()=>{drawer(false);document.body.classList.add('atlasMode');scrollTo(0,0)};
 $('toDesk').onclick=()=>{document.body.classList.remove('atlasMode');scrollTo(0,0)};
 document.querySelector('.brand').onclick=e=>{e.preventDefault();$('atlasHome').click()};
 aggregate();paint();root.setAttribute('data-ready','true');
})();
`;
