import type { Verdict, ScanStats } from "./types";
import { UNKNOWN_TARGET } from "./types";
import { graphMetrics, reverseDepCounts } from "./topology";
import { dependencySkeleton, bridgesOf } from "./skeleton";
import { moduleSummary } from "./module";
import { tarjan } from "./tarjan";
import { proofCompleteness } from "./proof";
import { duplicateGroups, testCoverage, deadChunks } from "./gov";
import { confirmedStateCouplingOf } from "./state";
import { moduleGraph, renderModuleGraphPanel } from "./depgraph";
import { compareCodepoints } from "./determinism";

const esc = (s: string): string =>
	String(s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

const safeJson = (v: unknown): string =>
	JSON.stringify(v)
		.replace(/</g, "\\u003c")
		.replace(/>/g, "\\u003e")
		.replace(/&/g, "\\u0026");

const pct = (part: number, total: number): string =>
	total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "0.0%";

interface MapLeaf {
	n: string;
	f: string;
	l: number;
	sz: number;
	cx: number;
	inDeg: number;
	p: number;
	pd: number;
	rv: number;
	ef: string[];
}

interface MapNode {
	n: string;
	path: string;
	children?: MapNode[];
	leaf?: MapLeaf;
}

interface NodeStats {
	val: number;
	chunks: number;
	pure: number;
	unk: number;
	imp: number;
	cx: number;
	pd: number;
	rv: number;
	sz: number;
}

interface TopoEdge {
	from: string;
	to: string;
	count: number;
	rev: boolean;
}

function buildCodeTree(
	verdicts: readonly Verdict[],
	inDeg: ReadonlyMap<string, number>,
	rev: ReadonlyMap<string, number>,
	depthOf: (key: string) => number,
): MapNode {
	const root: MapNode = { n: "root", path: "", children: [] };
	const dirMap = new Map<string, MapNode>([["", root]]);

	const ensureDir = (dirPath: string): MapNode => {
		const hit = dirMap.get(dirPath);
		if (hit) return hit;
		const idx = dirPath.lastIndexOf("/");
		const parentPath = idx === -1 ? "" : dirPath.slice(0, idx);
		const seg = idx === -1 ? dirPath : dirPath.slice(idx + 1);
		const parent = ensureDir(parentPath);
		const node: MapNode = { n: seg, path: dirPath, children: [] };
		parent.children!.push(node);
		dirMap.set(dirPath, node);
		return node;
	};

	for (const v of verdicts) {
		const file = v.chunk.file.replace(/\\/g, "/");
		const fileNode = ensureDir(file);
		const sz = Math.max(
			1,
			(v.chunk.endLine ?? v.chunk.line ?? 1) - (v.chunk.line ?? 1) + 1,
		);
		fileNode.children!.push({
			n: v.chunk.name,
			path: `${file}:${v.chunk.line ?? 1}`,
			leaf: {
				n: v.chunk.name,
				f: file,
				l: v.chunk.line ?? 1,
				sz,
				cx: v.chunk.complexity ?? 1,
				inDeg: inDeg.get(v.chunk.key) ?? 0,
				p: v.purity,
				pd: Math.max(0, depthOf(v.chunk.key)),
				rv: rev.get(v.chunk.key) ?? 0,
				ef: [...v.effects],
			},
		});
	}
	return root;
}

function computeStats(node: MapNode, sizeKey: "sz" | "cx" | "inDeg"): NodeStats {
	if (node.leaf) {
		const L = node.leaf;
		return {
			val: Math.max(1, L[sizeKey] || 1),
			chunks: 1,
			pure: L.p === 0 ? 1 : 0,
			unk: L.p === 1 ? 1 : 0,
			imp: L.p === 2 ? 1 : 0,
			cx: L.cx,
			pd: L.pd,
			rv: L.rv,
			sz: L.sz,
		};
	}
	const acc: NodeStats = {
		val: 0,
		chunks: 0,
		pure: 0,
		unk: 0,
		imp: 0,
		cx: 0,
		pd: 0,
		rv: 0,
		sz: 0,
	};
	for (const c of node.children ?? []) {
		const s = computeStats(c, sizeKey);
		acc.val += s.val;
		acc.chunks += s.chunks;
		acc.pure += s.pure;
		acc.unk += s.unk;
		acc.imp += s.imp;
		acc.cx = Math.max(acc.cx, s.cx);
		acc.pd = Math.max(acc.pd, s.pd);
		acc.rv += s.rv;
		acc.sz += s.sz;
	}
	acc.val = Math.max(1, acc.val);
	return acc;
}

function purityColor(st: NodeStats, isLeaf: boolean): string {
	const rImp = st.imp / Math.max(1, st.chunks);
	const rPure = st.pure / Math.max(1, st.chunks);
	if (isLeaf) {
		if (st.imp > 0) return "#ef4444";
		if (st.pure > 0) return "#10b981";
		return "#f59e0b";
	}
	if (rImp > 0.35) return "#fee2e2";
	if (rImp > 0.08) return "#ffedd5";
	if (rPure > 0.6) return "#dcfce7";
	return "#fef3c7";
}

function purityStroke(st: NodeStats): string {
	const rImp = st.imp / Math.max(1, st.chunks);
	const rPure = st.pure / Math.max(1, st.chunks);
	if (st.rv > 0) return "#dc2626";
	if (rImp > 0.35) return "#f87171";
	if (rImp > 0.08) return "#fb923c";
	if (rPure > 0.6) return "#34d399";
	return "#fbbf24";
}

function layoutSquarified<T extends { s: NodeStats }>(
	items: readonly T[],
	x: number,
	y: number,
	w: number,
	h: number,
): { it: T; x: number; y: number; w: number; h: number }[] {
	const rects: { it: T; x: number; y: number; w: number; h: number }[] = [];
	let rem = [...items].sort((a, b) => b.s.val - a.s.val);
	let rx = x;
	let ry = y;
	let rw = w;
	let rh = h;
	while (rem.length > 0 && rw > 2 && rh > 2) {
		const total = rem.reduce((a, b) => a + b.s.val, 0);
		const horiz = rw >= rh;
		const side = horiz ? rh : rw;
		const row: T[] = [];
		let rowSum = 0;
		let best = Infinity;
		for (let i = 0; i < rem.length; i++) {
			const cur = rem[i]!;
			const cand = [...row, cur];
			const cSum = rowSum + cur.s.val;
			const thick = (cSum / total) * (horiz ? rw : rh);
			let worst = 0;
			for (const it of cand) {
				const len = (it.s.val / cSum) * side;
				const ratio = Math.max(
					thick / Math.max(len, 0.1),
					len / Math.max(thick, 0.1),
				);
				if (ratio > worst) worst = ratio;
			}
			if (row.length > 0 && worst > best) break;
			best = worst;
			row.push(cur);
			rowSum = cSum;
		}
		const thick = (rowSum / total) * (horiz ? rw : rh);
		let offset = 0;
		for (const it of row) {
			const len = (it.s.val / rowSum) * side;
			rects.push(
				horiz
					? { it, x: rx, y: ry + offset, w: thick, h: len }
					: { it, x: rx + offset, y: ry, w: len, h: thick },
			);
			offset += len;
		}
		if (horiz) {
			rx += thick;
			rw -= thick;
		} else {
			ry += thick;
			rh -= thick;
		}
		rem = rem.slice(row.length);
	}
	return rects;
}

/**
 * 服务端预渲染 Git-Truck / CodeCharta 风格全景总图 SVG（零 JS 也能完整立即可见）：
 * - 嵌套矩形树图：模块 → 文件 → 符号（面积 = 体量/膨胀，颜色 = 副作用污染）
 * - 拓扑依赖弧线叠加：模块中心之间绘制曲线箭头，红色粗弧高亮逆行/错误依赖边
 */
function renderPanoramaSvg(
	tree: MapNode,
	edges: readonly TopoEdge[],
	W = 1120,
	H = 520,
): string {
	const kids = (tree.children ?? []).map((node) => ({
		node,
		s: computeStats(node, "sz"),
	}));
	if (kids.length === 0) {
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="520"><rect width="${W}" height="${H}" fill="#f8fafc" rx="10"/><text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#64748b" font-size="13">暂无可展示的代码符号</text></svg>`;
	}

	const parts: string[] = [];
	const centers = new Map<string, { x: number; y: number }>();

	const drawLevel = (
		items: readonly { node: MapNode; s: NodeStats }[],
		x: number,
		y: number,
		w: number,
		h: number,
		depth: number,
	): void => {
		const rects = layoutSquarified(items, x, y, w, h);
		for (const r of rects) {
			const nd = r.it.node;
			const st = r.it.s;
			const isLeaf = !!nd.leaf;
			const pad = depth === 0 ? 4 : depth === 1 ? 2 : 1;
			const rx = r.x + pad;
			const ry = r.y + pad;
			const rw = Math.max(0, r.w - pad * 2);
			const rh = Math.max(0, r.h - pad * 2);
			if (rw < 2 || rh < 2) continue;

			if (depth <= 1 && nd.path) {
				centers.set(nd.path, { x: rx + rw / 2, y: ry + rh / 2 });
				centers.set(nd.n, { x: rx + rw / 2, y: ry + rh / 2 });
			}

			const fill = purityColor(st, isLeaf);
			const stroke = isLeaf ? "#ffffff" : purityStroke(st);
			const sw = isLeaf ? 0.8 : st.rv > 0 ? 2 : 1.3;
			const efText = nd.leaf?.ef.length ? nd.leaf.ef.join(", ") : "无";
			const tipText = isLeaf
				? `${nd.n} (${nd.leaf!.f}:${nd.leaf!.l})\n体量: ${st.sz} 行 | 圈复杂度: ${st.cx} | 调用者: ${nd.leaf!.inDeg}\n状态: ${st.imp ? "IMPURE 污染" : st.pure ? "PURE 纯净" : "UNKNOWN 未知"} | 效应: ${efText} | 逆行边: ${st.rv}`
				: `${nd.path || nd.n}\nChunks: ${st.chunks} (${st.sz} 行) | 纯/未知/污染: ${st.pure}/${st.unk}/${st.imp}\n最大复杂度: ${st.cx} | 逆行依赖: ${st.rv}`;

			parts.push(
				`<g class="tm-node" data-path="${esc(nd.path)}"><title>${esc(tipText)}</title><rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="${isLeaf ? 3 : 7}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`,
			);
			if (rw > 38 && rh > 16) {
				const maxChars = Math.max(3, Math.floor((rw - 10) / 7));
				const lbl = nd.n.length > maxChars ? `${nd.n.slice(0, maxChars - 1)}…` : nd.n;
				const textFill = isLeaf ? "#ffffff" : "#0f172a";
				const badge =
					!isLeaf && rw > 110
						? ` (${st.chunks}·${st.imp > 0 ? `${st.imp}污` : `${st.pure}纯`})`
						: "";
				parts.push(
					`<text x="${(rx + 6).toFixed(1)}" y="${(ry + (isLeaf ? 13 : 15)).toFixed(1)}" font-size="${isLeaf ? 10.5 : 11.5}" font-weight="${isLeaf ? 600 : 700}" fill="${textFill}">${esc(lbl + badge)}</text>`,
				);
			}
			parts.push("</g>");

			if (!isLeaf && depth < 2 && rw > 54 && rh > 34 && (nd.children?.length ?? 0) > 0) {
				const sub = nd.children!.map((c) => ({
					node: c,
					s: computeStats(c, "sz"),
				}));
				drawLevel(sub, rx + 3, ry + 20, rw - 6, rh - 23, depth + 1);
			}
		}
	};

	drawLevel(kids, 6, 6, W - 12, H - 12, 0);

	// 叠加模块拓扑依赖弧线（普通边淡灰、错误/逆行边醒目红弧）
	const arcParts: string[] = [];
	const findCenter = (modName: string): { x: number; y: number } | undefined =>
		centers.get(modName) ??
		centers.get(modName.split("/").pop() ?? modName) ??
		centers.get(modName.replace(/^\.\//, ""));

	for (const e of edges.slice(0, 60)) {
		const a = findCenter(e.from);
		const b = findCenter(e.to);
		if (!a || !b || (Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4)) continue;
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const dist = Math.hypot(dx, dy) || 1;
		const bend = e.rev ? Math.min(75, dist * 0.28) : Math.min(45, dist * 0.16);
		const mx = (a.x + b.x) / 2 - (dy / dist) * bend;
		const my = (a.y + b.y) / 2 + (dx / dist) * bend;
		const stroke = e.rev ? "#dc2626" : "#4f46e5";
		const sw = e.rev ? Math.min(4.2, 2 + Math.log2(e.count + 1)) : 1.4;
		const op = e.rev ? 0.92 : 0.32;
		const dash = e.rev ? "" : ' stroke-dasharray="4 3"';
		arcParts.push(
			`<path class="dep-arc ${e.rev ? "is-rev" : "is-ok"}" d="M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" stroke-opacity="${op}"${dash} marker-end="url(#${e.rev ? "arr-rev" : "arr-ok"})"><title>${esc(`${e.from} → ${e.to} (×${e.count})${e.rev ? " ⚠ 逆行/环错误依赖边" : " 正常依赖边"}`)}</title></path>`,
		);
	}

	return `<svg id="panoSvg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="520">
<defs>
  <marker id="arr-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="#4f46e5" fill-opacity="0.65"/></marker>
  <marker id="arr-rev" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="#dc2626"/></marker>
</defs>
<rect width="${W}" height="${H}" fill="#f8fafc" rx="10"/>
<g id="tmLayer">${parts.join("")}</g>
<g id="arcLayer">${arcParts.join("")}</g>
</svg>`;
}

/**
 * 交互式单文件 H5 技术债报告：
 * - 首屏仅展示「一张全景总图」（Git-Truck / CodeCharta 风格：体量膨胀 + 副作用污染 + 错误依赖弧线），
 *   服务端直接预渲染完整 SVG，零 JS / 任意 Harness 环境下都不会空白；
 * - 其余全部细节区默认折叠在原生 <details> 中，按需展开。
 */
export function renderTechdebtHtml(
	verdicts: readonly Verdict[],
	stats: { files: number; cycles: number | null } & Partial<
		Pick<
			ScanStats,
			| "skippedFiles"
			| "parseErrors"
			| "annotationRejected"
			| "annotationUnmatched"
			| "impureApplied"
			| "staleEdges"
			| "invariantViolations"
			| "provenance"
		>
	>,
	opts: {
		title?: string;
		sub?: string;
		scannedAt?: string;
		version?: string;
		cachedFiles?: number;
	} = {},
): string {
	const g = graphMetrics(verdicts);
	const sk = dependencySkeleton(verdicts);
	const br = bridgesOf(verdicts);
	const mods = moduleSummary(verdicts);
	const byKey = new Map(verdicts.map((v) => [v.chunk.key, v]));
	const nameOf = (k: string): string => byKey.get(k)?.chunk.name ?? k;

	const inDeg = new Map<string, number>();
	const inDegQ = new Map<string, number>();
	const famSize = new Map<string, number>();
	for (const v of verdicts) {
		famSize.set(v.chunk.name, (famSize.get(v.chunk.name) ?? 0) + 1);
		const seenQ = new Set<string>();
		for (const t of v.chunk.calls) {
			if (t === UNKNOWN_TARGET) continue;
			inDeg.set(t, (inDeg.get(t) ?? 0) + 1);
			const q = byKey.get(t)?.chunk.name;
			if (q && !seenQ.has(q)) {
				seenQ.add(q);
				inDegQ.set(q, (inDegQ.get(q) ?? 0) + 1);
			}
		}
	}
	const rev = reverseDepCounts(verdicts);
	const revQ = new Map<string, number>();
	for (const v of verdicts) {
		const r = rev.get(v.chunk.key) ?? 0;
		if (r > 0) revQ.set(v.chunk.name, Math.max(revQ.get(v.chunk.name) ?? 0, r));
	}
	const govGroups = new Map<
		string,
		{ name: string; count: number; chain: number; files: Set<string> }
	>();
	for (const v of verdicts) {
		if (v.purity === 0) continue;
		const q = v.chunk.name;
		const grp = govGroups.get(q) ?? {
			name: q,
			count: famSize.get(q) ?? 1,
			chain: 0,
			files: new Set<string>(),
		};
		grp.chain = Math.max(grp.chain, v.chain === Infinity ? 0 : (v.chain ?? 0));
		grp.files.add(v.chunk.file.split("/").pop() ?? v.chunk.file);
		govGroups.set(q, grp);
	}
	const gov = [...govGroups.values()]
		.sort(
			(a, b) =>
				(revQ.get(b.name) ?? 0) - (revQ.get(a.name) ?? 0) ||
				(inDegQ.get(b.name) ?? 0) - (inDegQ.get(a.name) ?? 0) ||
				b.chain - a.chain,
		)
		.slice(0, 25);

	const edgeSet = new Map<string, ReadonlySet<string>>();
	for (const v of verdicts) {
		edgeSet.set(
			v.chunk.key,
			new Set(
				[...v.chunk.calls].filter((t) => {
					if (t === UNKNOWN_TARGET || t === v.chunk.key) return false;
					const tv = byKey.get(t);
					return (
						!!tv &&
						!(
							typeof v.chunk.name === "string" &&
							v.chunk.name.length > 0 &&
							v.chunk.file === tv.chunk.file && v.chunk.name === tv.chunk.name
						)
					);
				}),
			),
		);
	}
	const comps = tarjan(
		verdicts.map((v) => v.chunk.key),
		edgeSet,
	);
	const compOf = new Map<string, number>();
	comps.forEach((comp, c) => comp.forEach((k) => compOf.set(k, c)));

	const entangled: { comp: string[]; size: number; entries: number }[] = [];
	for (const comp of comps) {
		if (comp.length <= 1) continue;
		const members = new Set(comp);
		const extEntry = new Set<string>();
		for (const v of verdicts) {
			if (members.has(v.chunk.key)) continue;
			for (const t of v.chunk.calls) if (members.has(t)) extEntry.add(t);
		}
		if (extEntry.size > 1)
			entangled.push({ comp: comp.slice(0, 6), size: comp.length, entries: extEntry.size });
	}
	entangled.sort((a, b) => b.entries * b.size - a.entries * a.size);

	const succ: Set<number>[] = comps.map(() => new Set());
	comps.forEach((s, k) => {
		for (const i of s)
			for (const t of edgeSet.get(i)!) {
				const tc = compOf.get(t)!;
				if (tc !== k) succ[k]!.add(tc);
			}
	});
	const depth = new Array<number>(comps.length).fill(-1);
	const via = new Array<number>(comps.length).fill(-1);
	for (const v of verdicts) {
		if ((v.chunk.direct?.size ?? 0) > 0) depth[compOf.get(v.chunk.key)!] = 0;
	}
	for (let k = 0; k < comps.length; k++) {
		let best = -1;
		let bestK2 = -1;
		for (const k2 of succ[k]!) {
			if (depth[k2]! >= 0 && 1 + depth[k2]! > best) {
				best = 1 + depth[k2]!;
				bestK2 = k2;
			}
		}
		if (best >= 0 && best > depth[k]!) {
			depth[k] = best;
			via[k] = bestK2;
		}
	}
	const depthOf = (key: string): number => depth[compOf.get(key)!] ?? -1;

	const deepChainRows = verdicts
		.filter((v) => depthOf(v.chunk.key) >= 0)
		.sort((a, b) => depthOf(b.chunk.key) - depthOf(a.chunk.key))
		.slice(0, 15)
		.map((v) => {
			const chainKeys: string[] = [];
			let cur = compOf.get(v.chunk.key)!;
			const guard = new Set<number>();
			while (cur >= 0 && !guard.has(cur)) {
				guard.add(cur);
				chainKeys.unshift(comps[cur]![0]!);
				if (via[cur]! < 0) break;
				cur = via[cur]!;
			}
			const path = chainKeys.map(nameOf).join(" → ");
			const d = Math.max(0, depthOf(v.chunk.key));
			const fileShort = v.chunk.file.split("/").pop() ?? "";
			return `<div data-q="${esc(`${v.chunk.name} ${fileShort} ${path}`.toLowerCase())}" class="bar-row"><div data-copy="${esc(v.chunk.name)}" class="bar-label">${esc(v.chunk.name)} <span class="muted">· ${esc(fileShort)}</span></div><div class="bar-track chain-track"><div class="chain-path" title="${esc(path)}">${esc(path)}</div></div><div class="bar-val pill-num">${d} 跳</div></div>`;
		})
		.join("");
	const maxPropDepth =
		verdicts.length > 0 ? Math.max(...verdicts.map((v) => depthOf(v.chunk.key))) : -1;

	const n = verdicts.length;
	const pure = verdicts.filter((v) => v.purity === 0).length;
	const impure = verdicts.filter((v) => v.purity === 2).length;
	const unknown = n - pure - impure;
	const complex = verdicts
		.filter((v) => v.chunk.kind !== "class" && (v.chunk.complexity ?? 0) > 5)
		.sort((a, b) => (b.chunk.complexity ?? 0) - (a.chunk.complexity ?? 0))
		.slice(0, 20);
	const shapes = new Map<string, number>();
	for (const v of verdicts)
		for (const uc of v.chunk.unknownCalls ?? [])
			shapes.set(`${uc.attr}·${uc.root}`, (shapes.get(`${uc.attr}·${uc.root}`) ?? 0) + 1);
	const shapeTop = [...shapes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
	const bridgeRows = br.bridges
		.map((e) => ({
			from: nameOf(e.from),
			to: nameOf(e.to),
			impact: (inDeg.get(e.from) ?? 0) + (inDeg.get(e.to) ?? 0),
		}))
		.sort((a, b) => b.impact - a.impact)
		.slice(0, 15);
	const artRows = br.articulationPoints
		.map((k) => ({ name: nameOf(k), callers: inDeg.get(k) ?? 0 }))
		.sort((a, b) => b.callers - a.callers)
		.slice(0, 15);
	const ringRows = entangled
		.map((e) => ({ names: e.comp.map(nameOf), entries: e.entries, impact: e.entries * e.size }))
		.sort((a, b) => b.impact - a.impact)
		.slice(0, 10);

	const modGraphAll = moduleGraph(verdicts);
	const modGraphFirst = moduleGraph(verdicts, { firstPartyOnly: true });
	const topoEdges: TopoEdge[] = modGraphFirst.edges.map((e) => ({
		from: e.from,
		to: e.to,
		count: e.count,
		rev: e.reverse,
	}));
	const revEdgeCount = topoEdges.filter((e) => e.rev).length;
	const modRevMax = Math.max(...modGraphAll.edges.map((x) => x.count), 1);

	const knownTotal = verdicts.reduce(
		(sum, v) => sum + [...v.chunk.calls].filter((t) => t !== UNKNOWN_TARGET).length,
		0,
	);
	const redundant = Math.max(knownTotal - sk.length, 0);
	const sources = verdicts
		.filter((v) => v.purity === 2 && v.chain === 0 && (v.chunk.direct?.size ?? 0) > 0)
		.sort((a, b) => b.chunk.calls.size - a.chunk.calls.size)
		.slice(0, 15);
	const proof = proofCompleteness(verdicts, { targetTheta: 0.95 });
	const proofBudget = proof.budgetToTarget === null ? "∞（不可达）" : `${proof.budgetToTarget} 个`;
	const tc = testCoverage(verdicts);
	const dupsAll = duplicateGroups(verdicts);
	const dups = dupsAll.slice(0, 15);
	const deadAll = deadChunks(verdicts);
	const dead = [...deadAll]
		.sort(
			(a, b) =>
				(a.confidence === "high" ? 0 : 1) - (b.confidence === "high" ? 0 : 1) ||
				compareCodepoints(a.file, b.file) ||
				a.line - b.line,
		)
		.slice(0, 15);
	const stateTop = confirmedStateCouplingOf(verdicts).slice(0, 15);
	const annotated = verdicts.filter((v) => v.provenance === "annotated").length;
	const derived = verdicts.filter((v) => v.provenance === "derived").length;
	const chainUncertain = verdicts.filter((v) => !v.chainCertain).length;

	const codeTree = buildCodeTree(verdicts, inDeg, rev, depthOf);
	const panoramaSvg = renderPanoramaSvg(codeTree, topoEdges);

	const bar = (
		labelHtml: string,
		value: number,
		max: number,
		color: string,
		plainQuery = "",
		copyVal = "",
	): string => {
		const w = max > 0 ? Math.max(Math.round((value / max) * 100), 1) : 0;
		const q = esc((plainQuery || labelHtml.replace(/<[^>]+>/g, "")).toLowerCase());
		const copyAttr = copyVal ? ` data-copy="${esc(copyVal)}" class="bar-label"` : ` class="bar-label"`;
		return `<div data-q="${q}" class="bar-row"><div${copyAttr}>${labelHtml}</div><div class="bar-track"><div class="bar-fill" style="width:${w}%;background:${color}"></div></div><div class="bar-val">${value}</div></div>`;
	};

	const seg = (label: string, parts: [number, number, number], total: number): string => {
		const wp = total > 0 ? Math.round((parts[0] / total) * 100) : 0;
		const wu = total > 0 ? Math.round((parts[1] / total) * 100) : 0;
		const wi = Math.max(100 - wp - wu, 0);
		return `<div data-q="${esc(label.toLowerCase())}" class="bar-row"><div data-copy="${esc(label)}" class="bar-label">${esc(label)}</div><div class="bar-track seg"><div class="seg-pure" style="width:${wp}%"></div><div class="seg-unk" style="width:${wu}%"></div><div class="seg-imp" style="width:${wi}%"></div></div><div class="bar-val">${parts[0]}/${parts[1]}/${parts[2]}</div></div>`;
	};

	const card = (label: string, value: number | string, sub: string, tone: string): string =>
		`<div class="card"><div class="card-label">${label}</div><div class="card-val" style="color:${tone}">${value}</div><div class="card-sub">${sub}</div></div>`;

	const fold = (id: string, titleHtml: string, badge: string, bodyHtml: string): string =>
		`<details id="${id}" class="fold"><summary class="fold-head"><span class="fold-title">${titleHtml}</span><span class="fold-badge">${badge}</span></summary><div class="fold-body">${bodyHtml}</div></details>`;

	const govMax = Math.max(...gov.map((v) => inDegQ.get(v.name) ?? 0), 1);
	const cMax = Math.max(...complex.map((v) => v.chunk.complexity ?? 0), 1);
	const shapeMax = shapeTop[0]?.[1] ?? 1;
	const bridgeMax = Math.max(...bridgeRows.map((b) => b.impact), 1);
	const artMax = Math.max(...artRows.map((a) => a.callers), 1);
	const tcMax = Math.max(...tc.uncovered.map((u) => u.callers), 1);
	const scMax = Math.max(...stateTop.map((s) => s.readers), 1);
	const layerMax = Math.max(1, ...g.layerHistogram.filter((x): x is number => typeof x === "number"));
	const chainMax = Math.max(1, ...g.chainHistogram.filter((x): x is number => typeof x === "number"), g.chainInf);
	const entryMax = Math.max(1, ...g.sccEntryHistogram.filter((x): x is number => typeof x === "number"));

	const warnItems: string[] = [];
	if (stats.parseErrors) warnItems.push(`${stats.parseErrors} 个文件解析失败`);
	if (stats.skippedFiles) warnItems.push(`${stats.skippedFiles} 个文件跳过`);
	if (stats.staleEdges) warnItems.push(`${stats.staleEdges} 条陈旧调用边`);
	if (stats.invariantViolations) warnItems.push(`${stats.invariantViolations} 处传播不变量违规`);
	if ((stats.annotationRejected ?? []).length > 0) warnItems.push(`${stats.annotationRejected!.length} 条标注被拒`);
	if ((stats.annotationUnmatched ?? []).length > 0) warnItems.push(`${stats.annotationUnmatched!.length} 条标注未匹配`);
	const warnPanel =
		warnItems.length === 0
			? ""
			: `<div class="panel warn-panel"><h3>⚠ 扫描警告</h3>${warnItems.map((w) => `<div class="sub">· ${esc(w)}</div>`).join("")}</div>`;

	const modRevAll = modGraphAll.edges
		.filter((e) => e.reverse)
		.slice(0, 8)
		.map((e) => {
			const w = Math.max(Math.round((e.count / modRevMax) * 100), 1);
			return `<div data-q="${esc(`${e.from} ${e.to}`.toLowerCase())}" class="bar-row"><div class="bar-label">${esc(e.from)} ⇄ ${esc(e.to)}</div><div class="bar-track"><div class="bar-fill" style="width:${w}%;background:var(--imp)"></div></div><div class="bar-val">×${e.count}</div></div>`;
		})
		.join("");

	const layerRows = g.layerHistogram.map((c, i) => (c > 0 ? bar(`层 ${i}`, c, layerMax, "var(--acc)") : "")).join("");
	const chainRows =
		g.chainHistogram.map((c, i) => bar(`chain=${i}`, c, chainMax, "var(--fg)")).join("") +
		bar("chain=∞(PURE)", g.chainInf, chainMax, "var(--pure)");
	const entryRows = g.sccEntryHistogram.map((c, i) => bar(`入口 ${i}`, c ?? 0, entryMax, "var(--unk)")).join("");

	const pureW = n > 0 ? ((pure / n) * 100).toFixed(1) : "0";
	const unkW = n > 0 ? ((unknown / n) * 100).toFixed(1) : "0";
	const impW = n > 0 ? ((impure / n) * 100).toFixed(1) : "0";
	const bridgeRatio = g.knownEdges > 0 ? br.bridges.length / g.knownEdges : 1;
	const topoShape = bridgeRatio > 0.7 ? "近树" : bridgeRatio < 0.3 ? "网状" : "混合";
	const tcCoverage =
		tc.status === "no-tests" ? "无测试入口 · 不可用" : tc.production > 0 ? `${(tc.coverage * 100).toFixed(1)}%（${tc.covered}/${tc.production}）${tc.status === "partial" ? " · 调用图不完整" : ""}` : "无生产 chunk";
	const title = opts.title ?? "codeaudit 技术债报告";

	return `<!DOCTYPE html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{
  --bg:#f4f6fb;--surface:#ffffff;--surface2:#eef2f8;--fg:#0f172a;--muted:#64748b;--br:#dde3ee;
  --pure:#10b981;--unk:#f59e0b;--imp:#ef4444;--acc:#4f46e5;--acc-soft:rgba(79,70,229,.10);
  --shadow:0 1px 2px rgba(15,23,42,.05),0 6px 18px rgba(15,23,42,.05);--r:12px
}
[data-theme="dark"]{
  --bg:#090e1a;--surface:#111827;--surface2:#1e293b;--fg:#f1f5f9;--muted:#94a3b8;--br:#263244;
  --pure:#34d399;--unk:#fbbf24;--imp:#f87171;--acc:#818cf8;--acc-soft:rgba(129,140,248,.16);
  --shadow:0 2px 8px rgba(0,0,0,.4)
}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--fg);font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
.topbar{position:sticky;top:0;z-index:40;background:var(--surface);border-bottom:1px solid var(--br);padding:10px 20px}
.topbar-in{max-width:1380px;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:10px;justify-content:space-between}
.brand h1{font-size:15.5px;font-weight:700}
.meta{font-size:11.5px;color:var(--muted);margin-top:2px}
.controls{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.search{background:var(--surface2);border:1px solid var(--br);color:var(--fg);border-radius:8px;padding:5px 10px;font-size:12px;width:200px;outline:none}
.search:focus{border-color:var(--acc)}
.btn,.pill{background:var(--surface2);border:1px solid var(--br);color:var(--fg);border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;font-weight:500}
.btn:hover,.pill:hover{border-color:var(--acc);color:var(--acc)}
.pill.active{background:var(--acc);color:#fff;border-color:var(--acc)}
.wrap{max-width:1380px;margin:0 auto;padding:14px 20px 36px}
.ribbon{height:7px;border-radius:999px;overflow:hidden;display:flex;background:var(--surface2);margin-bottom:10px}
.seg-pure{background:var(--pure);height:100%}.seg-unk{background:var(--unk);height:100%}.seg-imp{background:var(--imp);height:100%}
.pano{background:var(--surface);border:1px solid var(--br);border-radius:var(--r);padding:14px 16px;box-shadow:var(--shadow);margin-bottom:16px}
.pano-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.pano-stats{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--muted)}
.pano-stats strong{color:var(--fg)}
.pano-box{border:1px solid var(--br);border-radius:10px;overflow:hidden;background:#f8fafc}
.pano-box svg{display:block;width:100%;height:auto;min-height:460px}
.tm-node{cursor:pointer}
.tm-node:hover rect{stroke:#0f172a;stroke-width:1.8}
.legend-bar{display:flex;flex-wrap:wrap;gap:14px;font-size:11.5px;color:var(--muted);margin-top:8px;align-items:center}
.legend-bar span{display:flex;align-items:center;gap:5px}
.dot{width:10px;height:10px;border-radius:3px;display:inline-block}
.fold{background:var(--surface);border:1px solid var(--br);border-radius:var(--r);margin-bottom:8px;box-shadow:var(--shadow);overflow:hidden}
.fold-head{list-style:none;cursor:pointer;padding:11px 15px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:600;font-size:13px;user-select:none}
.fold-head::-webkit-details-marker{display:none}
.fold-head:hover{background:var(--surface2)}
.fold-title::before{content:"▸ ";color:var(--acc);font-weight:700}
.fold[open] .fold-title::before{content:"▾ "}
.fold-badge{font-size:11.5px;color:var(--muted);background:var(--surface2);border:1px solid var(--br);border-radius:999px;padding:2px 9px;white-space:nowrap}
.fold-body{padding:8px 15px 14px;border-top:1px solid var(--br)}
.kpi-strip{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin-bottom:12px}
.card{background:var(--surface2);border:1px solid var(--br);border-radius:10px;padding:10px 12px}
.card-label{color:var(--muted);font-size:10.5px;font-weight:600;text-transform:uppercase}
.card-val{font-size:20px;font-weight:700;margin:2px 0}
.card-sub{color:var(--muted);font-size:11px}
.panel{background:var(--surface);border:1px solid var(--br);border-radius:10px;padding:10px 13px;margin-top:8px}
.warn-panel{border-color:var(--imp);margin-bottom:10px}
.warn-panel h3{color:var(--imp)}
h3{font-size:12.5px;font-weight:600;margin:8px 0 6px}
.sub{color:var(--muted);font-size:12px;margin-top:6px}
.muted{color:var(--muted)}
.bar-row{display:flex;align-items:center;gap:10px;padding:4px 6px;border-radius:6px}
.bar-row:hover{background:var(--surface2)}
.bar-row.is-hidden,tr.is-hidden{display:none}
.bar-label{width:38%;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-copy],.chip{cursor:pointer}
.bar-track{flex:1;background:var(--surface2);border-radius:999px;height:9px;overflow:hidden}
.bar-track.chain-track{background:transparent;height:auto;border-radius:0}
.bar-track.ring{height:auto;overflow:visible;background:transparent;display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.bar-fill{height:100%;border-radius:999px}
.bar-val{width:76px;text-align:right;font-size:12px;color:var(--muted);white-space:nowrap;font-weight:600}
.pill-num{color:var(--acc)}
.seg{display:flex}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.tbl-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:12px;margin-top:4px}
th{color:var(--muted);text-align:left;font-weight:600;padding:7px 9px;border-bottom:1px solid var(--br);font-size:11px;cursor:pointer}
td{padding:7px 9px;border-bottom:1px solid var(--br);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px}
.badge{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;margin-right:4px}
.b-io{background:rgba(59,130,246,.16);color:#2563eb}.b-state{background:rgba(245,158,11,.18);color:#b45309}
.b-net{background:rgba(16,185,129,.16);color:#047857}.b-clock{background:rgba(236,72,153,.16);color:#be185d}
.b-fs{background:rgba(139,92,246,.16);color:#6d28d9}.b-random{background:rgba(100,116,139,.18);color:#475569}
.b-high{background:rgba(239,68,68,.16);color:var(--imp)}.b-mid{background:rgba(245,158,11,.16);color:var(--unk)}
.chip{display:inline-block;background:var(--surface2);border:1px solid var(--br);border-radius:6px;padding:2px 8px;margin:2px;font-size:11px;color:var(--fg)}
.chain-path{font-size:11.5px;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:900px){.two-col{grid-template-columns:1fr}}
</style></head><body>
<div class="topbar"><div class="topbar-in">
  <div class="brand">
    <h1>${esc(title)}</h1>
    <div class="meta">${esc(opts.sub ?? "")} · ${n} chunks · ${stats.files} 文件 · ${esc(String(stats.cycles??'—'))} 环 · ${esc(opts.scannedAt ?? new Date().toISOString().slice(0, 19))}${opts.version ? ` · v${esc(opts.version)}` : ""}${opts.cachedFiles !== undefined ? ` · 缓存命中 ${esc(String(opts.cachedFiles))} 文件` : ""}</div>
  </div>
  <div class="controls">
    <input id="q" class="search" type="search" placeholder="筛选符号 / 文件（自动展开）">
    <button id="toggleArcs" class="pill active">依赖弧线</button>
    <button id="toggleAll" class="btn">展开全部细节</button>
    <button id="themeBtn" class="btn">🌙</button>
  </div>
</div></div>

<div class="wrap">
<div class="ribbon" title="PURE ${pureW}% · UNKNOWN ${unkW}% · IMPURE ${impW}%">
  <div class="seg-pure" style="width:${pureW}%"></div>
  <div class="seg-unk" style="width:${unkW}%"></div>
  <div class="seg-imp" style="width:${impW}%"></div>
</div>
${warnPanel}

<!-- 默认首屏：唯一一张全景总图（体量膨胀 + 副作用污染 + 拓扑与错误依赖边） -->
<div class="pano">
  <div class="pano-head">
    <div style="font-weight:700;font-size:14px">🗺 项目全景总图（面积 = 符号体量膨胀 · 颜色 = 副作用污染 · 红弧 = 错误/逆行依赖边）</div>
    <div class="pano-stats">
      <span>PURE <strong style="color:var(--pure)">${pure} (${pureW}%)</strong></span>
      <span>IMPURE <strong style="color:var(--imp)">${impure} (${impW}%)</strong></span>
      <span>UNKNOWN <strong style="color:var(--unk)">${unknown} (${unkW}%)</strong></span>
      <span>错误/逆行边 <strong style="color:${revEdgeCount > 0 ? "var(--imp)" : "var(--pure)"}">${revEdgeCount}</strong></span>
      <span>最长传播 <strong style="color:var(--acc)">${Math.max(0, maxPropDepth)} 跳</strong></span>
    </div>
  </div>
  <div class="pano-box">${panoramaSvg}</div>
  <div class="legend-bar">
    <span><i class="dot" style="background:var(--pure)"></i>PURE 纯净</span>
    <span><i class="dot" style="background:var(--unk)"></i>UNKNOWN 未知</span>
    <span><i class="dot" style="background:var(--imp)"></i>IMPURE 污染</span>
    <span><i class="dot" style="background:#dc2626"></i>红色实弧 = 错误/逆行依赖边</span>
    <span><i class="dot" style="background:#4f46e5"></i>蓝虚弧 = 正常模块依赖</span>
    <span class="muted">· 悬停任意块/弧线查看完整指标，下方细节默认折叠</span>
  </div>
</div>

<!-- 其余全部内容默认折叠，按需展开 -->
${fold(
	"sec-overview",
	"健康度总览（完整 KPI 卡片）",
	`${n} chunks · 图完整度 ${(100 * (1 - g.evidence.missingSiteRate)).toFixed(1)}% · Θ ${(proof.theta * 100).toFixed(1)}%`,
	`<div class="kpi-strip">
${card("Chunks", n, "可判定单元", "var(--fg)")}
${card("PURE", pure, pct(pure, n), "var(--pure)")}
${card("IMPURE", impure, `${pct(impure, n)} 有确定副作用`, "var(--imp)")}
${card("UNKNOWN", unknown, `${pct(unknown, n)} 无法判定`, "var(--unk)")}
${card("图完整度", `${(100 * (1 - g.evidence.missingSiteRate)).toFixed(1)}%`, `未知站点 ${g.unknownEdges}`, "var(--acc)")}
${card("结构形态", topoShape, `桥比例 ${g.knownEdges > 0 ? (bridgeRatio * 100).toFixed(0) : "100"}%`, "var(--acc)")}
${card("深度", g.dagDepth, "凝聚 DAG 最长路径", "var(--acc)")}
${card("自递归", g.selfLoopCount, "自我调用 chunk", "var(--acc)")}
${card("证明完整度 Θ", `${(proof.theta * 100).toFixed(1)}%`, `达到 95% 还需 ${proofBudget}`, "var(--pure)")}
${card("标注台账", `${annotated} 生效 / ${derived} 派生`, "PURE 判定来源", "var(--acc)")}
${card("链不确定", chainUncertain, "依赖未知符号", "var(--unk)")}
</div>`,
)}

${fold(
	"sec-topology",
	"拓扑健康度（层分布 / 效应链分布 / SCC 入口分布）",
	`环 ${g.cyclicComponents} · 桥 ${br.bridges.length} · 割点 ${br.articulationPoints.length}`,
	`<div class="kpi-strip">
${card("环 SCC", g.cyclicComponents, `${g.multiEntryScc} 多入口纠缠`, "var(--acc)")}
${card("桥边", br.bridges.length, "模块唯一通道", "var(--acc)")}
${card("割点", br.articulationPoints.length, "必经枢纽", "var(--acc)")}
${card("骨架边", sk.length, `全边 ${knownTotal} − 冗余 ${redundant}`, "var(--acc)")}
</div>
<div class="two-col">
<div><h3>层分布（调用深度）</h3>${layerRows}</div>
<div><h3>效应链分布（chain）</h3>${chainRows}</div>
</div>
<h3>SCC 入口分布（入口=1 结构化递归，&gt;1 纠缠递归）</h3>
${entryRows}`,
)}

${fold(
	"sec-modules",
	"模块级（PURE/UNKNOWN/IMPURE 分段 · top 10）",
	`${mods.length} 个模块`,
	`${mods.slice(0, 10).map((m) => seg(m.module, [m.pure, m.unknown, m.impure], m.chunks)).join("")}
<div class="legend-bar"><span><i class="dot" style="background:var(--pure)"></i>PURE</span><span><i class="dot" style="background:var(--unk)"></i>UNKNOWN</span><span><i class="dot" style="background:var(--imp)"></i>IMPURE</span></div>`,
)}

${fold(
	"sec-chains",
	`长传播链 top 15（项目最大 ${maxPropDepth} 跳）`,
	`最大 ${maxPropDepth} 跳`,
	deepChainRows || '<div class="sub">无非纯传播链</div>',
)}

${fold(
	"sec-gov",
	"治理清单 top 25（限定名聚合 · 直接调用者数）",
	`${gov.length} 项`,
	gov
		.map((v) => {
			const files = [...v.files].slice(0, 2).join(", ");
			const lbl = `${esc(v.name)}${v.count > 1 ? ` <span class="muted">· ${v.count} 重载</span>` : ""} <span class="muted">· ${esc(files)}</span> <span class="muted">· 最近源 ${v.chain} 跳</span>`;
			return bar(lbl, inDegQ.get(v.name) ?? 0, govMax, "var(--imp)", `${v.name} ${files}`, v.name);
		})
		.join(""),
)}

${fold(
	"sec-modgraph",
	"模块级依赖图与逆行边（独立视图）",
	`逆行边 ${modGraphAll.edges.filter((e) => e.reverse).length}`,
	`${renderModuleGraphPanel(verdicts, { firstPartyOnly: true })}${modRevAll ? `<div class="panel"><h3>全量口径逆行边 top（含第三方）</h3>${modRevAll}</div>` : ""}`,
)}

${fold(
	"sec-topo-gov",
	"拓扑治理优先级（纠缠环 / 桥边优先保护序 / 割点优先评审序）",
	`环 ${ringRows.length} · 桥 ${bridgeRows.length} · 割点 ${artRows.length}`,
	`<div class="panel"><h3>🔗 纠缠环优先解耦序</h3>${
		ringRows.length === 0
			? '<div class="sub">无多入口纠缠环</div>'
			: ringRows
					.map(
						(r) =>
							`<div data-q="${esc(r.names.join(" ").toLowerCase())}" class="bar-row"><div class="bar-label" style="width:28%">${r.entries} 入口 × ${r.names.length} 成员</div><div class="bar-track ring">${r.names.map((nm) => `<span class="chip">${esc(nm)}</span>`).join(" ")}</div><div class="bar-val">影响 ${r.impact}</div></div>`,
					)
					.join("")
	}</div>
<div class="panel"><h3>🛡 桥边优先保护序</h3>${
		bridgeRows.length === 0
			? '<div class="sub">无桥边</div>'
			: bridgeRows
					.map((b) => {
						const w = b.impact > 0 ? Math.max(Math.round((b.impact / bridgeMax) * 100), 1) : 0;
						return `<div data-q="${esc(`${b.from} ${b.to}`.toLowerCase())}" class="bar-row"><div class="bar-label">${esc(b.from)} → ${esc(b.to)}</div><div class="bar-track">${w > 0 ? `<div class="bar-fill" style="width:${w}%;background:var(--acc)"></div>` : ""}</div><div class="bar-val">影响 ${b.impact}</div></div>`;
					})
					.join("")
	}</div>
<div class="panel"><h3>🎯 割点优先评审序</h3>${
		artRows.length === 0
			? '<div class="sub">无割点</div>'
			: artRows
					.map((a) => {
						const w = Math.max(Math.round((a.callers / artMax) * 100), 1);
						return `<div data-q="${esc(a.name.toLowerCase())}" class="bar-row"><div data-copy="${esc(a.name)}" class="bar-label">${esc(a.name)}</div><div class="bar-track"><div class="bar-fill" style="width:${w}%;background:var(--imp)"></div></div><div class="bar-val">${a.callers} callers</div></div>`;
					})
					.join("")
	}</div>`,
)}

${fold(
	"sec-complex",
	"圈复杂度 top 20",
	`${complex.length} 个复杂函数`,
	complex
		.map((v) => {
			const f = v.chunk.file.split("/").pop() ?? "";
			const color = v.purity === 2 ? "var(--imp)" : v.purity === 1 ? "var(--unk)" : "var(--pure)";
			return bar(`${esc(v.chunk.name)} <span class="muted">· ${esc(f)}</span>`, v.chunk.complexity ?? 0, cMax, color, `${v.chunk.name} ${f}`, v.chunk.name);
		})
		.join("") || '<div class="sub">无高复杂度函数（&gt;5）</div>',
)}

${fold(
	"sec-unknown",
	"未知点形态 top 12（标注工作流输入）",
	`${shapeTop.length} 类形态`,
	shapeTop.map(([k, n2]) => bar(esc(k), n2, shapeMax, "var(--unk)", k, k)).join("") || '<div class="sub">无未知调用形态</div>',
)}

${fold(
	"sec-sources",
	"效应源（top 15 · chain=0 直接引入副作用）",
	`${sources.length} 处源头`,
	`<div class="tbl-wrap"><table class="sortable"><thead><tr><th>函数</th><th>位置</th><th>效应</th><th data-num="1">调用点</th><th data-num="1">圈复杂度</th></tr></thead><tbody>
${sources
	.map((v) => {
		const loc = `${v.chunk.file}${v.chunk.line ? `:${v.chunk.line}` : ""}`;
		return `<tr data-q="${esc(`${v.chunk.name} ${loc} ${[...v.effects].join(" ")}`.toLowerCase())}"><td data-copy="${esc(v.chunk.name)}">${esc(v.chunk.name)}</td><td data-copy="${esc(loc)}" class="muted">${esc(loc)}</td><td>${[...v.effects].map((e) => `<span class="badge b-${esc(e)}">${esc(e)}</span>`).join("")}</td><td>${v.chunk.calls.size}</td><td>${v.chunk.complexity ?? "—"}</td></tr>`;
	})
	.join("")}
</tbody></table></div>`,
)}

${fold(
	"sec-proof",
	"标注证明完整度（Θ = 1 − 剩余 UNKNOWN/总数）",
	`Θ ${(proof.theta * 100).toFixed(1)}% · 还需 ${proofBudget}`,
	`<h3>标注优先序 top 15</h3>${proof.order.slice(0, 15).map((k) => `<span class="chip">${esc(nameOf(k))}</span>`).join(" ") || '<div class="sub">无未知 chunk</div>'}<div class="sub">达到目标 Θ=0.95 需标注 ${proofBudget}。</div>`,
)}

${fold(
	"sec-derived",
	"治理派生视图（测试盲区 / 重复代码 / 疑似死代码）",
	`覆盖 ${tcCoverage} · 重复 ${dupsAll.length} · 死代码 ${deadAll.length}`,
	`<div class="panel"><h3>🧪 测试盲区（覆盖 ${tcCoverage}）</h3>${tc.uncovered
		.slice(0, 15)
		.map((u) => {
			const f = u.file.split("/").pop() ?? "";
			return bar(`${esc(u.name)} <span class="muted">· ${esc(f)}</span>`, u.callers, tcMax, "var(--acc)", `${u.name} ${f}`, u.name);
		})
		.join("") || '<div class="sub">生产代码全部被测试链覆盖</div>'}</div>
<div class="panel"><h3>📋 重复代码 top 15（共 ${dupsAll.length} 组）</h3>${
		dups.length === 0
			? '<div class="sub">无重复代码组</div>'
			: `<div class="tbl-wrap"><table class="sortable"><thead><tr><th>代表实例</th><th>位置</th><th data-num="1">实例数</th><th>全部站点</th></tr></thead><tbody>${dups
					.map((d) => {
						const loc = `${d.file}${d.line ? `:${d.line}` : ""}`;
						const sites =
							d.sites.slice(0, 4).map((s) => `<span class="chip">${esc(s.file.split("/").pop() ?? s.file)}:${s.line}</span>`).join(" ") +
							(d.sites.length > 4 ? ` <span class="muted">…${d.sites.length - 4}</span>` : "");
						return `<tr data-q="${esc(`${d.name} ${loc}`.toLowerCase())}"><td>${esc(d.name)}</td><td class="muted">${esc(loc)}</td><td>${d.instances}</td><td>${sites}</td></tr>`;
					})
					.join("")}</tbody></table></div>`
	}</div>
<div class="panel"><h3>🗑 疑似死代码 top 15（共 ${deadAll.length} 条）</h3>${
		dead.length === 0
			? '<div class="sub">无零调用者 chunk</div>'
			: `<div class="tbl-wrap"><table class="sortable"><thead><tr><th>置信</th><th>函数</th><th>位置</th></tr></thead><tbody>${dead
					.map((d) => {
						const loc = `${d.file}${d.line ? `:${d.line}` : ""}`;
						return `<tr data-q="${esc(`${d.name} ${loc}`.toLowerCase())}"><td><span class="badge ${d.confidence === "high" ? "b-high" : "b-mid"}">${d.confidence === "high" ? "高" : "疑"}</span></td><td data-copy="${esc(d.name)}">${esc(d.name)}</td><td data-copy="${esc(loc)}" class="muted">${esc(loc)}</td></tr>`;
					})
					.join("")}</tbody></table></div>`
	}</div>`,
)}

${fold(
	"sec-state",
	"状态耦合 top 15（写方 → 读者数）",
	`${stateTop.length} 处状态热点`,
	stateTop
		.map((s) => {
			const f = s.file.split("/").pop() ?? "";
			const w = s.writes.join(", ");
			return bar(`${esc(s.name)} <span class="muted">· ${esc(f)} · 写 ${esc(w)}</span>`, s.readers, scMax, "var(--imp)", `${s.name} ${f} ${w}`, s.name);
		})
		.join("") || '<div class="sub">无跨 chunk 状态读写链</div>',
)}
</div>

<script>
(()=>{
const rootEl=document.documentElement;
const setTheme=t=>{rootEl.dataset.theme=t;try{localStorage.setItem("ca-theme",t)}catch{}};
try{const s=localStorage.getItem("ca-theme");if(s)setTheme(s);}catch{}
const themeBtn=document.getElementById("themeBtn");
if(themeBtn)themeBtn.onclick=()=>setTheme(rootEl.dataset.theme==="dark"?"light":"dark");
const toggleArcs=document.getElementById("toggleArcs"),arcLayer=document.getElementById("arcLayer");
let arcsOn=true;
if(toggleArcs&&arcLayer)toggleArcs.onclick=()=>{arcsOn=!arcsOn;arcLayer.style.display=arcsOn?"":"none";toggleArcs.classList.toggle("active",arcsOn);};
const toggleAll=document.getElementById("toggleAll");
let allOpen=false;
if(toggleAll)toggleAll.onclick=()=>{
  allOpen=!allOpen;
  document.querySelectorAll("details.fold").forEach(d=>d.open=allOpen);
  toggleAll.textContent=allOpen?"折叠全部细节":"展开全部细节";
};
const q=document.getElementById("q");
if(q)q.addEventListener("input",()=>{
  const term=(q.value||"").trim().toLowerCase();
  document.querySelectorAll("details.fold").forEach(d=>{
    let hits=0;
    d.querySelectorAll("[data-q]").forEach(el=>{
      const ok=!term||(el.dataset.q||"").includes(term);
      el.classList.toggle("is-hidden",!ok);
      if(ok)hits++;
    });
    if(term&&hits>0)d.open=true;
  });
});
document.querySelectorAll("table.sortable th").forEach((th,idx)=>{
  let asc=false;
  th.onclick=()=>{
    const tb=th.closest("table").querySelector("tbody");
    const rows=[...tb.querySelectorAll("tr")];
    const num=th.dataset.num==="1";asc=!asc;
    rows.sort((a,b)=>{
      const av=a.children[idx]?.textContent?.trim()||"",bv=b.children[idx]?.textContent?.trim()||"";
      const d=num?(parseFloat(av)||0)-(parseFloat(bv)||0):av.localeCompare(bv);
      return asc?d:-d;
    });
    rows.forEach(r=>tb.appendChild(r));
  };
});
void ${safeJson({ modules: mods.length, revEdges: revEdgeCount })};
})();
</script>
</body></html>`;
}
