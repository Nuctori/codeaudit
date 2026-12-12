'use strict';
const {posix}=require('node:path');
const {parseXML}=require('./xml.cjs');

function literal(base,value){
 if(!value||/^[\\/]|[:\x00-\x1f$@%*?;|<>]/.test(value))throw Error('nonliteral-or-unsafe-path');
 const file=posix.join(base,value.replaceAll('\\','/'));
 if(file==='..'||file.startsWith('../'))throw Error('nonliteral-or-unsafe-path');
 return file;
}
function match(base,pattern,files){
 const slash=pattern.replaceAll('\\','/').replace(/^\.\//,'');
 const glob=/^(.*?)(\*\*\/)?\*\.cs$/.exec(slash);
 if(!glob){const file=literal(base,slash);return files.has(file)?[file]:[]}
 if(glob[1]&&!glob[1].endsWith('/'))throw Error('unsupported-glob');
 const prefix=literal(base,glob[1]||'.').replace(/\/$/,'');
 const folder=prefix==='.'?'':prefix+'/';
 return [...files].filter(f=>f.startsWith(folder)&&(glob[2]||!f.slice(folder.length).includes('/')));
}
function project(file,context){
 const {files,read,warn,dll}=context,root=parseXML(read(file)),base=posix.dirname(file);
 const unit={name:posix.basename(file,posix.extname(file)),files:[],defines:[],references:[],projectReferences:[]};
 let implicit=!!root.attrs.sdk;
 const seen=new Set(),commands=[],refs=[];
 const note=code=>warn(code,file);
 if(root.attrs.condition)throw Error('conditional-project');
 if(root.attrs.sdk)note('sdk-not-evaluated');
 for(const group of root.children){
  if(group.name!=='itemgroup'&&group.name!=='propertygroup'){
   if(group.name==='choose'||group.name==='itemdefinitiongroup')throw Error('conditional-or-default-items');
   note('ignored-build-directive');continue;
  }
  for(const child of group.children){
   const {name,text,attrs}=child,value=text.trim();
   const conditional=Object.hasOwn(group.attrs,'condition')||Object.hasOwn(attrs,'condition');
   if(name==='compile'||name==='projectreference'||name==='assemblyname'||name==='enabledefaultcompileitems'||name==='enabledefaultitems'){
    if(conditional)throw Error('conditional-ownership');
   }else if(conditional){note('conditional-property-or-reference');continue}
   if(group.name==='propertygroup'){
    if(['assemblyname','enabledefaultcompileitems','enabledefaultitems','defineconstants'].includes(name)){
     if(child.children.length||seen.has(name))throw Error('complex-property');seen.add(name);
    }
    if(name==='assemblyname')unit.name=value;
    else if(name==='enabledefaultcompileitems'||name==='enabledefaultitems'){
     if(!/^(true|false)$/i.test(value))throw Error('complex-default-items');
     if(value.toLowerCase()==='false')implicit=false;
    }else if(name==='defineconstants'){
     for(const token of value.split(/[;,\s]+/).filter(Boolean)){
      if(/^[a-zA-Z_]\w*$/.test(token))unit.defines.push(token);else note('unexpanded-define');
     }
    }else if(/^(defaultitemexcludes|defaultitemexcludesinprojectfolder|defaultitemexcludesinprojectfolders)$/.test(name))throw Error('custom-default-excludes');
    else note('ignored-build-property');
   }else if(name==='compile'){
    const keys=Object.keys(attrs);
    if(keys.length!==1||!['include','remove'].includes(keys[0]))throw Error('unsupported-compile-item');
    const key=keys[0];
    for(const pattern of attrs[key].split(';').map(x=>x.trim()).filter(Boolean)){
     const selected=match(base,pattern,files);
     if(!selected.length&&key==='include')throw Error('missing-compile-input');
     commands.push({key,selected});
    }
   }else if(name==='projectreference'){
    if(Object.keys(attrs).length!==1||child.children.some(n=>!['project','name'].includes(n.name)))throw Error('unsupported-project-reference');
    refs.push(literal(base,attrs.include));
   }else if(name==='reference'){
    const hints=child.children.filter(x=>x.name==='hintpath');
    if(hints.length!==1||Object.keys(hints[0].attrs).length||child.children.some(x=>!['hintpath','private'].includes(x.name))){note('unresolved-dll');continue}
    let hint;
    try{hint=literal(base,hints[0].text.trim())}catch{note('unresolved-dll');continue}
    const ref=dll(hint);if(ref)unit.references.push(ref);else note('unresolved-dll');
   }else if(name==='packagereference')note('package-not-restored');
   else note('ignored-build-item');
  }
 }
 const owned=new Set(implicit?match(base,'**/*.cs',files):[]);
 for(const {key,selected} of commands)for(const f of selected){
  if(key==='remove')owned.delete(f);
  else if(owned.has(f))throw Error('duplicate-compile-item');else owned.add(f);
 }
 unit.files=[...owned].sort();return {unit,refs};
}
module.exports=function projects(paths,context){
 const units=new Map(paths.map(file=>[file,project(file,context)]));
 for(const {unit,refs} of units.values())for(const file of refs){
  if(!units.has(file))throw Error('missing-project');
  unit.projectReferences.push(units.get(file).unit.name);
 }
 return [...units.values()].map(x=>x.unit);
};
