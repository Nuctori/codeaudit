#!/usr/bin/env node
'use strict';
// Dev-only, run after npm run build. No source from outside the fixtures is executed.
// node scripts/precision-check.cjs [--dist <compiled-dir>] [--json]
// node scripts/precision-check.cjs dead53 <original-copy> <index.scip> [--dist <compiled-dir>] [--json]
// exit 0 = all expected edges and declarations, 1 = mismatch, 2 = harness failure.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const ts = require('typescript');
const fixtures = path.join(__dirname,'precision-check');
const files = (dir,ext) => fs.readdirSync(dir).filter(f=>f.endsWith(ext)).sort().map(f=>path.join(dir,f));

function tsReference(dir) {
  const inputs=files(dir,'.ts');
  const program=ts.createProgram(inputs,{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,strict:true,types:[],noEmit:true});
  const diagnostics=ts.getPreEmitDiagnostics(program);
  if(diagnostics.length) throw Error(diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('\n'));
  const checker=program.getTypeChecker(),decls=new Map(),calls=[];
  for(const filename of inputs){
    const source=program.getSourceFile(filename);
    function walk(node,owner){
      if(ts.isFunctionDeclaration(node)||ts.isArrowFunction(node)){
        const name=ts.isArrowFunction(node)?node.parent.name:node.name;
        owner=checker.getSymbolAtLocation(name);
        if(!owner) throw Error('Unbound TS function');
        const line=source.getLineAndCharacterOfPosition(node.getStart(source)).line+1;
        decls.set(owner,`${path.basename(filename)}:${line}:${name.text}`);
      }
      if(ts.isCallExpression(node)){
        let target=checker.getSymbolAtLocation(node.expression);
        if(!target) throw Error('Unbound TS invocation');
        if(target.flags & ts.SymbolFlags.Alias) target=checker.getAliasedSymbol(target);
        calls.push([owner,target]);
      }
      ts.forEachChild(node,child=>walk(child,owner));
    }
    walk(source);
  }
  return {symbols:[...decls.values()],edges:calls.filter(([,b])=>decls.has(b)).map(([a,b])=>`${decls.get(a)} -> ${decls.get(b)}`)};
}

function roslynReference(dir){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ca-roslyn-'));
  const dotnet=(...args)=>execFileSync('dotnet',args,{cwd:tmp,encoding:'utf8',env:{...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'}}).trim();
  try{
    const sdk=dotnet('--version');
    const entries=dotnet('--list-sdks').split(/\r?\n/);
    const root=entries.find(s=>s.startsWith(sdk+' ['));
    if(!root||Number(sdk.split('.')[0])<8) throw Error('Requires .NET SDK >=8 with Roslyn');
    const compiler=path.join(root.slice(sdk.length+2,-1),sdk,'Roslyn','bincore');
    const runtime=dotnet('--list-runtimes').split(/\r?\n/).filter(s=>s.startsWith('Microsoft.NETCore.App '+sdk.split('.')[0]+'.')).pop();
    if(!runtime) throw Error('No matching .NET runtime');
    const version=runtime.split(' ')[1],framework=path.join(runtime.slice(runtime.indexOf('[')+1,-1),version);
    const assemblies=['Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll'];
    for(const file of assemblies)fs.copyFileSync(path.join(compiler,file),path.join(tmp,file));
    const refs=['System.Private.CoreLib','System.Runtime','System.Console','System.Collections','System.Linq','System.Collections.Immutable','System.Text.Json','System.Memory','netstandard'].map(name=>path.join(framework,name+'.dll'));
    dotnet(path.join(compiler,'csc.dll'),'-nologo','-noconfig','-nostdlib','-out:oracle.dll',
      ...[...refs,...assemblies].map(f=>'-r:'+f),path.join(fixtures,'Roslyn.cs'));
    fs.writeFileSync(path.join(tmp,'oracle.runtimeconfig.json'),JSON.stringify({runtimeOptions:{framework:{name:'Microsoft.NETCore.App',version}}}));
    return {...JSON.parse(dotnet('oracle.dll',...files(dir,'.cs'))),sdk};
  }finally{fs.rmSync(tmp,{force:true,recursive:true})}
}
function measure(expected,actual){
  const truth=new Set(expected),predicted=new Set(actual);
  const fp=[...predicted].filter(x=>!truth.has(x)).sort(),fn=[...truth].filter(x=>!predicted.has(x)).sort();
  const tp=truth.size-fn.length;
  return {tp,fp:fp.length,fn:fn.length,precision:predicted.size?tp/predicted.size:0,recall:tp/truth.size,
    f1:2*tp/(truth.size+predicted.size),falsePositives:fp,falseNegatives:fn};
}
async function benchmark(api,language){
  const dir=path.join(fixtures,language);
  const truth=language==='ts'?tsReference(dir):roslynReference(dir);
  if(truth.symbols.length!==5||new Set(truth.edges).size!==3)throw Error(`Inconsistent ${language} fixture`);
  const report=await api.scanProject(dir,{useCache:false,scip:path.join(dir,'index.scip')});
  const methods=report.verdicts.map(v=>v.chunk).filter(c=>c.kind==='function');
  const symbols=new Map(methods.map(c=>[c.key,`${c.file}:${c.line}:${c.name}`]));
  const edges=methods.flatMap(c=>[...c.calls].filter(k=>symbols.has(k)).map(k=>`${symbols.get(c.key)} -> ${symbols.get(k)}`));
  const result={compiler:truth.sdk??ts.version,files:report.stats.files,parseErrors:report.stats.parseErrors,
    symbols:measure(truth.symbols,[...symbols.values()]),edges:measure(truth.edges,edges)};
  return result;
}
async function main(){
  let dist=path.resolve(__dirname,'../dist'),json=false;
  const params=[];
  for(let i=2;i<process.argv.length;i++){
    const arg=process.argv[i];
    if(arg==='--dist'&&process.argv[i+1])dist=path.resolve(process.argv[++i]);
    else if(arg==='--json')json=true;
    else params.push(arg);
  }
  const api=require(path.join(dist,'index.js'));
  let ok,result;
  if(!params.length){
    result={ts:await benchmark(api,'ts'),cs:await benchmark(api,'cs')};
    ok=Object.values(result).every(r=>!r.parseErrors&&r.symbols.f1===1&&r.edges.f1===1);
  }else if(params[0]==='dead53'&&params.length===3){
    ({ok,result}=await require('./precision-check/dead53.cjs')(path.resolve(params[1]),api,dist,path.resolve(params[2])));
    if(!json)delete result.details;
  }else throw Error('Usage: node scripts/precision-check.cjs [dead53 <original-copy> <index.scip>] [--dist <compiled-dir>] [--json]');
  console.log(JSON.stringify({ok,...result},null,json?0:2));
  if(!ok)process.exitCode=1;
}
main().catch(error=>{console.error(error.stdout||'',error.message);process.exitCode=2});
