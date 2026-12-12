import type {Evolution} from './evolution';

/** Standalone, offline page. Only static markup is parsed as HTML; all paths/subjects are text nodes. */
export function renderEvolution(model:Evolution){
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CodeAudit · 文件演化</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1500px;padding:32px 4%;font:15px/1.65 system-ui;color:#19354a;background:#f3f6f8}header{border-top:4px solid #147c76;padding:18px 0}h1{font-size:26px;margin:6px 0}small,p{color:#516b7f}b{color:#11736f}button,input,select{border:1px solid #c7d6dd;border-radius:8px;background:white;color:inherit;font:inherit;padding:7px 12px;max-width:100%}button{cursor:pointer}button:hover,button[aria-pressed=true]{background:#105e60;color:white}button:disabled{opacity:.5;cursor:auto}section,aside{background:white;border-radius:14px;padding:20px;min-width:0}main{display:grid;grid-template-columns:minmax(0,2fr) minmax(260px,1fr);gap:18px}nav{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 18px}#list button{display:block;width:100%;margin-top:8px;text-align:left;overflow-wrap:anywhere;background-image:linear-gradient(90deg,#52b8aa30 var(--w),transparent var(--w))}#list span{display:block;font-size:13px;font-variant-numeric:tabular-nums}aside{align-self:start;position:sticky;top:12px;max-height:90vh;overflow:auto;overflow-wrap:anywhere}article{border-bottom:1px solid #e1e8ec;padding:10px 0}code{font-size:12px}#spark{display:flex;gap:2px;height:60px;align-items:end;margin:12px 0}#spark i{flex:1;background:#2b998e;border-radius:2px;min-height:2px}#spark .bulk{background:#cb884e}footer{margin-top:14px;display:flex;align-items:center;gap:10px} @media(max-width:820px){main{display:block}aside{position:static;margin-top:14px}body{padding:14px}}
</style><header><b>CODEAUDIT　/　GIT HISTORY</b><h1>文件演化</h1><div id="summary"></div><div id="spark"></div><small>从旧到新 · 柱高为每次改动的文件数 · 橙色为批量提交。修改频繁不等于有缺陷，共同变化不证明调用关系。</small></header>
<main><section><nav><button id="hot">文件热点</button><button id="pair">共同变化</button><input id="q" placeholder="筛选路径" aria-label="筛选路径"><select id="sort" aria-label="排序"><option value="touches">修改次数</option><option value="trend">升温幅度</option><option value="volume">行增删量</option></select></nav><small id="hint"></small><div id="list"></div><footer><button id="prev">上一页</button><small id="page"></small><button id="next">下一页</button></footer></section><aside id="proof" aria-live="polite"></aside></main>
<p>按 Git 第一父链的相邻提交比较，不含首次基线和工作区改动。每个路径每次提交计一次，含新增与删除；重命名视作删旧增新。行数含二进制或不可计量时记为 —。仅统计当前目录范围。关联样本不足 3 次时请谨慎使用。</p>
<script type="application/json" id="data">${JSON.stringify(model).replace(/</g,'\\u003c')}</script><script>
const $=id=>document.getElementById(id),m=JSON.parse($('data').textContent),n=m.commits.length,limit=15;
function el(parent,tag,text){const node=document.createElement(tag);node.textContent=text;parent.append(node);return node}
$('summary').textContent=n?n+' 次提交对比　/　'+m.files.length+' 个路径　/　'+m.pairs.length+' 组共同变化　/　'+m.bulk+' 次批量提交':'无相邻提交可比较。请检查仓库历史及浅克隆边界。';
const peak=m.commits.reduce((mx,c)=>Math.max(mx,c.count),1);
for(const c of m.commits){const bar=el($('spark'),'i','');bar.style.height=100*c.count/peak+'%';bar.title=c.sha.slice(0,8)+' · '+c.count+' 个文件 · '+c.subject;if(c.wide)bar.className='bulk'}
let pair=false,page=0;
function details(row,button){
 const proof=$('proof');proof.replaceChildren();
 for(const b of $('list').children)b.setAttribute('aria-pressed',String(b===button));
 el(proof,'b','提交证据 · '+row.evidence.length+' 次');el(proof,'h3',pair?row.a+' ↔ '+row.b:row.path);
 if(pair)el(proof,'p','在修改 A 的 '+row.denA+' 次合格提交中，B 同时修改 '+row.together+' 次；反向分母为 '+row.denB+' 次。');
 else {const go=el(proof,'button','查看相关文件');go.onclick=()=>{$('q').value=row.path;reset(true)}}
 for(const i of [...row.evidence].reverse()){const c=m.commits[i],a=el(proof,'article','');el(a,'code',c.sha);el(a,'div',c.subject);el(a,'small',c.date.slice(0,10)+' · '+c.count+' 个路径'+(c.wide?' · 不参与配对':''))}
 if(innerWidth<820)proof.scrollIntoView({block:'start'});
}
function render(){
 const q=$('q').value.toLowerCase(),sort=$('sort').value;
 $('hot').setAttribute('aria-pressed',String(!pair));$('pair').setAttribute('aria-pressed',String(pair));$('sort').hidden=pair;
 $('hint').textContent=pair?'同改至少 2 次 · 每个方向的分母均排除超过 '+m.threshold+' 个路径的提交 · A → B 表示改 A 时也改 B 的比例。':'条长表示窗口内修改频率 · 趋势 Δ = 最近 '+m.half+' 次的修改次数 − 最早 '+m.half+' 次；奇数窗口略去中间一次。';
 const rows=(pair?m.pairs:m.files).filter(r=>(pair?[r.a,r.b]:[r.path]).some(p=>p.toLowerCase().includes(q)));
 const score=r=>sort==='volume'?(r.added==null?-1:r.added+r.removed):(r[sort]??-Infinity);
 if(!pair&&sort!=='touches')rows.sort((a,b)=>score(b)-score(a));
 const list=$('list');list.replaceChildren();$('proof').replaceChildren();
 $('prev').disabled=page===0;$('next').disabled=(page+1)*limit>=rows.length;$('page').textContent=rows.length?'第 '+(page+1)+' / '+Math.ceil(rows.length/limit)+' 页 · '+rows.length+' 条':'无匹配记录';
 if(!rows.length)el(list,'p',pair?'没有达到支持次数的文件对。':'当前窗口没有匹配的改动。');
 for(const r of rows.slice(page*limit,page*limit+limit)){
  const b=el(list,'button',pair?r.a+' ↔ '+r.b:r.path),pct=x=>(100*x).toFixed(1)+'%';
  b.style.setProperty('--w',pct((pair?r.together:r.touches)/n));
  el(b,'span',pair?'同改 '+r.together+' 次 · A → B '+pct(r.fromA)+' ('+r.together+'/'+r.denA+') · B → A '+pct(r.fromB)+' ('+r.together+'/'+r.denB+')'+(r.together<3?' · 小样本':''):r.touches+' 次　+'+(r.added??'—')+' / −'+(r.removed??'—')+'　Δ '+(r.trend==null?'—':(r.trend>0?'+':'')+r.trend));
  b.onclick=()=>details(r,b);
 }
 if(list.firstChild?.onclick&&innerWidth>=820)list.firstChild.click();
}
function reset(mode){pair=mode;page=0;render()}
$('hot').onclick=()=>reset(false);$('pair').onclick=()=>reset(true);$('q').oninput=$('sort').onchange=()=>reset(pair);$('prev').onclick=()=>{page--;render()};$('next').onclick=()=>{page++;render()};render();
</script></html>`;
}
