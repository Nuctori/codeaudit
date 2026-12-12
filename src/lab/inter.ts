import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {extname,isAbsolute,relative,resolve,sep} from 'node:path';
import type {Chunk,ScanReport} from '../core/types';
import {chunkId} from '../core/hash';
import {defaultPacks} from '../index';
import {normalizeCode} from '../lang/ts-query';
import {extensionReceiver} from '../lang/modern';
import {invocationRange} from '../lang/ranges';
import type {SyntaxNode as Node} from '../lang/pack';
import {initParser,loadLanguage,parseOriginal} from '../loader';
import {position,scanWitness} from '../scip/bindings';
import {callEvidence,type Site} from './callEvidence';
import type {programFlow} from './flow';
import {control} from './flow/cfg';

type Flow=Awaited<ReturnType<typeof programFlow>>;
type Fn=Flow['functions'][number];
type Point={key:string;block:number};
type Relation={kind:'argument'|'return';caller:string;callee:string;range:readonly number[];
 from:Point;to:Point;position?:number;parameter?:string;argument?:string};
type Slice={seed:Point;forward:Point[];backward:Point[]};
type Actual={label?:string;argument?:string};
type Formal={name:string;optional:boolean};
type Invocation={block:number;args:Actual[];consumed:boolean};
type Shape={parameters?:Formal[];returns:number[];calls:Map<string,Invocation>};
const standard={files:256,bytes:16*1024*1024,file:2*1024*1024,nodes:150000,sites:4096,relations:8192,
 seeds:256,depth:8,steps:1024,total:50000};
const expanded={...standard,files:4096,bytes:128*1024*1024,sites:100000,relations:100000,seeds:4096,total:500000};
const named=(n:Node)=>n.namedChildren.filter(c=>c.type!=='comment');
const single=(n:Node)=>{const a=named(n);return a.length===1?a[0]:undefined};
const id=(n?:Node|null)=>n?.type==='identifier'&&n.text.length<=160?n.text:undefined;
const literals=new Set(['number','integer','float','integer_literal','int_literal','real_literal','true','false','null','nil','none','string_literal','boolean_literal','null_literal','character_literal']);

