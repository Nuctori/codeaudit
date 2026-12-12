export const edgesCss = String.raw`
.ca-edges{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-width:0;color:#173453;background:#fbfdff;font:13px/1.4 system-ui,sans-serif;border-radius:12px;overflow:hidden}
.ca-edges .ce-tools,.ca-edges .ce-meta{display:flex;align-items:center;gap:9px;padding:6px 10px;flex-wrap:wrap}
.ca-edges .ce-tools{border-bottom:1px solid #dfeaf2;background:white}
.ca-edges select{min-width:0;max-width:48%;font:inherit;background:#fff;color:#173453;border:1px solid #bad0dd;border-radius:6px;padding:4px}
.ca-edges .ce-total{margin-left:auto;color:#526d83;font-size:12px}
.ca-edges .ce-meta{font-size:12px;background:#eef6f9;min-height:26px;box-sizing:border-box}
.ca-edges .ce-note{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:85px}
.ca-edges svg{display:block;width:100%;min-height:0;flex:1;overflow:hidden}
.ca-edges svg text{fill:#173453;font:500 12px system-ui,sans-serif;pointer-events:none}
.ca-edges svg .ce-head{fill:#51718c;font-weight:600;letter-spacing:1px}
.ca-edges [role=button]{cursor:pointer;outline:none}
.ca-edges .ce-link:is(:hover,:focus-visible,[aria-pressed=true]) .ce-stroke{stroke-width:4;opacity:1}
.ca-edges svg:has(.ce-link:hover) .ce-link:not(:hover) .ce-stroke{opacity:.14}
.ca-edges .ce-node:is(:hover,:focus-visible) rect{stroke:#007b72;stroke-width:2;fill:#dff7f4}
.ca-edges .ce-empty{margin:auto;text-align:center;padding:20px;color:#526d83}
`;

