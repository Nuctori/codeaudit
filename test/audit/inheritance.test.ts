import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanProject, Purity } from "../../src/index";

/** 迭代38：继承/多态最小健全版 + mutate 语义统一（数学家 × Jeff Dean 评审后实施）。 */

let dir: string;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "codeaudit-inh-"));
});
afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

function project(name: string, files: Record<string, string>): string {
	const root = join(dir, name);
	for (const [f, content] of Object.entries(files)) {
		const p = join(root, f);
		mkdirSync(join(p, ".."), { recursive: true });
		writeFileSync(p, content);
	}
	return root;
}
type Report = Awaited<ReturnType<typeof scanProject>>;
function by(report: Report) {
	return new Map(report.verdicts.map(v => [v.chunk.file + '::' + v.chunk.name, v]));
}

// 语法扫描只允许未知哨兵；不仅禁止目标边，也禁止依靠名字传播目标的 IO。
function unresolved(v: Report['verdicts'][number], member?: string) {
	expect(v.purity).toBe(Purity.UNKNOWN);
	expect([...v.chunk.calls]).toEqual(['?']);
	expect(v.chunk.unknownSites).toBeGreaterThan(0);
	if (member) expect(v.chunk.unknownCalls.map(c => c.attr)).toContain(member);
	expect(v.effects.has('io')).toBe(false);
}

