import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { defaultPacks, scanProject, type ScanReport } from '../index';

export type Frame = {
	sha: string;
	date: string;
	subject: string;
	files: string[];
	report: ScanReport;
};

const extensions = new Set(defaultPacks.flatMap(pack => pack.extensions));
// Bump when scan semantics or the persisted frame format change.
const CACHE_VERSION = 'v9'; // Syntax/SCIP capability metadata is part of each snapshot.
const MAX_FILE = 10 * 1024 * 1024; // same cap as engine/scan

function git(root: string, args: string[], input?: string) {
	return execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], {
		cwd: root, input, maxBuffer: 128 * 1024 * 1024, windowsHide: true,
	});
}

function safePath(file: string) {
	return file.split('/').every(part => part && part !== '.' && part !== '..' &&
		!/[\\:]/.test(part) && !/^\.git$/i.test(part) &&
		(process.platform !== 'win32' || !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)|[. ]$/i.test(part)));
}

type Blob = { file: string; oid: string; size: number };

// No checkout, filters, textconv or archive attributes. Only read ordinary source blobs.
function exportSources(root: string, sha: string, dir: string) {
	const tree = git(root, ['ls-tree', '-rlz', sha, '--', '.']).toString();
	const batch: Blob[] = [];
	let bytes = 0;
	function flush() {
		if (!batch.length) return;
		const data = git(root, ['cat-file', '--batch'], batch.map(b => `${b.oid}\n`).join(''));
		let pos = 0;
		for (const { file, oid, size } of batch) {
			const end = data.indexOf(10, pos);
			if (end < 0 || data.toString('ascii', pos, end) !== `${oid} blob ${size}` || data[end + size + 1] !== 10)
				throw new Error(`Invalid git blob ${oid}`);
			const path = join(dir, file);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, data.subarray(end + 1, end + 1 + size), { flag: 'wx', mode: 0o600 });
			pos = end + size + 2;
		}
		batch.length = bytes = 0;
	}
	for (const entry of tree.split('\0')) {
		const match = /^100(?:644|755) blob ([a-f0-9]+) +([0-9]+)\t(.+)$/s.exec(entry);
		if (!match) continue;
		const file = match[3]!;
		const size = Number(match[2]);
		if (!extensions.has(extname(file)) || size > MAX_FILE || !safePath(file)) continue;
		batch.push({ file, oid: match[1]!, size });
		bytes += size;
		if (bytes >= 16 * 1024 * 1024 || batch.length >= 4096) flush();
	}
	flush();
}

async function snapshot(root: string, sha: string): Promise<ScanReport> {
	const dir = mkdtempSync(join(tmpdir(), 'codeaudit-replay-'));
	try {
		exportSources(root, sha, dir);
		return { ...await scanProject(dir, { useCache: false }), root };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

// Preserve Sets in ScanReport; a corrupt or obsolete cache must not block a scan.
function cached(path: string, sha: string): ScanReport | undefined {
	try {
		const entry = deserialize(readFileSync(path));
		if (entry.sha === sha && entry.version === CACHE_VERSION && entry.report?.stats &&
			Array.isArray(entry.report.verdicts)) return entry.report;
	} catch { /* cache miss */ }
}

function store(path: string, sha: string, report: ScanReport) {
	const temp = `${path}.${randomUUID()}`;
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(temp, serialize({ version: CACHE_VERSION, sha, report }), { flag: 'wx' });
		renameSync(temp, path);
	} catch {
		// Read-only repositories remain usable.
		rmSync(temp, { force: true });
	}
}

/** Walk the first-parent chain, retaining one extra baseline even at a shallow boundary. */
export async function replay(root: string, limit = 30): Promise<{ frames: Frame[]; hits: number }> {
	if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Invalid history limit');
	root = resolve(root);
	const gitDir = git(root, ['rev-parse', '--absolute-git-dir']).toString().replace(/\r?\n$/, '');
	const scope = createHash('sha256').update(root).digest('hex').slice(0, 24);
	const cache = join(gitDir, 'codeaudit', 'history', CACHE_VERSION, scope);
	const head = git(root, ['rev-parse', '--revs-only', 'HEAD']).toString().trim();
	if (!head) return { frames: [], hits: 0 };
	const log = git(root, ['log', '--first-parent', '--no-show-signature', `-n${limit + 1}`,
		'-z', '--format=%H%x00%cI%x00%s', head, '--']).toString().split('\0');
	const frames: Frame[] = [];
	let hits = 0;
	for (let i = log.length - 4; i >= 0; i -= 3) {
		const sha = log[i]!;
		const parent = frames[frames.length - 1];
		const files = parent ? git(root, ['diff-tree', '-r', '-z', '--relative', '--no-renames',
			'--name-only', '--no-ext-diff', '--no-textconv', parent.sha, sha, '--', '.'])
			.toString().split('\0').filter(Boolean) : [];
		const path = join(cache, `${sha}.bin`);
		let report = cached(path, sha);
		if (report) hits++;
		else {
			report = await snapshot(root, sha);
			store(path, sha, report);
		}
		frames.push({ sha, date: log[i + 1]!, subject: log[i + 2]!, files, report });
	}
	return { frames, hits };
}
