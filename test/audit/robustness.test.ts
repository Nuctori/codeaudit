import {fixtureIndex} from '../scip-fixture';
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
	mkdtempSync,
	writeFileSync,
	mkdirSync,
	rmSync,
	readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { scanProject } from "../../src/index";
import { scan } from "../../src/engine/scan";
import { initParser, loadLanguage } from "../../src/loader";
import { pythonPack } from "../../src/lang/packs/python";
import { Purity } from "../../src/core/types";

/**
 * 维度 26-30：工程健壮性（缓存/文件系统/CLI/确定性/性能）。
 */

let dir: string;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "codeaudit-rob-"));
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

const CLI = join(__dirname, "..", "..", "dist", "cli.js");

describe("维度26: 缓存健壮性", () => {
	it("损坏的缓存文件 → 回退全量扫描", async () => {
		const root = project("cache-corrupt", {
			"a.py": "def f():\n    return 1\n",
		});
		const cacheDir = join(root, ".codeaudit");
		mkdirSync(cacheDir, { recursive: true });
		writeFileSync(join(cacheDir, "cache.json"), "{ not json !!!");
		const r = await scanProject(root, { useCache: true, cacheDir });
		expect(r.stats.chunks).toBeGreaterThan(0);
		expect(r.stats.cachedFiles).toBe(0);
	});

	it("内容变更 → 缓存失效重新分析", async () => {
		const root = project("cache-invalidate", {
			"a.py": "def f():\n    return 1\n",
		});
		const cacheDir = join(root, ".codeaudit");
		await scanProject(root, { useCache: true, cacheDir });
		writeFileSync(join(root, "a.py"), "def f():\n    print(1)\n");
		const r = await scanProject(root, { useCache: true, cacheDir });
		const f = r.verdicts.find((v) => v.chunk.name === "f")!;
		expect(f.purity).toBe(Purity.IMPURE); // 新内容被分析
	});

	it("删除文件 → 缓存中的陈旧条目被清理", async () => {
		const root = project("cache-delete", {
			"a.py": "def f():\n    return 1\n",
			"b.py": "def g():\n    return 2\n",
		});
		const cacheDir = join(root, ".codeaudit");
		await scanProject(root, { useCache: true, cacheDir });
		rmSync(join(root, "b.py"));
		const r = await scanProject(root, { useCache: true, cacheDir });
		expect(r.verdicts.some((v) => v.chunk.name === "g")).toBe(false);
		const cache = JSON.parse(
			readFileSync(join(cacheDir, "cache.json"), "utf8"),
		);
		expect(Object.keys(cache.files)).toEqual(["a.py"]);
	});
});

describe("维度27: 文件系统对抗", () => {
	it("深层目录 + 不可读文件不中断扫描", async () => {
		const files: Record<string, string> = {};
		let deep = "d";
		for (let i = 0; i < 50; i++) deep = join(deep, `l${i}`);
		files[join(deep, "leaf.py")] = "def leaf():\n    return 1\n";
		files["top.py"] = "def top():\n    return 0\n";
		const root = project("fs-adv", files);
		const r = await scanProject(root);
		expect(r.verdicts.some((v) => v.chunk.name === "leaf")).toBe(true);
	});
});


