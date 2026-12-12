#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.FlowAnalysis;
using Microsoft.CodeAnalysis.Operations;

// No binding is supplied to SCIP here. Candidates are bounded closed-world observations,
// not facts about which method executed or which types are instantiated at runtime.
static class NativeFlow {
    const int MaxBodies=512, MaxLength=65536, MaxBlocks=4096, MaxSites=1024;
    const int MaxTypes=32768, MaxLinks=131072, MaxVisits=512, MaxCandidates=32;
    static readonly ConditionalWeakTable<CSharpCompilation,Hierarchy> Hierarchies=new();
    static readonly SymbolEqualityComparer Same=SymbolEqualityComparer.Default;
    sealed record Candidate(string name,string file,int line,int column);
    sealed record Resolution(Candidate[] candidates,bool truncated);

    // Build just the immediate reverse hierarchy once per compilation. Looking up a call
    // never runs a full cross-product of all methods, types and call sites.
    sealed class Hierarchy {
        readonly Dictionary<INamedTypeSymbol,List<INamedTypeSymbol>> children=new(Same);
        readonly Dictionary<ISymbol,Dictionary<ISymbol,Resolution>> cache=new(Same);
        int links, cached;
        bool incomplete;
        readonly HashSet<IAssemblySymbol> visible=new(Same);
        public bool Includes(IAssemblySymbol assembly)=>visible.Contains(assembly);
        public Hierarchy(CSharpCompilation compilation){
            int visited=0;
            var queue=new Queue<INamespaceOrTypeSymbol>();
            visible.Add(compilation.Assembly);
            queue.Enqueue(compilation.Assembly.GlobalNamespace);
            // Use symbols in this caller's compilation, not the source compilation's own
            // view of the world. Never walk its transitive references or runtime metadata.
            foreach(var project in compilation.References.OfType<CompilationReference>()){
                if(compilation.GetAssemblyOrModuleSymbol(project) is IAssemblySymbol source&&visible.Add(source))
                    queue.Enqueue(source.GlobalNamespace);
            }
            while(queue.TryDequeue(out var scope)){
                var members=scope is INamespaceSymbol ns?ns.GetMembers():scope.GetTypeMembers().Cast<INamespaceOrTypeSymbol>();
                foreach(var member in members){
                    if(++visited>MaxTypes||links>=MaxLinks){incomplete=true;return;}
                    queue.Enqueue(member);
                    if(member is not INamedTypeSymbol type) continue;
                    if(type.BaseType!=null) Add(type.BaseType,type);
                    foreach(var iface in type.Interfaces){
                        if(links>=MaxLinks){incomplete=true;return;}
                        Add(iface,type);
                    }
                }
            }
        }
        void Add(INamedTypeSymbol parent,INamedTypeSymbol child){
            var key=parent.OriginalDefinition;
            if(!children.TryGetValue(key,out var list)) children.Add(key,list=new());
            list.Add(child);links++;
        }
        public Resolution Resolve(IMethodSymbol target,INamedTypeSymbol receiver,ref int remaining){
            if(cache.TryGetValue(target,out var known)&&known.TryGetValue(receiver,out var found))return found;
            var queue=new Queue<INamedTypeSymbol>();
            var seen=new HashSet<INamedTypeSymbol>(Same){receiver};
            var result=new HashSet<Candidate>();
            bool truncated=incomplete;
            int budget=Math.Min(remaining,MaxVisits),start=budget;
            queue.Enqueue(receiver);
            while(queue.TryDequeue(out var type)){
                if(budget--<=0){truncated=true;break;}
                if(!type.IsAbstract&&type.TypeKind is TypeKind.Class or TypeKind.Struct){
                    var method=Implementation(type,target,receiver,ref budget,ref truncated);
                    if(method!=null&&!method.IsAbstract&&Includes(method.ContainingAssembly)&&method.DeclaringSyntaxReferences.Length==1){
                        var decl=method.DeclaringSyntaxReferences[0];
                        if(decl.GetSyntax() is MethodDeclarationSyntax m&&SafeFile(decl.SyntaxTree.FilePath)){
                            var at=m.Identifier.GetLocation().GetLineSpan().StartLinePosition;
                            var item=new Candidate(Name(method),decl.SyntaxTree.FilePath,at.Line+1,at.Character+1);
                            if(!result.Contains(item)&&result.Count>=MaxCandidates){truncated=true;break;}
                            result.Add(item);
                        }
                    }
                }
                if(!children.TryGetValue(type.OriginalDefinition,out var next)) continue;
                foreach(var child in next){
                    if(budget--<=0){truncated=true;break;}
                    if(seen.Add(child))queue.Enqueue(child);
                }
            }
            remaining-=start-Math.Max(0,budget);
            var answer=new Resolution(result.OrderBy(x=>x.file,StringComparer.Ordinal).ThenBy(x=>x.line).ThenBy(x=>x.column).ToArray(),truncated);
            if(!truncated&&cached<8192){
                if(known==null)cache.Add(target,known=new(Same));
                known.Add(receiver,answer);cached++;
            }
            return answer;
        }
        static IMethodSymbol? Implementation(INamedTypeSymbol type,IMethodSymbol target,INamedTypeSymbol receiver,ref int budget,ref bool truncated){
            if(target.ContainingType.TypeKind==TypeKind.Interface){
                var implementation=type.FindImplementationForInterfaceMember(target.ConstructedFrom) as IMethodSymbol;
                if(implementation==null)return null;
                target=implementation;
                if(!target.IsVirtual&&!target.IsOverride||target.ContainingType.TypeKind==TypeKind.Interface)return target;
            }
            // Restrict overrides to the same virtual slot and actual static receiver.
            // Sibling classes and methods hiding a base member are not overrides.
            IMethodSymbol? resolved=null;
            for(INamedTypeSymbol? current=type;current!=null;current=current.BaseType){
                if(budget--<=0){truncated=true;return null;}
                if(resolved==null){
                    foreach(var method in current.GetMembers(target.Name).OfType<IMethodSymbol>()){
                        for(IMethodSymbol? candidate=method;candidate!=null;candidate=candidate.OverriddenMethod){
                            if(budget--<=0){truncated=true;return null;}
                            if(!Same.Equals(candidate.OriginalDefinition,target.OriginalDefinition))continue;
                            resolved=method;break;
                        }
                        if(resolved!=null)break;
                    }
                }
                if(receiver.TypeKind!=TypeKind.Interface&&receiver.IsGenericType&&Same.Equals(receiver.OriginalDefinition,current.OriginalDefinition)&&!Same.Equals(current,receiver))return null;
            }
            return resolved;
        }
    }
    static bool SafeFile(string file)=>file.Length>0&&!file.Contains(':')&&!file.Contains('\\')&&file.Split('/').All(p=>p.Length>0&&p!="."&&p!="..");
    static string Name(IMethodSymbol method)=>method.ContainingType.Name+"."+method.Name;

