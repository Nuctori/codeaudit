import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
it('requires explicit private mode and escapes source in a standalone report',()=>{
 const root=mkdtempSync(join(tmpdir(),'review-test-'));
 try{
  const out=join(root,'test.html');
  writeFileSync(join(root,'test.cs'),'class X { public string Say(int x){ if(x>0) x++; if(x>1)x++; if(x>2)x++; if(x>3)x++; if(x>4)x++; return "</script>PRIVATE_TEST"; } }');
  for(const args of [['scan',root,'--no-cache'],['review',root,'--private-source']]){
   execFileSync(process.execPath,['dist/cli.js',...args,'--html',out],{stdio:'pipe'});
   const html=readFileSync(out,'utf8');
   expect(html.includes('</script>PRIVATE_TEST')).toBe(false);
   expect(html.includes('PRIVATE_TEST')).toBe(args[0]==='review');
  }
 }finally{rmSync(root,{recursive:true,force:true})}
},20000);
import {page} from '../../src/history/view';
import {runInNewContext} from 'node:vm';
it('ranks repeated complex definitions with actual callers and preserves direction',()=>{
 const html=page('{}');expect(html.includes('id="auditBoard"')).toBe(true);
 const s=html.split('<script>')[1]!.split('</script>')[0]!;
 const analyze=runInNewContext(s.slice(s.indexOf('function reviewModel('),s.indexOf('// END REVIEW MODEL'))+';reviewModel');
 const node=(id:string,dir:string,calls:string[])=>({id,kind:'function',name:id,file:dir+'/'+id+'.cs',dir,calls,complexity:1,unknown:0,state:[],covered:true});
 const a=node('A','Core/Flow',['B']),b={...node('B','Core/Data',[]),complexity:18};
 const invalid={...node('C','Core/Flow',[]),parseError:true,complexity:90,cycle:true};
 expect(analyze([a,b,invalid],{B:['h1','h2']},'2').ranked[0].x.id).toBe('B');
 expect(analyze([invalid],{},'2').ranked[0].hot).toBe(false);
 const m=analyze([a,b],{B:['h1','h2','h3']},'2');
 expect(m.ranked[0].flags.repeatRisk).toBe(true);
 expect(m.ranked[0].x.id).toBe('B');expect(m.ranked[0].hot).toBe(true);expect(m.ranked[0].incoming[0].id).toBe('A');
 expect(m.links[0]).toMatchObject({from:'Core/Flow',to:'Core/Data',count:1});
 expect(analyze([a,b],{A:['x','y','z']},'2').ranked.find((v:any)=>v.x.id==='A').hot).toBe(false);
});
