export const hotspotsCss=String.raw`
.ca-hotspots{height:100%;display:flex;flex-direction:column;gap:7px;background:#fff;color:#16374a;font-size:12px;container-type:inline-size;min-width:0}
.ca-hotspots .hs-tools,.ca-hotspots .hs-key{display:flex;flex-wrap:wrap;align-items:center;gap:5px 10px}
.ca-hotspots .hs-tools>div{display:flex;gap:2px;background:#eef3f6;border-radius:8px;padding:3px}
.ca-hotspots .hs-tools>div+div{margin-left:auto}
.ca-hotspots .hs-tools button{background:none;border:none;padding:5px 9px;font-size:12px!important;border-radius:6px;color:#456074;line-height:1.5}
.ca-hotspots .hs-tools button[aria-pressed=true]{color:white;background:#164656}
.ca-hotspots .hs-key{color:#506778;line-height:1.45}
.ca-hotspots .hs-scale{display:inline-block;height:8px;width:66px;margin:0 5px;border-radius:8px;background:linear-gradient(90deg,#d9f4ec,#fbe5a8,#ff927e)}
.ca-hotspots .hs-scroll{min-height:0;overflow:auto;flex:1;position:relative;border:1px solid #e2ebef;border-radius:9px}
.ca-hotspots table{border-spacing:0;table-layout:fixed;width:100%;font-variant-numeric:tabular-nums}
.ca-hotspots th,.ca-hotspots td{text-align:center;padding:6px 2px;font-size:12px;line-height:1.55}
.ca-hotspots th{background:#eff5f7;color:#39596a;position:sticky;top:0;z-index:1}
.ca-hotspots th:first-child,.ca-hotspots td:first-child{width:26%;text-align:left;padding-left:10px}
.ca-hotspots td:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.ca-hotspots td{border:2px solid white;border-radius:6px}
.ca-hotspots tr[role=button],.ca-hotspots g[role=button]{cursor:pointer}
.ca-hotspots tr[role=button]:is(:focus-visible,:hover){outline:2px solid #077f77;outline-offset:-2px;background:#eaf8f5}
.ca-hotspots g[role=button]:is(:focus-visible,:hover) circle{stroke:#102e41;stroke-width:3;fill-opacity:1}
.ca-hotspots .hs-small{color:#955200;font-weight:bold;margin-right:4px}
.ca-hotspots .hs-plot{display:flex;gap:6px;align-items:stretch;flex:1;min-height:0}
.ca-hotspots svg{width:72%;height:100%;display:block;min-height:0}
.ca-hotspots .hs-rank{text-align:left;width:100%;border:0;border-bottom:1px solid #e4ecef;border-radius:0;padding:6px;font-size:12px!important;overflow-wrap:anywhere}
.ca-hotspots .hs-rank:hover{background:#eff9f7;outline-offset:-2px}
.ca-hotspots .hs-rank span{display:block;color:#506778;font-size:11px}
.ca-hotspots .hs-empty{margin:auto;text-align:center;color:#567182;padding:14px}
@container (max-width:540px){.ca-hotspots .hs-tools{gap:4px}.ca-hotspots .hs-tools button{padding:4px 5px;font-size:11px!important}.ca-hotspots th,.ca-hotspots td{font-size:10px;padding:5px 0;border-width:1px}.ca-hotspots th:first-child,.ca-hotspots td:first-child{padding-left:3px;width:25%}.ca-hotspots .hs-key{font-size:11px;gap:3px 7px}.ca-hotspots .hs-plot{flex-direction:column}.ca-hotspots svg{width:100%;height:68%}.ca-hotspots .hs-rank{display:flex;gap:5px;justify-content:space-between}.ca-hotspots .hs-rank span{white-space:nowrap}}
`;

