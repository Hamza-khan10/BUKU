/**
 * An audit exception must not outlive its reason (SECURITY.md, "Audit exceptions"). For every
 * reviewed exception (EXCEPTIONS below, the same as pnpm-workspace.yaml's ignoreGhsas), ask GitHub
 * whether it is still withdrawn and whether a fixed version exists, and ask npm whether a release
 * beyond the vulnerable range is out. An exception held back by the packages that bring the fixed
 * package in (HELD_BACK) asks npm instead whether their latest releases still ask for the old major.
 * Exits 1 (so the daily "Audit exceptions" workflow fails and GitHub emails the owner) as soon as
 * anything means the exception should go:
 *
 *   node scripts/check-audit-exceptions.ts        (GITHUB_TOKEN optional, raises the rate limit)
 */
import { readFileSync } from 'node:fs';

interface Advisory {
  ghsa_id: string;
  summary: string;
  withdrawn_at: string | null;
  vulnerabilities: {
    package: { ecosystem: string; name: string };
    vulnerable_version_range: string | null;
    first_patched_version: string | { identifier: string } | null;
  }[];
}

/** The tracking issue for the tar exceptions (SECURITY.md, "Audit exceptions"). */
const TAR_ISSUE = 279;

/**
 * Fixed only in a new major that the packages bringing it in don't accept yet. The exception lasts
 * while every one of them, in its latest release, still asks for the old major (a range starting
 * "^7.", "~7." or "7."). The day one asks for anything else, or no longer depends on it at all, this
 * fails: update the package and remove the exceptions.
 */
const HELD_BACK = {
  tar: { oldMajor: 7, by: ['@mapbox/node-pre-gyp', '@confluentinc/kafka-javascript'] },
} as const;

/**
 * The reviewed exceptions: the only advisories the audit may ignore. Each needs the owner's approval
 * and a tracking issue (SECURITY.md). The requests below are built from this list alone.
 */
const EXCEPTIONS: { id: string; approved: string; issue: number; heldBack?: keyof typeof HELD_BACK }[] = [
  { id: 'GHSA-fc5q-39xc-vjpf', approved: '2026-11-18', issue: 226 },
  ...[
    'GHSA-25mm-r35j-6hgm',
    'GHSA-343g-5v7x-x325',
    'GHSA-3wwj-8j6r-q339',
    'GHSA-4pf9-5fpx-xmr6',
    'GHSA-5qxq-cgm8-6j7r',
    'GHSA-6wwr-g865-f46r',
    'GHSA-72fp-85cc-g945',
    'GHSA-7c32-79xj-j3jp',
    'GHSA-9239-v992-p74f',
    'GHSA-98v3-7xjr-fg83',
    'GHSA-9hmx-4f52-v64x',
    'GHSA-ffhw-4r4q-5cwv',
    'GHSA-gvrf-jx37-rjv5',
    'GHSA-hqgx-p3r3-2cfg',
    'GHSA-jmj2-9c5q-vw73',
    'GHSA-mhqm-9wj8-w7r4',
    'GHSA-mpg7-vg3p-wc3m',
    'GHSA-qv2w-fc3h-pm27',
    'GHSA-rgjp-p5j7-w36x',
    'GHSA-wpwg-r92p-fjjh',
    'GHSA-xm6h-2993-3ch9',
  ].map((id) => ({ id, approved: '2026-12-12', issue: TAR_ISSUE, heldBack: 'tar' as const })),
];

// The config may ignore nothing else: an ignore that isn't in the list above was never reviewed.
const workspace = readFileSync(new URL('../pnpm-workspace.yaml', import.meta.url), 'utf8');
const section = workspace.includes('auditConfig:') ? workspace.slice(workspace.indexOf('auditConfig:')) : '';
const configured = [...section.matchAll(/^\s+-\s+(GHSA-[0-9a-z-]+)\s*$/gm)].map((m) => m[1]!);
const reviewed = new Set<string>(EXCEPTIONS.map((e) => e.id));

