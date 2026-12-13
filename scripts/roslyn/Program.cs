#nullable enable
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Operations;

// Read explicit inventories and metadata only. Never load a target project or run its code.
using var document = JsonDocument.Parse(File.ReadAllBytes(args[0]));
var config = document.RootElement;
var root = config.GetProperty("root").GetString()!;
var runtime = Path.GetDirectoryName(typeof(object).Assembly.Location)!;
var system = Directory.GetFiles(runtime,"*.dll").OrderBy(p=>p,StringComparer.Ordinal)
    .Select(f=>MetadataReference.CreateFromFile(f)).ToArray();
var dlls = new Dictionary<string,MetadataReference>();
var hashes = new Dictionary<string,string>();
var compilations = new Dictionary<string,CSharpCompilation>();
var sources = new Dictionary<string,string>();
var codes = new SortedDictionary<string,int>(StringComparer.Ordinal);
var calls = new CallCounts();
int filesWithErrors=0, reads=0, writes=0;
var destination=Path.GetFullPath(args[1]);
var diagnosticsPath=Path.GetFullPath(args[2]);
if(string.Equals(destination,diagnosticsPath,StringComparison.OrdinalIgnoreCase))
    throw new ArgumentException("Index and diagnostic outputs must differ");
// Complete and close both writes before replacing the previous index. Rename the
// diagnostic file too: its existing name could alias the index via a link.
Publish(destination,stream=>{
    using var output=new StreamWriter(stream,new UTF8Encoding(false));
    Generate(output);
},beforeCommit:()=>{
    var diagnostics=new {filesWithErrors,errors=codes,calls,state=new {reads,writes}};
    Publish(diagnosticsPath,stream=>JsonSerializer.Serialize(stream,diagnostics));
    Console.Error.WriteLine($"Roslyn: {sources.Count} files, {filesWithErrors} with errors, {calls.accepted} call sites, {reads} reads, {writes} writes");
});

static void Publish(string path,Action<Stream> write,Action? beforeCommit=null) {
    var temporary=Path.Combine(Path.GetDirectoryName(path)!, $".roslyn-{Guid.NewGuid():N}.tmp");
    var staging=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None);
    try {
        using(staging)write(staging);
        beforeCommit?.Invoke();
        File.Move(temporary,path,overwrite:true);
    } catch(Exception failure) {
        try { File.Delete(temporary); }
        catch(Exception cleanup) { throw new AggregateException(failure,cleanup); }
        throw;
    }
}