// Indexed C# declarations can omit explicit defaulted slots. Never infer receiver or alias bindings.
function parameters(fn:Node,language:string,roslyn:boolean){
 if(language==='csharp'&&extensionReceiver(fn)!==undefined)return;
 const list=fn.childForFieldName('parameters'),one=fn.childForFieldName('parameter');
 if(!list&&!one)return;
 if(fn.children.some(n=>n.endIndex-n.startIndex<12&&['async','*','virtual','override','abstract'].includes(n.text)))return;
 if(language==='python'&&fn.parent?.type!=='module')return;
 if((language==='python'||language==='csharp')&&fn.descendantsOfType(['yield','yield_statement','yield_expression']).length)return;
 const out:Formal[]=[];
 for(const p of list?named(list):[one!]){
  if(!['identifier','required_parameter','parameter','parameter_declaration','typed_parameter'].includes(p.type))return;
  if(p.children.some(n=>['parameter_modifier','modifier','ref','out','in','params','this','...'].includes(n.type)))return;
  const optional=p.children.some(n=>n.type==='equals_value_clause'||n.type==='=');
  if(optional&&!roslyn)return;
  if(p.type==='parameter_declaration'&&p.children.some(c=>c.type===','))return;
  const name=id(p)??id(p.childForFieldName('pattern')??p.childForFieldName('name')??p.firstNamedChild);
  if(!name||out.some(x=>x.name===name)||p.childForFieldName('value')&&!optional)return;
  out.push({name,optional});
 }
 return out;
}
function unwrap(n?:Node|null){
 while(n&&['expression_list','parenthesized_expression','equals_value_clause','arrow_expression_clause'].includes(n.type))n=single(n);
 return n;
}
/** Exact single consumer forms only. Avoid treating calls inside a callback, condition or nested call as this statement. */
function invocation(node:Node,block:number,kind:string,language:string,roslyn:boolean){
 let expr=unwrap(node),consumed=kind==='return';
 if(expr?.type==='return_statement')expr=unwrap(single(expr));
 if(expr?.type==='expression_statement')expr=unwrap(single(expr));
 if(expr?.type==='local_declaration_statement')expr=single(expr);
 if(expr&&['variable_declaration','lexical_declaration','var_declaration'].includes(expr.type))expr=single(expr);
 if(expr&&['variable_declarator','var_spec'].includes(expr.type)){
  if(!id(expr.childForFieldName('name')??expr.firstNamedChild))return;
  expr=unwrap(expr.childForFieldName('value')??expr.namedChildren.find(n=>n.type==='equals_value_clause'));
  consumed=true;
 }else if(expr&&['assignment','assignment_expression','assignment_statement','short_var_declaration'].includes(expr.type)){
  if(!id(unwrap(expr.childForFieldName('left')))||!expr.children.some(n=>n.type==='='||n.type===':='||n.type==='assignment_operator'&&n.text==='='))return;
  expr=unwrap(expr.childForFieldName('right'));consumed=true;
 }
 if(!expr||!['call','call_expression','invocation_expression'].includes(expr.type))return;
 const range=invocationRange(expr),args=expr.childForFieldName('arguments'),target=expr.childForFieldName('function');
 if(!range||!args||!target||language==='python'&&target.type!=='identifier')return;
 const actual:Actual[]=[];
 for(const item of named(args)){
  let label:string|undefined,expr=item;
  if(item.type==='argument'){
   const parts=item.children.filter(c=>c.type!=='comment');
   if(parts.length===1)expr=parts[0]!;
   else {
    if(!roslyn)return;
    // ABI 14 uses a name_colon node, ABI 15 has a separate colon token.
    if(parts.length===2&&parts[0]?.type==='name_colon')label=id(single(parts[0]));
    else if(parts.length===3&&parts[1]?.type===':')label=id(parts[0]);
    if(!label)return;
    expr=parts.at(-1)!;
   }
  }
  const value=unwrap(expr);
  if(!value||(!id(value)&&!literals.has(value.type)&&!(value.type==='string'&&!value.namedChildren.some(x=>x.type.includes('interpolation')))))return;
  actual.push({label,argument:id(value)}); // Literal payloads never leave the parser.
 }
 return {range,call:{block,args:actual,consumed}};
}
// Resolve only against the exact SCIP callee. Omitted defaults have no caller-side edge.
function slots(params:Formal[],args:Actual[]){
 const mapped:number[]=[],seen=new Set<number>();
 let reordered=false;
 for(const [i,arg] of args.entries()){
  if(reordered&&!arg.label)return;
  const slot=arg.label?params.findIndex(p=>p.name===arg.label):i;
  if(!params[slot]||seen.has(slot))return;
  if(slot!==i)reordered=true;
  seen.add(slot);mapped.push(slot);
 }
 if(params.some((p,i)=>!p.optional&&!seen.has(i)))return;
 return mapped;
}
function describe(node:Node,flow:Fn,language:string,roslyn:boolean):Shape|undefined{
 const fn=node.type==='variable_declarator'?node.childForFieldName('value'):node.type==='assignment_expression'?node.childForFieldName('right'):node;
 const body=fn?.childForFieldName('body');
 if(!fn||!body||node.hasError)return;
 const graph=control(fn,body,language,new Set());
 if(graph.steps.length!==flow.blocks.length)return;
 const shape:Shape={parameters:parameters(fn,language,roslyn),returns:[],calls:new Map()};
 for(const step of graph.steps){
  const b=flow.blocks[step.id],n=step.syntax;
  if(!b||b.id!==step.id||b.line!==step.line||b.endLine!==step.endLine||b.kind!==step.kind)return;
  if(!n||!b.reachable)continue;
  if(b.kind==='return'){
   const value=unwrap(n.type==='return_statement'?single(n):n);
   const declared=fn.childForFieldName('returns')??fn.childForFieldName('type');
   if(value&&value.type!=='throw_expression'&&declared?.text!=='void')shape.returns.push(b.id);
  }
  if(b.kind==='return'||b.kind==='statement'){
   const v=invocation(n,b.id,b.kind,language,roslyn);
   if(v)shape.calls.set(position(flow.file,v.range),v.call);
  }
 }
 if(shape.parameters?.some(({name})=>!flow.blocks[graph.entry]?.defs.includes(name)))shape.parameters=undefined;
 return shape;
}