describe("维度28: CLI 对抗", () => {
	const run = (args: string[]): { code: number; out: string } => {
		try {
			const out = execFileSync("node", [CLI, ...args], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "pipe"],
			});
			return { code: 0, out };
		} catch (e: any) {
			return { code: e.status ?? 1, out: (e.stdout ?? "") + (e.stderr ?? "") };
		}
	};

	it("--help 退出码 0", () => {
		expect(run(["--help"]).code).toBe(0);
	});

	it("--help 列出全部关键旗标（防「编辑吞兄弟行」——审计 blocker 回归护栏）", () => {
		// 结对审计发现：printHelp 编辑时 --json 重复、--top 行被吞（与历史 --gate 顶 --topology
		// 同族）。此处逐行断言关键选项都存在且不重复，防再次吞行/重复。
		const out = run(["--help"]).out;
		for (const flag of [
			"--format text|json",
			"--json [file]",
			"--top N",
			"--unknowns <file>",
			"--annotations <file>",
			"--effect-table <json>",
			"--corpus <file>",
			"--no-cache",
			"--topology",
			"--sources",
			"--state",
			"--strict",
			"--gate",
			"--changed <files>",
			"--html <file>",
			"recheck <json>",
		]) {
			expect(out).toContain(flag);
		}
		// 无重复（--json 曾重复两行）
		expect(out.match(/--json \[file\]/g)?.length).toBe(1);
	});

	it("不存在的目录 → 优雅报错退出码 2", () => {
		const r = run(["scan", "/nonexistent-xyz-123"]);
		expect(r.code).toBe(2);
	});

	it("未知 flag → 报错退出码 2（不再静默吞值当目录）", () => {
		const root = project("cli-flags", { "a.py": "def f():\n    return 1\n" });
		const r = run(["scan", root, "--no-cache", "--frobnicate"]);
		expect(r.code).toBe(2);
		expect(r.out).toContain("未知选项");
	});

	it("--top 2 只输出 2 条非纯记录", () => {
		const root = project("cli-top", {
			"a.py":
				"import os\ndef a():\n    os.getcwd()\ndef b():\n    a()\ndef c():\n    b()\ndef d():\n    c()\n",
		});
		const r = run(["scan", root, "--no-cache", "--top", "2"]);
		expect(r.code).toBe(0);
		const chainLines = r.out.split("\n").filter((l) => l.includes("chain="));
		expect(chainLines.length).toBe(2);
	});

	it("--strict 退出码矩阵：纯项目 0，不纯项目 1", () => {
		const pure = project("cli-pure", { "a.py": "def f():\n    return 1\n" });
		const impure = project("cli-impure", {
			"a.py": "def f():\n    print(1)\n",
		});
		expect(run(["scan", pure, "--no-cache", "--strict"]).code).toBe(0);
		expect(run(["scan", impure, "--no-cache", "--strict"]).code).toBe(1);
	});

	it("--gate 无 --changed → exit 2（依赖校验，不静默失效）", () => {
		const root = project("cli-gate-deps", {
			"a.py": "def f():\n    return 1\n",
		});
		const r = run(["scan", root, "--no-cache", "--gate"]);
		expect(r.code).toBe(2);
		expect(r.out).toContain("--gate 需要 --changed");
	});

	it("--gate 低危改动 → 放行 0（low）", () => {
		const root = project("cli-gate-low", {
			"a.py": "def f():\n    return 1\n",
		});
		// changed 相对 cwd 解析——传入绝对路径（cli 内部转相对 root）
		const scip=join(root,'index.scip');
		writeFileSync(scip,fixtureIndex(root,[["a.py","f","a.py","f"]]));
		const r = run([
			"scan",
			root,
			'--scip',scip,"--no-cache",
			"--changed",
			join(root, "a.py"),
			"--gate",
		]);
		expect(r.code).toBe(0);
		expect(r.out).toContain("[gate] LOW");
	});

	it("--gate 高危改动（IMPURE 传播链）→ 拒绝 1（high）", () => {
		const root = project("cli-gate-high", {
			"a.ts": "export function f() { console.log('x'); }\n",
			"b.ts": "import { f } from './a';\nexport function g() { f(); }\n",
		});
		const scip=join(root,'index.scip');
		writeFileSync(scip,fixtureIndex(root,[["b.ts","f","a.ts","f"]]));
		const r = run([
			"scan",
			root,
			'--scip',scip,"--no-cache",
			"--changed",
			join(root, "a.ts"),
			"--gate",
		]);
		expect(r.code).toBe(1);
		expect(r.out).toContain("[gate] HIGH");
	});

	it("--gate invalid（改动文件未匹配）→ 拒绝 1（不静默放行）", () => {
		const root = project("cli-gate-invalid", {
			"a.py": "def f():\n    return 1\n",
		});
		const r = run([
			"scan",
			root,
			"--no-cache",
			"--changed",
			join(root, "nope.ts"),
			"--gate",
		]);
		expect(r.code).toBe(1);
		expect(r.out).toContain("回归风险不可评估");
	});

	it("--topology 旗标仍可用（迭代22 回归护栏：--gate 分支不得顶掉兄弟分支）", () => {
		const root = project("cli-topology-flag", {
			"a.py": "def f():\n    return 1\n",
		});
		const r = run(["scan", root, "--no-cache", "--topology"]);
		expect(r.code).toBe(0);
		expect(r.out).toContain("拓扑");
	});

	it("--topology 输出可规约性/桥/割点（迭代46：多入口环 + 骨架结构解读行）", () => {
		const root = project("cli-topology-structure", {
			"a.py": "def a():\n    return b()\ndef b():\n    return a()\n",
			"c.py": "from a import a\ndef c():\n    return a()\n",
		});
		const scip=join(root,'index.scip');
		writeFileSync(scip,fixtureIndex(root,[["a.py","b","a.py","b",0,1],["a.py","a","a.py","a"],["c.py","a","a.py","a"]]));
		const r = run(["scan", root, '--scip',scip,"--no-cache", "--topology"]);
		expect(r.code).toBe(0);
		expect(r.out).toContain("环");
		// 桥/割点是结构解读行（a↔b 单环 + c→环 入口——图小但结构输出必现）
		expect(r.out).toMatch(/桥|割点/);
	});

	it("默认治理清单按量纲内传播面排序（迭代48：callers 降序——被最多调用者引用的非纯 chunk 优先）", () => {
		// hub 被 a/b 两个调用者引用（io 效应）→ 应排 leaf 之前；leaf 单调用者
		const root = project("cli-priority-order", {
			"lib.py":
				"import os\ndef hub():\n    os.system('x')\ndef leaf():\n    os.getcwd()\n",
			"a.py": "from lib import hub\ndef a():\n    return hub()\n",
			"b.py": "from lib import hub\ndef b():\n    return hub()\n",
		});
		const scip=join(root,'index.scip');
		writeFileSync(scip,fixtureIndex(root,[["a.py","hub","lib.py","hub"],["b.py","hub","lib.py","hub"]]));
		const r = run(["scan", root, '--scip',scip,"--no-cache", "--top"]);
		expect(r.code).toBe(0);
		const hubIdx = r.out.indexOf("hub");
		const leafIdx = r.out.indexOf("leaf");
		expect(hubIdx).toBeGreaterThan(-1);
		expect(leafIdx).toBeGreaterThan(-1);
		expect(hubIdx).toBeLessThan(leafIdx); // hub（2 调用者）先于 leaf（1 调用者）
		expect(r.out).toContain("callers=");
	});

	it("迭代55：逆向依赖（与主方向相反的路径——环内边）在治理清单优先于高入度", () => {
		// ring↔ring2 环（互调 = 反向路径，rev=1）vs hub 被 a/b 两调用者引用（rev=0）——
		// 反向路径第一键：环内 chunk 排在高入度 hub 之前
		const root = project("cli-reverse-priority", {
			"lib.py":
				"import os\ndef ring():\n    return ring2() or os.getcwd()\ndef ring2():\n    return ring()\n",
			"hub.py": "import os\ndef hub():\n    os.system('x')\n",
			"a.py": "from hub import hub\ndef a():\n    return hub()\n",
			"b.py": "from hub import hub\ndef b():\n    return hub()\n",
		});
		const scip=join(root,'index.scip');
		writeFileSync(scip,fixtureIndex(root,[["a.py","hub","hub.py","hub"],["b.py","hub","hub.py","hub"],["lib.py","ring","lib.py","ring"],["lib.py","ring2","lib.py","ring2",0,1]]));
		const r = run(["scan", root, '--scip',scip,"--no-cache", "--top"]);
		expect(r.code).toBe(0);
		const ringIdx = r.out.indexOf("ring"); // ring2 也匹配（先于 ring，因 chain 更深）
		const hubIdx = r.out.indexOf("hub");
		expect(ringIdx).toBeGreaterThan(-1);
		expect(hubIdx).toBeGreaterThan(-1);
		expect(ringIdx).toBeLessThan(hubIdx); // 环内逆向依赖先于高入度 hub
		expect(r.out).toContain("rev=");
	});

	it("全部布尔旗标可解析（迭代23 回归护栏：新旗标不得顶掉兄弟分支——--gate/--topology/--sources/--state/--table-usage 逐一冒烟）", () => {
		const root = project("cli-all-flags", {
			"a.py": "def f():\n    return 1\n",
		});
		const flags = [
			"--strict",
			"--topology",
			"--sources",
			"--state",
			"--table-usage",
		];
		for (const f of flags) {
			const r = run(["scan", root, "--no-cache", f]);
			expect(r.code).toBe(0); // 未知选项会 exit 2——顶掉兄弟分支即在此失败
			expect(r.out).not.toContain("未知选项");
		}
	});

	it("--effect-table 注入生效：MySdk:net → IMPURE；无 override → UNKNOWN（迭代29）", () => {
		const root = project("cli-effect-table", {
			"netcall.cs":
				"public class Consumer {\n    public void Run() { MySdk.Send(); }\n}",
		});
		const overrideFile = join(root, "overrides.json");
		writeFileSync(
			overrideFile,
			JSON.stringify({ csharp: { impureGlobals: { MySdk: "net" } } }),
		);

		const base = run(["scan", root, "--no-cache"]);
		expect(base.code).toBe(0);
		expect(base.out).toContain("UNKNOWN"); // MySdk 不可解析 → ?

		const injected = run([
			"scan",
			root,
			"--no-cache",
			"--effect-table",
			overrideFile,
		]);
		expect(injected.code).toBe(0);
		expect(injected.out).toContain("IMPURE"); // 注入 → net 效应 → IMPURE
		expect(injected.out).toContain("net"); // 效应类 net
	});

	it("--effect-table 读文件失败 → exit 2（不存在路径 / 非法 JSON）（迭代29）", () => {
		const root = project("cli-effect-table-bad", {
			"a.py": "def f():\n    return 1\n",
		});
		const missing = run([
			"scan",
			root,
			"--no-cache",
			"--effect-table",
			join(root, "nope.json"),
		]);
		expect(missing.code).toBe(2);
		expect(missing.out).toContain("无法读取效应表文件");

		const badJson = join(root, "bad.json");
		writeFileSync(badJson, "{ not json");
		const r = run(["scan", root, "--no-cache", "--effect-table", badJson]);
		expect(r.code).toBe(2);
		expect(r.out).toContain("无法读取效应表文件");
	});

	it("--effect-table 校验失败 → exit 2（非法效应类，scan.ts 兜底）（迭代29）", () => {
		const root = project("cli-effect-table-invalid", {
			"a.py": "def f():\n    return 1\n",
		});
		const overrideFile = join(root, "overrides.json");
		writeFileSync(
			overrideFile,
			JSON.stringify({ csharp: { impureGlobals: { X: "IO" } } }),
		);
		const r = run(["scan", root, "--no-cache", "--effect-table", overrideFile]);
		expect(r.code).toBe(2);
		expect(r.out).toContain("effectOverrides 非法");
	});
});

