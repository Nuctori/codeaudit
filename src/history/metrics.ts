import {observed} from './semantic';
import { posix, win32 } from 'node:path';
import { compareCodepoints } from '../core/determinism';
import { deadChunks, duplicateGroups, testCoverage } from '../core/gov';
import { proofCompleteness } from '../core/proof';
import { confirmedStateCouplingOf } from '../core/state';
import { tarjan } from '../core/tarjan';
import { graphMetrics } from '../core/topology';
import { Purity, UNKNOWN_TARGET, type Chunk, type ScanReport } from '../core/types';

type Definition = { name: string; unit: string; help: string; direction: 'up' | 'down' | 'neutral' };
type Issue = { key: string; metric: string; file: string; line: number; label: string };
function metric(name: string, unit: string, help: string, direction: Definition['direction'] = 'down'): Definition {
	return { name, unit, help, direction };
}

/** 前八项为默认风险卡片。方向指改善方向；规模指标不推断好坏。 */
export const definitions: Record<string, Definition> = {
	multiEntryScc: metric('多入口纠缠环', '组', '从环外进入至少两个不同成员的调用环。'),
	highComplexity: metric('高复杂度', '个', '圈复杂度大于 5 的非类符号，排除类级汇总。'),
	unknownSites: metric('未知调用点', '处', '未解析调用的站点总数，明细按所在符号合并。'),
	effectSources: metric('直接效应源', '个', '检测到直接效应的符号，不计间接传播。'),
	uncovered: metric('测试盲区', '个', '静态未触达，不代表未测试；未识别测试入口时不可用。'),
	duplicates: metric('重复代码', '组', '相同规范化内容的多个实例计一组。'),
	dead: metric('疑似死代码', '个', '过滤已知回调后仍无调用者的符号，外部入口需人工确认。'),
	stateCoupling: metric('状态耦合', '个', '同一模块、实例字段定义或明确外部根有跨符号读写证据；不证明同一运行时实例。'),
	files: metric('扫描文件', '个', '本次扫描的文件数。', 'neutral'),
	chunks: metric('符号规模', '个', '扫描得到的全部代码块，含文件级符号。', 'neutral'),
	cycles: metric('调用环', '组', '含多个符号的强连通分量，排除同名族内调用。'),
	backEdges: metric('环内回边', '条', '调用环中不同成员之间的依赖边。'),
	dagDepth: metric('依赖深度', '跳', '调用环凝聚成节点后的最长路径。', 'neutral'),
	knownEdges: metric('已知依赖', '条', '不含自环、同名族、未知与悬垂目标。', 'neutral'),
	unknown: metric('未知符号', '个', '纯度仍为 UNKNOWN 的符号。'),
	impure: metric('有副作用', '个', '含直接或传播效应的 IMPURE 符号。', 'neutral'),
	pure: metric('纯符号', '个', '判为 PURE 的符号。', 'neutral'),
	proof: metric('证明完整度', '%', '按标注预算序全部标注后可释放的 UNKNOWN 比例，无未知时为 100%。', 'up'),
	coverage: metric('测试可达率', '%', '测试调用链触达的生产符号比例，无生产符号时不适用。', 'up'),
	parseErrors: metric('解析错误', '个', '解析异常的文件数，可能导致指标低估。'),
	skippedFiles: metric('跳过文件', '个', '因读取失败或大小限制等原因未扫描的文件。'),
};

function relativeFile(root: string, file: string): string {
	// Windows 也把单个前导斜杠视为绝对路径；POSIX 必须保留大小写语义。
	const style = posix.isAbsolute(file) && !file.startsWith('//') ? posix : win32;
	const path = style.isAbsolute(file) ? style.relative(root, file) : file;
	return posix.normalize(path.replace(/\\/g, '/'));
}

/** graphMetrics 仅返回聚合数；沿用其同名族过滤与入口口径，补出每组的定位信息。 */
function entangled(chunks: Chunk[]): Chunk[][] {
	const byKey = new Map(chunks.map(c => [c.key, c]));
	const edges = new Map<string, Set<string>>();
	for (const c of chunks) {
		const targets = new Set<string>();
		for (const key of c.calls) {
			const target = byKey.get(key);
			if (target && key !== UNKNOWN_TARGET && key !== c.key && (!c.name || c.file !== target.file || c.name !== target.name)) targets.add(key);
		}
		edges.set(c.key, targets);
	}
	const groups = tarjan(byKey.keys(), edges);
	const membership = new Map<string, number>();
	groups.forEach((group, i) => group.forEach(key => membership.set(key, i)));
	const entries = new Set<string>();
	for (const [from, targets] of edges) {
		for (const to of targets) if (membership.get(from) !== membership.get(to)) entries.add(to);
	}
	return groups.filter(g => g.length > 1 && g.filter(k => entries.has(k)).length > 1)
		.map(g => g.map(k => byKey.get(k)!));
}

