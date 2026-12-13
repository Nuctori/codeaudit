// All source, Git and annotation data is rendered as text, never as markup.
export const inspectorStyle=String.raw`
#codeLens{width:min(76vw,1120px);height:88dvh;max-width:98vw;max-height:98dvh;resize:both;padding:0;border:1px solid #b4c8d2;border-radius:14px;color:#18364b;background:#fff;overflow:auto;box-shadow:0 16px 60px #142e4040}
#codeLens[open]{display:grid;grid-template-rows:auto auto minmax(0,1fr);gap:0}#codeLens::backdrop{background:#0a213c55}#codeLens.wide{width:98vw!important;height:98dvh!important}
#codeLens .lensTitle,#codeLens .lensTabs,#codeLens .toolsRow{display:flex;align-items:center;gap:7px;padding:10px 14px;flex-wrap:wrap;border-bottom:1px solid #dfe7eb}#codeLens .lensTitle b{margin-right:auto;overflow-wrap:anywhere;max-width:75%}
#codeLens .lensBody{padding:14px;min-height:0;overflow:auto;overflow-wrap:anywhere;font-size:14px}#codeLens .lensBody p{margin:7px 0;line-height:1.6}#codeLens .lensBody button{margin:3px}#codeLens .lines{display:block;overflow:auto;max-height:65dvh;background:#f5f9fc;border-radius:7px;tab-size:4;white-space:pre;font:13px/1.65 Consolas,monospace;color:#1e3546}#codeLens .srcRow{display:block;width:max-content;min-width:100%;padding:0 10px 0 0}#codeLens .srcRow i{display:inline-block;text-align:right;width:5em;padding-right:1em;user-select:none;color:#657a8a;font-style:normal}#codeLens .here{background:#ffe5ab;box-shadow:inset 4px 0 #d37526}#codeLens .inside{background:#e0effa}#codeLens .srcRow strong{color:#6634a0}#codeLens .srcRow em{color:#06725f;font-style:normal}#codeLens .added{background:#ddf6e7}#codeLens .removed{background:#ffe0dc}#codeLens .hunk{background:#d6eafc}#codeLens .split{display:grid;grid-template-columns:1fr 1fr;min-width:max-content}#codeLens .split .srcRow{width:auto}#codeLens .noteCard{padding:10px 14px;border-left:3px solid #8564bc;background:#f7f4fc;margin:10px 0}#codeLens .noteCard.stale{background:#f5f5f5;border-color:#909ba4}#codeLens .toolsRow{padding:6px 0}#codeLens small{color:#526879}#codeLens .toolsRow select{max-width:100%}#studio #selection button.inspect{background:#e4f6f3;color:#085c52;border-color:#abd9cd}
@media(max-width:820px){#codeLens{width:98vw;height:96dvh}#codeLens .lensTabs{gap:3px;padding:5px}#codeLens .lensTabs button{padding:7px}#codeLens .lines{max-height:57dvh}}
`;
export const inspectorClient=String.raw`
 const pack=d.sourcePack,allowed=new Set(d.hotspots.map(x=>x.path));
 function inspectButton(file,line,key,sha){
  if(!file)return;
  const b=action(sha?'看代码对比':'看源码与性质',()=>inspectCode(file,line,key,sha));
  b.className='inspect';b.dataset.file=file;if(key)b.dataset.symbol=key;if(sha)b.dataset.sha=sha;
 }
 function inspectCode(file,line,key,sha,initial){
  const f=key&&sym.get(key);if(f&&f.file!==file)throw Error('目标文件与函数不符');
  const target=Number(line)||f?.line||1,origin=document.activeElement;
  const lens=el(root,'dialog');lens.id='codeLens';lens.setAttribute('aria-label','代码检查器');
  lens.dataset.file=file||'';lens.dataset.symbol=f?.key||'';lens.dataset.sha=sha||'';
  const top=el(lens,'div',null,'lensTitle');el(top,'b',file?file+':'+target:'项目知识');
  const expand=button(top,'展开',()=>{expand.textContent=lens.classList.toggle('wide')?'还原':'展开'});
  button(top,'关闭 ×',()=>lens.close());lens.onclose=()=>{lens.remove();if(origin?.isConnected)origin.focus({preventScroll:true})};
  lens.onkeydown=e=>{if(e.key==='Escape')e.stopPropagation()};
  const tabs=el(lens,'div',null,'lensTabs'),body=el(lens,'div',null,'lensBody');
  const say=text=>el(body,'p',text),small=text=>el(body,'small',text);
  const next=(path,at,id,rev,tab)=>{lens.close();lens.remove();inspectCode(path,at,id,rev,tab)};
  const entries=d.evolution.symbols.find(x=>x.id===key)?.steps||[];
  function source(){
   const hash=allowed.has(file)&&Object.hasOwn(pack?.files||{},file)?pack.files[file]:null;
   const src=hash&&pack.blobs[hash];if(typeof src!=='string'){say('本报告未携带此文件的源码。可以查看性质和调用关系，或用 --include-source 重新导出。');return}
   const lines=src.split(/\r\n|\n|\r/),tools=el(body,'div',null,'toolsRow');
   const input=el(tools,'input');input.type='number';input.min=1;input.max=lines.length;input.value=target;input.setAttribute('aria-label','行号');input.style.width='90px';
   button(tools,'跳到行',()=>draw(Number(input.value)));button(tools,'回到目标',()=>draw(target));
   const prev=button(tools,'上一段',()=>draw(start-200)),after=button(tools,'下一段',()=>draw(start+400));
   const info=el(tools,'small');const code=el(body,'div',null,'lines');let start=0;
   function draw(value){const at=Math.min(lines.length,Math.max(1,Math.floor(value)||1));input.value=at;start=Math.max(1,at-100);const end=Math.min(lines.length,start+299);prev.disabled=start===1;after.disabled=end===lines.length;info.textContent=start+'–'+end+' / '+lines.length+' · 当前快照';code.replaceChildren();
    for(let n=start;n<=end;n++){const row=el(code,'span',null,'srcRow'+(n===at?' here':f&&n>=f.line&&n<=f.end?' inside':''));row.dataset.line=n;el(row,'i',n);const text=lines[n-1];if(text.length>12000){row.append(text);continue}
     for(const part of text.split(/(\/\/.*|\b(?:using|function|class|public|const|private|async|await|return|new|if|else|switch|case|throw|try|catch|while|for|var|let|void|def|import|from|export|static|true|false|null)\b)/g).entries()){const [i,t]=part;if(i%2===0)row.append(t);else el(row,t.startsWith('//')?'em':'strong',t)}
    }
    const hit=code.querySelector('.here');code.scrollTop=hit.offsetTop-code.offsetTop-code.clientHeight/3;
   }draw(target);
  }
  function facts(){say(scope+' · '+(f?.name||short(file)));if(f){say('复杂度 '+fmt(f.complexity)+'　最深嵌套 '+fmt(f.nesting)+'　未解析位置 '+fmt(f.unknownSites));say('自己产生的影响：'+(direct(f).map(effectName).join('、')||'未观察到'));say('经调用新增的影响：'+(f.observed?(indirect(f).map(effectName).join('、')||'未观察到'):'没有足够的调用证据'));say('调用它 '+(callers.get(key)?.length||0)+' 处 · 它调用别人 '+(byCaller.get(key)?.length||0)+' 处（仅已绑定）');
    const loop=returnPath(key);say(loop.length?'沿 '+loop.length+' 次调用可以回到这里':'已绑定关系中未见返回自身的路径');
    if(range==='runtime')small('发布口径下的语法指标仍可能包含未启用的条件分支。');
   }else{const rows=d.symbols.filter(x=>x.file===file);say('当前文件包含 '+rows.length+' 个已记录声明');for(const x of rows)button(body,x.name+' :'+x.line,()=>next(file,x.line,x.key,sha,'性质'))}}
  function history(){if(!entries.length)say('当前范围没有该函数的可比版本。文件级差异可在「变更」中查看。');for(const e of entries){const rev=d.commits[e.at];button(body,rev.date.slice(0,10)+' · '+rev.sha.slice(0,10)+'　复杂度 '+e.before+' → '+e.after,()=>next(file,target,key,rev.sha,'变更')).dataset.sha=rev.sha}}
  function related(){const rows=d.edges.filter(e=>f?e.caller===key||e.callee===key:e.from===file||e.to===file);say('已核验调用位置 · '+rows.length);let offset=0;const box=el(body,'div'),more=button(body,'再看 50 条',show);function show(){for(const e of rows.slice(offset,offset+50))button(box,nameOf(e.caller)+' → '+nameOf(e.callee)+'　'+short(e.from)+':'+(e.range[0]+1),()=>next(e.from,e.range[0]+1,e.caller));offset+=50;more.hidden=offset>=rows.length}show()}
  function notes(){const rows=(original.knowledge?.annotations||[]).filter(x=>!file||x.target.kind==='project'||x.target.id===key||x.target.id===file||x.target.id===sha);
   if(!rows.length){say('没有附加说明。分析结果不需要 AI，人工或外部工具可用 knowledge import 补充。');return}
   small('以下是提供者的说明，不修改静态事实。来源和审核状态均由导入方声明。');
   const groups=[...new Set(rows.map(x=>x.businessGroup).filter(Boolean))];const select=el(body,'select');select.setAttribute('aria-label','业务分组');el(select,'option','全部业务分组').value='';for(const g of groups)el(select,'option',g).value=g;select.hidden=!groups.length;
   const box=el(body,'div');function draw(){box.replaceChildren();for(const x of rows){if(select.value&&x.businessGroup!==select.value)continue;const card=el(box,'div',null,'noteCard'+(x.stale?' stale':''));el(card,'small',(x.source.kind==='llm'?'AI 解读':'人工笔记')+' · '+(x.stale?'已过期':x.reviewStatus==='approved'?'声明已审核':x.reviewStatus==='rejected'?'已驳回':'待核实')+' · '+(x.businessGroup||x.category));el(card,'h3',x.title);el(card,'p',x.description);for(const ref of [x.target,...(x.evidence||[])]){const item=ref.kind==='symbol'?sym.get(ref.id):ref.kind==='entity'||ref.kind==='state'?entities.get(ref.id):null;const path=item?.file||(['module','file'].includes(ref.kind)?ref.id:null);if(!x.stale&&path&&allowed.has(path))button(card,item?.name||path,()=>next(path,item?.line||1,ref.kind==='symbol'?ref.id:undefined));else el(card,'p',ref.kind+' · '+ref.id)}}}select.onchange=draw;draw()
  }
  const pages=file?{'源码':source,'性质':facts,'变更':diffView,'历史':history,'关联':related,'笔记':notes}:{'笔记':notes};
  function show(title){for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.textContent===title));body.replaceChildren();body.scrollTop=0;lens.dataset.tab=title;pages[title]();}
  for(const title of Object.keys(pages))button(tabs,title,()=>show(title));
  lens.showModal();show(initial||(sha?'变更':file?(pack?.files?.[file]?'源码':'性质'):'笔记'));
  function diffView(){say('未附加版本差异。')}
 }
`;