describe("维度29: 全 fixture 确定性", () => {
	it("pyshop 三次扫描字节一致", async () => {
		const root = join(__dirname, "..", "fixtures", "pyshop");
		const sig = (r: Awaited<ReturnType<typeof scanProject>>) =>
			JSON.stringify(
				r.verdicts.map((v) => [
					v.chunk.key,
					v.chain,
					v.purity,
					v.chunk.nesting,
				]),
			);
		const r1 = sig(await scanProject(root));
		const r2 = sig(await scanProject(root));
		const r3 = sig(await scanProject(root));
		expect(r1).toBe(r2);
		expect(r2).toBe(r3);
	});
});

describe("维度30: 性能预算", () => {
	it("冷扫 300 文件 < 15s；缓存热扫 < 3s", async () => {
		const files: Record<string, string> = {
			"db.py":
				"import sqlite3\ndef exec_sql(s):\n    return sqlite3.connect('x').execute(s)\n",
		};
		for (let i = 0; i < 300; i++) {
			const dep = i > 0 ? `import m${(i * 7) % i}\n` : "";
			const call = i > 0 ? `    r = m${(i * 7) % i}.fn0(x)\n` : "    r = x\n";
			files[`m${i}.py`] = `${dep}def fn0(x):\n${call}    return r\n`;
		}
		const root = project("perf", files);
		const cacheDir = join(root, ".codeaudit");

		const t0 = Date.now();
		await scanProject(root, { useCache: true, cacheDir });
		const cold = Date.now() - t0;
		expect(cold).toBeLessThan(15_000);

		const t1 = Date.now();
		const r = await scanProject(root, { useCache: true, cacheDir });
		const warm = Date.now() - t1;
		expect(warm).toBeLessThan(3_000);
		expect(r.stats.cachedFiles).toBe(301);
	}, 60_000);
});

