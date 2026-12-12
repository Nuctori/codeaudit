'use strict';
const {compare}=require('./metrics.cjs');

/** Ask TypeScript for the actual identifier references in the generated project.
 * No emit, plugins or project config; no mutable state from the scanner. */
function compilerSites(name){
 const ts=require('typescript');
 const program=ts.createProgram([name],{allowJs:true,jsx:ts.JsxEmit.Preserve,noEmit:true,types:[],skipLibCheck:true,target:ts.ScriptTarget.ES2020});
 const source=program.getSourceFile(name);
 const checker=program.getTypeChecker(),sites=[];
 if(!source||program.getSyntacticDiagnostics(source).length||program.getSemanticDiagnostics(source).length)throw Error('Generated program failed TypeScript validation');
 const at=offset=>source.getLineAndCharacterOfPosition(offset);
 const file=require('node:path').basename(name);
 const key=decl=>`${file}:${at(decl.getStart(source)).line+1}:${decl.name.text}`;
 function walk(node,owner){
  if(ts.isFunctionDeclaration(node))owner=node;
  if(owner&&ts.isCallExpression(node)&&ts.isIdentifier(node.expression)){
   const callee=checker.getSymbolAtLocation(node.expression)?.valueDeclaration;
   if(callee&&callee.getSourceFile()===source&&ts.isFunctionDeclaration(callee)){
    const from=at(node.expression.getStart(source)),to=at(node.expression.getEnd());
    sites.push(`${key(owner)} @ ${from.line}:${from.character}:${to.line}:${to.character} -> ${key(callee)}`);
   }
  }
  ts.forEachChild(node,child=>walk(child,owner));
 }
 walk(source);
 return sites;
}
function verifySites(lab,key,path,expected,observed){
 const truth=compilerSites(path);
 const fixture=compare(truth,expected).counts,scanner=compare(truth,observed).counts;
 lab.check('differential',key+'.type-checker',!!truth.length&&![fixture,scanner].some(r=>r.fp||r.fn),{fixture,scanner});
}
module.exports={verifySites};
