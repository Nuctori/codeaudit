#!/usr/bin/env node
'use strict';
// Offline protocol. The exporter never loads a scanner, executes a sample or derives labels.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {digest,pinned}=require('./provenance.cjs');
const fields=['definitions','calls','io','reads','writes'];
const schema='codeaudit.blind/1';
const json=data=>JSON.stringify(data);
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const sameKeys=(x,names)=>record(x)&&json(Object.keys(x).sort())===json([...names].sort());
class ReviewFailure extends Error {}
function check(ok,message='invalid or incomplete review'){if(!ok)throw new ReviewFailure(message)}
function publicKey(pem){
 check(typeof pem==='string'&&pem.startsWith('-----BEGIN PUBLIC KEY-----'),'expected Ed25519 public key');
 const key=crypto.createPublicKey(pem);check(key.asymmetricKeyType==='ed25519');return key;
}
function identity(key){return digest(key.export({format:'der',type:'spki'}))}
function prepare(config,data){
 check(Array.isArray(data.samples)&&Array.isArray(data.trustedReviewers)&&data.trustedReviewers.length===2,'two pre-authorized reviewers required');
 const keys=new Map(data.trustedReviewers.map(pem=>{const k=publicKey(pem);return [identity(k),k]}));
 check(keys.size===2,'reviewers must be distinct');
 const entries=[],samples=[];
 for(const [index,s] of data.samples.entries()){
  if(s.split!=='holdout'||s.origin!=='production')continue;
  const {extensions}=require('./generated.cjs');
  check(Object.hasOwn(extensions,s.language)&&record(s.files)&&Object.keys(s.files).length,'invalid sample');
  const tasks=s.tasks??fields.filter(k=>Object.hasOwn(s,k));
  check(Array.isArray(tasks)&&tasks.length&&new Set(tasks).size===tasks.length&&tasks.every(k=>fields.includes(k)),'invalid review tasks');
  check(!tasks.includes('calls')||s.index,'calls require a pinned index');
  const root=fs.realpathSync(path.resolve(path.dirname(config),s.root)),aliases=new Map();
  const files=Object.keys(s.files).sort().map((file,n)=>{
   check(file.endsWith('.'+extensions[s.language]),'unexpected source extension');
   const bytes=pinned(root,file,s.files[file]),id='f'+(n+1);
   const lines=bytes.toString('utf8').split(/\r\n?|\n/).length;
   aliases.set(id,{file,lines});return {id,lines};
  });
  if(s.index){
   pinned(root,s.index.path,s.index.sha256);
   if(s.index.manifestSha256)pinned(root,s.index.path+'.sha256.json',s.index.manifestSha256);
  }
  const panels=Object.fromEntries(tasks.map(k=>[k,{positive:null,negative:null}]));
  const id='s'+(samples.length+1);
  samples.push({id,language:s.language,files,panels});entries.push({index,aliases});
 }
 check(samples.length,'no production holdout candidates');
 // A single commitment covers the complete private split registry and source hashes.
 // Neither reviewer receives project identities, paths, file digests or prior labels.
 return {keys,entries,blank:{schema,snapshot:digest(json(data)),samples}};
}
function ballot(packet){
 check(sameKeys(packet,['schema','snapshot','samples'])&&packet.schema===schema&&/^[a-f0-9]{64}$/.test(packet.snapshot)&&Array.isArray(packet.samples)&&packet.samples.length);
 for(const s of packet.samples){
  check(sameKeys(s,['id','language','files','panels'])&&Array.isArray(s.files)&&s.files.length&&record(s.panels)&&Object.keys(s.panels).length);
  const lines=new Map(s.files.map(f=>[f.id,f.lines]));
  for(const [task,panel] of Object.entries(s.panels)){
   check(fields.includes(task)&&sameKeys(panel,['positive','negative']));
   const seen=new Set();
   for(const side of ['positive','negative']){
    const labels=panel[side];check(Array.isArray(labels)&&(side==='positive'||labels.length>0),'explicit positive and negative panels required');
    for(const label of labels){
     check(typeof label==='string'&&!seen.has(label)&&label===label.trim()&&!/[\x00-\x1f]/.test(label));seen.add(label);
     const parts=label.split(' -> ');check(parts.length===(task==='calls'?2:1));
     for(const part of parts){
      const m=/^(f[1-9]\d*):([1-9]\d*):(.+)$/.exec(part);
      check(m&&lines.has(m[1])&&Number(m[2])<=lines.get(m[1]),'label outside candidate files');
      check((task==='reads'||task==='writes')?/^.+ @ .+$/.test(m[3]):!m[3].includes(' @ '),'invalid label kind');
     }
    }
   }
   check(seen.size>0);
  }
 }
 return packet;
}
function sign(packet,keyFile){
 ballot(packet);
 const privateKey=crypto.createPrivateKey(fs.readFileSync(keyFile));check(privateKey.asymmetricKeyType==='ed25519');
 const reviewer=identity(crypto.createPublicKey(privateKey));
 const signature=crypto.sign(null,Buffer.from(json(packet)),privateKey).toString('base64');
 return {reviewer,packet,signature};
}
function verify(config,data,paths){
 check(Array.isArray(paths)&&paths.length===2&&paths.every(Boolean),'two review files required');
 const {keys,entries,blank}=prepare(config,data);
 const ballots=paths.map(file=>{
  const signed=read(file);check(sameKeys(signed,['reviewer','signature','packet']));
  const {reviewer,packet,signature}=signed,key=keys.get(reviewer);
  check(key,'untrusted or repeated reviewer');keys.delete(reviewer);
  check(typeof signature==='string'&&crypto.verify(null,Buffer.from(json(packet)),key,Buffer.from(signature,'base64')),'invalid signature');
  ballot(packet);check(packet.snapshot===blank.snapshot&&packet.samples.length===blank.samples.length,'review snapshot mismatch');
  return packet.samples.map((s,i)=>{
   const planned=blank.samples[i];
   check(s.id===planned.id&&s.language===planned.language&&json(s.files)===json(planned.files)&&sameKeys(s.panels,Object.keys(planned.panels)),'review candidate mismatch');
   return Object.keys(planned.panels).map(task=>({task,positive:s.panels[task].positive.slice().sort(),negative:s.panels[task].negative.slice().sort()}));
  });
 });
 const samples=data.samples.slice();let panels=0;
 for(const [i,{index,aliases}] of entries.entries()){
  const original=samples[index],sample={...original,negatives:{}};
  const decode=label=>label.split(' -> ').map(part=>part.replace(/^f\d+/,id=>aliases.get(id).file)).join(' -> ');
  const answers=ballots[0][i];
  check(fields.every(k=>!Object.hasOwn(original,k)||answers.some(a=>a.task===k)),'unreviewed positive panel');
  if(Object.hasOwn(original,'negatives'))check(record(original.negatives)&&Object.keys(original.negatives).every(k=>answers.some(a=>a.task===k)),'unreviewed negative panel');
  for(const [j,a] of answers.entries()){
   check(json(a)===json(ballots[1][i][j]),`review disagreement: s${i+1} ${a.task}`);
   const positive=a.positive.map(decode).sort(),negative=a.negative.map(decode).sort();
   for(const [prior,labels] of [[original,a.positive],[original.negatives??{},a.negative]]){
    if(Object.hasOwn(prior,a.task))check(Array.isArray(prior[a.task])&&json([...prior[a.task]].sort())===json(labels.map(decode).sort()),'review disagrees with fixed labels');
   }
   sample[a.task]=positive;sample.negatives[a.task]=negative;panels++;
  }
  sample.reviewId='dual-'+digest(json([blank.snapshot,i,answers]));samples[index]=sample;
 }
 return {samples,receipt:{ok:true,snapshot:blank.snapshot,samples:entries.length,panels,agreement:1}};
}
function main([action,...args]){
 if(action==='verify'&&args.length===3)return verify(args[0],read(args[0]),args.slice(1)).receipt;
 const exporting=action==='export';
 check(exporting?args.length===2:action==='sign'&&args.length===3,'usage: export config blind | sign filled private-key signed | verify config signed-a signed-b');
 const result=exporting?prepare(args[0],read(args[0])).blank:sign(read(args[0]),args[1]);
 fs.writeFileSync(args.at(-1),json(result)+'\n',{flag:'wx',mode:0o600});
 return {ok:true,action,samples:exporting?result.samples.length:result.packet.samples.length};
}
if(require.main===module){
 try{console.log(json(main(process.argv.slice(2))))}
 catch(e){console.log(json({ok:false,error:e instanceof ReviewFailure?e.message:'private input, hash, key or output failure'}));process.exitCode=1}
}
module.exports={verify,prepare,ReviewFailure};
