import { scanIndexed } from "../scip-fixture";
import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanProject, changedImpact } from "../../src/index";

/** Ordinary argument references are not calls, even with a SCIP symbol occurrence. */
describe("HOF 异步边（D-092）", () => {
	it("setTimeout 回调引用不伪造调用边", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof1-"));
		writeFileSync(
			join(dir, "t.js"),
			"function handler() { return 1; }\nsetTimeout(handler, 100);\nmodule.exports = { handler };\n",
		);
		const r = await scanProject(dir, { useCache: false });
		const mod = r.verdicts.find((v) => v.chunk.name === "<module>");
		const handler = r.verdicts.find((v) => v.chunk.name === "handler");
		expect(handler).toBeDefined();
		expect(mod!.chunk.calls.has(handler!.chunk.key)).toBe(false);
		expect(mod!.chunk.calls.has('?')).toBe(true);
		const indexed = await scanIndexed(dir, [['t.js','handler','t.js','handler',1]]);
		const entry = indexed.verdicts.find(v=>v.chunk.name==='<module>')!;
		expect(entry.chunk.calls.has(handler!.chunk.key)).toBe(false);
		expect(entry.chunk.unknownSites).toBeGreaterThan(0);
		rmSync(dir, { recursive: true, force: true });
	});

	it("setTimeout(doesNotExist) 未解析回调记 ?（S4）", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof2-"));
		writeFileSync(join(dir, "t.js"), "setTimeout(doesNotExist, 100);\n");
		const r = await scanProject(dir, { useCache: false });
		const mod = r.verdicts.find((v) => v.chunk.name === "<module>");
		expect(mod!.chunk.unknownSites).toBeGreaterThan(0);
		expect(mod!.chunk.calls.has("?")).toBe(true);
		rmSync(dir, { recursive: true, force: true });
	});

	it("字面量数组 HOF 只传递回调引用（[1,2].map(cb) 走 receiver 分支）", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof3-"));
		writeFileSync(
			join(dir, "t.js"),
			"function cb() { return 1; }\n[1, 2].map(cb);\n[1, 2].forEach(cb);\nmodule.exports = { cb };\n",
		);
		const r = await scanProject(dir, { useCache: false });
		const mod = r.verdicts.find((v) => v.chunk.name === "<module>");
		const cb = r.verdicts.find((v) => v.chunk.name === "cb");
		expect(mod!.chunk.calls.has(cb!.chunk.key)).toBe(false);
		const indexed = await scanIndexed(dir, [['t.js','cb','t.js','cb',1],['t.js','cb','t.js','cb',2]]);
		const entry = indexed.verdicts.find(v=>v.chunk.name==='<module>')!;
		expect(entry.chunk.calls.has(cb!.chunk.key)).toBe(false);
		expect(entry.chunk.calls.has('?')).toBe(true);
		rmSync(dir, { recursive: true, force: true });
	});

	it("changedImpact 不将传参引用计为调用，显式调用进入影响面", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof4-"));
		writeFileSync(
			join(dir, "main.js"),
			"const { handler } = require('./handler');\nsetTimeout(handler, 100);\n",
		);
		// CJS 导出函数 chunk（迭代15 修复）：exports.handler = fn → 命名 chunk，from-import 可解析
		writeFileSync(
			join(dir, "handler.js"),
			"exports.handler = function handler() { return 1; };\n",
		);
		const r = await scanProject(dir, { useCache: false });
		const impact = changedImpact(r.verdicts, new Set(["handler.js"]));
		expect(impact.affected.some((c) => c.file.endsWith("main.js"))).toBe(false);
		writeFileSync(join(dir,'direct.js'), "const {handler} = require('./handler');\nhandler();\n");
		const indexed = await scanIndexed(dir, [
			['main.js','handler','handler.js','handler',2],
			['direct.js','handler','handler.js','handler',2],
		]);
		const files=changedImpact(indexed.verdicts, new Set(['handler.js'])).affected.map(c=>c.file);
		expect(files).toContain('direct.js');
		expect(files).not.toContain('main.js');
		rmSync(dir, { recursive: true, force: true });
	});

	it("CJS 解构 require 回调别名不形成调用边", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof5-"));
		writeFileSync(
			join(dir, "main.js"),
			"const { go, run: renamed } = require('./handler');\nsetTimeout(go, 10);\nsetTimeout(renamed, 10);\n",
		);
		writeFileSync(
			join(dir, "handler.js"),
			"exports.go = function go() { return 1; };\nexports.run = function run() { return 2; };\n",
		);
		const r = await scanProject(dir, { useCache: false });
		const main = r.verdicts.find((v) => v.chunk.file.endsWith("main.js"));
		const go = r.verdicts.find((v) => v.chunk.name === "go");
		const run = r.verdicts.find((v) => v.chunk.name === "run");
		expect(main!.chunk.calls.has(go!.chunk.key)).toBe(false);
		expect(main!.chunk.calls.has(run!.chunk.key)).toBe(false);
		expect(main!.chunk.calls.has("?")).toBe(true);
		const indexed = await scanIndexed(dir,[['main.js','go','handler.js','go'],['main.js','renamed','handler.js','run']]);
		const entry = indexed.verdicts.find(v=>v.chunk.file==='main.js')!;
		expect([...entry.chunk.calls]).toEqual(['?']);
		rmSync(dir, { recursive: true, force: true });
	});

	it("F2：参数重绑非外部状态写（迭代15 修复）", async () => {
		const dir = mkdtempSync(join(tmpdir(), "hof6-"));
		writeFileSync(
			join(dir, "t.js"),
			"function rebind(x) { x = x + 1; return x; }\n" +
			"function objWrite(o) { o.count = 5; return o; }\n" +
			"module.exports = { rebind, objWrite };\n",
		);
		const r = await scanProject(dir, { useCache: false });
		const rebind = r.verdicts.find((v) => v.chunk.name === "rebind")!;
		const objWrite = r.verdicts.find((v) => v.chunk.name === "objWrite")!;
		// 值重绑（x = x+1）纯局部——参数重绑不再判外部写（F2）
		expect(rebind.chunk.stateWrites).toEqual([]);
		expect(rebind.purity).toBe(0);
		// 参数对象属性写（o.count = 5）仍是外部状态写（obj 非局部新建）
		expect(objWrite.chunk.stateWrites).toContain("o.count");
		expect(objWrite.purity).toBeGreaterThan(0);
		rmSync(dir, { recursive: true, force: true });
	});
});
