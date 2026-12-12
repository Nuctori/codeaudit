import {existsSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect,it} from 'vitest';

async function setup(width=850) {
  expect(existsSync('src/history/atlas.ts'), 'offline treemap renderer').toBe(true);
  const {atlasRuntime,atlasCss} = await import('../../src/history/atlas');
  const draw = runInNewContext(atlasRuntime+'\ndrawAtlas', {});
  const selected: string[]=[];
  const host={clientWidth:width,clientHeight:390,classList:{add:()=>{}},children:[] as {onclick:()=>void}[],html:'',
    set innerHTML(s:string){this.html=s;this.children=Array.from(s.matchAll(/<button /g),()=>({onclick:()=>{}}));}};
  const groups=[7,4,3,2,1].map((size,i)=>({id:'id'+i,label:'<file'+i+'>',size,total:size,score:i/4,changed:i,added:0,removed:0,active:i===2}));
  const ctx={groups,layer:'风险',esc:(x:string)=>x.replace(/</g,'&lt;').replace(/>/g,'&gt;'),select:(id:string)=>selected.push(id)};
  const render=()=>{draw(host,ctx);return [...host.html.matchAll(/left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%/g)].map(m=>m.slice(1).map(Number))};
  return {host,ctx,selected,render,atlasCss};
}

it.each([330,850])('tiles the full %i px viewport proportionally with stable identities',async width=>{
  const {ctx,render,host}=await setup(width);
  const rects=render();
  expect(rects).toHaveLength(5);
  rects.forEach(([x,y,w,h],i)=>{
    expect(w*h/10000).toBeCloseTo(ctx.groups[i].size/17,6);
    expect(x+w).toBeLessThanOrEqual(100.000001);expect(y+h).toBeLessThanOrEqual(100.000001);
    for(const [a,b,c,d] of rects.slice(0,i)) expect(Math.min(x+w-a,a+c-x,y+h-b,b+d-y)).toBeLessThan(0.000001);
  });
  ctx.groups.reverse().forEach(g=>{g.score=0;g.total=1;g.changed=0});
  expect(render()).toEqual(rects);
  expect(host.html).not.toContain('NaN');
});

it('escapes labels, supports drilldown, and distinguishes missing data and changes',async()=>{
  const {ctx,render,host,selected,atlasCss}=await setup();
  ctx.groups[0].total=0;ctx.groups[0].removed=7;
  Object.assign(ctx.groups[1],{score:null,added:3});
  render();
  expect(host.html).not.toContain('<file');expect(host.html).toContain('&lt;file0&gt;');
  expect(host.html.match(/ca-atlas-empty/g)).toHaveLength(2);
  expect(host.html).toContain('ca-atlas-changed');expect(host.html).toContain('ca-atlas-active');
  expect(host.html).toContain('75%');expect(host.html).toContain('新增 3');expect(host.html).toContain('删除 7');
  host.children[3].onclick();expect(selected).toEqual(['id3']);
  expect(atlasCss).toContain('@container');
  ctx.groups=[];render();expect(host.children).toHaveLength(0);expect(host.html).toContain('暂无');
});
