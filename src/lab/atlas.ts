// One source scope and one relation family per view. Directory regrouping never changes the underlying evidence.
export const atlasStyle=String.raw`
#atlas .atlasFilters{display:flex;gap:5px;flex-wrap:wrap;align-items:center}#atlas .atlasFilters select{font-size:13px;padding:6px 8px;max-width:100%;min-width:0}#atlas .atlasFilters label{display:flex;gap:4px;align-items:center;font-size:12px;color:var(--muted)}#atlasDetail .atlasAll{border-top:1px solid var(--edge);padding-top:10px}#atlasDetail .atlasAll summary{cursor:pointer;font-weight:600}#atlasDetail .atlasSite{padding:7px 0;border-bottom:1px solid var(--edge);font-size:13px}#atlasDetail .atlasSite span{display:block;color:var(--muted);font-size:12px}#atlas .atlasMetrics{font-size:12px;color:var(--muted);margin:7px 0}#atlas .atlasMetrics div{display:flex;justify-content:space-between;gap:6px}#atlas .atlasMetrics b{font-weight:600}#atlasDetail .atlasAll .pair:first-of-type{margin-top:9px}
#atlas{padding-top:14px;padding-bottom:36px;--muted:#516a7d}#atlas button{font-size:13px}.atlasHead,.atlasSwitch,.atlasNav,.atlasKey,.atlasInfo,.pair,.atlasButtons{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atlasHead{justify-content:space-between;margin-bottom:10px}.atlasHead p{color:var(--muted);margin-top:4px}.atlasSwitch{background:#e2eaf0;border-radius:10px;padding:4px;gap:2px}.atlasSwitch button{background:none;border:none;font-weight:600;color:var(--muted);padding:8px 16px}#atlas button[aria-pressed=true],#atlas .go,#atlasHome{background:#10695c;color:white;border-color:#10695c}#atlasHome{white-space:nowrap}.atlasGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(290px,24%);gap:14px;align-items:start}.atlasGrid section{padding:14px 16px}.atlasNav{border-bottom:1px solid var(--edge);padding-bottom:12px;overflow-wrap:anywhere}.atlasNav button{padding:4px 8px}.atlasNav .reset{margin-left:auto}.atlasNav select{max-width:220px}.atlasKey{color:var(--muted);font-size:12px;margin-top:10px;justify-content:space-between}.atlasKey b{color:var(--ink)}#atlasArt{overflow:auto;margin:10px 0 0;background:radial-gradient(#dbe4eb 0.7px,transparent 1px) 0 0/16px 16px;border-radius:8px}#atlasArt svg{display:block;width:100%;min-width:690px}#atlasArt [role=button]{cursor:pointer}#atlasArt [role=button]:hover rect,#atlasArt [role=button]:focus-visible rect{stroke:#103d67;stroke-width:2.5px}#atlasArt [role=button]:focus{outline:none}#atlasArt text{pointer-events:none}#atlasDetail{overflow-wrap:anywhere;max-height:78vh;overflow:auto}#atlasDetail h2{font-size:17px;margin:6px 0}#atlasDetail h3{border-top:1px solid var(--edge);padding-top:12px;margin-top:13px}#atlasDetail p{margin:6px 0;color:var(--muted);font-size:13px}#atlasDetail button{overflow-wrap:anywhere;text-align:left}.pair{margin:4px 0;flex-wrap:nowrap;gap:3px}.pair button:first-child{flex:1;border:0;color:#1a5268;background:#f2f7f9}.pair button:last-child{font:13px var(--mono);color:var(--green);white-space:nowrap}.atlasInfo{font-size:13px;background:#e8f4ef;border-left:3px solid #107566;padding:9px 14px;border-radius:4px;margin:0 0 10px;line-height:1.7;overflow-wrap:anywhere}.atlasFoot{font-size:12px;color:var(--muted);padding-top:14px}.atlasButtons{margin:12px 0}.atlasButtons button{max-width:100%}#atlasDetail .callSite{display:block;width:100%;margin-bottom:6px}#atlasDetail .callSite span{display:block;font-size:11px;color:var(--muted)}#atlasDetail .facts strong{font-size:16px}#atlasDetail .eyebrow{color:var(--green);font-size:12px;font-weight:650}body.atlasMode #tabs,body.atlasMode #top,body.atlasMode #atlasHome{display:none}body:not(.atlasMode) #atlas,body:not(.atlasMode) #toDesk{display:none}.bar{gap:clamp(10px,2vw,30px)}.bar .offline{order:2}.bar #toDesk{order:3;font-weight:600}.bar .brand{cursor:pointer}.atlasMode .bar .offline{display:block}#atlasDirectory{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}#atlasDirectory button{font-size:12px;padding:4px 8px}.atlasMode #loading{z-index:20}
@media(max-width:980px){.atlasGrid{grid-template-columns:1fr}#atlasDetail{max-height:none}.atlasGrid section{padding:12px}.atlasMode .bar{padding-bottom:10px}.atlasHead{gap:12px}#atlasArt svg{min-width:630px}.atlasNav select{max-width:100%}.atlasMode .bar .offline{display:none}#toDesk{margin-left:auto}}
@media(max-width:620px){#atlas{padding:13px 9px}.atlasSwitch{width:100%}.atlasSwitch button{flex:1}.atlasHead h1{font-size:21px}.atlasHead p{font-size:12px}.atlasKey{gap:3px}#atlasArt svg.map{min-width:0}.atlasNav .reset{margin-left:0}.atlasNav{gap:4px}.atlasMode .bar{height:55px}.atlasGrid section{padding:10px}#atlasDirectory{gap:3px}.bar #atlasHome{margin-left:auto}}
`;

