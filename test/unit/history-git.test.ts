import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';
async function replay(root: string, limit?: number) {
	return (await import('../../src/history/git')).replay(root, limit);
}

const dirs: string[] = [];
function temp() {
	const root = mkdtempSync(join(tmpdir(), 'audit-history-test-'));
	dirs.push(root);
	return root;
}
afterEach(() => {
	for (const root of dirs.splice(0)) rmSync(root, { recursive: true, force: true });
});
function git(cwd: string, ...args: string[]) {
	return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgSign=false', ...args], { cwd, encoding: 'utf8' }).trim();
}
function fixture() {
	const root = temp();
	git(root, 'init', '-q');
	const sub = join(root, 'a [目录]');
	mkdirSync(sub);
	const commit = (msg: string) => {
		git(root, 'add', '-A');
		git(root, 'commit', '-qm', msg);
		return git(root, 'rev-parse', 'HEAD');
	};
	return { root, sub, commit };
}

test('replays committed snapshots only, relative deletions, stable cache and movable baseline', async () => {
	const { root, sub, commit } = fixture();
	writeFileSync(join(root, 'outside.ts'), 'export function outside() {}');
	const first = commit('before subdirectory');
	const old = join(sub, 'old name.ts');
	writeFileSync(old, 'export function old(){ return 1; }');
	const second = commit('加入 | old');
	rmSync(old);
	writeFileSync(join(sub, 'new.ts'), 'throw Error("do not execute"); export function fresh(){return 2;}');
	const third = commit('rename');
	writeFileSync(old, 'untracked');
	const status = git(root, 'status', '--porcelain');
	const { frames, hits } = await replay(sub);
	expect(hits).toBe(0);
	expect(frames.map(f => f.sha)).toEqual([first, second, third]);
	expect(frames.map(f => f.files)).toEqual([[], ['old name.ts'], ['new.ts', 'old name.ts']]);
	expect(frames.map(f => f.report.stats.files)).toEqual([0, 1, 1]);
	expect(frames[1].subject).toBe('加入 | old');
	expect(Date.parse(frames[1].date)).toBeGreaterThan(0);
	expect(frames[1].report.root).toBe(sub);
	expect(frames[1].report.verdicts[0].chunk.file).toBe('old name.ts');
	const warm = await replay(sub, 1);
	expect(warm.hits).toBe(2);
	expect(warm.frames).toEqual([{ ...frames[1], files: [] }, frames[2]]);
	expect(warm.frames[0].report.verdicts[0].chunk.calls).toBeInstanceOf(Set);
	expect(git(root, 'status', '--porcelain')).toBe(status);
	expect((await replay(root, 0)).frames[0].report.stats.files).toBe(2);
	commit('new commit');
	expect((await replay(sub)).hits).toBe(3);
});

test('empty git repository has no frames', async () => {
	const { root } = fixture();
	expect(await replay(root)).toEqual({ frames: [], hits: 0 });
});

test('default 30 transitions include exactly 31 snapshots and a clean baseline', async () => {
	const { root } = fixture();
	const stream = Array.from({ length: 32 }, (_, n) =>
		`commit refs/heads/timeline\ncommitter Tester <test@example.org> ${1700000000 + n} +0000\ndata ${String(n).length}\n${n}\n\n`).join('');
	execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input: stream });
	git(root, 'symbolic-ref', 'HEAD', 'refs/heads/timeline');
	const { frames } = await replay(root);
	expect(frames).toHaveLength(31);
	expect(frames[0].subject).toBe('1');
	expect(frames[0].files).toEqual([]);
	expect(frames[30].subject).toBe('31');
});

test('shallow boundary is a baseline and symlink blobs are not scanned', async () => {
	const { root, commit } = fixture();
	writeFileSync(join(root, 'real.ts'), 'export function real(){}');
	commit('base');
	const blob = git(root, 'rev-parse', 'HEAD:real.ts');
	git(root, 'update-index', '--add', '--cacheinfo', `120000,${blob},alias.ts`);
	git(root, 'commit', '-qm', 'link');
	const shallow = temp();
	git(root, 'clone', '-q', '--depth=1', pathToFileURL(root).href, shallow);
	const { frames } = await replay(shallow);
	expect(frames).toHaveLength(1);
	expect(frames[0].files).toEqual([]);
	expect(frames[0].report.stats.files).toBe(1);
});
