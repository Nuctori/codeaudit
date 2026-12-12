import { scanIndexed } from "../scip-fixture";
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { scanProject } from "../../src/index";
import { Purity, type Verdict } from "../../src/core/types";

const FIX = join(__dirname, "..", "fixtures");

function index(report: { verdicts: Verdict[] }): Map<string, Verdict> {
  const m = new Map<string, Verdict>();
  for (const v of report.verdicts) {
    m.set(`${v.chunk.file}::${v.chunk.name}`, v);
  }
  return m;
}

describe("E2E: pyshop（Python）", () => {
  it("传染链：db→service→api 逐层加深，纯函数保持纯，跨文件环终止", async () => {
    const root = join(FIX, "pyshop");
    const plain = index(await scanProject(root));
    expect(plain.get("db.py::connect")!.effects.has("db")).toBe(true);
    expect(plain.get("service.py::create_user")!.purity).toBe(Purity.UNKNOWN);
    expect(plain.get("cyc_a.py::ping")!.chunk.calls.has(plain.get("cyc_b.py::pong")!.chunk.key)).toBe(false);
    const report = await scanIndexed(root, [
      ["db.py", "connect", "db.py", "connect", 2],
      ["db.py", "connect", "db.py", "connect", 3],
      ["service.py", "save_user", "db.py", "save_user"],
      ["service.py", "format_name", "utils.py", "format_name"],
      ["service.py", "validate_user", "utils.py", "validate_user"],
      ["service.py", "create_user", "service.py", "create_user"],
      ["api.py", "batch_create", "service.py", "batch_create"],
      ["cyc_a.py", "pong", "cyc_b.py", "pong"],
      ["cyc_b.py", "ping", "cyc_a.py", "ping"],
    ]);
    expect(report.stats.cycles).toBeGreaterThan(0);
    const by = index(report);

    // 种子：connect 直接触 sqlite3 → chain 0（db 效应类，用户需求效应分化）
    const connect = by.get("db.py::connect")!;
    expect(connect.purity).toBe(Purity.IMPURE);
    expect(connect.chain).toBe(0);
    expect(connect.effects.has("db")).toBe(true);

    // conn.execute 是局部对象方法 → 记 `?`：audit 悲观链=0（未知视为潜在效应源），dev 链=1，区间非零
    expect(by.get("db.py::save_user")!.chain).toBe(0);
    expect(by.get("db.py::save_user")!.chainCertain).toBe(false);
    expect(by.get("db.py::save_user")!.chunk.calls.has(connect.chunk.key)).toBe(true);
    expect(by.get("db.py::save_user")!.chainDev).toBe(1);
    // create_user 无自身 `?`（裸名调用）→ audit 链=1（经 save_user）
    expect(by.get("service.py::create_user")!.chain).toBe(1);
    // batch_create / handle_request 自身含 `?`（created.append / req.get）→ audit 链=0
    expect(by.get("service.py::batch_create")!.chain).toBe(0);
    expect(by.get("api.py::handle_request")!.chain).toBe(0);

    // 纯逻辑但含参数方法调用（user.get / name.strip）→ 诚实未知
    expect(by.get("utils.py::validate_user")!.purity).toBe(Purity.UNKNOWN);
    expect(by.get("utils.py::format_name")!.purity).toBe(Purity.UNKNOWN);
    // 无调用 → 纯
    expect(by.get("utils.py::clamp")!.purity).toBe(Purity.PURE);
    // deep_nesting 含 group.get → UNKNOWN；嵌套指标不受影响
    expect(by.get("api.py::deep_nesting")!.purity).toBe(Purity.UNKNOWN);
    expect(by.get("api.py::deep_nesting")!.chunk.nesting).toBeGreaterThanOrEqual(5);

    // 跨文件相互递归：终止且保持纯（无成员调用）
    expect(by.get("cyc_a.py::ping")!.purity).toBe(Purity.PURE);
    expect(by.get("cyc_b.py::pong")!.purity).toBe(Purity.PURE);

    // 未知第三方：weirdlib / mystery 不在任何表 → UNKNOWN
    expect(by.get("worker.py::engage")!.purity).toBe(Purity.UNKNOWN);

    // 排序：IMPURE 组最前者 = audit 链最大的 create_user（唯一 chain 1）
    const impures = report.verdicts.filter((v) => v.purity === Purity.IMPURE);
    expect(impures[0]!.chunk.name).toBe("create_user");
  });
});