export const atlas=String.raw`
(function(){
 const root=$('atlas'),paths=d.graph.modules.map(x=>x.path),release=d.release;
 const metrics=new Map((d.scopes?.metrics||[]).map(row=>[row.path,row]));
 const origin=path=>metrics.get(path)?.origin??byPath.get(path)?.origin;
 const scopes={runtime:'发布图',business:'业务候选',total:'全仓图',verification:'验证图',editor:'编辑器图'};
 const kinds=new Map(Object.entries({READ_CONSTANT:'读常量',READ_FIELD:'读字段',WRITE_FIELD:'写字段',READ_PROPERTY:'读属性',WRITE_PROPERTY:'写属性',TYPE:'使用类型',IMPLEMENTS:'实现接口',INHERITS:'继承',SUBSCRIBE:'订阅事件',UNSUBSCRIBE:'取消订阅',DELEGATE:'委托引用'}));
 const filters=el(root.querySelector('.atlasHead'),'div',null,'atlasFilters');
 root.querySelector('.atlasSwitch').before(filters);
 function filter(id,title){const label=el(filters,'label',title),select=el(label,'select');select.id=id;select.setAttribute('aria-label',title);return select}
 const graph=filter('atlasGraph','范围'),relation=filter('atlasRelation','关系');
 for(const [key,label] of Object.entries(scopes)){
  const option=el(graph,'option',key==='runtime'&&!release?'发布图 · 未编译':label);option.value=key;option.disabled=key==='runtime'&&!release;
 }
 graph.value=release?'runtime':paths.some(p=>origin(p)==='production')?'business':'total';
 let indexed=false,edges=[],calls=true,word='调用',incoming='调入',outgoing='调出',description='';
 const ordered=(a,b)=>a<b?-1:a>b?1:0;
 const weight=(a,b)=>b.files.length-a.files.length||ordered(a.name,b.name);
 const modeButton=$('depMode'),mapButton=$('mapMode'),detail=$('atlasDetail'),art=$('atlasArt');
 const colors=['#d8e9ff','#e1e5fa','#d2efe9','#f8e8c9','#e2edcf','#f5dedc'];
 const palette=['#356cb1','#6559aa','#0b7563'];
 const levels=[];let mode='dep',picked=null,link=null,groups=[],pairs=[],scope,wide=false;
 let callSites=[],dependencySites=[],sourceReady=false,dependencyReady=false;
 function chooseGraph(){
  if(graph.value==='runtime'&&!release)graph.value='business';
  const key=graph.value,runtime=key==='runtime',snapshot=runtime?release:d;
  sourceReady=runtime||s.mode==='scip';
  dependencyReady=Array.isArray(snapshot.dependencies);
  const sourcePaths=runtime?release.files:paths;
  const match=f=>{
   if(key==='business')return origin(f)==='production';
   if(key==='verification')return ['verification','test'].includes(origin(f));
   if(key==='editor')return origin(f)==='tooling';
   return true;
  };
  const files=new Set(sourcePaths.filter(match));
  const keep=e=>{
   if(!match(e.from)||key==='business'&&!match(e.to))return false;
   if(key==='verification'||key==='editor')files.add(e.to);
   return true;
  };
  callSites=sourceReady?(runtime?release.calls:d.edges).filter(keep):[];
  dependencySites=dependencyReady?snapshot.dependencies.filter(keep):[];
  description=runtime?'独立编译的发布配置静态代理 · 编译诊断涉及文件 '+fmt(release.errors):key==='business'?(release?'仅业务候选，两端均为业务代码':'未提供独立发布编译，仅看两端均为业务代码的候选关系'):key==='total'?'全部扫描文件':key==='editor'?'从工具与编辑器出发，保留目标文件':'从测试与验证代码出发，保留目标文件';
  const last=relation.value;
  relation.replaceChildren();
  el(relation,'option','方法调用').value='calls';
  const all=el(relation,'option',dependencyReady?'全部非调用依赖':'非调用 · 未提供');all.value='dependencies';all.disabled=!dependencyReady;
  const available=new Set(dependencyReady?kinds.keys():[]);
  for(const e of dependencySites)available.add(e.kind);
  for(const kind of available)el(relation,'option',kinds.get(kind)||kind).value='kind:'+kind;
  const fallback=!sourceReady&&dependencySites.length?'dependencies':'calls';
  relation.value=Array.from(relation.options).some(o=>!o.disabled&&o.value===last)&&!(last==='calls'&&!sourceReady)?last:fallback;
  levels.splice(0,levels.length,{name:scopes[key],files:[...files].sort(ordered)});
  chooseRelation();
 }
 function chooseRelation(){
  calls=relation.value==='calls';word=calls?'调用':'依赖';incoming=calls?'调入':'被依赖';outgoing=calls?'调出':'依赖';
  indexed=calls?sourceReady:dependencyReady;
  edges=calls?callSites:relation.value==='dependencies'?dependencySites:dependencySites.filter(e=>e.kind===relation.value.slice(5));
  if(!indexed)mode='map';
  root.dataset.graph=graph.value;root.dataset.relation=relation.value;
  aggregate();paint();
 }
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
  const volume=indexed?' 其他组有 '+fmt(g.incoming)+' 处'+word+'这里，这里有 '+fmt(g.outgoing)+' 处'+word+'其他组。':' 当前没有对应的关系证据。';
  return [g.name,size+volume,g.bundle?'为方便阅读合并显示，展开后再判断具体依赖。':mode==='map'?'面积表示文件数，不代表代码行数或工作量。':'只统计当前范围内的跨组'+word+'，不计组内'+word+'。'];
 }
 function linkNote(p){return ['', '反向 '+fmt(p.reverse?.sites.length??0)+' 处','']}
 function interactive(n,caption,action){n.setAttribute('role','button');n.setAttribute('tabindex',0);n.setAttribute('aria-label',caption);svg(n,'title',{},caption);n.onclick=action;n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action()}}}
 function active(g){return !picked||picked===g||pairs.some(p=>p.a===g&&p.b===picked||p.b===g&&p.a===picked)}
 function flowMap(){
  const bands=[0,1,2].map(k=>groups.filter(g=>g.band===k).sort(weight));
  const count=Math.max(...bands.map(a=>a.length)),height=Math.max(418,90+count*70),width=990;
  const canvas=svg(art,'svg',{viewBox:'0 0 '+width+' '+height,'aria-label':'箭头从使用方指向提供方，点击模块查看上下游'});
  const defs=svg(canvas,'defs',{});
  for(const [i,color] of ['#7391a8','#2165c3','#087763','#b86521'].entries()){
   const m=svg(defs,'marker',{id:'arr'+i,markerWidth:8,markerHeight:8,refX:7,refY:4,orient:'auto',markerUnits:'userSpaceOnUse'});svg(m,'path',{d:'M0 0 L8 4 L0 8 Z',fill:color});
  }
  const pos=new Map();
  bands.forEach((band,i)=>{
   const x=37+i*339;svg(canvas,'rect',{x:x-13,y:4,width:264,height:height-8,rx:12,fill:['#f1f6fd','#f3f3fb','#edf7f4'][i]});
   svg(canvas,'text',{x,y:31,fill:palette[i],'font-size':15,'font-weight':700},['以'+word+'其他组为主','两者相近或无跨组'+word,'以被其他组'+word+'为主'][i]+'  ·  '+band.length);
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
   const edge=svg(canvas,'g',{'data-link':i});interactive(edge,p.a.name+' → '+p.b.name+' · '+p.sites.length+' 处'+word,()=>openLink(p));explain.attach(edge,()=>linkNote(p));
   svg(edge,'path',{d:path,fill:'none',stroke,'stroke-width':1.25+2.6*Math.sqrt(p.sites.length/(pairs[0]?.sites.length||1)),'marker-end':'url(#arr'+color+')','stroke-linejoin':'round'});
   svg(edge,'path',{d:path,fill:'none',stroke:'transparent','stroke-width':10});
  }
  for(const [g,{x,y}] of pos){
   const n=svg(canvas,'g',{'data-module':g.id,opacity:active(g)?1:.48});interactive(n,g.name+' · '+g.files.length+' 个文件，'+word+'其他模块 '+g.outgoing+' 处，被'+word+' '+g.incoming+' 处',()=>select(g));
   explain.attach(n,()=>moduleNote(g));const chosen=picked===g;
   svg(n,'rect',{x,y,width:238,height:60,rx:9,fill:chosen?'#143f50':'white',stroke:chosen?'#143f50':'#c7d6e3'});
   svg(n,'text',{x:x+12,y:y+24,'font-size':16,'font-weight':650,fill:chosen?'white':'#18364a'},fit(g.label,222,16));
   svg(n,'text',{x:x+12,y:y+45,'font-size':12.5,fill:chosen?'#ccece7':'#526e81'},fmt(g.files.length)+' 文件 · '+outgoing+' '+fmt(g.outgoing)+' / '+incoming+' '+fmt(g.incoming));
  }
  return '显示 '+shown.length+' / '+pairs.length+' 条有向关系 · 线越粗，'+word+'位置越多';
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
     if(h>93&&w>160&&picked&&picked!==g){const p=pairs.find(p=>p.a===picked&&p.b===g),q=pairs.find(p=>p.b===picked&&p.a===g);if(p||q)svg(n,'text',{x:x+9,y:y+h-17,fill:'#203e57','font-size':12},incoming+' '+fmt(p?.sites.length||0)+' · '+outgoing+' '+fmt(q?.sites.length||0))}
    }return;
   }
   const sum=items.reduce((v,g)=>v+g.files.length,0);let cut=1,mass=items[0].files.length;
   while(cut<items.length-1&&Math.abs(mass+items[cut].files.length-sum/2)<Math.abs(mass-sum/2))mass+=items[cut++].files.length;
   const f=mass/sum;if(w>=h){split(items.slice(0,cut),x,y,w*f,h);split(items.slice(cut),x+w*f,y,w*(1-f),h)}else{split(items.slice(0,cut),x,y,w,h*f);split(items.slice(cut),x,y+h*f,w,h*(1-f))}
  }
  split(groups,0,0,W,H);return '面积按文件数分配，颜色只区分模块。小区域也可从下方选择。';
 }
 function descend(g){if(g.files.length===1){desk(1,0,'',{path:g.files[0]});return}levels.push(g);aggregate();paint();scrollTo(0,0)}
 function desk(t,g,q,state){document.body.classList.remove('atlasMode');jump(t,g,q,state);drawer(true)}
 function pairList(title,rows,other,folded=false){
  const parent=folded?el(detail,'details',null,'atlasAll'):detail;
  el(parent,folded?'summary':'h3',title+' · '+rows.length);
  for(const p of rows){const row=el(parent,'div',null,'pair');const g=other(p);button(row,g.label,()=>g.id==null?openLink(p):select(g)).title=g.name;button(row,fmt(p.sites.length)+' 处 ›',()=>openLink(p)).title='查看'+word+'位置';for(const b of row.children)explain.attach(b,()=>linkNote(p))}
 }
 function compareFile(path){
  const row=metrics.get(path);if(!row)return;
  const panel=el(detail,'div',null,'atlasMetrics');
  el(panel,'b','文件数对照 · 引用它 / 它引用');
  for(const [prefix,title] of Object.entries(scopes)){
   if(prefix==='runtime'&&!release)continue;
   const entry=el(panel,'div'),field=prefix+(calls?'':'Dependency');
   const typed=relation.value.startsWith('kind:');
   const kinds=row[prefix+'DependencyByKind'];
   const byKind=typed?kinds?.[relation.value.slice(5)]:null;
   const count=dir=>typed?(byKind?.['fan'+dir]??(kinds?0:null)):row[field+'Fan'+dir];
   el(entry,prefix===graph.value?'b':'span',title);el(entry,'span',fmt(count('In'))+' / '+fmt(count('Out')));
  }
 }
 function showDetail(){
  detail.replaceChildren();detail.scrollTop=0;
  if(link){
   const canJump=calls&&graph.value!=='runtime';
   el(detail,'span',scopes[graph.value]+' · '+relation.selectedOptions[0].text,'eyebrow');el(detail,'h2',link.a.label+' → '+link.b.label);
   el(detail,'p',fmt(link.sites.length)+' 个'+word+'位置'+(canJump?' · 点击查看两端函数':' · 下列为本图的源码位置'));
   button(detail,'← 返回模块',()=>{link=null;paint()});let i=0;
   const list=el(detail,'div');const next=button(detail,'再看 12 处',append);
   function append(){for(const e of link.sites.slice(i,i+12)){
    if(!canJump){
      const item=el(list,'div',calls?'发布配置 · 方法调用':kinds.get(e.kind)||e.kind,'atlasSite');
      el(item,'span',e.from+':'+e.line+(e.column!=null?':'+e.column:'')+' → '+e.to+(e.targetLine!=null?':'+e.targetLine:''));
      continue;
     }
     const btn=button(list,nameOf(e.caller)+' → '+nameOf(e.callee),()=>desk(1,3,'',{edge:e}));btn.className='callSite';el(btn,'span',e.from+':'+(e.range[0]+1)+' → '+e.to);
   }i+=12;next.hidden=i>=link.sites.length}
   append();return;
  }
  if(picked){
   const g=picked;el(detail,'span',g.bundle?'合并显示的目录或文件':g.files.length===1?'文件定位':'目录模块','eyebrow');el(detail,'h2',g.name);
   el(detail,'p',fmt(g.files.length)+' 个文件，占当前范围 '+(100*g.files.length/scope.files.length).toFixed(1)+'%');
   if(g.files.length===1)compareFile(g.files[0]);
   const controls=el(detail,'div',null,'atlasButtons');
   if(g.files.length>1||paths.includes(g.files[0]))button(controls,g.files.length===1?'全仓文件详情 →':'展开内部结构 →',()=>descend(g)).className='go';button(controls,'取消选择',()=>{picked=null;paint()});
   if(indexed){
    el(detail,'p','组内 '+fmt(g.inside)+' 处'+word+'。下方只列同一范围内的其他模块，点数字看代码位置。');
    if(levels.length>1)el(detail,'p','范围外'+word+'这里 '+fmt(g.externalIn)+' 处，'+word+'范围外 '+fmt(g.externalOut)+' 处。');
    pairList('谁在用它',pairs.filter(p=>p.b===g),p=>p.a);pairList('它依赖谁',pairs.filter(p=>p.a===g),p=>p.b);
   }else el(detail,'p','当前未提供对应关系，不能判断谁依赖谁。');
   return;
  }
  el(detail,'span','读图指南','eyebrow');el(detail,'h2','先从哪里看？');
  const largest=groups[0];if(!largest)return;
  const core=groups.slice().sort((a,b)=>b.incoming-a.incoming)[0];
  if(indexed&&core.incoming){el(detail,'h3','哪一组被'+word+'的位置最多？');button(detail,core.label+'  ›',()=>select(core)).className='go';el(detail,'p','其他模块中有 '+fmt(core.incoming)+' 个位置'+word+'它。改动接口时，先看这些使用方。')}
  el(detail,'h3','文件集中在哪里？');button(detail,largest.label+'  ›',()=>select(largest));el(detail,'p',fmt(largest.files.length)+' 个文件，占当前范围 '+(100*largest.files.length/scope.files.length).toFixed(1)+'%。');
  if(!indexed){el(detail,'p',calls&&dependencyReady?'没有调用索引，可切换到非调用依赖。':'当前没有对应的关系证据。','hint');return}
  const mutual=pairs.filter(p=>p.reverse&&p.a.id<p.b.id);
  el(detail,'h3','哪些模块互相'+word+'？');
  if(!mutual.length)el(detail,'p','在当前分组中未观察到双向'+word+'。');
  for(const p of mutual){const row=el(detail,'div',null,'pair');button(row,p.a.label+' ↔ '+p.b.label,()=>select(p.a));button(row,fmt(p.sites.length)+' / '+fmt(p.reverse.sites.length),()=>openLink(p)).title='查看正向'+word;for(const b of row.children)explain.attach(b,()=>linkNote(p))}
  if(mutual.length)el(detail,'p','数字依次为正向和反向的'+word+'位置数。双向关系不代表函数递归。');
  pairList('跨模块'+word+' · 全部方向',pairs,p=>({name:p.a.name+' → '+p.b.name,label:p.a.label+' → '+p.b.label}),true);
 }
 function paint(){
  explain.hide();const nav=$('atlasNav'),key=$('atlasKey'),directory=$('atlasDirectory');nav.replaceChildren();key.replaceChildren();directory.replaceChildren();art.replaceChildren();
  modeButton.disabled=!indexed;modeButton.setAttribute('aria-pressed',String(mode==='dep'));mapButton.setAttribute('aria-pressed',String(mode==='map'));
  levels.forEach((g,i)=>{if(i)el(nav,'span','/');const b=button(nav,g.name,()=>{levels.length=i+1;aggregate();paint()});b.disabled=i===levels.length-1});
  if(levels.length>1)button(nav,'↑ 上一级',()=>{levels.pop();aggregate();paint()});
  const reset=button(nav,'回到全景',()=>{levels.length=1;aggregate();paint()});reset.className='reset';
  const cross=pairs.reduce((sum,p)=>sum+p.sites.length,0),inside=groups.reduce((sum,g)=>sum+g.inside,0);
  $('atlasScope').textContent=fmt(scope.files.length)+' 个文件 · '+groups.length+' 个目录分组'+(indexed?' · '+fmt(inside)+' 处组内'+word+' · '+fmt(cross)+' 处跨组'+word:' · 未提供对应索引');
  const info=!indexed?(calls&&dependencyReady?'未提供调用索引，可切换到非调用依赖。':'没有可核验的关系，先看文件分布。'):link?link.a.label+' → '+link.b.label+'，共 '+fmt(link.sites.length)+' 处'+word+'。':picked?picked.name+'：'+incoming+' '+fmt(picked.incoming)+' 处，'+outgoing+' '+fmt(picked.outgoing)+' 处。':pairs.length?('跨组'+word+'最多：'+pairs[0].a.label+' → '+pairs[0].b.label+'，'+fmt(pairs[0].sites.length)+' 处。'):'当前分组未观察到跨组'+word+'。';
  $('atlasInfo').textContent=description+' · '+info;
  const foot=root.querySelector('.atlasFoot');
  if(foot)foot.textContent='按目录最多分 12 组，可逐层展开。'+(calls?'仅统计代码中的调用位置，不是运行次数。':'只看所选静态依赖，不计作调用。')+'两方向相差不超过总量的四分之一时放在中间列。';
  explain.help($('atlasScope'),['组内和跨组怎么分？',indexed?'两端同组 '+fmt(inside)+' 处；跨组 '+fmt(cross)+' 处。合计 '+fmt(inside+cross)+' 处'+word+'。':'没有索引时只统计文件。','下钻后仅统计两端都在当前范围内的位置。'],'分组统计');
  if(!groups.length){el(art,'p','当前范围没有文件，请切换范围查看。');detail.replaceChildren();return}
  const caption=mode==='dep'?flowMap():tiles();el(key,'b',caption);
  if(mode==='dep'){
   el(key,'span',picked?'蓝色指向它 · 绿色从它出发':'箭头指向提供方 · 橙色表示存在反向'+word);
   if(!picked&&pairs.length>9)button(key,wide?'只看最密切的 9 条':'显示全部连线',()=>{wide=!wide;paint()});
  }
  for(const g of groups){const b=button(directory,g.label+' · '+g.files.length,()=>select(g));b.title=g.name;b.setAttribute('aria-pressed',String(g===picked));b.dataset.files=g.files.length;explain.attach(b,()=>moduleNote(g))}
  explain.help(key,mode==='dep'?['怎么读这张图？','箭头从使用方指向提供方。每个方向画一条线，线粗表示该方向的'+word+'位置更多。橙色表示也有反向关系。','分层取决于流入与流出数量，不是作者指定的架构层。只显示部分连线时，右侧仍可展开全部方向。']:['颜色和面积表示什么？','面积表示这个模块在当前范围内的文件占比。颜色只用来区分模块，不代表风险。','小区域可从图下方的名称按钮选择。'],'图例');
  showDetail();
 }
 explain.attach(modeButton,['分层依赖图','从左到右看谁更常使用别人的代码、谁更常被使用。箭头指向提供功能的一方。','选中的关系只统计源码位置，不是运行次数。']);
 explain.attach(mapButton,['模块地图','每块面积代表文件占比。点击一个模块，可以查看内部目录和当前关系。','切换到依赖图时，仍保留当前选择。']);
 modeButton.onclick=()=>{mode='dep';paint()};mapButton.onclick=()=>{mode='map';paint()};
 $('atlasHome').onclick=()=>{drawer(false);document.body.classList.add('atlasMode');scrollTo(0,0)};
 $('toDesk').onclick=()=>{document.body.classList.remove('atlasMode');scrollTo(0,0)};
 document.querySelector('.brand').onclick=e=>{e.preventDefault();$('atlasHome').click()};
 graph.onchange=chooseGraph;relation.onchange=chooseRelation;
 chooseGraph();root.setAttribute('data-ready','true');
})();
`;