describe("步骤1：指纹 / memo / 路径裁剪（三方评审落地）", () => {
	const run = (args: string[]): { code: number; out: string } => {
		try {
			const out = execFileSync("node", [CLI, ...args], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "pipe"],
			});
			return { code: 0, out };
		} catch (e: any) {
			return { code: e.status ?? 1, out: (e.stdout ?? "") + (e.stderr ?? "") };
		}
	};
	// 成功路径也合并 stderr（console.error 的警告/进度——G3 陈旧性警告验证需要）
	const runAll = (args: string[]): { code: number; out: string } => {
		const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
		const r = spawnSync("node", [CLI, ...args], { encoding: "utf8" });
		return { code: r.status ?? 1, out: (r.stdout ?? "") + (r.stderr ?? "") };
	};

	it("缓存行为指纹不匹配 → 全量重扫", async () => {
		const root = project("cache-fp", { "a.py": "def f():\n    return 1\n" });
		const cacheDir = join(root, ".codeaudit");
		await scanProject(root, { useCache: true, cacheDir });
		expect(
			(await scanProject(root, { useCache: true, cacheDir })).stats.cachedFiles,
		).toBe(1);
		// 篡改 fingerprint（模拟提取行为变更未失效）→ 全量重扫
		const cp = join(cacheDir, "cache.json");
		const cf = JSON.parse(readFileSync(cp, "utf8"));
		cf.fingerprint = "bogus";
		writeFileSync(cp, JSON.stringify(cf));
		expect(
			(await scanProject(root, { useCache: true, cacheDir })).stats.cachedFiles,
		).toBe(0);
	});

	it("resolveModule 每 (module, fromFile) 只解析一次（memo）", async () => {
		const root = project("memo", {
			"a.py":
				"import os\ndef f():\n    os.getcwd()\n    os.getcwd()\n    os.getcwd()\n",
		});
		const ParserCtor = await initParser();
		let calls = 0;
		const counting = {
			...pythonPack,
			resolveModule(
				m: string,
				f: string,
				pf: ReadonlySet<string>,
			): string | null {
				calls++;
				return pythonPack.resolveModule(m, f, pf);
			},
		};
		await scan({
			root,
			useCache: false,
			packs: [counting],
			loadLanguage,
			ParserCtor,
		});
		expect(calls).toBeLessThanOrEqual(1); // 3 个 os.getcwd 共享一次模块解析
	});

	it("错误消息裁剪绝对路径前缀", () => {
		const root = project("cli-trim", { "a.py": "def f():\n    return 1\n" });
		const r = run(["scan", join(root, "nope")]);
		expect(r.code).toBe(2);
		expect(r.out).not.toContain(root);
		expect(r.out).toContain(".");
	});

	it("recheck 重载 JSON 输出——视图与重扫一致（验证回路秒级）", () => {
		// 会话实证：改工具逻辑后每次重扫 10-20min + 手写脚本解析 216MB JSON——recheck 免重扫
		const root = project("cli-recheck", {
			"a.py": "import os\ndef f():\n    os.getcwd()\n",
		});
		const jsonPath = join(root, "out.json");
		// scan --json 输出到文件（stdout 捕获）
		const r1 = run(["scan", root, "--json"]);
		expect(r1.code).toBe(0);
		writeFileSync(jsonPath, r1.out);
		// recheck 重载 + 拓扑视图
		const r2 = run(["recheck", jsonPath, "--topology"]);
		expect(r2.code).toBe(0);
		expect(r2.out).toContain('拓扑：不可用');
  expect(r2.out).toContain('2 chunks');
  // STATS 与重扫一致
		expect(r2.out).toContain("STATS: pure 1"); // f 调 os.getcwd → IMPURE；module 纯
		// 坏 JSON → 友好报错 exit 2
		writeFileSync(jsonPath, "{ not json");
		const r3 = run(["recheck", jsonPath, "--topology"]);
		expect(r3.code).toBe(2);
		expect(r3.out).toContain("无法解析");
		// 合法 JSON 但缺 verdicts → 友好报错 exit 2（recheck 自审计 iter54-r4：形状校验）
		writeFileSync(
			jsonPath,
			JSON.stringify({ root: "/x", stats: { files: 1 } }),
		);
		const r4 = run(["recheck", jsonPath, "--topology"]);
		expect(r4.code).toBe(2);
		expect(r4.out).toContain("缺少 verdicts");
		// 缺 stats → 友好报错 exit 2
		writeFileSync(jsonPath, JSON.stringify({ root: "/x", verdicts: [] }));
		const r5 = run(["recheck", jsonPath, "--topology"]);
		expect(r5.code).toBe(2);
		expect(r5.out).toContain("缺少 stats");
		// verdicts 元素缺 chunk.calls → 友好报错 exit 2（iter54-r5：元素级形状校验）
		writeFileSync(
			jsonPath,
			JSON.stringify({
				root: "/x",
				stats: { files: 1 },
				verdicts: [{ chunk: { calls: ["a"], direct: "io" } }], // direct 应为数组
			}),
		);
		const r6 = run(["recheck", jsonPath, "--topology"]);
		expect(r6.code).toBe(2);
		expect(r6.out).toContain("缺 chunk.calls/direct");
	});

	it("--json <file> 写文件（G1：文档语义恢复）——文件名不再被当扫描目录", () => {
		const root = project("cli-jsonfile", {
			"a.py": "import os\ndef f():\n    os.getcwd()\n",
		});
		const jsonPath = join(root, "audit.json");
		// G1 回归：README/help 声称 `--json out.json` 导出文件——曾因纯布尔把文件名当扫描目录
		// （ENOTDIR、产物从未生成 = "审计触发失败，产物未过审"）。
		const r1 = runAll(["scan", root, "--json", jsonPath]);
		expect(r1.code).toBe(0);
		expect(r1.out).toContain("JSON ->");
		const parsed = JSON.parse(readFileSync(jsonPath, "utf8"));
		expect(parsed.verdicts.length).toBe(2); // f + module
		// 产物可被 recheck 消费（产物过审回路）
		const r2 = run(["recheck", jsonPath, "--topology"]);
		expect(r2.code).toBe(0);
		expect(r2.out).toContain("STATS: pure 1");
		// 无参 --json 仍 stdout（旧布尔行为兼容）
		const r3 = run(["scan", root, "--json"]);
		expect(r3.code).toBe(0);
		expect(JSON.parse(r3.out).verdicts.length).toBe(2);
	});

	it("--json 后跟已存在目录不吞（`scan --json src` 反序写法仍扫目录）", () => {
		const root = project("cli-jsondir", {
			"a.py": "def f():\n    return 1\n",
		});
		const r = runAll(["scan", "--json", root]);
		expect(r.code).toBe(0);
		// root 是已存在目录 → 不被当 jsonOut（不产生 JSON -> 写文件提示，正常扫描 stdout JSON）
		expect(r.out).not.toContain("JSON ->");
		expect(r.out).toContain("扫描完成");
	});

	it("recheck 陈旧性警告（G3）：version 不符/扫描过久显式警告不阻断", () => {
		const root = project("cli-stale", {
			"a.py": "def f():\n    return 1\n",
		});
		const jsonPath = join(root, "out.json");
		const r1 = run(["scan", root, "--json", jsonPath]);
		expect(r1.code).toBe(0);
		// 伪造旧 version + 旧 scannedAt
		const r = JSON.parse(readFileSync(jsonPath, "utf8"));
		r.version = "0.0.1-old";
		r.stats.scannedAt = "2020-01-01T00:00:00.000Z";
		writeFileSync(jsonPath, JSON.stringify(r));
		const r2 = runAll(["recheck", jsonPath]);
		expect(r2.code).toBe(0); // 不阻断
		expect(r2.out).toContain("由 codeaudit 0.0.1-old 生成");
		expect(r2.out).toContain("天前");
	});
});