describe("E2E: tsapp（TypeScript）", () => {
  it("命名空间导入效应、桶文件再导出跟随、this 方法边、console 效应", async () => {
    const root = join(FIX, "tsapp");
    const plain = index(await scanProject(root));
    expect(plain.get("src/db.ts::saveUser")!.purity).toBe(Purity.IMPURE);
    expect(plain.get("src/service.ts::UserService.save")!.purity).toBe(Purity.UNKNOWN);
    const report = await scanIndexed(root, [
      ["src/service.ts", "saveUser", "src/db.ts", "saveUser"],
      ["src/service.ts", "isValid", "src/util.ts", "isValid"],
      ["src/service.ts", "titleCase", "src/util.ts", "titleCase"],
      ["src/service.ts", "save", "src/service.ts", "save"],
      ["src/cycA.ts", "stepB", "src/cycB.ts", "stepB"],
      ["src/cycB.ts", "stepA", "src/cycA.ts", "stepA"],
    ]);
    const by = index(report);

    // fs.writeFileSync 经 import * as fs → io，chain 0
    const save = by.get("src/db.ts::saveUser")!;
    expect(save.purity).toBe(Purity.IMPURE);
    expect(save.chain).toBe(0);

    // service.ts 从桶文件 ./index 导入 saveUser → 再导出跟随到 db.ts
    // 迭代40 M6：payload.name 属性读取（动态 receiver）→ ? 归零 audit 链——乐观链 chainDev 保留传染深度
    const svcSave = by.get("src/service.ts::UserService.save")!;
    expect(svcSave.purity).toBe(Purity.IMPURE);
    expect(svcSave.chunk.calls.has(save.chunk.key)).toBe(true);
    expect(svcSave.chainDev).toBe(1);

    // this.save 解析为类内方法 → batch chainDev 2
    const batch = by.get("src/service.ts::UserService.batch")!;
    expect(batch.chunk.calls.has(svcSave.chunk.key)).toBe(true);
    expect(batch.chainDev).toBe(2);

    // console.log → io（handle 自己是效应源）
    const handle = by.get("src/handler.ts::handle")!;
    expect(handle.purity).toBe(Purity.IMPURE);
    expect(handle.chain).toBe(0);

    // 未知名词 some-lib → UNKNOWN
    expect(by.get("src/handler.ts::risky")!.purity).toBe(Purity.UNKNOWN);

    // u.name 和 u.name.length 可能执行 getter；索引只绑定调用，不证明数据属性无效应。
    const valid = by.get("src/util.ts::isValid")!;
    expect(valid.purity).toBe(Purity.UNKNOWN);
    expect(valid.chunk.direct.size).toBe(0);
    expect(valid.chunk.calls.has("?")).toBe(true);
    expect(svcSave.chunk.calls.has(valid.chunk.key)).toBe(true);
    expect(by.get("src/util.ts::titleCase")!.purity).toBe(Purity.UNKNOWN);

    // 环终止且纯
    expect(by.get("src/cycA.ts::stepA")!.purity).toBe(Purity.PURE);
    expect(report.stats.cycles).toBeGreaterThanOrEqual(1);
  });
});

describe("E2E: jsapp（JavaScript / CommonJS）", () => {
  it("require 命名空间解析 + fs 效应传播", async () => {
    const root = join(FIX, "jsapp");
    const plain = index(await scanProject(root));
    expect(plain.get("store.js::write")!.purity).toBe(Purity.IMPURE);
    expect(plain.get("handler.js::handlePut")!.purity).toBe(Purity.UNKNOWN);
    const report = await scanIndexed(root, [
      ["handler.js", "write", "store.js", "write"],
      ["handler.js", "normalize", "handler.js", "normalize", 1],
    ]);
    const by = index(report);

    expect(by.get("store.js::write")!.chain).toBe(0);
    // 迭代40 M6：payload.name 属性读取 → ? 归零 audit 链——chainDev 保留 write 传染深度
    expect(by.get("handler.js::handlePut")!.chainDev).toBe(1);
    expect(by.get("handler.js::normalize")!.purity).toBe(Purity.UNKNOWN); // name.trim() 参数方法 → `?`
  });
});

describe("E2E: 缓存", () => {
  it("第二次扫描全部命中缓存且结果一致", async () => {
    const dir = join(FIX, "pyshop");
    const r1 = await scanProject(dir, { useCache: true, cacheDir: join(dir, ".codeaudit-test") });
    const r2 = await scanProject(dir, { useCache: true, cacheDir: join(dir, ".codeaudit-test") });
    expect(r2.stats.cachedFiles).toBe(r1.stats.files);
    expect(JSON.stringify(r1.verdicts.map((v) => [v.chunk.key, v.chain, v.purity]))).toBe(
      JSON.stringify(r2.verdicts.map((v) => [v.chunk.key, v.chain, v.purity])),
    );
  });
});
