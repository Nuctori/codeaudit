import type Parser from 'web-tree-sitter';
import type {SyntaxNode} from './pack';

type Engine=Pick<Parser,'parse'>;

/** C# treats EOF as a terminator for a final directive. The grammar demands LF.
 * Only close a complete warning pragma, never arbitrary incomplete directives. */
function pragmaAtEof(parser:Engine,modern:Parser.Tree,source:string){
 const last=modern.rootNode.lastNamedChild;
 if(last?.type!=='preproc_pragma'||!last.hasError||last.endIndex!==source.length||
    !/^#pragma[ \t]+warning[ \t]+(?:restore|disable)[ \t]+CS\d+(?:[ \t]*,[ \t]*CS\d+)*[ \t]*(?:\/\/[^\r\n]*)?$/.test(last.text))return;
 const tree=parser.parse(source+'\n');
 if(!tree)return;
 const end=tree.rootNode.endPosition;
 if(tree.rootNode.hasError||tree.rootNode.endIndex!==source.length+1){tree.delete();return}
 // Remove precisely the virtual terminator. There are no tokens beyond the directive.
 const start=modern.rootNode.endPosition;
 tree.edit({startIndex:source.length,oldEndIndex:source.length+1,newEndIndex:source.length,
  startPosition:start,oldEndPosition:end,newEndPosition:start});
 if(tree.rootNode.endIndex!==source.length||tree.rootNode.text!==source){tree.delete();return}
 return tree;
}

/** ABI 14 parses null-conditional assignments but not collection expressions.
 * ABI 15 parses collections but misreads `a?.b = F()` as an invocation of b.
 * Keep the original guard in the source span and check BOTH sides against ABI 14.
 * This is a may-write projection, not evidence that the RHS always runs. */
function conditionalWrites(parser:Engine,primary:Parser.Tree,source:string){
 if(!source.includes('?.'))return;
 const assignments=new Map<number,SyntaxNode>();
 const ranges=[];
 let startIndex=0,startPosition={row:0,column:0};
 for(const node of primary.rootNode.descendantsOfType('assignment_expression')){
  const lhs=node.childForFieldName('left');
  if(lhs?.type!=='conditional_access_expression'||node.hasError)continue;
  const [receiver,guard,binding]=lhs.children;
  if(lhs.childCount!==3||receiver?.type!=='identifier'||guard?.type!=='?'||binding?.type!=='member_binding_expression'||
     !/^[A-Za-z_]\w*\?\.[A-Za-z_]\w*$/.test(lhs.text)||node.children[1]?.text!=='='||!node.childForFieldName('right')||
     guard.startIndex<startIndex||source.slice(guard.startIndex,guard.endIndex)!=='?')return;
  assignments.set(node.startIndex,node);
  ranges.push({startIndex,startPosition,endIndex:guard.startIndex,endPosition:guard.startPosition});
  startIndex=guard.endIndex;startPosition=guard.endPosition;
 }
 if(!assignments.size)return;
 ranges.push({startIndex,startPosition,endIndex:source.length,endPosition:primary.rootNode.endPosition});
 const projected=parser.parse(source,undefined,{includedRanges:ranges});
 if(!projected)return;
 let keep=false;
 try{
  if(projected.rootNode.hasError||projected.rootNode.text!==source)return;
  for(const node of projected.rootNode.descendantsOfType('assignment_expression')){
   const prior=assignments.get(node.startIndex);if(!prior)continue;
   if(node.endIndex!==prior.endIndex||node.childForFieldName('left')?.type!=='member_access_expression')return;
   for(const side of ['left','right']){
    const from=prior.childForFieldName(side),to=node.childForFieldName(side);
    if(!from||!to||from.startIndex!==to.startIndex||from.endIndex!==to.endIndex||from.text!==to.text)return;
   }
   assignments.delete(node.startIndex);
  }
  if(assignments.size)return;
  keep=true;return projected;
 }finally{if(!keep)projected.delete()}
}

export function extraCSharpTree(parser:Engine,primary:Parser.Tree,modern:Parser.Tree,source:string){
 const closed=pragmaAtEof(parser,modern,source);
 if(closed)return {tree:closed,mode:'csharp-pragma-eof'};
 const guarded=conditionalWrites(parser,primary,source);
 if(guarded)return {tree:guarded,mode:'csharp-conditional-write'};
}
