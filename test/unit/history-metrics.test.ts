import { expect, it } from 'vitest';
import { Purity, type Chunk, type ScanReport, type Verdict } from '../../src/core/types';

function symbol(name: string, changes: Partial<Chunk> = {}): Verdict {
	const chunk: Chunk = {
		name, id: name, key: name, file: 'src/model/a.ts', line: 1, endLine: 2,
		nesting: 0, complexity: 1, kind: 'function', calls: new Set(), direct: new Set(),
		unknownSites: 0, unknownCalls: [], thrownTypes: [], catches: [], stateReads: [], stateWrites: [], ...changes,
	};
	return {
		chunk, purity: chunk.direct.size ? Purity.IMPURE : Purity.PURE, effects: chunk.direct,
		chain: chunk.direct.size ? 0 : Infinity, chainDev: Infinity, chainPath: [], throwsTypes: [],
		stateDeps: chunk.stateReads, chainCertain: true, provenance: 'static',
	};
}

function report(...verdicts: Verdict[]): ScanReport {
	return { root: 'D:/repo', mode: 'audit', verdicts, stats: {
		files: new Set(verdicts.map(v => v.chunk.file)).size, chunks: verdicts.length,
		pure: verdicts.filter(v => v.purity === Purity.PURE).length,
		impure: verdicts.filter(v => v.purity === Purity.IMPURE).length,
		unknown: 0, cycles: 0, skippedFiles: 0, parseErrors: 0, cachedFiles: 0,
		annotationRejected: [], annotationUnmatched: [], impureApplied: 0, unknownRate: 0,
		scannedAt: '', staleEdges: 0, invariantViolations: 0, provenance: { annotated: 0, derived: 0 },
	} };
}

it('represents empty denominators as unavailable, with risk metrics first', async () => {
	const { definitions, measure } = await import('../../src/history/metrics');
	const { metrics, issues, modules } = measure(report());
	expect(Object.keys(metrics)).toEqual(Object.keys(definitions));
	expect(Object.keys(metrics).slice(0, 8)).toEqual(['multiEntryScc', 'highComplexity', 'unknownSites', 'effectSources', 'uncovered', 'duplicates', 'dead', 'stateCoupling']);
	expect(metrics).toMatchObject({ files: 0, chunks: 0, coverage: null, proof: null, dead: 0 });
	expect(issues).toEqual([]);
	expect(modules).toEqual([]);
});

it('counts complete graph and governance results, not the HTML top lists', async () => {
	const { measure } = await import('../../src/history/metrics');
	const result = measure(report(
		symbol('a', { calls: new Set(['b']), complexity: 6, direct: new Set(['state']), stateWrites: ['x'],stateScopes:{x:{kind:'module'}} }),
		symbol('b', { calls: new Set(['a']), complexity: 5, stateReads: ['x'],stateScopes:{x:{kind:'module'}} }),
		symbol('entry', { calls: new Set(['a', 'b']), file: 'test/foo.ts' }),
		symbol('copy', { id: 'a', kind: 'class', complexity: 90, file: 'copy.ts' }),
		...Array.from({ length: 21 }, (_, i) => symbol(`unused${i}`, { complexity: 9, unknownSites: 2 })),
	));
	expect(result.metrics).toMatchObject({ chunks: 25, multiEntryScc: 1, cycles: 1, backEdges: 2,
		highComplexity: 22, effectSources: 1, unknownSites: 42, uncovered: 22, duplicates: 1, stateCoupling: 1, proof: 100 });
	expect(result.metrics.coverage).toBeCloseTo(100 * 2 / 24);
	expect(result.metrics.dead).toBeGreaterThan(0);
	for (const metric of ['multiEntryScc', 'highComplexity', 'effectSources', 'uncovered', 'duplicates', 'dead', 'stateCoupling']) {
		expect(result.issues.filter(i => i.metric === metric)).toHaveLength(result.metrics[metric]!);
	}
	expect(result.modules).toEqual(expect.arrayContaining([{name: '.', size: 1}, {name: 'src/model', size: 23}, {name: 'test', size: 1}]));
});

it('preserves POSIX path case while resolving Windows drive and UNC paths case-insensitively', async () => {
	const { measure } = await import('../../src/history/metrics');
	for (const [root, file, expected, directory] of [
		['/repo', '/Repo/a.ts', '../Repo/a.ts', '../Repo'],
		['/repo', '/repo/a.ts', 'a.ts', '.'],
		['D:/repo', 'd:/Repo/a.ts', 'a.ts', '.'],
		['//host/share/repo', '//host/share/Repo/a.ts', 'a.ts', '.'],
	] as const) {
		const result = measure({ ...report(symbol('run', { file, complexity: 7 })), root });
		expect(result.issues.find(i => i.metric === 'highComplexity')?.file).toBe(expected);
		expect(result.modules).toEqual([{ name: directory, size: 1 }]);
	}
});

it('keeps keys across body edits and line shifts, distinguishes overloads, and normalizes paths', async () => {
	const { measure } = await import('../../src/history/metrics');
	function sample(offset: number) {
		return measure(report(...[2, 1].map(i => symbol('run', { key: `${offset}-${i}`, id: `${offset}-${i}`,
			file: 'D:\\repo\\src\\jobs.ts', complexity: 10 + offset, line: i + offset }))));
	}
	const before = sample(0), after = sample(20);
	expect(before.modules).toEqual([{ name: 'src', size: 2 }]);
	expect(before.issues.every(i => i.file === 'src/jobs.ts')).toBe(true);
	const keys = before.issues.map(i => i.key);
	expect(new Set(keys).size).toBe(keys.length);
	expect(after.issues.map(i => i.key)).toEqual(keys);
	expect(after.issues.find(i => i.metric === 'highComplexity')!.line).toBe(21);
});