// Independent of the page shell: all event handlers belong to the replaceable local root.
export const hotspotsRuntime=String.raw`
function drawHotspots(host,ctx){
 const esc=x=>ctx.esc(String(x));
 const sample=10;
 const columns=[['hot','叠加'],['complex','复杂'],['cycle','环内'],['coupled','耦合'],['untested','盲区'],['unknown','未知']];
 const rows=ctx.nodes.map((node,index)=>({...node,index,ratio:node.total>0?node.hot/node.total:null}));
 const percent=v=>v==null?'—':Math.round(100*v)+'%';
 const marker=r=>r.total>0&&r.total<sample?'<span class="hs-small">◇</span>':'';
 const hint=r=>r.label+' · '+r.total+' 符号 · 叠加 '+r.hot+' ('+percent(r.ratio)+') · 跨组入边 '+r.fanIn;
 let mode='table',sort='count';
 function heat(v){
  if(v==null)return '#edf1f4';
  const t=Math.min(1,Math.max(0,v))*2;
  const low=[217,244,236],mid=[251,229,168],high=[255,146,126];
  const a=t<1?low:mid,b=t<1?mid:high;
  return 'rgb('+a.map((n,i)=>Math.round(n+(b[i]-n)*(t<1?t:t-1))).join(',')+')';
 }
 function table(){
  const head=columns.map(c=>'<th scope="col">'+c[1]+'</th>').join('');
  const body=rows.map(r=>{
   const cells=columns.map(([key,name])=>{
    const denom=key==='untested'?(r.testable??r.total):r.total;
    const rate=denom?r[key]/denom:null;
    const tip=denom?name+' · '+r[key]+' / '+denom+' · '+percent(rate):name+' · 无可用样本';
    return '<td style="background:'+heat(rate)+'" title="'+tip+'">'+(key==='hot'&&sort==='count'&&r.total?r.hot:percent(rate))+'</td>';
   }).join('');
   return '<tr tabindex="0" role="button" data-hs-group="'+r.index+'" title="'+esc(hint(r))+'" aria-label="'+esc(hint(r))+'"><td>'+marker(r)+esc(r.label)+'</td><td>'+r.total+'</td>'+cells+'</tr>';
  }).join('');
  return '<div class="hs-scroll"><table><thead><tr><th scope="col">模块</th><th scope="col">符号</th>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>';
 }
 function plot(){
  const valid=rows.filter(r=>r.total>0);
  if(!valid.length)return '<div class="hs-empty">暂无可计算密度的符号</div>';
  const mobile=host.clientWidth<541;
  const width=Math.max(280,Math.round(host.clientWidth*(mobile?1:.71))),height=mobile?213:303;
  const left=46,right=width-30,top=35,bottom=height-42;
  const maxIn=valid.reduce((n,r)=>Math.max(n,r.fanIn),1);
  const maxSize=valid.reduce((n,r)=>Math.max(n,r.total),1);
  const stride=Math.max(1,Math.ceil(maxIn/4)),limit=Math.ceil(maxIn/stride)*stride;
  let svg='<svg viewBox="0 0 '+width+' '+height+'" aria-label="横轴叠加密度，纵轴跨组入边" style="font:11px system-ui;fill:#426074"><text x="8" y="14">跨组入边 ↑</text>';
  for(let v=0;v<=limit;v+=stride){
   const y=bottom-(bottom-top)*v/limit;
   svg+='<path stroke="#dce6eb" d="M'+left+' '+y+'H'+right+'"/><text x="'+(left-10)+'" y="'+(y+4)+'" text-anchor="end">'+v+'</text>';
  }
  for(let i=0;i<=4;i++){
   const x=left+(right-left)*i/4;
   svg+='<path stroke="#e4edf0" stroke-dasharray="3 4" d="M'+x+' '+top+'V'+bottom+'"/><text x="'+x+'" y="'+(bottom+21)+'" text-anchor="middle">'+i*25+'%</text>';
  }
  svg+='<text x="'+right+'" y="'+(height-3)+'" text-anchor="end">叠加密度 →</text>';
  const bubbles=valid.map((r,i)=>({r,rank:i+1})).sort((a,b)=>b.r.total-a.r.total);
  for(const {r,rank} of bubbles){
   const x=left+(right-left)*r.ratio,y=bottom-(bottom-top)*r.fanIn/limit;
   const radius=Math.max(4,(mobile?14:20)*Math.sqrt(r.total/maxSize));
   const color=r.total<sample?'#a36914':r.ratio>=.5?'#cd533f':'#08786d';
   const tip=esc(hint(r));
   svg+='<g role="button" tabindex="0" aria-label="'+tip+'" data-hs-group="'+r.index+'"><title>'+tip+'</title><circle cx="'+x+'" cy="'+y+'" r="'+radius+'" fill="'+heat(r.ratio)+'" fill-opacity=".82" stroke="'+color+'" stroke-width="1.6"'+(r.total<sample?' stroke-dasharray="3 2"':'')+'/>'+(rank<=3&&radius>=8?'<text x="'+x+'" y="'+(y+4)+'" text-anchor="middle" fill="#133448" font-weight="700">'+rank+'</text>':'')+'</g>';
  }
  const ranking=valid.map((r,i)=>'<button class="hs-rank" data-hs-group="'+r.index+'" title="'+esc(hint(r))+'">'+marker(r)+(i+1)+'. '+esc(r.label)+'<span>'+r.hot+'/'+r.total+' · '+percent(r.ratio)+' · 入边 '+r.fanIn+'</span></button>').join('');
  return '<div class="hs-plot">'+svg+'</svg><div class="hs-scroll">'+ranking+'</div></div>';
 }
 function render(){
  rows.sort((a,b)=>Number(!a.total)-Number(!b.total)||(sort==='density'?(Number(a.total<sample)-Number(b.total<sample)||b.ratio-a.ratio):0)||b.hot-a.hot||b.total-a.total||a.index-b.index);
  const toggle=(key,id,name,selected)=>'<button type="button" data-hs-'+key+'="'+id+'" aria-pressed="'+(id===selected)+'">'+name+'</button>';
  const tools='<div class="hs-tools"><div>'+toggle('mode','table','热力表',mode)+toggle('mode','plot','气泡图',mode)+'</div><div>'+toggle('sort','count','按数量',sort)+toggle('sort','density','按密度',sort)+'</div></div>';
  const note=mode==='table'?'<span>低<i class="hs-scale"></i>高</span> 颜色为各项占比 · 叠加列显示'+(sort==='count'?'数量':'密度'):'气泡大小为符号规模 · 同位置可从排名选择 · 虚线为小样本';
  const legend='<div class="hs-key">'+note+'<span>◇ 小样本 &lt; 10'+(sort==='density'?'，密度排序置后':'')+'</span></div>';
  host.innerHTML='<div class="ca-hotspots">'+tools+legend+(rows.length?(mode==='table'?table():plot()):'<div class="hs-empty">暂无模块数据</div>')+'<div class="hs-key">叠加密度 = 多项信号叠加的符号数 / 当前组符号数 · 选择模块查看证据</div></div>';
  const root=host.firstElementChild||host;
  function activate(ev){
   const target=ev.target.closest('[data-hs-group],[data-hs-mode],[data-hs-sort]');
   if(!target)return;
   const d=target.dataset;
   if(d.hsGroup!==undefined){const n=ctx.nodes[Number(d.hsGroup)];if(n)ctx.onGroup(n.id);return}
   if(d.hsMode)mode=d.hsMode;
   if(d.hsSort)sort=d.hsSort;
   render();
  }
  root.onclick=activate;
  root.onkeydown=ev=>{if((ev.key==='Enter'||ev.key===' ')&&ev.target.tagName!=='BUTTON'){ev.preventDefault();activate(ev)}};
 }
 render();
}
`;
