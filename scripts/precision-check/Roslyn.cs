using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

// This program is compiled in a fresh temp folder, using the installed SDK only.
var trees = args.Select(file => CSharpSyntaxTree.ParseText(File.ReadAllText(file), path: file)).ToArray();
var refs = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!).Split(Path.PathSeparator)
    .Select(file => MetadataReference.CreateFromFile(file));
var compilation = CSharpCompilation.Create("auditFixture", trees, refs,
    new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary));
var errors = compilation.GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToArray();
if (errors.Any()) throw new Exception(string.Join("\n", errors.Select(e => e.ToString())));
var declarations = new Dictionary<ISymbol, string>(SymbolEqualityComparer.Default);
var calls = new List<(ISymbol Caller, ISymbol Target)>();
foreach (var tree in trees) {
    var model = compilation.GetSemanticModel(tree);
    foreach (var decl in tree.GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>()) {
        var owner = model.GetDeclaredSymbol(decl)!;
        var line = tree.GetLineSpan(decl.Span).StartLinePosition.Line + 1;
        declarations.Add(owner, $"{Path.GetFileName(tree.FilePath)}:{line}:{owner.ContainingType.Name}.{owner.Name}");
        foreach (var invocation in decl.DescendantNodes().OfType<InvocationExpressionSyntax>()) {
            var callee = model.GetSymbolInfo(invocation).Symbol ?? throw new Exception("Unbound invocation");
            calls.Add((owner,callee));
        }
    }
}
Console.Write(JsonSerializer.Serialize(new {
    symbols = declarations.Values,
    edges = calls.Where(c => declarations.ContainsKey(c.Target)).Select(c => declarations[c.Caller]+" -> "+declarations[c.Target])
}));