describe("迭代38 继承/多态（A）", () => {
	it("C# 继承方法声明保留，链式调用不能据祖先名称判纯", async () => {
		const root = project("inh-base", {
			"Base.cs": [
				"public class Base { public int Calc() { return 1; } }",
				"public class Derived : Base { }",
				"public class User { public int Run() { return new Derived().Calc(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get('Base.cs::Base.Calc')!.purity).toBe(Purity.PURE);
		expect(b.has('Base.cs::Derived')).toBe(true);
		unresolved(b.get('Base.cs::User.Run')!, 'Calc');
	});

	it("C# 基类构造器保留直接 IO；不猜派生构造边", async () => {
		const root = project("inh-ctor", {
			"B.cs": [
				'public class B { public B() { System.Console.WriteLine("io"); } }',
				"public class D : B { }",
				"public class User { public void Run() { var d = new D(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const run = b.get("B.cs::User.Run")!;
		expect(b.get('B.cs::B.B')!.chunk.direct.has('io')).toBe(true);
		expect(b.has('B.cs::D')).toBe(true);
		unresolved(run);
	});

	it("隐藏与覆写均不可仅凭名称连到同名 Step", async () => {
		const root = project("inh-poly", {
			"P.cs": [
				"public class Base {",
				"    public void Run() { this.Step(); }",
				"    public void Step() { }",
				"}",
				"public class Derived : Base {",
				'    public new void Step() { System.Console.WriteLine("io"); }',
				"}",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get('P.cs::Base.Step')!.purity).toBe(Purity.PURE);
		expect(b.get('P.cs::Derived.Step')!.chunk.direct.has('io')).toBe(true);
		unresolved(b.get('P.cs::Base.Run')!, 'Step');
	});

	it("C# 多态守卫（B7）：virtual 族 + 子类覆写 io → 降 ?（H4 假纯洞闭合）", async () => {
		const root = project("inh-vpoly", {
			"P.cs": [
				"public class Base {",
				"    public void Run() { this.Step(); }",
				"    public virtual void Step() { }",
				"}",
				"public class Derived : Base {",
				'    public override void Step() { System.Console.WriteLine("io"); }',
				"}",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get('P.cs::Base.Step')!.purity).toBe(Purity.PURE);
		expect(b.get('P.cs::Derived.Step')!.chunk.direct.has('io')).toBe(true);
		unresolved(b.get('P.cs::Base.Run')!, 'Step');
	});

	it("无子类也不根据 this 绑定 Step", async () => {
		const root = project("inh-nopoly", {
			"P.cs": [
				"public class Solo {",
				"    public void Run() { this.Step(); }",
				"    public void Step() { }",
				"}",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get('P.cs::Solo.Step')!.purity).toBe(Purity.PURE);
		unresolved(b.get('P.cs::Solo.Run')!, 'Step');
	});

	it("Python 多继承：保留两份 m 定义，不用祖先并集冒充 MRO", async () => {
		const root = project("py-mro", {
			"m.py": [
				"class C:",
				"    def m(self):",
				"        print('io')",
				"class A(C):",
				"    pass",
				"class B:",
				"    def m(self):",
				"        pass",
				"class X(A, B):",
				"    pass",
				"def f(x: X):",
				"    x.m()",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const f = b.get("m.py::f")!;
		expect(b.get('m.py::C.m')!.chunk.direct.has('io')).toBe(true);
		expect(b.get('m.py::B.m')!.purity).toBe(Purity.PURE);
		unresolved(f, 'm');
	});

	it("动态 extends（A3 健全版）：语言内存在动态 extends → 多态分派整体 ?", async () => {
		const root = project("dyn-ext", {
			"d.ts": [
				"function getBase(): any { return Base; }",
				"class Base { m(): number { return 1; } }",
				"class B extends getBase() { m() { console.log('io'); return 1; } }",
				"export function f(a: Base) { a.m(); }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		// B 是项目内可见子类但基类动态不可证 → 该语言多态分派整体降 ?（不 PURE）
		expect(b.get("d.ts::f")!.purity).toBe(Purity.UNKNOWN);
	});

	it("Python 覆写 append：参数容器保留变异风险，不传播覆写的 IO", async () => {
		const root = project("h6", {
			"h.py": [
				"class MyList(list):",
				"    def append(self, x):",
				"        print('io')",
				"def f(d: list):",
				"    d.append(1)",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const f = b.get('h.py::f')!;
		expect(b.get('h.py::MyList.append')!.chunk.direct.has('io')).toBe(true);
		expect(f.chunk.direct.has('state')).toBe(true);
		expect(f.purity).toBe(Purity.IMPURE);
		expect(f.effects.has('io')).toBe(false);
		expect([...f.chunk.calls]).toEqual(['?']);
		expect(f.chunk.unknownCalls.map(c => c.attr)).toContain('append');
	});
});

describe("迭代38 mutate 语义统一（B）", () => {
	it("Python 参数容器变异：d.append(x) → state（与 d[0]=1 → stateWrites 同语义）", async () => {
		const root = project("py-mutate", {
			"m.py": [
				"def f(d: list):",
				"    d.append(1)",
				"def g(d: list):",
				"    d[0] = 1",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const f = b.get("m.py::f")!;
		const g = b.get("m.py::g")!;
		expect(f.effects.has("state")).toBe(true);
		expect(f.purity).toBe(Purity.IMPURE);
		expect(g.purity).toBe(Purity.IMPURE); // 下标写既有语义
	});

	it("sort 的直接变异与回调体 IO 分离，不猜回调边", async () => {
		const root = project("py-sort", {
			"s.py": [
				"def write_file(x):",
				"    print('io')",
				"def f(d: list):",
				"    d.sort(key=write_file)",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const f = b.get("s.py::f")!;
		expect(f.effects.has('state')).toBe(true);
		expect(b.get('s.py::write_file')!.chunk.direct.has('io')).toBe(true);
		expect([...f.chunk.calls]).toEqual(['?']);
		expect(f.chunk.unknownCalls.map(c => c.attr)).toContain('sort');
		expect(f.effects.has('io')).toBe(false);
		expect(f.purity).toBe(Purity.IMPURE);
	});

	it("字面量变异豁免：'x'.strip() 与 [].append 仍纯（字面量不可共享/子类化）", async () => {
		const root = project("literal", {
			"l.py": ["def f():", "    return [].append(1) or ' x '.strip()"].join(
				"\n",
			),
		});
		const b = by(await scanProject(root));
		expect(b.get("l.py::f")!.purity).toBe(Purity.PURE);
	});
});

describe("迭代39 缺口闭合", () => {
	it("实例初始化器的 IO 保留在类块；不假设隐式 ctor 为纯", async () => {
		const root = project("field-init", {
			"F.cs": [
				"public class B { int x = System.Console.ReadLine().Length; }",
				"public class User { public void Run() { var b = new B(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const run = b.get("F.cs::User.Run")!;
		expect(b.get('F.cs::B')!.chunk.direct.has('io')).toBe(true);
		unresolved(run);
	});

	it("基类字段 IO 不跨派生构造调用传播", async () => {
		const root = project("field-init-base", {
			"F.cs": [
				"public class B { int x = System.Console.ReadLine().Length; }",
				"public class D : B { }",
				"public class User { public void Run() { var d = new D(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const run = b.get("F.cs::User.Run")!;
		expect(b.get('F.cs::B')!.chunk.direct.has('io')).toBe(true);
		expect(b.has('F.cs::D')).toBe(true);
		unresolved(run);
	});

	it("Python 跨模块继承：导入 db 不证明 query 所属类", async () => {
		const root = project("mb-inh", {
			"m.py": [
				"class Base:",
				"    def query(self):",
				"        print('io')",
				"class D(Base):",
				"    pass",
				"db = D()",
			].join("\n"),
			"use.py": ["from m import db", "def f():", "    db.query()"].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get('m.py::Base.query')!.chunk.direct.has('io')).toBe(true);
		unresolved(b.get('use.py::f')!, 'query');
	});

	it("B10：mutate 写位置进 stateDeps——读者通过 --state 耦合图可见参数容器变异", async () => {
		const root = project("mutate-pos", {
			"s.py": [
				"def write(d: list):",
				"    d.append(1)",
				"def read(d: list):",
				"    return d[0]",
			].join("\n"),
		});
		const r = await scanProject(root);
		const byKey = new Map(r.verdicts.map((v) => [v.chunk.name, v]));
		const writeV = byKey.get("write") as unknown as {
			chunk: { stateWrites: readonly string[] };
		};
		// mutate 位置 "d" 前缀匹配读者 "d.⊤"（下标读）→ 写入方 stateWrites 含 d
		expect(writeV!.chunk.stateWrites.includes("d")).toBe(true);
	});

	it("静态初始化与显式 ctor 分离；new B 不猜测任一隐式边", async () => {
		const root = project("ctor-field-union", {
			"F.cs": [
				'public class B { static int x = System.Console.ReadLine().Length; public B() { } }',
				"public class User { public void Run() { var b = new B(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		const run = b.get("F.cs::User.Run")!;
		expect(b.get('F.cs::B.<static-init>')!.chunk.direct.has('io')).toBe(true);
		expect(b.get('F.cs::B.B')!.purity).toBe(Purity.PURE);
		unresolved(run);
	});

	it("独立审计必修 2：接口作静态类型接收者 → 降 ?（接口分派恒动态，不标 virtual = 假纯）", async () => {
		const root = project("iface-receiver", {
			"I.cs": [
				"public interface IRepo { string Get(); }",
				'public class DbRepo : IRepo { public string Get() { return System.Console.ReadLine()!; } }',
				"public class User { public void Run(IRepo r) { r.Get(); } }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		// IRepo 方法全部 virtual 族 → Run 的 r.Get 不可证 → UNKNOWN（不 PURE）
		expect(b.get("I.cs::User.Run")!.purity).toBe(Purity.UNKNOWN);
	});
});

describe("迭代38 规则7：JS 构造器不可信（B2）", () => {
	it("JS 构造器 return 任意对象：var x = new C(); x.m() → 不产 trusted 绑定 → ?（不 PURE）", async () => {
		const root = project("js-ctor", {
			"j.js": [
				"class C {",
				"  m() { return 1; }",
				"  constructor() { return { m() { console.log('io'); } }; }",
				"}",
				"export function f() { const x = new C(); x.m(); }",
			].join("\n"),
		});
		const b = by(await scanProject(root));
		expect(b.get("j.js::f")!.purity).toBe(Purity.UNKNOWN);
	});
});
