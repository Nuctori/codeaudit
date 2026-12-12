export const relationsCss = String.raw`
.cr-rel{display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;color:#15384c;background:#f7fafb;font:13px/1.4 system-ui,sans-serif;overflow:auto;container-type:inline-size}
.cr-rel *{box-sizing:border-box}
.cr-rel button,.cr-rel select{font:inherit;min-width:0;color:inherit;cursor:pointer;border:1px solid #d4e4e9;background:white;padding:4px 7px;border-radius:6px}
.cr-rel button:disabled{cursor:default;opacity:.4}
.cr-rel button:hover:not(:disabled),.cr-rel button:focus-visible{outline:2px solid #138878;outline-offset:-2px}
.cr-rel .cr-tools,.cr-rel footer,.cr-rel .cr-pages{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 8px;margin:0;font-size:12px}
.cr-rel .cr-tools select{max-width:45%;flex:1 1 120px}
.cr-rel .cr-tools small{margin-left:auto;color:#456174;font-size:12px}
.cr-rel .cr-pages{padding:2px 0;justify-content:space-between;gap:3px;flex:1}
.cr-rel .cr-pages span{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.cr-rel .cr-scroll{overflow:auto;min-height:150px;flex:1 1 auto;overscroll-behavior:contain}
.cr-rel .cr-lanes{display:grid;grid-template-columns:minmax(0,1fr) minmax(74px,23%) minmax(0,1fr);align-items:center;padding:0 8px 5px;gap:4px 0}
.cr-rel .cr-lanes>strong{text-align:center;font-size:12px;color:#587080;padding:3px}
.cr-rel .cr-node{text-align:left;display:block;padding:4px 9px;overflow:hidden}
.cr-rel .cr-node b,.cr-rel .cr-node small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.cr-rel .cr-node small{font-size:11px;color:#527080}
.cr-rel .cr-node em{font-style:normal;color:#b94634}
.cr-rel .cr-lane{border:none;display:flex;align-items:center;padding:6px 0;background:transparent;border-radius:0;color:#087567}
.cr-rel .cr-lane::before,.cr-rel .cr-lane::after{content:'';flex:1;height:var(--weight);background:currentColor}
.cr-rel .cr-lane::after{height:14px;clip-path:polygon(0 calc(50% - var(--half)),calc(100% - 8px) calc(50% - var(--half)),calc(100% - 8px) 0,100% 50%,calc(100% - 8px) 100%,calc(100% - 8px) calc(50% + var(--half)),0 calc(50% + var(--half)))}
.cr-rel .cr-lane b{padding:2px 5px;font-size:12px;background:#e1f4f0;border-radius:5px;font-variant-numeric:tabular-nums}
.cr-rel .cr-lane[data-mutual=true]{color:#b84434}.cr-rel .cr-lane[data-mutual=true] b{background:#fde5dd}
.cr-rel table{border-spacing:2px;table-layout:fixed;width:max-content;min-width:100%;font-size:12px}
.cr-rel th{position:sticky;left:0;background:#eef4f7;z-index:1;max-width:145px;text-align:left}
.cr-rel thead th{top:0;left:auto;vertical-align:bottom;z-index:2;height:95px;text-align:center}
.cr-rel thead th:first-child{left:0;z-index:3;text-align:left;padding:6px}
.cr-rel th button{border:none;background:transparent;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;text-align:left;max-width:145px;width:100%}
.cr-rel thead button{writing-mode:vertical-rl;transform:rotate(180deg);width:30px;max-height:94px;display:inline-block}
.cr-rel td{padding:0;min-width:31px;text-align:center;background:#ecf1f4;color:#698193;height:29px}
.cr-rel td button{border:0;width:100%;height:100%;border-radius:3px;font-weight:600;color:#103d40;padding:3px;background:rgba(37,183,156,var(--shade))}
.cr-rel td button[data-mutual=true]{background:rgba(255,126,95,var(--shade));color:#702a1b;box-shadow:inset 0 0 0 1px #d4654b}
.cr-rel button[aria-pressed=true]{outline:2px solid #16354c;outline-offset:-2px}
.cr-rel .cr-dual{color:#b34430}.cr-rel .cr-single{color:#077463}.cr-rel .cr-none{margin:auto;padding:18px;color:#506878}
@container (max-width:480px){.cr-rel .cr-node{font-size:12px;padding:5px 4px}.cr-rel .cr-node small{font-size:10px}.cr-rel th,.cr-rel th button{max-width:100px}.cr-rel .cr-tools select{max-width:60%}.cr-rel .cr-lanes{padding:0 3px}.cr-rel footer{font-size:11px}}
`;