/** "4.0.7" > "4.0.6"; pre-releases and odd versions count as not newer. */
function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || [...pa, ...pb].some(Number.isNaN)) return false;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! > pb[i]!;
  return false;
}

/** The top of a range like "<= 4.0.7" or "< 4.1.0" (null when the range is shaped otherwise). */
function topOf(range: string | null): { version: string; inclusive: boolean } | null {
  const m = /<\s*(=)?\s*(\d+\.\d+\.\d+)\s*$/.exec(range ?? '');
  return m ? { version: m[2]!, inclusive: Boolean(m[1]) } : null;
}

async function json<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return (await res.json()) as T;
}

const problems: string[] = [];
const github = {
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

for (const id of configured.filter((c) => !reviewed.has(c)))
  problems.push(`${id} is ignored in pnpm-workspace.yaml but isn't a reviewed exception (SECURITY.md).`);
// The dependency review in CI may allow only reviewed exceptions too.
const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
for (const id of new Set([...ci.matchAll(/GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/g)].map((m) => m[0])))
  if (!reviewed.has(id))
    problems.push(`${id} is allowed by CI's dependency review but isn't a reviewed exception (SECURITY.md).`);
for (const id of [...reviewed].filter((r) => !configured.includes(r)))
  problems.push(`${id} is listed as an exception but no longer ignored: remove it from the list too.`);

for (const [name, { oldMajor, by }] of Object.entries(HELD_BACK)) {
  const ids = EXCEPTIONS.filter((e) => e.heldBack === name);
  if (ids.length === 0) continue;
  console.log(
    `${name}: ${ids.length} advisories fixed only in ${name} ${oldMajor + 1} (issue #${ids[0]!.issue})`,
  );
  for (const holder of by) {
    const latest = await json<{ version: string; dependencies?: Record<string, string> }>(
      `https://registry.npmjs.org/${holder}/latest`,
    );
    const range = latest.dependencies?.[name];
    console.log(`  ${holder} ${latest.version} asks for ${name} ${range ?? '(nothing)'}`);
    if (!range || !new RegExp(`^[\\^~]?${oldMajor}\\.`).test(range.trim()))
      problems.push(
        `${holder} ${latest.version} no longer holds ${name} at ${oldMajor} (${range ?? 'not a dependency'}): update ${name} and remove its ${ids.length} exceptions (issue #${ids[0]!.issue}).`,
      );
  }
}

for (const { id, approved, issue } of EXCEPTIONS.filter((e) => !e.heldBack)) {
  const advisory = await json<Advisory>(`https://api.github.com/advisories/${id}`, github);
  console.log(`(approved ${approved}, issue #${issue})`);
  const lines = [`${id}: ${advisory.summary}`];
  if (!advisory.withdrawn_at)
    problems.push(
      `${id} is no longer withdrawn: it is a live advisory again. Fix it and remove the exception.`,
    );
  else lines.push(`  withdrawn ${advisory.withdrawn_at}`);
  for (const v of advisory.vulnerabilities) {
    const patched =
      typeof v.first_patched_version === 'string'
        ? v.first_patched_version
        : v.first_patched_version?.identifier;
    if (patched)
      problems.push(
        `${id}: ${v.package.name} has a fixed version, ${patched}. Update to it and remove the exception.`,
      );
    if (v.package.ecosystem !== 'npm') continue;
    const latest = (await json<{ version: string }>(`https://registry.npmjs.org/${v.package.name}/latest`))
      .version;
    const top = topOf(v.vulnerable_version_range);
    lines.push(`  ${v.package.name}: vulnerable ${v.vulnerable_version_range ?? '?'}, latest ${latest}`);
    if (top && (top.inclusive ? newer(latest, top.version) : !newer(top.version, latest)))
      problems.push(
        `${id}: ${v.package.name} ${latest} is outside the vulnerable range (${v.vulnerable_version_range}). Update to it and remove the exception.`,
      );
  }
  console.log(lines.join('\n'));
}

if (EXCEPTIONS.length === 0) console.log('No audit exceptions.');
for (const p of problems) console.log(`::error::${p}`);
process.exit(problems.length > 0 ? 1 : 0);