/** Recreate the exact CFG block map without retaining AST handles. Duplicate identities are unusable. */
async function shapes(root:string,files:Map<string,Chunk[]>,functions:Map<string,Fn>,hashes:ReadonlyMap<string,string>,caps:typeof standard,roslyn:boolean){
 const Parser=await initParser(),base=realpathSync(root),parsers=new Map<string,InstanceType<typeof Parser>>();
 const out=new Map<string,Shape>(),over=new Set<string>();let bytes=0,count=0;
 try{
  for(const [file,chunks] of files){
   if(count>=caps.files){over.add(file);continue}
   const pack=defaultPacks.find(p=>p.extensions.includes(extname(file)));
   if(!pack||!hashes.has(file))continue;
   try{
    const path=realpathSync(resolve(base,file)),rel=relative(base,path);
    if(!rel||isAbsolute(rel)||rel.split(sep).includes('..'))continue;
    const stat=statSync(path);if(!stat.isFile())continue;
    if(stat.size>caps.file||bytes+stat.size>caps.bytes){over.add(file);continue}
    count++;bytes+=stat.size;
    const text=readFileSync(path,'utf8');
    if(createHash('sha256').update(text).digest('hex')!==hashes.get(file))continue;
    let parser=parsers.get(pack.name);
    if(!parser){parser=new Parser();parsers.set(pack.name,parser);parser.setLanguage(await loadLanguage(pack))}
    const {tree}=parseOriginal(parser,text,file);
    try{
     if(tree.rootNode.hasError)continue;
     const wanted=new Set(chunks.map(c=>`${c.line}:${c.endLine}`)),nodes=new Map<string,Node|null>();
     const stack=[tree.rootNode];let visits=0;
     while(stack.length){
      if(++visits>caps.nodes){over.add(file);break}
      const n=stack.pop()!;
      if((pack.chunkNodes.includes(n.type)||n.type==='assignment_expression')&&n.endIndex-n.startIndex<=64000){
       const coord=`${n.startPosition.row+1}:${n.endPosition.row+1}`;
       if(wanted.has(coord)){
        const key=`${coord}:${chunkId(normalizeCode(n))}`;
        nodes.set(key,nodes.has(key)?null:n);
       }
      }
      for(const child of n.namedChildren)stack.push(child);
     }
     if(over.has(file))continue;
     for(const c of chunks){
      const n=nodes.get(`${c.line}:${c.endLine}:${c.id}`);
      if(!n)continue;
      const shape=describe(n,functions.get(c.key)!,pack.name,roslyn&&pack.name==='csharp');
      if(shape)out.set(c.key,shape);
     }
    }finally{tree.delete()}
   }catch(error){if(!(error instanceof RangeError||error instanceof SyntaxError||error instanceof Error&&'code' in error))throw error}
  }
 }finally{for(const parser of parsers.values())parser.delete()}
 return {out,over};
}

const pointId=(p:Point)=>JSON.stringify([p.key,p.block]);
/** Each seed is a caller block. Match every exit to its own call site, not to every caller of the same method. */
function sliceSites(relations:Relation[],functions:Map<string,Fn>,caps:typeof standard){
 const seeds=new Map<string,Point>(),slices:Slice[]=[];
 const adjacent=[new Map<string,Set<Point>>(),new Map<string,Set<Point>>()] as const;
 const cross=[new Map<string,Relation[]>(),new Map<string,Relation[]>()] as const;
 const seenFunctions=new Set<string>();
 for(const r of relations){
  const seed=r.kind==='argument'?r.from:r.to;seeds.set(pointId(seed),seed);
  for(const dir of [0,1] as const){
   const k=pointId(dir?r.to:r.from),m=cross[dir];if(!m.has(k))m.set(k,[]);m.get(k)!.push(r);
  }
  for(const key of [r.caller,r.callee]){
   if(seenFunctions.has(key))continue;seenFunctions.add(key);
   const f=functions.get(key)!,points=f.blocks.map(b=>({key,block:b.id}));
   for(const edge of [...f.defUse,...f.controlDeps]){
    if(!f.blocks[edge.from]?.reachable||!f.blocks[edge.to]?.reachable)continue;
    for(const dir of [0,1] as const){
     const k=pointId(points[dir?edge.to:edge.from]!),m=adjacent[dir];if(!m.has(k))m.set(k,new Set());m.get(k)!.add(points[dir?edge.from:edge.to]!);
    }
   }
  }
 }
 let total=0;
 function walk(seed:Point,dir:0|1){
  const visited=new Set<string>(),points=new Map<string,Point>(),queue=[{p:seed,stack:[] as string[]}];
  for(let i=0;i<queue.length;i++){
   const {p,stack}=queue[i]!,id=pointId(p),state=JSON.stringify([id,stack]);
   if(++total>caps.total||queue.length>caps.steps)return;
   if(visited.has(state))continue;visited.add(state);points.set(id,p);
   for(const other of adjacent[dir].get(id)??[])queue.push({p:other,stack});
   for(const edge of cross[dir].get(id)??[]){
    const site=JSON.stringify([edge.caller,...edge.range]);
    const down=edge.kind===(dir?'return':'argument');
    if(!down&&stack.at(-1)!==site)continue;
    if(down&&stack.length>=caps.depth)return;
    queue.push({p:dir?edge.from:edge.to,stack:down?[...stack,site]:stack.slice(0,-1)});
   }
  }
  return [...points.values()];
 }
 let tried=0;
 for(const seed of seeds.values()){
  if(tried++>=caps.seeds||total>=caps.total)break;
  const forward=walk(seed,0),backward=walk(seed,1);
  if(forward&&backward)slices.push({seed,forward,backward});
 }
 return {slices,omittedSlices:seeds.size-slices.length};
}