    public static object Analyze(CSharpCompilation compilation,SyntaxTree tree,SemanticModel model){
        var functions=new List<object>();var possible=new List<object>();
        var notes=new SortedSet<string>(StringComparer.Ordinal);
        int skipped=0,blocksLeft=MaxBlocks,visits=16384,bodies=0;
        bool truncated=false;
        // The diagnostic index tests intersecting spans in logarithmic time, including
        // a long diagnostic starting before the method or a missing token at its end.
        var spans=model.GetDiagnostics().Where(d=>d.Severity==DiagnosticSeverity.Error&&d.Location.SourceTree==tree)
            .Select(d=>d.Location.SourceSpan).OrderBy(x=>x.Start).ToArray();
        var ends=new int[spans.Length];
        for(int i=0;i<spans.Length;i++)ends[i]=Math.Max(i==0?0:ends[i-1],spans[i].End);
        bool Invalid(SyntaxNode node){
            int lo=0,hi=spans.Length;
            while(lo<hi){int mid=lo+(hi-lo)/2;if(spans[mid].Start<=node.Span.End)lo=mid+1;else hi=mid;}
            return node.ContainsDiagnostics||lo>0&&ends[lo-1]>=node.Span.Start;
        }
        // Child CFGs must come from their parent graph. Creating a CFG directly from
        // a local function or lambda operation would violate Roslyn's root invariant.
        var seenBodies=new HashSet<(int start,int length)>();
        bool Eligible(SyntaxNode node,int depth){
            if(!seenBodies.Add((node.SpanStart,node.Span.Length)))return false;
            if(++bodies>MaxBodies||blocksLeft<2||node.Span.Length>MaxLength||depth>32){truncated=true;skipped++;notes.Add("body budget");return false;}
            if(Invalid(node)){skipped++;notes.Add("body diagnostic");return false;}
            return true;
        }
        void Emit(ControlFlowGraph? graph,SyntaxNode node,string name,string role,int depth){
            if(graph==null){skipped++;notes.Add("unsupported body");return;}
            if(graph.Blocks.Length>blocksLeft){truncated=true;skipped++;notes.Add("block budget");return;}
            blocksLeft-=graph.Blocks.Length;
            var edges=new List<object>();
            foreach(var b in graph.Blocks){
                void Add(ControlFlowBranch? edge,string branch){
                    if(edge!=null)edges.Add(new {from=b.Ordinal,to=edge.Destination?.Ordinal,kind=edge.Semantics.ToString(),branch});
                }
                Add(b.FallThroughSuccessor,"fallthrough");Add(b.ConditionalSuccessor,"conditional");
            }
            var blocks=graph.Blocks.Select(b=>new {id=b.Ordinal,kind=b.Kind.ToString(),reachable=b.IsReachable,
                condition=b.ConditionKind.ToString(),operations=b.Operations.Length}).ToArray();
            var pos=tree.GetLineSpan(node.Span).StartLinePosition;
            functions.Add(new {name,role,line=pos.Line+1,column=pos.Character+1,blocks,edges});
            foreach(var local in graph.LocalFunctions){
                if(local.DeclaringSyntaxReferences.Length!=1||local.DeclaringSyntaxReferences[0].GetSyntax() is not LocalFunctionStatementSyntax syntax||
                   syntax.Body==null&&syntax.ExpressionBody==null)continue;
                if(Eligible(syntax,depth+1))Emit(graph.GetLocalFunctionControlFlowGraph(local),syntax,Name(local),"local",depth+1);
            }
            foreach(var block in graph.Blocks){
                foreach(var root in block.Operations.Append(block.BranchValue)){
                    if(root==null)continue;
                    foreach(var child in root.DescendantsAndSelf().OfType<IFlowAnonymousFunctionOperation>()){
                        var syntax=child.Syntax;
                        if(syntax is not AnonymousFunctionExpressionSyntax||!Eligible(syntax,depth+1))continue;
                        var location=tree.GetLineSpan(syntax.Span).StartLinePosition;
                        var label=$"{child.Symbol.ContainingType.Name}.lambda@{location.Line+1}:{location.Character+1}";
                        Emit(graph.GetAnonymousFunctionControlFlowGraph(child),syntax,label,"lambda",depth+1);
                    }
                }
            }
        }
        foreach(var node in tree.GetRoot().DescendantNodes()){
            if(node is BaseMethodDeclarationSyntax or AccessorDeclarationSyntax){
                if(node is BaseMethodDeclarationSyntax {Body:null,ExpressionBody:null} or AccessorDeclarationSyntax {Body:null,ExpressionBody:null})continue;
                if(!Eligible(node,0))continue;
                if(model.GetDeclaredSymbol(node) is not IMethodSymbol symbol){skipped++;notes.Add("missing method symbol");continue;}
                Emit(ControlFlowGraph.Create(node,model),node,Name(symbol),node is AccessorDeclarationSyntax?"accessor":"method",0);
            }else if(node is ArrowExpressionClauseSyntax {Parent:PropertyDeclarationSyntax or IndexerDeclarationSyntax}){
                if(!Eligible(node,0))continue;
                if(model.GetDeclaredSymbol(node.Parent) is not IPropertySymbol {GetMethod:IMethodSymbol getter}){skipped++;notes.Add("missing getter");continue;}
                Emit(ControlFlowGraph.Create(node,model),node,Name(getter),"property",0);
            }else if(node is EqualsValueClauseSyntax {Parent:PropertyDeclarationSyntax or VariableDeclaratorSyntax {Parent.Parent:BaseFieldDeclarationSyntax}}){
                var member=model.GetDeclaredSymbol(node.Parent);
                if(member is IFieldSymbol {IsConst:true})continue;
                if(!Eligible(node,0))continue;
                if(member is not (IFieldSymbol or IPropertySymbol or IEventSymbol)){skipped++;notes.Add("missing initializer symbol");continue;}
                var operation=model.GetOperation(node);
                var graph=operation switch {
                    IFieldInitializerOperation {Parent:null} field=>ControlFlowGraph.Create(field),
                    IPropertyInitializerOperation {Parent:null} property=>ControlFlowGraph.Create(property),
                    _=>null
                };
                Emit(graph,node,member.ContainingType.Name+"."+member.Name,"initializer",0);
            }
            if(node is not InvocationExpressionSyntax call)continue;
            if(possible.Count>=MaxSites||visits<=0){truncated=true;notes.Add("dispatch budget");continue;}
            if(Invalid(call)||model.GetOperation(call) is not IInvocationOperation op||!op.IsVirtual||op.TargetMethod.IsSealed||op.TargetMethod.MethodKind==MethodKind.DelegateInvoke)continue;
            var target=op.TargetMethod;
            if(op.Instance?.Type is not INamedTypeSymbol receiver){notes.Add("unsupported receiver");continue;}
            if(target.DeclaringSyntaxReferences.Length!=1){notes.Add("dispatch outside source references");continue;}
            var hierarchy=Hierarchies.GetValue(compilation,c=>new Hierarchy(c));
            if(!hierarchy.Includes(target.ContainingAssembly)||!hierarchy.Includes(receiver.ContainingAssembly)){notes.Add("dispatch outside source references");continue;}
            var site=call.Expression switch {MemberAccessExpressionSyntax m=>m.Name,MemberBindingExpressionSyntax b=>b.Name,_=>call.Expression};
            var at=tree.GetLineSpan(site.Span).StartLinePosition;
            var answer=hierarchy.Resolve(target,receiver,ref visits);
            if(answer.truncated){truncated=true;notes.Add("candidate budget");}
            possible.Add(new {line=at.Line+1,column=at.Character+1,kind=target.ContainingType.TypeKind==TypeKind.Interface?"interface":"virtual",
                target=Name(target),candidates=answer.candidates,truncated=answer.truncated});
        }
        return new {functions,possible,skipped,truncated,limitations=notes.ToArray()};
    }
}
