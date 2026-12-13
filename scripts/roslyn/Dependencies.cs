#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

// Non-call evidence. Only actual identifier tokens and uniquely declared source symbols qualify.
static class Dependencies {
    const int MaxItems=8192, MaxNodes=100000, MaxDepth=256, MaxErrors=8192;
    sealed record Item(string to,string kind,int line,int column,int targetLine);

    public static object Analyze(SyntaxTree tree,SemanticModel model){
        var items=new List<Item>();
        var seen=new HashSet<Item>();
        bool truncated=false;
        int visited=0;
        // Prefix maxima let us reject overlapping errors (including zero-width missing tokens)
        // without scanning the complete diagnostic set for every identifier.
        var spans=model.GetDiagnostics().Where(d=>d.Severity==DiagnosticSeverity.Error && d.Location.SourceTree==tree)
            .Take(MaxErrors+1).Select(d=>d.Location.SourceSpan).OrderBy(s=>s.Start).ToArray();
        if(spans.Length>MaxErrors)return new {items,truncated=true};
        var ends=new int[spans.Length];
        for(int i=0;i<ends.Length;i++)ends[i]=Math.Max(i==0?0:ends[i-1],spans[i].End);
        bool Invalid(SyntaxNode site){
            int lo=0,hi=spans.Length;
            while(lo<hi){int mid=lo+(hi-lo)/2;if(spans[mid].Start<=site.Span.End)lo=mid+1;else hi=mid;}
            return site.ContainsDiagnostics||lo>0&&ends[lo-1]>=site.Span.Start;
        }
        void Add(SyntaxToken token,ISymbol symbol,string kind){
            var target=symbol.OriginalDefinition;
            if(target.IsImplicitlyDeclared||target.DeclaringSyntaxReferences.Length!=1||
               target is IMethodSymbol method&&(method.PartialDefinitionPart!=null||method.PartialImplementationPart!=null))return;
            var locations=target.Locations;
            if(locations.Length!=1||locations[0].SourceTree is not SyntaxTree destination||destination==tree)return;
            string file=destination.FilePath;
            if(file.Length==0||file.Contains(':')||file.Contains('\\')||file.Split('/').Any(p=>p.Length==0||p=="."||p==".."))return;
            var pos=token.GetLocation().GetLineSpan().StartLinePosition;
            var row=new Item(file,kind,pos.Line+1,pos.Character+1,locations[0].GetLineSpan().StartLinePosition.Line+1);
            if(!seen.Add(row))return;
            if(items.Count>=MaxItems){truncated=true;return;}
            items.Add(row);
        }
        foreach(var node in tree.GetRoot().DescendantNodes()){
            if(++visited>MaxNodes||truncated){truncated=true;break;}
            if(node is not SimpleNameSyntax name||name.Identifier.IsMissing||Invalid(name))continue;
            var info=model.GetSymbolInfo(name);
            if(info.CandidateReason!=CandidateReason.None||info.Symbol is not ISymbol symbol)continue;
            var token=name.Identifier;
            if(symbol is INamedTypeSymbol type){
                if(type.TypeKind==TypeKind.Error)continue;
                // GetSymbolInfo on implicit var returns the inferred type. Require independent
                // lexical visibility of that exact symbol for unqualified, unescaped var.
                if(name is IdentifierNameSyntax && token.Text=="var" &&
                   name.Parent is not (QualifiedNameSyntax or AliasQualifiedNameSyntax or MemberAccessExpressionSyntax) &&
                   !model.LookupNamespacesAndTypes(token.SpanStart,name:"var").Any(candidate=>
                       SymbolEqualityComparer.Default.Equals(candidate is IAliasSymbol a?a.Target:candidate,type)))continue;
                // Only the rightmost name of the actual base type denotes inheritance.
                SyntaxNode outer=name;
                if(name.Parent is QualifiedNameSyntax q&&q.Right==name)outer=q;
                if(name.Parent is AliasQualifiedNameSyntax alias&&alias.Name==name)outer=alias;
                var kind="TYPE";
                if(outer.Parent is BaseTypeSyntax parent&&parent.Type==outer){
                    if(Invalid(parent))continue;
                    kind=type.TypeKind==TypeKind.Interface&&parent.Parent?.Parent is not InterfaceDeclarationSyntax?"IMPLEMENTS":"INHERITS";
                }
                Add(token,type,kind);continue;
            }
            if(symbol is not (IFieldSymbol or IPropertySymbol or IEventSymbol or IMethodSymbol))continue;
            SyntaxNode site=name.Parent switch {
                MemberAccessExpressionSyntax access when access.Name==name=>access,
                MemberBindingExpressionSyntax binding when binding.Name==name=>binding,
                _=>name
            };
            if(Invalid(site)||model.GetOperation(site) is not IMemberReferenceOperation reference)continue;
            if(!SymbolEqualityComparer.Default.Equals(reference.Member.OriginalDefinition,symbol.OriginalDefinition))continue;
            int depth=0;bool invalid=false;
            for(var cursor=reference.Parent;cursor!=null;cursor=cursor.Parent){
                if(++depth>MaxDepth){truncated=true;invalid=true;break;}
                if(cursor is IInvalidOperation or INameOfOperation){invalid=true;break;}
            }
            if(invalid)continue;
            IOperation op=reference;
            while(op.Parent is IParenthesizedOperation or ITupleOperation)op=op.Parent;
            if(reference is IMethodReferenceOperation){
                if(op.Parent is IDelegateCreationOperation creation&&!Invalid(creation.Syntax))Add(token,symbol,"DELEGATE");
                continue;
            }
            if(reference is IEventReferenceOperation){
                if(op.Parent is IEventAssignmentOperation ev&&ev.EventReference==op&&!Invalid(ev.Syntax))
                    Add(token,symbol,ev.Adds?"SUBSCRIBE":"UNSUBSCRIBE");
                continue;
            }
            if(reference is not (IFieldReferenceOperation or IPropertyReferenceOperation))continue;
            if(op.Parent is IAssignmentOperation assignment&&assignment.Target==op&&Invalid(assignment.Syntax))continue;
            var (read,write)=op.Parent switch {
                IIncrementOrDecrementOperation=>(true,true),
                ICompoundAssignmentOperation a when a.Target==op=>(true,true),
                ICoalesceAssignmentOperation a when a.Target==op=>(true,true),
                IAssignmentOperation a when a.Target==op=>(false,true),
                IArgumentOperation {Parameter.RefKind:RefKind.Out}=>(false,true),
                IArgumentOperation {Parameter.RefKind:RefKind.Ref}=>(true,true),
                _=>(true,false)
            };
            if(symbol is IFieldSymbol {IsConst:true}){
                if(read&&!write)Add(token,symbol,"READ_CONSTANT");
                continue;
            }
            if(read)Add(token,symbol,symbol is IFieldSymbol?"READ_FIELD":"READ_PROPERTY");
            if(write)Add(token,symbol,symbol is IFieldSymbol?"WRITE_FIELD":"WRITE_PROPERTY");
        }
        return new {items,truncated};
    }
}
