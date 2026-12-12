import {it,expect} from 'vitest';
import {defaultPacks} from '../../src';
import {Extractor} from '../../src/lang/extractor';
import {initParser,loadLanguage} from '../../src/loader';
it('distinguishes Go pointer receiver state, read-modify-write and value copies',async()=>{
 const pack=defaultPacks.find(p=>p.name==='go')!,e=new Extractor(await initParser(),pack,await loadLanguage(pack));
 try{
 const f=e.extract(`package demo
type Account struct{total int; old int}
func(a *Account) write(){a.total,a.old=1,2}
func(a *Account) read() int{return a.total}
func(a *Account) update(){a.total+=2;a.old--}
func(a Account) local(){a.total=3}
`,'a.go');const c=(name:string)=>f.chunks.find(x=>x.name===name)!;
 expect(c('write').stateWrites).toEqual(['a.total','a.old']);expect(c('write').stateReads).not.toContain('a.total');
 expect(c('read').stateReads).toContain('a.total');expect(c('read').stateWrites).toEqual([]);
 expect(c('update').stateWrites).toEqual(['a.total','a.old']);expect(c('update').stateReads).toEqual(['a.total','a.old']);
 expect(c('local').stateWrites).toEqual([]);
 }finally{e.dispose()}
});
