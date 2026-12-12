import {it, expect} from 'vitest';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

it('preserves the last complete report on partial writes and failed replacements', () => {
 const dir = mkdtempSync(join(tmpdir(), 'audit-output-'));
 const out = join(dir, 'report.html');
 try {
  const git = (...args:string[]) => execFileSync('git', args, {cwd:dir});
  git('init','-q');
  git('-c','user.name=Tester','-c','user.email=test@example.invalid','commit','--allow-empty','-qm','baseline');
  writeFileSync(out, 'original');
  // Inject failures only in the isolated CLI process, after a real partial write.
  const script = `
   const fs = require('node:fs'), path = require('node:path');
   const [mode,cli,dir,out] = process.argv.slice(1);
   const write = fs.writeFileSync, rename = fs.renameSync;
   fs.writeFileSync = (target, data, ...args) => {
    if(mode==='ENOSPC' && typeof data==='string' && data.startsWith('<!doctype html>')) {
     write(target, data.slice(0,12), ...args);
     throw Object.assign(new Error('injected ENOSPC'), {code:'ENOSPC'});
    }
    return write(target,data,...args);
   };
   fs.renameSync = (src,dest) => {
    if(path.resolve(dest)===out) {
     if(path.dirname(path.resolve(src))!==dir) throw Error('different directory');
     if(mode==='EPERM') throw Object.assign(new Error('injected EPERM'), {code:'EPERM'});
    }
    return rename(src,dest);
   };
   process.argv=[process.execPath,cli,'history',dir,'--html',out];require(cli);
  `;
  for(const mode of ['ENOSPC','EPERM','success']) {
   const result = spawnSync(process.execPath,['-e',script,mode,resolve('dist/cli.js'),dir,out], {encoding:'utf8'});
   if(mode==='success') {
    expect(result.status,result.stderr).toBe(0);
    expect(readFileSync(out,'utf8')).toMatch(/^<!doctype html>[\s\S]*<\/html>$/);
   } else {
    expect(result.stderr).toContain('injected '+mode);
    expect(result.status).not.toBe(0);
    expect(readFileSync(out,'utf8')).toBe('original');
   }
   expect(readdirSync(dir).sort()).toEqual(['.git','report.html']);
  }
 } finally {rmSync(dir,{recursive:true,force:true});}
}, 20000);
