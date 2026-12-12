import {readFileSync,realpathSync,statSync} from 'node:fs';
import {extname,isAbsolute,relative,resolve,sep} from 'node:path';
import {defaultPacks} from '../../index';
import {initParser,loadLanguage,parseOriginal} from '../../loader';
import type {ScanReport,Verdict} from '../../core/types';
import type {SyntaxNode as Node} from '../../lang/pack';
import {normalizeCode} from '../../lang/ts-query';
import {chunkId} from '../../core/hash';
import {control,MAX_BLOCKS,type Role} from './cfg';
import {solve} from './solve';
import {flowCache,type Solved} from './cache';

const defaults={maxFiles:512,maxFunctions:1500,maxBlocks:25000,maxFileBytes:2*1024*1024,
 maxCacheBytes:128*1024*1024,offset:0,batchSize:Number.MAX_SAFE_INTEGER};
export type FlowOptions=Partial<typeof defaults>&{cacheDir?:string;accessors?:boolean};
const MAX_FUNCTION_UNITS=64000;
const reasons={
 outsideBatch:'不在本批',fileLimit:'文件数量预算',functionLimit:'函数数量预算',blockLimit:'累计块预算',
 fileBytes:'文件大小预算',fileNodes:'文件节点预算',functionBytes:'函数长度预算（UTF-16）',
 functionBlocks:'单函数块预算',functionDepth:'控制流嵌套预算',variables:'变量预算',
 expression:'表达式预算',fixedPoint:'不动点预算',resource:'其他资源限制',
 unreadable:'文件不可读',unsafePath:'路径超出根目录',language:'无语言支持',parseError:'解析异常',
 stale:'身份不匹配',ambiguous:'身份歧义',bodyless:'已确认无体声明',initializer:'属性含独立初始化器',
 multipleAccessors:'多个访问器函数体',unsupported:'未支持的函数体',synthetic:'合成初始化块',
};
type Reason=keyof typeof reasons;
const solverLimits=new Map<string,Reason>([
 ['CFG block budget','functionBlocks'],['CFG depth budget','functionDepth'],['expression budget','expression'],
 ['variable budget','variables'],['flow fixed point budget','fixedPoint'],['file node budget','fileNodes']
]);
const suites=new Set(['statement_block','block','statement_list']);
const hasSemicolon=(n:Node)=>n.children.some(c=>c.type===';');

/** C# auto-accessors are declarations, not empty executable blocks. Never treat an initializer as a getter. */
type Body={fn:Node;body:Node;role:Role};
function bodiesOf(n:Node,accessors:boolean):Body[]|Reason{
 const fn=n.type==='variable_declarator'?n.childForFieldName('value'):n.type==='assignment_expression'?n.childForFieldName('right'):n;
 if(!fn)return 'unsupported';
 const body=fn.childForFieldName('body');
 if(body)return [{fn,body,role:'function'}];
 if(fn.type==='property_declaration'){
  const value=fn.childForFieldName('value');
  if(value?.type==='arrow_expression_clause')return [{fn,body:value,role:'get'}];
  if(value&&!accessors)return 'initializer';
  const list=fn.childForFieldName('accessors')?.namedChildren.filter(c=>c.type==='accessor_declaration')??[];
  if(!list.length||list.length>2)return 'unsupported';
  const seen=new Set<string>();
  const bodies:Body[]=[];
  for(const accessor of list){
   const role=accessor.children.find(c=>['get','set','init'].includes(c.type))?.type;
   if(role!=='get'&&role!=='set'&&role!=='init')return 'unsupported';
   const slot=role==='get'?'get':'write';
   if(seen.has(slot))return 'unsupported';
   seen.add(slot);
   const code=accessor.childForFieldName('body');
   if(code)bodies.push({fn:accessor,body:code,role});
   else if(!hasSemicolon(accessor))return 'unsupported';
  }
  if(value)bodies.push({fn,body:value,role:'initializer'});
  if(bodies.length>1&&!accessors)return 'multipleAccessors';
  return bodies.length?bodies:'bodyless';
 }
 if(['method_declaration','local_function_statement','function_signature','method_signature'].includes(fn.type)&&hasSemicolon(fn))return 'bodyless';
 return 'unsupported';
}
function analyzeBody({fn,body,role}:Body,language:string,cache:ReturnType<typeof flowCache>){
 const compute=():Solved=>{
  const notes=new Set<string>();
  const result=solve(control(fn,body,language,notes,role),fn,notes);
  return {...result,limitations:[...notes].sort()};
 };
 const result=cache?cache(fn,body,role,language,compute):compute();
 const bodyKind:'block'|'expression'=suites.has(body.type)?'block':'expression';
 return {role,bodyKind,bodyLine:body.startPosition.row+1,...result};
}
function analyze(bodies:Body[],v:Verdict,language:string,cache:ReturnType<typeof flowCache>){
 const {chunk:c}=v;
 const first=analyzeBody(bodies[0]!,language,cache);
 const additionalBodies=bodies.slice(1).map(b=>analyzeBody(b,language,cache));
 return {key:c.key,file:c.file,name:c.name,line:c.line,...first,additionalBodies,
  summary:{direct:[...c.direct].sort(),observed:[...v.effects].sort(),reads:c.stateReads,writes:c.stateWrites,throws:v.throwsTypes,unknownSites:c.unknownSites}};
}