export function measure(report: ScanReport): {
	metrics: Record<string, number | null>;
	issues: Issue[];
	modules: { name: string; size: number }[];
} {
	const { stats } = report;
	const legacy=!stats.semantic, syntax=stats.semantic?.mode==='syntax';
 const verdicts = observed(report).map(v => {
		const file = relativeFile(report.root, v.chunk.file);
		return file === v.chunk.file ? v : { ...v, chunk: { ...v.chunk, file } };
	}).sort((a, b) => compareCodepoints(a.chunk.file, b.chunk.file) || a.chunk.line - b.chunk.line || compareCodepoints(a.chunk.key, b.chunk.key));
	const graph = graphMetrics(verdicts);
	const tests = legacy?testCoverage(verdicts):null;
	const duplicates = duplicateGroups(verdicts);
	const dead = legacy?deadChunks(verdicts):[];
	const coupling = legacy?confirmedStateCouplingOf(verdicts):[];
	const sizes = new Map<string, number>();
	const identities = new Map<string, string>();
	const occurrences = new Map<string, number>();
	const issues: Issue[] = [];
	function add(metric: string, site: { file: string; line: number; name: string }, id: string, detail = '') {
		issues.push({ key: `${metric}:${id}`, metric, file: site.file, line: site.line, label: site.name + detail });
	}

	let highComplexity = 0, effectSources = 0;
	for (const v of verdicts) {
		const c = v.chunk;
		const dir = posix.dirname(c.file);
		sizes.set(dir, (sizes.get(dir) ?? 0) + 1);
		// 行号与内容哈希会随普通编辑变化。仅用同文件限定名和同名声明顺序区分重载。
		const family = JSON.stringify([c.file, c.name]);
		const n = (occurrences.get(family) ?? 0) + 1;
		occurrences.set(family, n);
		const id = `${family}#${n}`;
		identities.set(c.key, id);
		if (c.kind !== 'class' && (c.complexity ?? 0) > 5) {
			highComplexity++;
			add('highComplexity', c, id, ` · 圈复杂度 ${c.complexity}`);
		}
		if (legacy && c.unknownSites > 0) add('unknownSites', c, id, ` · ${c.unknownSites} 处`);
		if ((!legacy || (v.purity === Purity.IMPURE && v.chain === 0)) && c.direct.size > 0) {
			effectSources++;
			add('effectSources', c, id, ` · ${[...c.direct].sort().join(', ')}`);
		}
	}
	if (graph.multiEntryScc) {
		for (const group of entangled(verdicts.map(v => v.chunk))) {
			const ids = group.map(c => identities.get(c.key)!).sort();
			const representative = group.find(c => identities.get(c.key) === ids[0])!;
			add('multiEntryScc', representative, JSON.stringify(ids), ` · ${group.length} 个成员`);
		}
	}
	for (const c of tests?.uncovered??[]) add('uncovered', c, identities.get(c.key)!);
	for (const c of duplicates) add('duplicates', c, c.id, ` · ${c.instances} 个实例`);
	for (const c of dead) add('dead', c, identities.get(c.key)!);
	for (const c of coupling) add('stateCoupling', c, identities.get(c.key)!, ` · ${c.readers} 个读者`);

	const metrics:Record<string,number|null> = {
		multiEntryScc: graph.multiEntryScc, highComplexity, unknownSites: graph.unknownEdges, effectSources,
		uncovered: !tests||tests.status==='no-tests'||!tests.production ? null : tests.uncovered.length, duplicates: duplicates.length, dead: dead.length, stateCoupling: coupling.length,
		files: stats.files, chunks: graph.nodes, cycles: graph.cyclicComponents, backEdges: graph.backEdges,
		dagDepth: graph.dagDepth, knownEdges: graph.knownEdges, unknown: stats.unknown, impure: stats.impure, pure: stats.pure,
		proof: legacy && graph.nodes ? proofCompleteness(verdicts).theta * 100 : null,
		coverage: tests && tests.status!=='no-tests' && tests.production ? tests.coverage * 100 : null,
		parseErrors: stats.parseErrors, skippedFiles: stats.skippedFiles,
	};
	if (!legacy) {
  for(const k of ['unknownSites','dead','stateCoupling','unknown','pure','impure'])metrics[k]=null;
  if(syntax)for(const k of ['multiEntryScc','cycles','backEdges','dagDepth','knownEdges'])metrics[k]=null;
 }
 const modules = [...sizes].map(([name, size]) => ({ name, size }))
		.sort((a, b) => b.size - a.size || compareCodepoints(a.name, b.name));
	return { metrics, issues, modules };
}
