import { describe, it, expect } from "vitest";
import { initParser, loadLanguage } from "../../src/loader";
import { Extractor } from "../../src/lang/extractor";
import { csharpPack } from "../../src/lang/packs/csharp";
import { pythonPack } from "../../src/lang/packs/python";
import { typescriptPack } from "../../src/lang/packs/typescript";
import { goPack } from "../../src/lang/packs/go";

describe("Tree-sitter 重构回归测试", () => {
	it("修复 _chunkLocalBindings 嵌套作用域泄漏：内部函数绑定不污染外层函数", async () => {
		const Parser = await initParser();
		const lang = await loadLanguage(csharpPack);
		const ex = new Extractor(Parser, csharpPack, lang);
		try {
			const src = `
class Demo {
  void Outer(object x) {
    void Inner() {
      var x = new StringBuilder();
      x.Append("a").Append("b");
    }
    x.ToString().Trim();
  }
}
`;
			const facts = ex.extract(src, "Demo.cs");
			const outer = facts.chunks.find((c) => c.name === "Outer");
			expect(outer).toBeDefined();
			// Outer 中 x 是参数（object），不应被 Inner 的 var x = new StringBuilder() 污染
			const trimCall = outer!.calls.find((c) => c.attr === "Trim");
			expect(trimCall?.receiver ?? null).not.toBe("StringBuilder");
		} finally {
			ex.dispose();
		}
	});

	it("TreeCursor collectErrorLines 不漏报被跳过 static 字段初始化器内的语法错误", async () => {
		const Parser = await initParser();
		const lang = await loadLanguage(csharpPack);
		const ex = new Extractor(Parser, csharpPack, lang);
		try {
			const src = `
class Broken {
  static int bad = (1 + ;
  public int Pure() { return 1; }
}
`;
			const facts = ex.extract(src, "Broken.cs");
			expect(facts.parseError).toBe(true);
			expect(facts.errorLines).toBeDefined();
			expect(facts.errorLines!.length).toBeGreaterThan(0);
		} finally {
			ex.dispose();
		}
	});

	it("Tree-sitter Query 导入提取覆盖 Python / TS / Go / C# 独立调用", async () => {
		const Parser = await initParser();

		const cases = [
			{
				pack: pythonPack,
				code: "import os.path as p\nfrom utils import helper as h\n",
				expectedLocals: ["p", "h"],
			},
			{
				pack: typescriptPack,
				code: 'import def, { a as b } from "./m";\nconst { x: y } = require("./c");\n',
				expectedLocals: ["def", "b", "y"],
			},
			{
				pack: goPack,
				code: 'package main\nimport (\n  "fmt"\n  h "net/http"\n)\n',
				expectedLocals: ["fmt", "h"],
			},
			{
				pack: csharpPack,
				code: "using IOFile = System.IO.File;\nclass A {}\n",
				expectedLocals: ["IOFile"],
			},
		];

		for (const c of cases) {
			const lang = await loadLanguage(c.pack);
			const p = new Parser();
			p.setLanguage(lang);
			const tree = p.parse(c.code);
			try {
				const imports = c.pack.extractImports(tree.rootNode);
				expect(imports.map((i) => i.local)).toEqual(c.expectedLocals);
			} finally {
				tree.delete();
				p.delete();
			}
		}
	});
});
