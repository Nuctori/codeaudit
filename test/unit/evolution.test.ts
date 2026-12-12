import {it,expect,afterEach} from 'vitest';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {evolution,readWindow} from '../../src/history/evolution';
import {renderEvolution} from '../../src/history/evolutionView';
const dirs:string[]=[];
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true})});
function repo(){
 const root=mkdtempSync(join(tmpdir(),'ca-history-'));dirs.push(root);
 const git=(...args:string[])=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=f@example.invalid','-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
 git('init','-q');let n=0;
 const commit=(...files:string[])=>{n++;for(const f of files)writeFileSync(join(root,f),f.endsWith('.bin')?Buffer.from([0,n]):`version ${n}\n`);git('add','-A');git('commit','-qm','</script><script>1</script>')};
 return {root,commit,git};
}
it('uses the same eligible denominator in both directions; excludes bulk only from coupling',()=>{
 const {root,commit}=repo();commit('base.sql');commit('a.lua','b.cfg');commit('a.lua');commit('a.lua','b.cfg','c.bin');commit('a.lua','b.cfg',...Array.from({length:31},(_,n)=>n+'.txt'));
 const model=evolution(readWindow(root,4));expect(model.bulk).toBe(1);expect(model.pairs).toHaveLength(1);
 expect(model.pairs[0]).toMatchObject({a:'a.lua',b:'b.cfg',together:2,fromA:2/3,fromB:1});
 expect(model.files.find(f=>f.path==='a.lua')).toMatchObject({touches:4,eligible:3,trend:0});
 expect(model.files.find(f=>f.path==='c.bin')!.added).toBeNull();expect(model.pairs[0]!.evidence).toHaveLength(2);
 expect(evolution(readWindow(root,4))).toEqual(model);
 const html=renderEvolution(model);expect(html).not.toContain('</script><script>1');expect(html).toContain('共同变化');
});
it('contains no fabricated trend when a repository is empty, shallow or has just a baseline',()=>{
 const {root,commit}=repo();expect(evolution(readWindow(root,30)).files).toEqual([]);commit('a.lua');expect(readWindow(root,30)).toEqual([]);commit('a.lua','b.cfg');const m=evolution(readWindow(root,30));expect(m.files[0]!.trend).toBeNull();expect(m.pairs).toEqual([]);
});
it('keeps first-parent history scoped to an unknown language subdirectory, with deleted paths',()=>{
 const {root,commit,git}=repo();mkdirSync(join(root,'dir'));commit('outside.md','dir/a.custom');commit('dir/a.custom','outside.md');git('rm','dir/a.custom');git('commit','-qm','removed');mkdirSync(join(root,'dir'),{recursive:true});const m=evolution(readWindow(join(root,'dir'),2));expect(m.files.map(f=>f.path)).toEqual(['a.custom']);expect(m.files[0]!.touches).toBe(2);
});
