// Embedded in the offline viewer. Only the currently inspected execution body gets a DOM graph.
export const flowVisual=String.raw`
function flowDiagram(parent,blocks,edges,onPick){
 const panel=el(parent,'div',null,'flow-diagram');
 if(!blocks.length){el(panel,'small','此执行体没有可展示的基本块。');return ()=>{}}
 const status=el(panel,'small'),scroll=el(panel,'div');
 scroll.style.cssText='overflow:auto;max-height:320px;border:1px solid #d9e4e7;border-radius:10px;background:#f6f9fa;margin:6px 0;overscroll-behavior:contain';
 const note=el(panel,'small');note.style.cssText='display:block;margin-bottom:12px';
 const byId=new Map(blocks.map(b=>[b.id,b])),out=new Map(),into=new Map();
 for(const e of edges){
  if(!out.has(e.from))out.set(e.from,[]);out.get(e.from).push(e);
  if(!into.has(e.to))into.set(e.to,[]);into.get(e.to).push(e);
 }
 const first=(blocks.find(b=>b.kind.toLowerCase()==='entry')||blocks[0]).id;
 const labels=new Map(Object.entries({entry:'入口',exit:'出口',block:'基本块',return:'返回',statement:'语句',loop:'循环',branch:'分支',update:'更新',throw:'抛出',opaque:'不透明'}));
 const title=b=>'#'+b.id+' '+(labels.get(b.kind.toLowerCase())||b.kind);
 const isBranch=b=>b.kind==='branch'||b.kind==='loop'||(b.condition&&b.condition!=='None');
 const cap=24,edgeCap=56,large=blocks.length>cap||edges.length>edgeCap;
 const nodes=new Map(),paths=[];
 function svg(parent,tag,attrs,text){
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
  if(text!=null)n.textContent=String(text);parent.append(n);return n;
 }
 // On large graphs, show immediate predecessors and successors, not a misleading prefix.
 function draw(focus){
  const chosen=new Set(),rows=[];
  const put=(id,rank)=>{
   if(!byId.has(id)||chosen.has(id)||chosen.size>=cap)return;
   while(rows[rank]?.length>=3)rank++;
   (rows[rank]??=[]).push(id);chosen.add(id);
  };
  if(large){
   put(focus,0);
   for(const e of out.get(focus)||[])put(e.to,1);
   const predecessors=[];
   for(const e of into.get(focus)||[]){
    if(chosen.has(e.from)||!byId.has(e.from)||chosen.size>=cap)continue;
    chosen.add(e.from);predecessors.push(e.from);
   }
   while(predecessors.length)rows.unshift(predecessors.splice(0,3));
  }else{
   put(first,0);
   let rank=0;
   for(const b of blocks){
    if(!chosen.has(b.id))put(b.id,rows.length);
    while(rank<rows.length){
     for(const id of rows[rank])for(const e of out.get(id)||[])put(e.to,rank+1);
     rank++;
    }
   }
  }
  const visible=edges.filter(e=>chosen.has(e.from)&&(e.to===null||chosen.has(e.to))).slice(0,edgeCap);
  const width=Math.max(282,Math.max(...rows.map(row=>row.length))*128+58),height=rows.length*84+12;
  const pos=new Map();rows.forEach((row,r)=>row.forEach((id,i)=>pos.set(id,{x:width/2+128*(i-(row.length-1)/2),y:r*84+48,r})));
  nodes.clear();paths.length=0;scroll.replaceChildren();
  const canvas=svg(scroll,'svg',{width,height,viewBox:'0 0 '+width+' '+height,role:'group','aria-label':'控制流图，选择基本块查看对应证据',style:'display:block;margin:auto;max-width:none;font:12px system-ui,sans-serif'});
  status.textContent=(large?'局部控制流':'控制流')+' · '+chosen.size+' / '+blocks.length+' 块 · '+visible.length+' / '+edges.length+' 边';
  for(const [i,e] of visible.entries()){
   const a=pos.get(e.from),b=pos.get(e.to),group=svg(canvas,'g',{'data-edge':i});
   const branch=e.branch?e.branch+' · '+e.kind:e.kind;
   svg(group,'title',{},'#'+e.from+' → '+(b?'#'+e.to:'无目标')+' · '+branch);
   let d,tx,ty,lx,ly;
   const side=i%2===0?1:-1;
   if(!b){
    tx=a.x;ty=a.y+40;lx=tx+7;ly=ty-6;d='M '+tx+' '+(a.y+21)+' V '+ty;
   }else if(b.r===a.r+1){
    const mid=(a.y+b.y)/2;tx=b.x;ty=b.y-22;lx=(a.x+b.x)/2+4;ly=mid-3;
    d='M '+a.x+' '+(a.y+21)+' C '+a.x+' '+(mid+7)+' '+b.x+' '+(mid-7)+' '+tx+' '+ty;
   }else{
    const lane=side>0?width-10-(i%4)*4:10+(i%4)*4;
    tx=b.x+side*32;ty=b.y-22;lx=lane-3;ly=a.y+28;
    d='M '+(a.x+side*32)+' '+(a.y+21)+' v 10 H '+lane+' V '+(ty-10)+' H '+tx+' V '+ty;
   }
   const path=svg(group,'path',{d,fill:'none','stroke-linejoin':'round','stroke-dasharray':(!b||e.kind==='unknown'||e.kind==='false'||e.branch==='conditional')?'4 3':'none'});
   const tip=svg(group,'path',{d:'M '+(tx-4)+' '+(ty-6)+' l 4 6 4 -6 Z'});
   let tag=e.kind==='true'?'T':e.kind==='false'?'F':!b?'∅':'';
   if(tag)svg(group,'text',{x:lx,y:ly,fill:'#355361','font-size':10,'font-weight':700,stroke:'#f6f9fa','stroke-width':3,'paint-order':'stroke'},tag);
   paths.push({path,tip,e});
  }
  for(const [id,p] of pos){
   const b=byId.get(id),kind=title(b),caption=b.reachable===false?'不可达':b.line!=null?'L'+b.line:b.condition&&b.condition!=='None'?b.condition:b.operations+' 个操作';
   const g=svg(canvas,'g',{role:'button',tabindex:0,'data-block':id,'aria-label':kind+' · '+caption,style:'cursor:pointer'});
   svg(g,'title',{},kind+' · '+caption);
   const rect=svg(g,'rect',{x:p.x-54,y:p.y-21,width:108,height:42,rx:['entry','exit'].includes(b.kind.toLowerCase())?21:8,'stroke-dasharray':b.reachable===false?'4 3':'none'});
   svg(g,'text',{x:p.x,y:p.y-2,'text-anchor':'middle','font-weight':650},kind.length>15?kind.slice(0,14)+'…':kind);
   svg(g,'text',{x:p.x,y:p.y+13,'text-anchor':'middle','font-size':10},caption);
   const pick=()=>{onPick(id);highlight(id);if(!g.isConnected)nodes.get(id)?.g.focus({preventScroll:true})};
   g.addEventListener('click',pick);
   g.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();pick()}});
   explain.attach(g,()=>[kind+' · '+caption,'有 '+(into.get(id)?.length||0)+' 条边进入，'+(out.get(id)?.length||0)+' 条边离开。'+(b.reachable===false?'在当前模型里，从入口走不到这里。':isBranch(b)?'这里可能根据条件走不同的路。':'一个块把连续执行的操作放在一起。'),'蓝线进入，绿线离开。箭头表示可能的执行方向，不是运行轨迹。']);
    nodes.set(id,{g,rect,b,p});
  }
 }
 let anchor;
 function highlight(id){
  if(!byId.has(id))return;
  if(!nodes.size||large&&anchor!==id){draw(id);anchor=id}
  for(const [key,{g,rect,b}] of nodes){
   const selected=key===id,muted=b.reachable===false;
   g.setAttribute('aria-pressed',String(selected));
   g.setAttribute('fill',selected?'#fff':muted?'#5c6d79':'#192f42');
   rect.setAttribute('fill',selected?'#12685c':muted?'#edf1f3':isBranch(b)?'#fff2da':'#fff');
   rect.setAttribute('stroke',selected?'#06564f':isBranch(b)?'#c38c3f':'#a5b9c3');
   rect.setAttribute('stroke-width',selected?'2':'1');
  }
  for(const {path,tip,e} of paths){
   const active=e.from===id||e.to===id,color=e.from===id?'#12685c':e.to===id?'#2165c3':'#9bafba';
   path.setAttribute('stroke',color);path.setAttribute('stroke-width',active?'2.2':'1.3');tip.setAttribute('fill',color);
  }
  const p=nodes.get(id).p;
  if(p.y-23<scroll.scrollTop||p.y+23>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=Math.max(0,p.y-scroll.clientHeight/2);
  if(p.x-56<scroll.scrollLeft||p.x+56>scroll.scrollLeft+scroll.clientWidth)scroll.scrollLeft=Math.max(0,p.x-scroll.clientWidth/2);
  note.textContent='#'+id+' · '+(into.get(id)?.length||0)+' 入边 / '+(out.get(id)?.length||0)+' 出边 · 蓝色入边，绿色出边'+(large?'。仅示邻域，完整关系见控制边。':'。');
 }
 highlight(first);return highlight;
}
`;
