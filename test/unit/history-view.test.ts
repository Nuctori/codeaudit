import {it,expect} from 'vitest';
import {page} from '../../src/history/view';
import {runInNewContext} from 'node:vm';
it('names worsening metrics up front, without interpreting size growth as a regression',()=>{
 const html=page('{}');
 const code=html.split('<script>')[1]!.split('</script>')[0]!;
 const elements=new Map();
 const getElementById=(id:string)=>{if(!elements.has(id))elements.set(id,{children:[],querySelectorAll:()=>[],textContent:'',value:''});return elements.get(id)};
 const rows=[0,1].map(n=>({sha:'abc'+n,date:'2026-01-01',subject:'test',issues:[],callers:[],files:[],modules:[],metrics:{unknownSites:n,files:n}}));
 getElementById('payload').textContent=JSON.stringify({rows,defs:{unknownSites:{name:'未知调用点',direction:'down'},files:{name:'文件',direction:'neutral'}}});
 runInNewContext(code,{document:{getElementById}});
 expect(getElementById('warnings').textContent).toContain('未知调用点 +1');
 expect(getElementById('warnings').textContent).not.toContain('文件');
});
import {execFileSync} from 'node:child_process';
it('advertises the offline history dashboard',()=>{
 expect(execFileSync(process.execPath,['dist/cli.js','--help'],{encoding:'utf8'})).toContain('history [目录]');
});
