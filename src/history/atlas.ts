/** Standalone offline treemap. Only geometry depends on size, identity and viewport. */
export const atlasRuntime=String.raw`
function drawAtlas(host,ctx) {
  const {groups,layer,select,esc}=ctx;
  const width=host.clientWidth||850, height=host.clientHeight||390;
  host.classList.add('ca-atlas');
  if (!groups.length) {
    host.innerHTML='<div class="ca-atlas-message">暂无可展示的符号</div>';
    return;
  }
  const weight=g=>Number.isFinite(g.size)&&g.size>0?g.size:1;
  const nodes=groups.slice().sort((a,b)=>weight(b)-weight(a)||(a.id<b.id?-1:a.id>b.id?1:0));
  const sums=[0];
  for (const g of nodes) sums.push(sums[sums.length-1]+weight(g));
  const cells=[];
  // Split along the longer physical side at the nearest half-weight prefix.
  function split(from,to,x,y,w,h) {
    if (to-from===1) {
      cells.push(tile(nodes[from],x,y,w,h));
      return;
    }
    const total=sums[to]-sums[from], half=sums[from]+total/2;
    let lo=from+1,hi=to-1;
    while (lo<hi) {
      const mid=Math.floor((lo+hi)/2);
      if (sums[mid]<half) lo=mid+1; else hi=mid;
    }
    const cut=lo>from+1&&half-sums[lo-1]<=sums[lo]-half?lo-1:lo;
    const ratio=(sums[cut]-sums[from])/total;
    if (w*width>=h*height) {
      const a=w*ratio;
      split(from,cut,x,y,a,h);
      split(cut,to,x+a,y,w-a,h);
    } else {
      const a=h*ratio;
      split(from,cut,x,y,w,a);
      split(cut,to,x,y+a,w,h-a);
    }
  }
  function paint(value) {
    const teal=[196,237,224], gold=[255,216,138], coral=[255,136,119];
    const a=value<0.5?teal:gold,b=value<0.5?gold:coral;
    const t=value<0.5?value*2:value*2-1;
    return 'rgb('+a.map((n,i)=>Math.round(n+(b[i]-n)*t)).join(',')+')';
  }
  function tile(g,x,y,w,h) {
    const missing=!g.total||!Number.isFinite(g.score);
    const score=missing?0:Math.max(0,Math.min(1,g.score));
    const percent=missing?'—':Math.round(score*100)+'%';
    const bg=missing?'#e6ecf0':paint(score);
    const changed=g.changed||g.added||g.removed;
    const info=g.label+' · '+layer+' '+percent+' · '+g.total+' 符号 · 变更 '+g.changed+' · 新增 '+g.added+' · 删除 '+g.removed;
    const state=(missing?' ca-atlas-empty':'')+(changed?' ca-atlas-changed':'')+(g.active?' ca-atlas-active':'');
    const style='left:'+x+'%;top:'+y+'%;width:'+w+'%;height:'+h+'%;background-color:'+bg;
    const tip=esc(info);
    return '<button type="button" class="ca-atlas-cell'+state+'" style="'+style+'" title="'+tip+'" aria-label="'+tip+'" aria-pressed="'+!!g.active+'">'+
      '<span class="ca-atlas-inner"><span class="ca-atlas-name">'+esc(g.label)+'</span>'+
      '<span class="ca-atlas-rate">'+percent+'</span><span class="ca-atlas-meta">'+esc(String(g.total))+' 符号</span></span></button>';
  }
  split(0,nodes.length,0,0,100,100);
  host.innerHTML=cells.join('');
  Array.from(host.children).forEach((button,i)=>{button.onclick=()=>select(nodes[i].id)});
}
`;

export const atlasCss=String.raw`
.ca-atlas{position:relative;isolation:isolate;overflow:hidden;border-radius:12px;min-width:0}
.ca-atlas-message{position:absolute;inset:0;display:grid;place-items:center;background:#f1f5f7;color:#536779}
.ca-atlas .ca-atlas-cell{container-type:size;display:block;position:absolute;box-sizing:border-box;min-width:0;min-height:0;overflow:hidden;margin:0;padding:0;border:1px solid #fff;border-radius:7px;text-align:left;cursor:pointer;line-height:1.15;color:#192e38;font-variant-numeric:tabular-nums;box-shadow:inset 0 0 0 1px #102b3910;transition:background-color .18s,box-shadow .15s}
.ca-atlas .ca-atlas-empty{color:#435866}
.ca-atlas .ca-atlas-changed{box-shadow:inset 0 0 0 2px #305477}
.ca-atlas .ca-atlas-active{box-shadow:inset 0 0 0 3px #133248,inset 0 0 0 5px #ffffffc9}
.ca-atlas .ca-atlas-cell:hover,.ca-atlas .ca-atlas-cell:focus-visible{z-index:1;outline:2px solid #102b39;outline-offset:-3px;box-shadow:inset 0 0 0 5px #fff9}
.ca-atlas-inner{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:3px;padding:0 5px;pointer-events:none}
.ca-atlas-name,.ca-atlas-rate,.ca-atlas-meta{display:none;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%}
.ca-atlas-name{font-size:12px;font-weight:650}
.ca-atlas-rate{font-size:12px;font-weight:750;letter-spacing:-.03em;flex:none}
.ca-atlas-meta{font-size:11px;font-weight:500}
@container (min-width:46px) and (min-height:22px){.ca-atlas-rate{display:block}}
@container (min-width:102px) and (min-height:22px){.ca-atlas-inner{justify-content:space-between;padding:0 9px}.ca-atlas-name{display:block}}
@container (min-width:62px) and (min-height:50px){.ca-atlas-inner{flex-direction:column;justify-content:center}.ca-atlas-name{display:block}.ca-atlas-rate{font-size:16px}}
@container (min-width:115px) and (min-height:84px){.ca-atlas-inner{align-items:flex-start;padding:0 12px}.ca-atlas-name{font-size:14px}.ca-atlas-rate{font-size:21px}.ca-atlas-meta{display:block}}
@container (min-width:175px) and (min-height:118px){.ca-atlas-inner{padding:15px;gap:5px}.ca-atlas-name{font-size:16px}.ca-atlas-rate{font-size:clamp(24px,12cqw,32px)}.ca-atlas-meta{font-size:12px}}
@media (prefers-reduced-motion:reduce){.ca-atlas .ca-atlas-cell{transition:none}}
`;
