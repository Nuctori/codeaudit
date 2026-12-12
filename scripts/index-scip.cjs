#!/usr/bin/env node
// Explicit producer helper only. Never invoked by scan or on repository discovery.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {discoverFiles}=require('../dist/engine/scan');
const {defaultPacks}=require('../dist');
const hash=b=>createHash('sha256').update(b).digest('hex');
function snapshot(root){
 const files=Object.create(null);
 for(const relative of discoverFiles(root,defaultPacks).keys()){
  const file=path.join(root,relative);
  if(fs.statSync(file).size<=10*1024*1024)files[relative]=hash(fs.readFileSync(file));
 }
 return files;
}
const [rootArg,indexArg,command,...args]=process.argv.slice(2);
if(!command||!indexArg||!rootArg)throw Error('Usage: node scripts/index-scip.cjs <root> <new index path> <trusted executable> [...args; use {index} for output]');
const root=path.resolve(rootArg),out=path.resolve(indexArg),manifest=out+'.sha256.json';
if(fs.existsSync(out)||fs.existsSync(manifest)||!args.includes('{index}'))throw Error('Requires a NEW index, NEW manifest and literal {index} argument');
const before=snapshot(root);
execFileSync(command,args.map(a=>a==='{index}'?out:a),{cwd:root,stdio:'inherit',shell:false});
const index=hash(fs.readFileSync(out));
if(JSON.stringify(before)!==JSON.stringify(snapshot(root)))throw Error('Source changed during indexing. No manifest created.');
fs.writeFileSync(manifest,JSON.stringify({version:1,index,files:before}),{flag:'wx'});
console.log(`SCIP manifest: ${manifest}`);
