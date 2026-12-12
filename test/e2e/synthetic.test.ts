import { scanIndexed } from "../scip-fixture";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanProject } from "../../src/index";
import { Purity } from "../../src/core/types";

/**
 * 合成复杂代码库：300 个 Python 文件，分层架构 + 跨层调用 + 故意成环。
 * 验证：终止性、性能、确定性、不变式。
 */

const N_FILES = 300;
const FUNCS_PER_FILE = 8;

type Edge = Parameters<typeof scanIndexed>[1][number];
function genProject(root: string): Edge[] {
  const edges: Edge[] = [];
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "db.py"),
    [
      "import sqlite3",
      "def exec_sql(sql):",
      '    return sqlite3.connect("x.db").execute(sql)',
      "",
    ].join("\n"),
  );

  const name = (i: number) => `m${i}`;
  const arity = new Map<string, number>();
  for (let i = 0; i < N_FILES; i++) {
    const lines: string[] = [];
    const deps: number[] = [];
    if (i > 0) {
      const nDeps = 1 + (i % 3);
      for (let d = 0; d < nDeps; d++) deps.push((i * 7 + d * 13) % i);
    }
    if (i % 10 === 0) deps.push(-1); // 依赖 db
    // 故意成环：m0 依赖 m37，而 m37 等（i%37==0）依赖 m0
    if (i === 0) deps.push(37);
    const depNames = [...new Set(deps)].map((d) => (d === -1 ? "db" : name(d)));
    arity.set(name(i), Math.min(2, depNames.length));
    for (const dn of depNames) lines.push(`import ${dn}`);
    for (let f = 0; f < FUNCS_PER_FILE; f++) {
      lines.push(`def fn_${f}(x):`);
      const body: string[] = [];
      const next = (f + 1) % FUNCS_PER_FILE;
      const targets = depNames.slice(0, 2);
      for (const [slot, dn] of targets.entries()) {
        // fn_0 is declared before its calls; all other declarations follow their calls.
        // db.py only defines exec_sql, so its fn_N references must remain unresolved.
        if (dn !== 'db') edges.push([
          name(i) + '.py', 'fn_' + next, dn + '.py', 'fn_' + next,
          slot + Number(next === 0),
        ]);
        body.push(`    r = ${dn}.fn_${(f + 1) % FUNCS_PER_FILE}(x)`);
      }
      if (body.length === 0) body.push("    r = x * 2");
      lines.push(...body);
      lines.push("    return x");
      lines.push("");
    }
    writeFileSync(join(root, `${name(i)}.py`), lines.join("\n"));
  }
  // Resolve definition ordinals after generation, including the forward edge m0 → m37.
  return edges.map(([from, token, to, def, site]): Edge => {
    const count = arity.get(to.slice(0, -3));
    if (count === undefined) throw Error('No generated module ' + to);
    return [from, token, to, def, site, def === 'fn_0' ? 0 : count];
  });
}

describe("E2E: 合成复杂代码库（300 文件 / ~2400 chunks / 含环）", () => {
  let dir: string;
  let edges: Edge[];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "codeaudit-synth-"));
    edges = genProject(dir);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("在时限内完成、结果确定、不变式成立", async () => {
    const plain = await scanProject(dir);
    expect(plain.stats.cycles).toBeNull();
    expect(plain.verdicts.find(v=>v.chunk.name==='fn_0')!.chunk.calls.has('?')).toBe(true);
    const t0 = Date.now();
    const r1 = await scanIndexed(dir, edges);
    const elapsed = Date.now() - t0;

    // 性能：冷扫 < 15s
    expect(elapsed).toBeLessThan(15_000);

    // 规模
    expect(r1.stats.files).toBe(N_FILES + 1);
    expect(r1.stats.chunks).toBeGreaterThan(2000);

    const resolved = r1.verdicts.reduce((n, v) => n + [...v.chunk.calls].filter(k => k !== '?').length, 0);
    expect(resolved).toBe(edges.length);
    // 不变式1：所有 verdict 的 chain 有限或 Infinity，无 NaN
    for (const v of r1.verdicts) {
      expect(v.chain === Infinity || Number.isFinite(v.chain)).toBe(true);
    }

    // 不变式2：环被检出（m0 被 m37 等回指）
    expect(r1.stats.cycles).toBeGreaterThanOrEqual(1);

    // 不变式3：db.exec_sql 是 chain=0 的源头
    const seed = r1.verdicts.find((v) => v.chunk.name === "exec_sql")!;
    expect(seed.chain).toBe(0);
    expect(seed.purity).toBe(Purity.IMPURE);

    // 不变式4：排序单调 —— purity 非递增
    for (let i = 1; i < r1.verdicts.length; i++) {
      expect(r1.verdicts[i - 1]!.purity).toBeGreaterThanOrEqual(r1.verdicts[i]!.purity);
    }

    // 不变式5：确定性 —— 两次扫描结果逐字节一致
    const r2 = await scanIndexed(dir, edges);
    const sig = (r: typeof r1) =>
      JSON.stringify(r.verdicts.map((v) => [v.chunk.key, v.chain, v.purity, v.chainCertain]));
    expect(sig(r1)).toBe(sig(r2));
  }, 120_000);
});
