export const dashboard=String.raw`
const inspector=$('inspector'),trail=[];
let selected=0,ready=false;
const mobile=()=>matchMedia('(max-width:800px)').matches;
function drawer(show){inspector.classList.toggle('open',show&&mobile())}
$('collapse').onclick=()=>drawer(false);
function remember(){
 if(!ready)return;
 trail.push({tab,group,page,selected,query:$('query').value,origin:originFilter.value,scroll:scrollY});
 if(trail.length>40)trail.shift();$('return').hidden=false;
}
$('return').onclick=()=>{
 const prev=trail.pop();if(!prev)return;
 jump(prev.tab,prev.group,prev.query,prev);$('return').hidden=!trail.length;scrollTo(0,prev.scroll);
};
document.addEventListener('keydown',e=>{
 if(document.body.classList.contains('atlasMode'))return;
 if(e.key==='Escape'){drawer(false);return}
 if(e.key==='/'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){
  e.preventDefault();drawer(false);$('query').focus();$('query').select();
 }
});
function metrics(rows){const box=el(proof,'div',null,'facts');for(const [label,n] of rows){const cell=el(box,'div');el(cell,'small',label);el(cell,'strong',fmt(n));explain.attach(cell,metricHint(label,n),true)}}
function track(parent,n,total,cls=''){
 const rail=el(parent,'span',null,'track'),fill=el(rail,'i',null,cls);
 fill.style.width=(n!=null&&total>0?Math.min(100,100*n/total):0)+'%';
}
function overview(){
 const panel=el($('plot'),'div',null,'panel');
 const header=el(panel,'div',null,'legend');el(header,'strong','分析覆盖');button(header,'查看证据边界 →',()=>jump(6,0));
 const c=d.flow.coverage;
 const sets=[['文档核验',s.mode==='scip'?s.matched:null,s.documents,6,4,''],['程序流声明',c.analyzed,c.eligible,2,0,'blue'],['调用点绑定',s.mode==='scip'?s.bound:null,s.verifiedCalls,1,3,'gold'],['跨过程投影',d.inter?.projected,d.inter?.sites,2,4,'']];
 for(const [label,n,total,t,g,cls] of sets){
  const row=button(panel,'',()=>jump(t,g));row.className='barRow';el(row,'span',label);track(row,n,total,cls);
  const counts=n==null?'—':ratio(n,total);el(row,'small',counts);el(row,'b',n!=null&&total?Number(100*n/total).toFixed(1)+'%':'—');
  row.title=label+' · '+counts;row.setAttribute('aria-label',row.title);
  explain.attach(row,[label+' · '+counts,concept[label],n!=null&&total?'每 100 个符合这一行条件的对象，约有 '+(100*n/total).toFixed(1)+' 个被分析到。这不是准确率。':'目前没有可用的分母或没有启用这项分析。']);
 }
 if(d.commits.length){
  const area=el($('plot'),'div',null,'timeline'),head=el(area,'div',null,'legend');el(head,'strong','提交窗口 · 变更路径数');button(head,'查看全部 '+d.commits.length+' 次对比 →',()=>jump(5));
  const ticks=el(area,'div',null,'ticks');
  const peak=d.commits.reduce((max,c)=>Math.max(max,c.count),0),scale=Math.max(1,peak);
  for(const c of d.commits){const bar=button(ticks,'',()=>jump(5,0,c.sha));bar.title=c.date.slice(0,10)+' · '+c.count+' 条路径 · '+c.sha.slice(0,8);bar.setAttribute('aria-label',bar.title);explain.attach(bar,[bar.title,'这次提交与上一个主线版本相比，涉及 '+fmt(c.count)+' 条路径。','柱高按窗口内最多的 '+fmt(peak)+' 条路径缩放，不是代码行数。']);bar.style.height=Math.max(3,100*c.count/scale)+'%'}
  const axis=el(area,'div',null,'legend');el(axis,'span',d.commits[0].date.slice(0,10));el(axis,'span','最高 '+fmt(peak)+' 条路径');el(axis,'span',d.commits.at(-1).date.slice(0,10));
 }
}
function overviewDetail(){
 el(proof,'h2','快照摘要');el(proof,'p',s.mode==='scip'?'仅计入有索引依据的调用点。':'仅有语法证据，不按名称推断调用。','muted');
 metrics([['原生执行体',native?.functions.length],['可能派发点',native?.possible.length],['跨过程切片',d.inter?.slices.length],['解析异常',s.parseErrors]]);
 el(proof,'h3','来源分布 · 路径数');
 const groups=d.origins.groups.slice().sort((a,b)=>b.files-a.files),total=groups.reduce((a,b)=>a+b.files,0);
 for(const x of groups){
  const row=button(proof,'',()=>jump(3,0,'',{origin:x.origin,selected:0}));row.className='sourceRow';
  el(row,'span',labels[x.origin]);track(row,x.files,total,'blue');el(row,'span',fmt(x.files));explain.attach(row,[labels[x.origin]+' · '+fmt(x.files)+' 条路径','占全部 '+fmt(total)+' 条路径的 '+(total?pct(x.files/total):'—')+'。包含历史记录中已删除的路径。','来源由路径或文件头推断，不是人工确认。']);
 }
 el(proof,'p','包含历史路径。选择来源可查看对应热点。','muted');
 if(d.conditional?.files.length)el(proof,'p',d.conditional.files.length+' 个文件按指定编译配置恢复，不代表所有分支。','hint');
 if(d.project?.diagnostics)explain.attach(button(proof,'编译诊断涉及 '+fmt(d.project.diagnostics.filesWithErrors)+' 个文件 →',()=>jump(6,6)),['为什么语法通过还有编译诊断？','能读懂代码结构，不代表能找到所有依赖。缺失引用或编译条件也会产生诊断。','点开查看具体诊断代码和未能判定的调用。']);
 more('快照与索引信息',s);
}
function pathDetail(h){
 metrics([['最高复杂度',h.complexity],['修改次数',h.touches],['扇入',h.fanIn],['扇出',h.fanOut]]);
 const top=d.symbols.filter(x=>x.file===h.path&&x.kind==='function'&&x.complexity!=null&&!x.parseError).sort((a,b)=>b.complexity-a.complexity).slice(0,4);
 if(top.length){el(proof,'h3','函数定位 · 按复杂度');for(const x of top){
  const row=button(proof,x.name+' · L'+x.line+' · '+fmt(x.complexity),()=>locate(x.key));row.style.display='block';
 }}
}
function locate(key,block){
 const x=sym.get(key);if(!x)return;
 const g=d.flow.functions.some(f=>f.key===key)?0:1;
 jump(2,g,x.file,{key});drawer(true);
 if(g===0&&block!=null){
  const fn=d.flow.functions.find(f=>f.key===key);
  const button=proof.querySelector('.blocks')?.children[fn.blocks.findIndex(b=>b.id===block)];
  if(button){button.click();button.scrollIntoView({block:'nearest'})}
 }
}
function scatter(rows){
 const points=rows.filter(x=>x.complexity!=null&&x.touches!=null);
 if(!points.length){el($('plot'),'p','当前范围缺少同时具备复杂度与修改记录的文件。','hint');return}
 const wrap=el($('plot'),'div',null,'plotWrap'),canvas=el(wrap,'canvas'),tip=el(wrap,'div',null,'tip');tip.hidden=true;
 const w=850,h=270;canvas.width=w*2;canvas.height=h*2;canvas.setAttribute('aria-label','横轴为复杂度，纵轴为修改次数。可从下方列表选择同一文件。');
 const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.font='14px system-ui';
 const mx=points.reduce((m,x)=>Math.max(m,x.complexity),1),my=points.reduce((m,x)=>Math.max(m,x.touches),1);
 for(let i=0;i<=4;i++){
  const y=232-51*i;ctx.fillStyle='#546d7a';ctx.fillText(fmt(my*i/4),2,y+4);ctx.fillText(fmt(mx*i/4),46+i*189,257);ctx.fillStyle='#dce6eb';ctx.fillRect(46,y,760,1);
 }
 const dots=points.map(x=>({x:46+756*x.complexity/mx,y:232-204*x.touches/my,item:x})).sort((a,b)=>Number(a.item.frontier)-Number(b.item.frontier));
 for(const p of dots){ctx.beginPath();ctx.arc(p.x,p.y,p.item.frontier?7:4,0,Math.PI*2);ctx.fillStyle=p.item.frontier?'#00765c':'#3777bd90';ctx.fill()}
 function hit(e){const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height;let near=17,point;for(const p of dots){const delta=Math.hypot(x-p.x,y-p.y);if(delta<=near){near=delta;point=p}}return point}
 canvas.onpointermove=e=>{const p=hit(e);tip.hidden=!p;if(!p)return;tip.textContent=p.item.path+'\n复杂度 '+p.item.complexity+' · 修改 '+p.item.touches+' 次';tip.style.left=Math.max(0,Math.min(wrap.clientWidth-tip.offsetWidth,p.x/w*wrap.clientWidth+6))+'px';tip.style.top=Math.max(0,p.y/h*canvas.clientHeight-tip.offsetHeight-6)+'px'};
 canvas.onpointerleave=()=>tip.hidden=true;
 canvas.onclick=e=>{const p=hit(e);if(!p)return;const i=rows.indexOf(p.item);page=Math.floor(i/N);render(i%N);drawer(true)};
 const key=el($('plot'),'div',null,'legend');el(key,'span',fmt(points.length)+' 个可测文件 · 绿色为前沿');el(key,'span','修改次数 ↑　复杂度 →');
}
`;
