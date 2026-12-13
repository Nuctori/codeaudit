// One popover for the entire offline report. All project-derived strings stay in text nodes.
export const explainStyle=String.raw`
#meaning{position:fixed;z-index:50;width:min(334px,calc(100vw - 24px));max-height:min(390px,70vh);overflow:auto;overflow-wrap:anywhere;background:#102e3f;color:#eff8ff;border:1px solid #375769;box-shadow:0 9px 30px #102c4036;border-radius:12px;padding:14px 16px;font:13px/1.6 system-ui,'Microsoft YaHei',sans-serif;text-align:left}
#meaning strong{display:block;color:white;font-size:15px;margin-bottom:6px}#meaning p{margin:5px 0;color:#f1f7fa}#meaning small{display:block;color:#bfe8dd;border-top:1px solid #ffffff30;padding-top:7px;margin-top:8px;font-size:12px}
#meaning:before{content:'读图提示';display:block;color:#89dac6;font-size:11px;letter-spacing:1px;margin-bottom:3px}
#atlas .why,.why,#proof .why{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;width:21px;height:21px;padding:0;border-radius:50%;border:1px solid #a8c5c7;background:#f1f9f7;color:#116657;margin:0 4px;font:bold 13px system-ui;flex:none;cursor:help}
#hintMode{white-space:nowrap;order:2;color:#105e54;padding:6px 9px}#hintMode[aria-pressed=true]{background:#105e54;color:#fff}#hintMode:before{content:'?';font-weight:bold;margin-right:6px}
[data-explain]:focus-visible{outline:2px solid #197bc3;outline-offset:1px}body.readMode [data-explain],body.readMode [data-explain] *{cursor:help!important}#scope[data-explain],.facts [data-explain]{cursor:help;text-decoration:underline dotted #789aab;text-underline-offset:4px}
@media(max-width:1150px){.bar .offline{display:none!important}.bar{gap:9px}}@media(max-width:800px){.bar #hintMode{margin-left:auto}#toDesk{margin-left:0;font-size:12px;padding:6px}.bar .brand{font-size:16px;gap:5px}.bar #hintMode{font-size:12px;padding:6px}.atlasMode .bar{height:auto;min-height:54px}.bar #atlasHome{font-size:12px;margin-left:auto}}
`;
export const explainClient=String.raw`
const explain=(()=>{
 const notes=new WeakMap(),box=el(document.body,'div');box.id='meaning';box.hidden=true;box.setAttribute('role','tooltip');
 const toggle=$('hintMode');let shown=null,pinned=false,reading=false,timer,closing,previous=null;
 function hide(){
  clearTimeout(timer);clearTimeout(closing);
  if(shown){if(previous==null)shown.removeAttribute('aria-describedby');else shown.setAttribute('aria-describedby',previous)}
  shown=null;box.hidden=true;pinned=false;
 }
 function show(target,hold=false,point=null){
  if(!target?.isConnected||!notes.has(target))return;
  hide();shown=target;pinned=hold;
  const value=notes.get(target),[title,body,limit]=typeof value==='function'?value():value;
  box.replaceChildren();el(box,'strong',title);el(box,'p',body);if(limit)el(box,'small',limit);
  previous=target.getAttribute('aria-describedby');target.setAttribute('aria-describedby',previous?previous+' meaning':'meaning');
  box.hidden=false;box.scrollTop=0;
  const r=target.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
  const x=point?point.x:r.left+r.width/2,above=point?point.y:r.top,below=point?point.y:r.bottom;
  const left=Math.max(10,Math.min(innerWidth-w-12,x-w/2));
  const y=below+h+20<innerHeight?below+11:above-h-11;
  box.style.left=left+'px';box.style.top=Math.max(10,Math.min(innerHeight-h-10,y))+'px';
 }
 const get=e=>e.target.closest?.('[data-explain]');
 function leave(){clearTimeout(timer);if(!pinned){clearTimeout(closing);closing=setTimeout(hide,160)}}
 document.addEventListener('pointerover',e=>{
  if(pinned||e.pointerType==='touch')return;
  const target=get(e);if(!target||target.contains(e.relatedTarget))return;
  clearTimeout(timer);clearTimeout(closing);
  timer=setTimeout(()=>show(target,false,{x:e.clientX,y:e.clientY}),240);
 });
 document.addEventListener('pointerout',e=>{const n=get(e);if(n&&!n.contains(e.relatedTarget))leave()});
 box.onpointerenter=()=>clearTimeout(closing);box.onpointerleave=leave;
 document.addEventListener('focusin',e=>{const n=get(e);if(n&&n.matches(':focus-visible'))show(n);else if(!box.contains(e.target))hide()});
 document.addEventListener('focusout',e=>{if(get(e)&&!pinned)leave()});
 document.addEventListener('click',e=>{
  if(box.contains(e.target))return;
  const target=get(e);
  if(target&&(reading||target.classList.contains('why')||target.dataset.explain==='info')){
   e.preventDefault();e.stopImmediatePropagation();
   if(pinned&&shown===target)hide();else show(target,true);return;
  }
  hide();
 },true);
 function setMode(on){reading=on;document.body.classList.toggle('readMode',on);toggle.setAttribute('aria-pressed',String(on));toggle.textContent=on?'退出点读':'点读解释'}
 toggle.onclick=()=>{setMode(!reading);if(reading)show(toggle,true)};
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(shown||reading)){e.stopImmediatePropagation();hide();setMode(false);return}
  const n=get(e);if(n&&(reading||n.dataset.explain==='info')&&(e.key==='Enter'||e.key===' ')){
   e.preventDefault();e.stopImmediatePropagation();show(n,true);
  }
 },true);
 document.addEventListener('scroll',e=>{if(e.target!==box)hide()},true);window.addEventListener('resize',hide);
 function attach(node,value,info=false){
  notes.set(node,value);node.dataset.explain=info?'info':'action';
  if(info){node.tabIndex=0;node.setAttribute('role','button')}
  node.removeAttribute('title');node.querySelector(':scope > title')?.remove();return node;
 }
 function help(parent,value,label){const b=el(parent,'button','?','why');b.setAttribute('aria-label','解释：'+label);return attach(b,value)}
 attach(toggle,['点一下，先看解释','点图上的模块、连线或数字，只会显示说明，不会跳走。再点一次可收起提示。','点「退出点读」或按 Esc 恢复正常操作。']);
 // The toggle itself must always be actionable, even when read mode is on.
 toggle.removeAttribute('data-explain');setMode(false);
 return {attach,help,hide};
})();
const concept={
 '扫描文件':'这次扫描读到的源码文件。历史里已删除的文件不算在内。',
 '语法符号':'从源码识别出的名称和结构，例如类、函数和模块。一个文件可以有很多个。',
 '程序流声明':'已经为它画出执行路径的声明。同一个属性的读取和写入可以分开画，但声明只算一次。',
 '调用点绑定':'已把源码中的调用位置对应到具体声明。同一行代码运行一万次，在这里仍只算一处。',
 '提交对比':'沿主线逐次比较提交与它的第一个父版本。不是所有分支的提交总数。',
 '文件同改组':'在同一批提交中反复一起变动的文件对。它们未必互相调用。',
 '文档核验':'检查索引里的文件是否与当前源码对应。通过不等于所有函数都能成功编译。',
 '跨过程投影':'从已定位的调用中，继续追出参数传给了谁，或返回值交给了谁。没追出不等于没传数据。',
 '原生执行体':'编译器能单独画出流程的代码段。方法里的匿名函数和初始化代码也可能各算一个。',
 '可能派发点':'同一处调用可能落在不同实现上。这里只列能从类型关系找到的候选，不是实际运行记录。',
 '跨过程切片':'从调用处出发，跨函数追踪数据可能来自哪里、又传向哪里。只覆盖能匹配的路径。',
 '解析异常':'语法分析没能完整读懂的文件。编译配置和语言版本也可能是原因，不一定是语法写错。',
 '最高复杂度':'文件里分支结构最复杂的那个函数的数值，不是文件内所有函数的总和。',
 '修改次数':'在所选历史窗口中，这条路径出现在几次变更里。频繁变化不代表质量差。',
 '扇入':'有多少个不同的外部文件直接调用这个文件。一个文件调用多次也只算一个。',
 '扇出':'这个文件直接调用多少个不同的外部文件。不包括文件内部自己调用自己。',
 '前向块':'从这里往后，哪些代码块可能受到影响。', '后向块':'从这里往前，哪些代码块可能影响当前值。'
};
function metricHint(label,n){return [label+' · '+fmt(n),concept[label]||'当前快照中观测到的数量。',n==null?'— 表示这份快照缺少适用证据，不能当作零。':'点击带箭头的指标可查看对应记录。']}
const lessons=[
 ['这里展示本次能分析到的范围。每行用自己的总数作分母，不能把这些百分比相加或当作代码质量分。','按目录和文件头把业务、工具、测试等分开看。历史路径也在内，分类可能有误。','按代码来源合并调用位置。箭头从使用方指向提供方。','一个编译单元是一起交给编译器处理的文件。允许引用不代表真的发生了调用。'],
 ['扇入是有多少个文件用它，扇出是它用了多少个文件。不稳定性是扇出在两者之和里的占比，不是出错概率。反向影响还包括间接调用方。','扇入和扇出按不同的外部目录去重。不稳定性 = 扇出 ÷（扇入 + 扇出），不是故障率。','WMC 是类中方法复杂度之和；CBO 是与它直接互调的其他类数；RFC 是自身方法和直接调用目标合并去重后的数量。','从调用处指向被叫函数。只列已核验的位置，无法说明哪次运行真的走到了这里。','把调用关系紧密的文件归到一起，不考虑方向和重复次数。它不一定等于目录或团队边界。','比较目录与调用分组是否重合。跨目录协作可能合理，偏差本身不代表设计错误。','每格从行文件指向列文件。对角线表示同一文件内部调用，数字是调用位置数。'],
 ['把连续执行的语句合成块，箭头表示下一步可能去哪里。定义使用链把写入与可能读取它的地方连起来。','直接效应是此处观测到的读写或外部操作。传播效应来自它调用的其他代码，不代表一定执行。','CFG 就是控制流图。这里是编译器画的执行路径，编号只在当前执行体里有效。','同一个接口可能由多个类实现。列的是可能接手调用的实现，不能据此确认运行时用了哪一个。','参数从调用者流向被叫函数，返回值方向相反。这里跟踪的是数据，不是又发生了一次调用。','向前看当前值可能影响哪里，向后看哪些语句可能影响它。分支、别名和分析预算会限制结果。'],
 ['横轴看文件中最复杂的函数，纵轴看改动次数。右上方适合优先阅读，不表示一定有缺陷。','◆ 表示在当前比较范围内，没有另一个文件在两项上都不低且至少一项更高。它不是风险评级。','Lift 比较实际同改与彼此独立时的预期；1 表示相当。Jaccard 是同时改的次数占至少一方改动次数的比例。','两者一起改过，但这份快照未看到直接调用。它们仍可能通过配置、数据或其他模块间接关联。','历史里改过，但当前无法测出函数复杂度。例如文件已删除、是资源文件，或解析没有完成。'],
 ['按文件路径回看提交。趋势反映此窗口内活动变化，不能用来评价开发者。','沿提交记录追踪函数变化。复杂度变化看分支结构增减，不是运行速度。','同改指两个函数出现在同一次变更。Lift 与 1 比，Jaccard 与所有涉及任一方的变更比。','历史中观察到路径改变。重命名不是新增一次业务功能。'],
 ['每条记录比较一次提交与它的第一个父版本。改动路径多不等于工作量大。'],
 ['这里列出哪些结论不能从当前快照得到。没有记录不等于不存在。','一条关系连接两个代码对象。先看关系类型，再看来源和位置。','实体是能够被单独定位的代码对象，例如字段、方法和属性。','有些调用没有足够证据确定目标。它们不会按名称强行连线。','显示过期、缺失或歧义等导致证据被排除的情况，不是代码缺陷数。','READS 表示读取字段或属性，WRITES 表示写入。同一处复合赋值可能既读又写。','编译诊断可能来自缺失引用或条件配置。弃判表示证据不足，分析器选择不给目标。']
];
function rowHint(t,g,x,title,detail){
 let text=lessons[t][g],limit='这里是静态快照，不是程序运行记录。';
 if(t===1&&g===0)text='直接用它的外部文件：'+fmt(x.fanIn)+' 个。它直接使用的外部文件：'+fmt(x.fanOut)+' 个。沿调用关系往回找，可能涉及 '+fmt(x.impact)+' 个其他文件。';
 if(t===1&&g===0)limit='不稳定性是扇出占扇入与扇出之和的比例，不是出错概率。— 表示未知。';
 if(t===3&&(g===2||g===3)||t===4&&g===2){text='两者一起改了 '+fmt(x.together)+' 次。'+(x.lift!=null?'相当于独立变化时预期的 '+fmt(x.lift)+' 倍。':'')+(x.jaccard!=null?'在至少改动一方的记录里，'+pct(x.jaccard)+' 同时改了两方。':'');limit=x.smallSample?'样本较少，先看具体提交，不要据此下结论。':'一起修改不代表互相调用，也不能说明因果。'}
 else if(t===0||t===3||t===4||t===5)limit='修改频率与覆盖比例都不代表代码质量。';
 return [title,text,detail+' · '+limit];
}
`;