// Bipartite projection: the same group may appear on both sides, always caller → callee.
export const edgesRuntime = String.raw`
function drawEdges(host,ctx){
 const groups=new Map(ctx.groups.map(g=>[g.id,g]));
 const esc=s=>ctx.esc(String(s));
 const delta=e=>e.added+e.removed;
 const edges=ctx.edges.filter(e=>e.from!==e.to && groups.has(e.from) && groups.has(e.to) && (e.count||delta(e)))
   .sort((a,b)=>delta(b)-delta(a)||b.count-a.count||a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
 const ids=new Set(edges.flatMap(e=>[e.from,e.to]));
 const choices=ctx.groups.filter(g=>ids.has(g.id));
 let focus=null,selected=null;
 const label=id=>String(groups.get(id).label||id);
 const title=e=>label(e.from)+' → '+label(e.to)+' · 当前 '+e.count+' · 新增 '+e.added+' · 移除 '+e.removed;
 const color=e=>!e.count?'#d54e4a':e.added?'#2374d3':e.removed?'#cd5349':'#288b83';
 function shorten(s,w){
   const chars=Array.from(s),units=x=>x.charCodeAt(0)>255?12:7;
   if(chars.reduce((v,x)=>v+units(x),0)<=w)return s;
   let tail='';w-=13;
   for(let i=chars.length-1;i>=0 && w>=units(chars[i]);i--){tail=chars[i]+tail;w-=units(chars[i])}
   return '…'+tail;
 }
 function render(){
   const width=Math.max(260,Math.floor(host.clientWidth||850)),small=width<530;
   const height=300,box=Math.min(235,Math.floor(width*(small?.33:.29))),margin=8;
   const pool=focus===null?edges:edges.filter(e=>e.from===focus||e.to===focus);
   const visible=pool.slice(0,small?6:9);
   const options=choices.map(g=>'<option value="'+esc(g.id)+'"'+(focus===g.id?' selected':'')+'>'+esc(label(g.id))+'</option>').join('');
   const toolbar='<div class="ce-tools"><select aria-label="聚焦调用关系"><option value="">全部节点</option>'+options+'</select><span class="ce-total">显示 '+visible.length+' / '+pool.length+' 条关系 · 变化优先</span></div>';
   if(!visible.length){host.innerHTML='<div class="ca-edges"><div class="ce-empty">暂无组间调用关系<br>当前范围内未发现可展示的跨组依赖。</div></div>';return}
   const left=[...new Set(visible.map(e=>e.from))],right=[...new Set(visible.map(e=>e.to))];
   // Sort each target by the barycenter of its sources to reduce crossings.
   function center(id){const incoming=visible.filter(e=>e.to===id);return incoming.reduce((v,e)=>v+left.indexOf(e.from),0)/incoming.length}
   right.sort((a,b)=>center(a)-center(b));
   const y=(side,id)=>Math.round(24+(side.indexOf(id)+.5)*(height-24)/side.length);
   const x1=margin+box,x2=width-x1,mid=(x2-x1)*.44;
   const prefix='ce'+Math.random().toString(36).slice(2)+'-';
   let svg='<svg viewBox="0 0 '+width+' '+height+'" aria-label="从左侧调用方指向右侧被调用方">';
   svg+='<text class="ce-head" x="'+(margin+box/2)+'" y="16" text-anchor="middle">调用方</text><text class="ce-head" x="'+(width-margin-box/2)+'" y="16" text-anchor="middle">被调用方</text>';
   const links=visible.map((e,i)=>{
     const a=y(left,e.from),b=y(right,e.to),c=color(e),marker=prefix+i;
     const path='M '+x1+' '+a+' C '+(x1+mid)+' '+a+' '+(x2-mid)+' '+b+' '+(x2-2)+' '+b;
     const tip=esc(title(e));
     return '<defs><marker id="'+marker+'" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0L9 5L0 10Z" fill="'+c+'"/></marker></defs>'+
       '<g class="ce-link" data-edge="'+i+'" role="button" tabindex="0" aria-label="'+tip+'" aria-pressed="'+(selected===e)+'"><title>'+tip+'</title>'+
       '<path d="'+path+'" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke"/>'+
       '<path class="ce-stroke" d="'+path+'" stroke="'+c+'" stroke-width="'+Math.min(3,1.5+Math.log2(e.count+1)*.23)+'" opacity="'+(delta(e)?1:.72)+'" fill="none"'+(e.removed?' stroke-dasharray="6 4"':'')+' marker-end="url(#'+marker+')"/></g>';
   });
   svg+=links.join('');
   for(const side of [left,right])for(const id of side){
     const group=groups.get(id),active=group.active||id===focus;
     const x=side===left?margin:x2,cy=y(side,id),name=label(id);
     svg+='<g role="button" class="ce-node" tabindex="0" data-node="'+esc(id)+'" aria-label="下钻 '+esc(name)+'"><title>'+esc(name)+' · 点击下钻</title>'+
       '<rect x="'+x+'" y="'+(cy-13)+'" width="'+box+'" height="26" rx="6" fill="'+(active?'#d8f6ef':'#fff')+'" stroke="'+(active?'#168b7b':'#c7dce6')+'"/>'+
       '<circle cx="'+(x+10)+'" cy="'+cy+'" r="3" fill="'+(group.changed?'#f17a63':'#218b81')+'"/>'+
       '<text x="'+(x+18)+'" y="'+(cy+4)+'">'+esc(shorten(name,box-24))+'</text></g>';
   }
   const note=selected?title(selected):'选边查证据 · 选节点下钻';
   host.innerHTML='<div class="ca-edges">'+toolbar+svg+'</svg><div class="ce-meta"><span style="color:#2374d3">━ 新增</span><span style="color:#c14340">┄ 移除</span><span style="color:#16746d">━ 原有</span><span class="ce-note" title="'+esc(note)+'">'+esc(note)+'</span></div></div>';
   const root=host.querySelector('.ca-edges')||host;
   root.onchange=ev=>{focus=ev.target.value||null;selected=null;render();rootAfter().querySelector('select')?.focus()};
   function rootAfter(){return host.querySelector('.ca-edges')||host}
   function target(ev){return ev.target.closest('[data-edge],[data-node]')}
   function describe(ev){
     const el=target(ev),edge=el&&visible[el.dataset.edge],text=edge?title(edge):el?label(el.dataset.node):selected?title(selected):note;
     const info=root.querySelector('.ce-note');if(info){info.textContent=text;info.title=text}
   }
   root.onmouseover=root.onfocusin=describe;
   root.onclick=ev=>{
     const el=target(ev);if(!el)return;
     if(el.dataset.node!==undefined){ctx.select(el.dataset.node);return}
     selected=visible[el.dataset.edge];
     if(selected){root.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');el.setAttribute?.('aria-pressed','true');describe(ev);ctx.inspectEdge(selected)}
   };
   root.onkeydown=ev=>{if((ev.key==='Enter'||ev.key===' ')&&target(ev)){ev.preventDefault();root.onclick(ev)}};
 }
 render();
}
`;