void Generate(StreamWriter output) {
    foreach(var unit in config.GetProperty("units").EnumerateArray()) {
        string[] ListOf(string key) => unit.GetProperty(key).EnumerateArray().Select(x=>x.GetString()!).ToArray();
        var name = unit.GetProperty("name").GetString()!;
        var references = new List<MetadataReference>(system);
        var expected = ListOf("referenceHashes");
        var actual = new List<string>();
        foreach(var dll in ListOf("references")) {
            if(!dlls.TryGetValue(dll,out var reference)) {
                var bytes=File.ReadAllBytes(dll);
                reference=MetadataReference.CreateFromImage(bytes,filePath:dll);
                dlls.Add(dll,reference);
                hashes.Add(dll,Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
            }
            actual.Add(hashes[dll]);
            references.Add(reference);
        }
        if(!actual.OrderBy(x=>x,StringComparer.Ordinal).SequenceEqual(expected))
            throw new InvalidDataException("Metadata changed before compilation");
        // Only explicitly declared dependencies; no transitive import or name-based rebinding.
        foreach(var dependency in ListOf("projectReferences"))
            references.Add(compilations[dependency].ToMetadataReference());
        var options = new CSharpParseOptions(LanguageVersion.Preview, preprocessorSymbols: ListOf("defines"));
        var trees = new List<SyntaxTree>();
        foreach(var file in ListOf("files")) {
            var bytes = File.ReadAllBytes(Path.Combine(root,file));
            // The scanner counts a UTF-8 BOM as one UTF-16 code unit.
            var text = new UTF8Encoding(false,true).GetString(bytes);
            sources.Add(file,Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
            trees.Add(CSharpSyntaxTree.ParseText(text,options,file));
        }
        var compilation = CSharpCompilation.Create(name,trees,references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary,allowUnsafe:true));
        compilations.Add(name,compilation);
        foreach(var tree in trees) {
            var model=compilation.GetSemanticModel(tree);
            var errors=model.GetDiagnostics().Where(d=>d.Severity==DiagnosticSeverity.Error).ToArray();
            if(errors.Length>0) filesWithErrors++;
            foreach(var error in errors)codes[error.Id]=codes.GetValueOrDefault(error.Id)+1;
            bool Invalid(SyntaxNode n)=>errors.Any(x=>x.Location.SourceSpan.IntersectsWith(n.Span));
            var occurrences=new List<object>();
            foreach(var node in tree.GetRoot().DescendantNodes()) {
                if(node is MethodDeclarationSyntax or ConstructorDeclarationSyntax or LocalFunctionStatementSyntax) {
                    if(model.GetDeclaredSymbol(node) is IMethodSymbol method && Declaration(method) is SyntaxToken token)
                        occurrences.Add(Site(token,token,"Method",definition:true));
                } else if(node is InvocationExpressionSyntax or ObjectCreationExpressionSyntax) {
                    if(Invalid(node)){calls.diagnostic++;continue;}
                    var operation=model.GetOperation(node);
                    if(operation is IDynamicInvocationOperation or IDynamicObjectCreationOperation){calls.dynamic++;continue;}
                    if(operation is INameOfOperation){calls.unsupported++;continue;}
                    var target=operation switch {
                        IInvocationOperation op=>op.TargetMethod,
                        IObjectCreationOperation obj=>obj.Constructor,
                        _=>null
                    };
                    if(target==null){calls.unresolved++;continue;}
                    if(target.MethodKind==MethodKind.DelegateInvoke){calls.@delegate++;continue;}
                    var method=(target.ReducedFrom??target).OriginalDefinition;
                    if(method.DeclaringSyntaxReferences.Length==0){
                        if(method.IsImplicitlyDeclared)calls.unsupported++;else calls.external++;
                        continue;
                    }
                    var id=TargetName(node);
                    if(id.RawKind==0||id.IsMissing||Declaration(method) is not SyntaxToken dest){calls.unsupported++;continue;}
                    occurrences.Add(Site(id,dest,"Method"));calls.accepted++;
                } else if(node is PropertyDeclarationSyntax or VariableDeclaratorSyntax {Parent.Parent:FieldDeclarationSyntax}) {
                    var member=model.GetDeclaredSymbol(node);
                    if(member!=null && StateDeclaration(member) is SyntaxToken id)
                        occurrences.Add(Site(id,id,member is IFieldSymbol?"Field":"Property",definition:true));
                } else if(node is IdentifierNameSyntax identifier && !Invalid(identifier)) {
                    var access=StateAccess(model,identifier);
                    if(access is not null){
                        occurrences.Add(Site(identifier.Identifier,access.Target,access.Kind,read:access.Read,write:access.Write));
                        if(access.Read)reads++;
                        if(access.Write)writes++;
                    }
                }
            }
#if CODEAUDIT_NATIVE
            var flow=NativeFlow.Analyze(compilation,tree,model);
            // Preserve UTF-16 positions; never export disabled source text.
            var inactive=tree.GetRoot().DescendantTrivia()
                .Where(t=>t.IsKind(SyntaxKind.DisabledTextTrivia)||t.IsKind(SyntaxKind.IfDirectiveTrivia)||
                    t.IsKind(SyntaxKind.ElifDirectiveTrivia)||t.IsKind(SyntaxKind.ElseDirectiveTrivia)||t.IsKind(SyntaxKind.EndIfDirectiveTrivia))
                .Select(t=>new[]{t.FullSpan.Start,t.FullSpan.End}).ToArray();
            if(inactive.Length>0&&tree.GetDiagnostics().Any(d=>d.Severity==DiagnosticSeverity.Error))inactive=Array.Empty<int[]>();
            output.WriteLine(JsonSerializer.Serialize(new {file=tree.FilePath,sha=sources[tree.FilePath],occurrences,flow,inactive,dependencies=Dependencies.Analyze(tree,model)}));
#else
            output.WriteLine(JsonSerializer.Serialize(new {file=tree.FilePath,sha=sources[tree.FilePath],occurrences}));
#endif
        }
    }
}

static SyntaxToken TargetName(SyntaxNode node) {
    var target=node is InvocationExpressionSyntax call?call.Expression:((ObjectCreationExpressionSyntax)node).Type;
    return target switch {
        SimpleNameSyntax n=>n.Identifier,
        MemberAccessExpressionSyntax m=>m.Name.Identifier,
        MemberBindingExpressionSyntax b=>b.Name.Identifier,
        QualifiedNameSyntax q=>q.Right.Identifier,
        _=>default
    };
}
static SyntaxToken? Declaration(IMethodSymbol method) {
    if(method.DeclaringSyntaxReferences.Length!=1 || method.PartialDefinitionPart!=null || method.PartialImplementationPart!=null) return null;
    return method.DeclaringSyntaxReferences[0].GetSyntax() switch {
        MethodDeclarationSyntax m=>m.Identifier,
        ConstructorDeclarationSyntax c=>c.Identifier,
        LocalFunctionStatementSyntax l=>l.Identifier,
        _=>null
    };
}
static SyntaxToken? StateDeclaration(ISymbol member) {
    if(member.DeclaringSyntaxReferences.Length!=1 || member is IFieldSymbol {IsConst:true})return null;
    return member.DeclaringSyntaxReferences[0].GetSyntax() switch {
        VariableDeclaratorSyntax {Parent.Parent:FieldDeclarationSyntax} f=>f.Identifier,
        PropertyDeclarationSyntax p=>p.Identifier,
        _=>null
    };
}
static Access? StateAccess(SemanticModel model, IdentifierNameSyntax node) {
    // Qualified member names own no separate IOperation. Receivers are still reads.
    SyntaxNode syntax=node.Parent switch {
        MemberAccessExpressionSyntax a when a.Name==node=>a,
        MemberBindingExpressionSyntax b when b.Name==node=>b,
        _=>node
    };
    var op=model.GetOperation(syntax);
    if(op is not (IFieldReferenceOperation or IPropertyReferenceOperation))return null;
    var member=((IMemberReferenceOperation)op).Member.OriginalDefinition;
    if(StateDeclaration(member) is not SyntaxToken target)return null;
    for(var parent=op.Parent;parent!=null;parent=parent.Parent)
        if(parent is INameOfOperation or IInvalidOperation)return null;
    while(op.Parent is IParenthesizedOperation or ITupleOperation)op=op.Parent;
    var (read,write)=op.Parent switch {
        IIncrementOrDecrementOperation=>(true,true),
        ICompoundAssignmentOperation a when a.Target==op=>(true,true),
        ICoalesceAssignmentOperation a when a.Target==op=>(true,true),
        IAssignmentOperation a when a.Target==op=>(false,true),
        IArgumentOperation {Parameter.RefKind:RefKind.Out}=>(false,true),
        IArgumentOperation {Parameter.RefKind:RefKind.Ref}=>(true,true),
        _=>(true,false)
    };
    return new Access(target,member is IFieldSymbol?"Field":"Property",read,write);
}
static object Site(SyntaxToken token,SyntaxToken dest,string kind,bool definition=false,bool read=false,bool write=false) {
    var span=token.GetLocation().GetLineSpan();
    var location=dest.GetLocation().GetLineSpan();
    var range=new[]{span.StartLinePosition.Line,span.StartLinePosition.Character,span.EndLinePosition.Character};
    return new {range,definition,read,write,kind,name=dest.ValueText,path=location.Path,offset=dest.SpanStart};
}
sealed record Access(SyntaxToken Target,string Kind,bool Read,bool Write);
sealed class CallCounts {
    public int accepted {get;set;}
    public int external {get;set;}
    public int unresolved {get;set;}
    public int dynamic {get;set;}
    public int @delegate {get;set;}
    public int diagnostic {get;set;}
    public int unsupported {get;set;}
}
