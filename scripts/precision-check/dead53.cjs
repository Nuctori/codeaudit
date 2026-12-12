'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createHash } = require('node:crypto');
const baseline = require('./dead53.json');

// Freeze both the candidate list and the source text containing the declarations.
// The baseline is data only: never load JavaScript or configuration from the copy.
function verify(root) {
  const hash = createHash('sha256');
  for (const file of [...new Set(baseline.map(row => row[0]))].sort()) {
    hash.update(file + '\0' + fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n') + '\0');
  }
  if (baseline.length !== 53 || hash.digest('hex') !== '63003425407cb288caac8b17abee87528a2d6909413d69a86344fef8a76b96d9') {
    throw Error('Not the original 53-candidate source snapshot; refusing a different denominator.');
  }
}

function collect(root) {
  verify(root);
  const files = ['src', 'test'].flatMap(dir => ts.sys.readDirectory(path.join(root, dir), ['.ts']));
  const program = ts.createProgram(files, {target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS, types:[]});
  const checker = program.getTypeChecker();
  return baseline.map(([file,line,label,hash]) => {
    const source = program.getSourceFile(path.join(root,file));
    const declarations = [];
    const row = n => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
    function visit(n) {
      if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n) || ts.isMethodDeclaration(n)) &&
          n.name?.getText(source) === label.split('.').pop() && row(n.name) === line) declarations.push(n);
      ts.forEachChild(n,visit);
    }
    visit(source);
    const decl = declarations[0];
    const symbol = decl && checker.getSymbolAtLocation(decl.name);
    if (declarations.length !== 1 || !symbol) throw Error(`Ambiguous TS declaration: ${file}:${line} ${label}`);
    const calls = [];
    function find(n) {
      if (n === decl) return; // no recursion, including nested closures within the target
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && checker.getSymbolAtLocation(n.expression) === symbol) {
        let owner = n.parent;
        while (owner && !ts.isSourceFile(owner)) {
          if (ts.isFunctionLike(owner) && (owner.name || ts.isVariableDeclaration(owner.parent))) break;
          owner = owner.parent;
        }
        const name = owner.name || owner.parent?.name;
        calls.push({line:row(n), caller:name?.getText(source) ?? '<module>', start:row(owner), end:source.getLineAndCharacterOfPosition(owner.end).line+1});
      }
      ts.forEachChild(n,find);
    }
    find(source);
    return {file,line,label,hash,calls};
  });
}

module.exports = async function dead53(root,api,dist,scip) {
  const records = collect(root);
  const report = await api.scanProject(root,{useCache:false,scip});
  const chunks = report.verdicts.map(v=>v.chunk);
  if(report.stats.semantic?.mode!=='scip')throw Error('Requires verified SCIP evidence, not a syntax snapshot');
  const dead = require(path.join(dist,'core','gov.js')).deadChunks(report.verdicts);
  const confirmed = records.filter(x=>x.calls.length);
  if (confirmed.length!==42) throw Error(`Expected 42 confirmed targets, found ${confirmed.length}. Check TypeScript version.`);
  const details = records.map(r=>{
    const local = chunks.filter(c=>c.file===r.file);
    const target = local.filter(c=>c.line===r.line && c.name.split('.').pop()===r.label.split('.').pop());
    const matched = target.length===1 ? target[0] : undefined;
    const flagged = dead.some(i=>i.file===r.file && i.line===r.line && i.name.split('.').pop()===r.label.split('.').pop());
    const calls = r.calls.map(call=>{
      const owners=local.filter(c=>c.name.split('.').pop()===call.caller && c.line===call.start && c.endLine===call.end);
      return {...call, recovered:!!matched && owners.length===1 && owners[0].calls.has(matched.key)};
    });
    return {file:r.file,line:r.line,label:r.label,matched:!!matched,flagged,calls};
  });
  const tested=details.filter(x=>x.calls.length);
  const pairs=tested.flatMap(t=>[...new Map(t.calls.map(c=>[`${c.start}:${c.end}:${c.caller}`,c])).values()]);
  const missingTargets=tested.filter(x=>!x.matched).length;
  const result={baseline:records.length,confirmedTargets:tested.length,unconfirmedTargets:records.length-tested.length,
    confirmedPairs:pairs.length,recoveredPairs:pairs.filter(x=>x.recovered).length,
    recoveredTargets:tested.filter(x=>x.calls.some(c=>c.recovered)).length,
    fullyRecoveredTargets:tested.filter(x=>x.calls.every(c=>c.recovered)).length,
    missingTargets,remainingConfirmedFalsePositives:tested.filter(x=>x.flagged).length,
    stillFlaggedUnconfirmed:details.filter(x=>!x.calls.length&&x.flagged).length,
    suppressedWithoutRecoveredEdge:tested.filter(x=>x.matched&&!x.flagged&&!x.calls.some(c=>c.recovered)).length,
    details};
  return {result,ok:!missingTargets && result.recoveredPairs===pairs.length && result.remainingConfirmedFalsePositives===0};
};