// All state, lookup indexes and event handlers are scoped to this render host.
export const relationsRuntime = String.raw`
function drawRelations(host,ctx){
 const {nodes,links,mode}=ctx;
 const esc=value=>ctx.esc(String(value));
 const matrix=mode==='matrix',small=host.clientWidth>0&&host.clientWidth<530;
 const pageSize=small?10:20;
 const laneSize=Math.max(3,Math.min(9,Math.floor(((host.clientHeight||420)-(small?143:104))/52)));
 const ids=new Map(nodes.map((n,i)=>[n.id,i]));
 const pairs=new Map(),weights=nodes.map(()=>0),ranked=[];
 links.forEach((l,i)=>{
  const a=ids.get(l.from),b=ids.get(l.to);
  if(a===undefined||b===undefined||a===b||!Number.isFinite(l.count)||l.count<=0)return;
  const item={a,b,i,count:l.count};
  pairs.set(a+':'+b,item);ranked.push(item);weights[a]+=l.count;weights[b]+=l.count;
 });
 ranked.sort((x,y)=>y.count-x.count||x.i-y.i);
 const order=nodes.map((_,i)=>i).sort((a,b)=>weights[b]-weights[a]||a-b);
 const label=i=>String(nodes[i].label||nodes[i].id);
 const info=i=>label(i)+' · '+nodes[i].total+' 符号 · 问题 '+nodes[i].hot;
 const abbr=(i,n)=>{const chars=Array.from(label(i));return esc(chars.length>n?'…'+chars.slice(1-n).join(''):label(i))};
 let focus=-1,page=0,row=0,col=0;
 function node(i,lane){
  const title=esc(info(i));
  return '<button type="button" class="'+(lane?'cr-node':'cr-head')+'" data-group="'+i+'" title="'+title+'" aria-label="'+title+'">'+
   (lane?'<b>'+abbr(i,small?12:34)+'</b><small>'+esc(nodes[i].total)+' · <em>问题 '+esc(nodes[i].hot)+'</em></small>':abbr(i,12))+'</button>';
 }
 function edge(e,lane){
  const reverse=pairs.get(e.b+':'+e.a);
  const title=esc(label(e.a)+' → '+label(e.b)+' · '+e.count+' 次调用'+(reverse?' · 反向 '+reverse.count:''));
  const ratio=Math.log1p(e.count)/Math.log1p(ranked[0].count),w=1+ratio*3;
  const number=e.count<10000?String(e.count):e.count.toExponential(1);
  return '<button type="button" data-edge="'+e.i+'" data-mutual="'+!!reverse+'" class="'+(lane?'cr-lane':'cr-cell')+'" aria-label="'+title+'" title="'+title+'" style="--shade:'+(0.16+ratio*.54)+';--weight:'+w+'px;--half:'+w/2+'px">'+(lane?'<b>'+number+'</b>':number)+'</button>';
 }
 function pager(name,title,start,size,total){
  const end=Math.min(total,start+size);
  return '<span>'+title+' <button type="button" aria-label="上一页'+title+'" data-'+name+'="-1" '+(start===0?'disabled':'')+'>‹</button>'+(start+1)+'–'+end+' / '+total+'<button type="button" aria-label="下一页'+title+'" data-'+name+'="1" '+(end>=total?'disabled':'')+'>›</button></span>';
 }
 function grid(axis){
  const columns=axis.slice(col,col+pageSize);
  const head=columns.map(i=>'<th scope="col">'+node(i,false)+'</th>').join('');
  const body=axis.slice(row,row+pageSize).map(i=>'<tr><th scope="row">'+node(i,false)+'</th>'+columns.map(j=>{
   const e=pairs.get(i+':'+j);
   return '<td>'+(e?edge(e,false):i===j?'—':'')+'</td>';
  }).join('')+'</tr>').join('');
  return '<table aria-label="调用依赖矩阵"><thead><tr><th>行调用列<br>行 → 列</th>'+head+'</tr></thead><tbody>'+body+'</tbody></table>';
 }
 function lanes(list){
  return '<div class="cr-lanes"><strong>调用方</strong><strong>调用 →</strong><strong>被调用方</strong>'+list.slice(page,page+laneSize).map(e=>node(e.a,true)+edge(e,true)+node(e.b,true)).join('')+'</div>';
 }
 function render(){
  const list=focus<0?ranked:ranked.filter(e=>e.a===focus||e.b===focus);
  const near=new Set(list.flatMap(e=>[e.a,e.b]));
  const axis=focus<0?order:[focus,...order.filter(i=>i!==focus&&near.has(i))];
  const options=order.map(i=>'<option value="'+i+'" '+(focus===i?'selected':'')+'>'+esc(info(i))+'</option>').join('');
  const tools='<div class="cr-tools"><select aria-label="聚焦模块及直接邻居"><option value="">全部模块</option>'+options+'</select><small>'+nodes.length+' 模块 · '+list.length+' 关系 · 调用量优先</small></div>';
  const legend='<footer><span class="cr-single">● 单向</span><span class="cr-dual">● 双向</span>'+(matrix?'行调用列 · 颜色越深调用越多 · — 自身':'线宽表示调用量 · 点击连线查证')+'</footer>';
  const pages=matrix?pager('rows','行',row,pageSize,axis.length)+pager('cols','列',col,pageSize,axis.length):pager('next','显示',page,laneSize,list.length);
  const content=list.length?'<div class="cr-scroll">'+(matrix?grid(axis):lanes(list))+'</div><div class="cr-tools"><div class="cr-pages">'+pages+'</div></div>'+legend:'<p class="cr-none">当前范围无调用关系</p>';
  host.innerHTML='<div class="cr-rel">'+tools+content+'</div>';
 }
 host.onchange=event=>{
  if(event.target.closest&&!event.target.closest('.cr-rel select'))return;
  focus=event.target.value===''?-1:Number(event.target.value);page=row=col=0;render();
 };
 host.onclick=event=>{
  const b=event.target.closest('.cr-rel button');if(!b||b.disabled)return;
  const d=b.dataset;
  if(d.group!==undefined){ctx.onGroup(nodes[Number(d.group)].id);return}
  if(d.edge!==undefined){
   const prev=host.querySelector?.('.cr-rel [aria-pressed=true]');prev?.removeAttribute('aria-pressed');
   b.setAttribute?.('aria-pressed','true');ctx.onEdge(links[Number(d.edge)]);return;
  }
  if(d.next!==undefined)page+=Number(d.next)*laneSize;
  else if(d.rows!==undefined)row+=Number(d.rows)*pageSize;
  else if(d.cols!==undefined)col+=Number(d.cols)*pageSize;
  else return;
  render();
 };
 render();
}
`;