/** Context-matched may-dependences only. Never add, infer or mutate CALLS. */
export async function interFlow(root:string,report:ScanReport,flow:Flow,deep=false){
 const caps=deep?expanded:standard;
 const chunks=report.verdicts.map(v=>v.chunk),byKey=new Map(chunks.map(c=>[c.key,c]));
 const witness=report.stats.semantic&&scanWitness(report.stats.semantic);
 const {sites,rejected}=callEvidence(report,chunks),skipReasons:Record<string,number>={};
 const skip=(why:string,n=1)=>{if(n)skipReasons[why]=(skipReasons[why]??0)+n};
 skip('invalidEvidence',rejected);
 const files=new Map<string,Chunk[]>(),functions=new Map<string,Fn>(),duplicate=new Set<string>();
 for(const f of flow.functions){
  if(functions.has(f.key))duplicate.add(f.key);
  functions.set(f.key,f);
 }
 const pending:Site[]=[],wanted=new Set<string>();
 for(const site of sites.values()){
  if(!site)continue;
  if(!witness?.verifyCall(site.path,site.to,site.symbol,site.range)||!byKey.get(site.from)?.calls.has(site.to)){skip('unverified');continue}
  const ends=[site.from,site.to].map(key=>byKey.get(key)!);
  if(ends.some(c=>{
   const f=functions.get(c.key);
   return duplicate.has(c.key)||!f||f.file!==c.file||f.line!==c.line||f.name!==c.name||c.kind!=='function'||f.role!=='function';
  })){skip('missingFunction');continue}
  if(pending.length>=caps.sites){skip('siteLimit');continue}
  pending.push(site);
  for(const c of ends){
   if(wanted.has(c.key))continue;wanted.add(c.key);
   if(!files.has(c.file))files.set(c.file,[]);files.get(c.file)!.push(c);
  }
 }
 const relations:Relation[]=[];let projected=0;
 if(pending.length&&witness){
  const {out,over}=await shapes(root,files,functions,witness.verified,caps,witness.roslyn);
  for(const site of pending){
   const caller=site.from,callee=site.to,range=site.range,src=out.get(caller),dst=out.get(callee);
   if(over.has(site.path)||over.has(site.targetPath)){skip('fileBudget');continue}
   if(!src||!dst){skip('unmatchedTree');continue}
   const call=src.calls.get(position(site.path,range)),params=dst.parameters;
   const mapped=call&&params&&slots(params,call.args);
   if(!call||!params||!mapped){skip('unsupportedTransfer');continue}
   const point={key:caller,block:call.block};
   const returns=call.consumed?dst.returns:[];
   if(mapped.length+returns.length===0){skip('noTransfer');continue}
   if(relations.length+mapped.length+returns.length>caps.relations){skip('relationLimit');continue}
   mapped.forEach((position,i)=>{
    const {argument}=call.args[i]!;
    relations.push({kind:'argument',caller,callee,range,from:point,to:{key:callee,block:0},position,parameter:params[position]!.name,...(argument?{argument}:{})});
   });
   for(const block of returns)relations.push({kind:'return',caller,callee,range,from:{key:callee,block},to:point});
   projected++;
  }
 }
 const skipped=Object.values(skipReasons).reduce((a,b)=>a+b,0);
 const {slices,omittedSlices}=sliceSites(relations,functions,caps);
 const limitations=[
  '仅同次 SCIP 见证且两端函数流可用的简单实参和返回值。Roslyn 已绑定的 C# 调用按双端语法匹配命名与可选参数，省略的默认值不建传参边。序号为从 0 开始的形参槽位；拒绝动态推断、可变实参及未支持的消费形式。',
  '调用点为切片种子；按栈匹配下游调用及返回，不进入其他调用者。函数内按块合并参数、名称级 def-use 和控制依赖，仅表示可能依赖，不证明实际执行。',
  `最多 ${caps.files} 文件、${caps.bytes/1048576} MiB、${caps.sites} 站点、${caps.relations} 关系、${caps.seeds} 个种子，深度 ${caps.depth}。未输出 ${omittedSlices} 个超预算切片。`
 ];
 return {sites:projected+skipped,projected,skipped,skipReasons,relations,slices,omittedSlices,limitations};
}
