import type Parser from 'web-tree-sitter';
import type {SyntaxNode} from './pack';

type Span={startIndex:number,endIndex:number,startPosition:Parser.Point,endPosition:Parser.Point};
type Block={owner:number,start:number,end:number,receiver:string};
const scopes=new WeakMap<Parser.Tree,Map<number,string>>();
export function extensionReceiver(node:SyntaxNode){
 return node.type==='method_declaration'?scopes.get(node.tree)?.get(node.startIndex):undefined;
}

/** C# 14 extension blocks. The ABI 15 grammar parses their headers as constructors.
 * Validate this restricted header grammar separately, then parse the member ranges
 * in the original enclosing static class. No source rewriting or coordinate shifts.
 * Unsupported receivers, split declarations, and unbalanced delimiters fail closed. */
export function extensionTree(parser:Pick<Parser,'parse'>,tree:Parser.Tree,source:string){
 const root=tree.rootNode;
 const candidates=root.descendantsOfType('constructor_declaration').filter(n=>n.childForFieldName('name')?.text==='extension'&&n.parent?.parent?.childForFieldName('name')?.text!=='extension');
 if(!candidates.length)return;
 const result=projectMembers(parser,root,source,candidates);
 // Old grammars can silently treat malformed receivers as constructors and their
 // methods as local functions. Never fall back to that interpretation.
 if(!result&&!root.hasError)throw new SyntaxError('Unsupported C# extension block');
 return result;
}
function projectMembers(parser:Pick<Parser,'parse'>,root:SyntaxNode,source:string,candidates:SyntaxNode[]){
 const braces=root.descendantsOfType(['{','}']);
 const ranges:Span[]=[],blocks:Block[]=[];
 let startIndex=0,startPosition={row:0,column:0};
 for(const n of candidates){
  const owner=n.parent?.parent,params=n.childForFieldName('parameters');
  if(owner?.type!=='class_declaration'||owner.childForFieldName('name')?.text==='extension'||
   !owner.children.some(c=>c.type==='modifier'&&c.text==='static')||n.startIndex<startIndex||
   !params||params.hasError||params.namedChildCount!==1||source.slice(n.startIndex,params.startIndex).trim()!=='extension')return;
  const p=params.firstNamedChild,type=p?.childForFieldName('type'),name=p?.childForFieldName('name');
  // In an unnamed static receiver like extension(Task), ABI 15 calls the type `name`.
  if(!name||name.type!=='identifier'||p?.namedChildCount!==(type?2:1)||
   !/^\(\s*$/.test(source.slice(params.startIndex,(type??name).startIndex))||
   !/^\s*\)$/.test(source.slice(name.endIndex,params.endIndex)))return;
  const at=braces.findIndex(b=>b.startIndex>=params.endIndex);
  const open=braces[at];
  if(!open||open.type!=='{'||open.isMissing||source.slice(params.endIndex,open.startIndex).trim())return;
  let depth=1,i=at;
  while(++i<braces.length){
   const b=braces[i]!;
   if(b.isMissing)return;
   depth+=b.type==='{'?1:-1;
   if(!depth)break;
  }
  const close=braces[i];
  if(!close||close.startIndex<=open.endIndex)return;
  ranges.push({startIndex,startPosition,endIndex:n.startIndex,endPosition:n.startPosition},
   {startIndex:open.endIndex,startPosition:open.endPosition,endIndex:close.startIndex,endPosition:close.startPosition});
  blocks.push({owner:owner.startIndex,start:open.endIndex,end:close.startIndex,receiver:type?name.text:''});
  startIndex=close.endIndex;startPosition=close.endPosition;
 }
 if(startIndex>=source.length)return;
 const tail=source.lastIndexOf('\n');
 ranges.push({startIndex,startPosition,endIndex:source.length,endPosition:{row:source.split('\n').length-1,column:source.length-tail-1}});
 const projected=parser.parse(source,undefined,{includedRanges:ranges});
 if(!projected)return;
 let keep=false;
 try{
  if(projected.rootNode.hasError)return;
  const classes=projected.rootNode.descendantsOfType('class_declaration');
  const methods=new Map<number,string>();
  for(const block of blocks){
   const body=classes.find(c=>c.startIndex===block.owner)?.childForFieldName('body');
   if(!body||body.startIndex>=block.start||body.endIndex<=block.end)return;
   let members=0;
   for(const item of body.children){
    if(item.endIndex<=block.start||item.startIndex>=block.end)continue;
    if(item.startIndex<block.start||item.endIndex>block.end)return;
    if(item.type==='comment')continue;
    if(item.type!=='method_declaration'&&item.type!=='property_declaration')return;
    const isStatic=item.children.some(c=>c.type==='modifier'&&c.text==='static');
    if(!isStatic&&!block.receiver)return;
    if(item.type==='method_declaration'&&!isStatic)methods.set(item.startIndex,block.receiver);
    members++;
   }
   if(!members)return;
  }
  scopes.set(projected,methods);keep=true;return projected;
 }finally{if(!keep)projected.delete()}
}