/** Select only matching original AST nodes. Large nodes must be reported as budget, not stale. */
function candidates(root:Node,vs:Verdict[],types:readonly string[]){
 const nodes=new Map<string,Node|null>(),large=new Set<string>();
 const wanted=new Set(vs.map(v=>`${v.chunk.line}:${v.chunk.endLine}`));
 const stack=[root];let visits=0;
 while(stack.length){
  if(++visits>150000)throw new RangeError('file node budget');
  const n=stack.pop()!;
  if(types.includes(n.type)||n.type==='assignment_expression'){
   const coord=`${n.startPosition.row+1}:${n.endPosition.row+1}`;
   if(wanted.has(coord)){
    if(n.endIndex-n.startIndex>MAX_FUNCTION_UNITS)large.add(coord);
    else{
     const k=`${coord}:${chunkId(normalizeCode(n))}`;nodes.set(k,nodes.has(k)?null:n);
    }
   }
  }
  for(const child of n.namedChildren)stack.push(child);
 }
 return {nodes,large};
}

/** Re-establish chunk identity on a fresh AST. No source strings or node handles leave this call. */
export async function programFlow(root:string,report:ScanReport,options:FlowOptions={}){
 if(options.accessors!==undefined&&typeof options.accessors!=='boolean')throw new TypeError('Invalid flow accessors');
 const budget={...defaults};
 for(const key of Object.keys(defaults) as (keyof typeof defaults)[]){
  const value=options[key]===undefined?defaults[key]:options[key];
  if(!Number.isSafeInteger(value)||value<(key==='batchSize'?1:0))throw new RangeError(`Invalid flow ${key}`);
  budget[key]=value;
 }
 const {maxFiles,maxFunctions,maxBlocks,maxFileBytes,offset,batchSize,maxCacheBytes}=budget;
 const base=realpathSync(root),functions:ReturnType<typeof analyze>[]=[],byFile=new Map<string,Verdict[]>();
 const cache=flowCache(options.cacheDir,maxCacheBytes);
 const skipReasons:Record<string,number>={};
 let blocks=0,parsed=0,unknown=0;
 const skip=(reason:Reason,n=1,known=false)=>{
  if(!n)return;
  skipReasons[reason]=(skipReasons[reason]??0)+n;
  if(!known)unknown+=n;
 };
 const input=report.verdicts.filter(v=>v.chunk.kind==='function'),total=input.length;
 const selected=input.slice(offset,offset+batchSize);
 skip('outsideBatch',total-selected.length);
 for(const v of selected){
  const file=v.chunk.file;
  if(!byFile.has(file))byFile.set(file,[]);byFile.get(file)!.push(v);
 }
 const Parser=await initParser();
 const parsers=new Map<string,InstanceType<typeof Parser>>();
 try{
  for(const [file,vs] of byFile){
   const pack=defaultPacks.find(p=>p.extensions.includes(extname(file)));
   if(!pack){skip('language',vs.length);continue}
   if(parsed>=maxFiles){skip('fileLimit',vs.length);continue}
   if(functions.length>=maxFunctions){skip('functionLimit',vs.length);continue}
   if(blocks>=maxBlocks){skip('blockLimit',vs.length);continue}
   let handled=0;
   try{
    const path=realpathSync(resolve(base,file)),rel=relative(base,path);
    if(isAbsolute(rel)||rel.split(sep).includes('..')){skip('unsafePath',vs.length);continue}
    const stat=statSync(path);
    if(!stat.isFile()){skip('unreadable',vs.length);continue}
    if(stat.size>maxFileBytes){skip('fileBytes',vs.length);continue}
    parsed++;
    let parser=parsers.get(pack.name);
    if(!parser){parser=new Parser();parsers.set(pack.name,parser);parser.setLanguage(await loadLanguage(pack))}
    const {tree}=parseOriginal(parser,readFileSync(path,'utf8'),file);
    try{
     const {nodes,large}=candidates(tree.rootNode,vs,pack.chunkNodes);
     for(const v of vs){
      const c=v.chunk,coord=`${c.line}:${c.endLine}`,node=nodes.get(`${coord}:${c.id}`);
      if(c.parseError||node?.hasError)skip('parseError');
      else if(!node){
       if(node===null)skip('ambiguous');
       else if(c.name.endsWith('<static-init>'))skip('synthetic');
       else skip(large.has(coord)?'functionBytes':'stale');
      }else{
       const body=bodiesOf(node,options.accessors===true);
       if(typeof body==='string')skip(body,1,body!=='unsupported');
       else if(functions.length>=maxFunctions)skip('functionLimit',1,true);
       else if(blocks>=maxBlocks)skip('blockLimit',1,true);
       else try{
        const f=analyze(body,v,pack.name,cache);
         const size=f.additionalBodies.reduce((sum,b)=>sum+b.blocks.length,f.blocks.length);
        if(blocks+size>maxBlocks)skip('blockLimit',1,true);
        else {functions.push(f);blocks+=size}
       }catch(e){if(!(e instanceof RangeError))throw e;skip(solverLimits.get(e.message)??'resource',1,true)}
      }
      handled++;
     }
    }finally{tree.delete()}
   }catch(e){
    if(e instanceof RangeError)skip(solverLimits.get(e.message)??'resource',vs.length-handled);
    else if(e instanceof Error&&'code' in e)skip('unreadable',vs.length-handled);
    else throw e;
   }
  }
 }finally{for(const parser of parsers.values())parser.delete()}
 // Grouping reduces parser work but must not reorder the report when batches are merged.
 const order=new Map(selected.map((v,i)=>[v.chunk.key,i]));
 functions.sort((a,b)=>order.get(a.key)!-order.get(b.key)!);
 const bodyless=skipReasons.bodyless??0,eligible=total-bodyless,analyzed=functions.length;
 const bodies=functions.flatMap(f=>[f,...f.additionalBodies]);
 const coverage={total,bodyless,eligible,analyzed,unknown,ratio:eligible?analyzed/eligible:null,
  bodies:bodies.length,expressionBodies:bodies.filter(f=>f.bodyKind==='expression').length};
 const limitations=[
  '函数内、语句级 CFG；不执行程序，不展开表达式短路、隐式异常、异步恢复或跨调用路径。不可达只针对建模边。',
  'def-use、活跃性与切片按名称近似；别名仅指直接复制候选，常量仅展示同字面量传播候选，不证明运行时对象或值。',
  '效应来自原扫描：direct 为直接规则，observed 为已观测图传播；非必然效应。未支持结构以 opaque 或限制说明标记。',
  '属性按声明计数；首个执行体见顶层，其他访问器见 additionalBodies。各流的块编号独立；summary 为整个声明的摘要，不代表单个访问器。',
  '覆盖分母仅排除已确认无体声明；未访问及身份未知项仍计入分母。表达式体数量仅统计已分析项。',
  `上限 ${maxFiles} 文件、每文件 ${maxFileBytes} 字节、${maxFunctions} 函数、单函数 ${MAX_BLOCKS} 块、累计 ${maxBlocks} 块；超预算整函数跳过。`,
  ...Object.entries(skipReasons).map(([key,n])=>`${reasons[key as Reason]}：${n}`),
 ];
 const nextOffset=offset+selected.length<total?offset+selected.length:null;
 return {functions,skipped:total-analyzed,limitations,coverage,skipReasons,nextOffset};
}
