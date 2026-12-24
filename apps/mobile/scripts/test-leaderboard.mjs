/** Jest-less assert script for leaderboard tier/draw logic.
 *  Transpiles src/chain/leaderboard.ts with the bundled TypeScript compiler
 *  and runs determinism + tier-boundary + eligibility checks.
 *  Run: node scripts/test-leaderboard.mjs */
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import assert from 'node:assert';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '../src/chain/leaderboard.ts'), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
// Inside the app so the 'viem' import resolves from node_modules.
const file = join(here, '.tmp-leaderboard.mjs');
writeFileSync(file, outputText);
const L = await import(file);
unlinkSync(file);

// Tier boundaries
assert.equal(L.tierForRank(1), 'OG');
assert.equal(L.tierForRank(100), 'OG');
assert.equal(L.tierForRank(101), 'WL');
assert.equal(L.tierForRank(250), 'WL');
assert.equal(L.tierForRank(251), 'FCFS');
assert.equal(L.tierForRank(500), 'FCFS');
assert.equal(L.tierForRank(501), null);
console.log('tier boundaries OK (100 OG / 101 WL / 250 WL / 251 FCFS / 500 FCFS / 501 none)');

// Eligibility: threshold, check-ins, banned, escrow
const cfg = { minPoints: 100, minCheckIns: 1 };
assert.equal(L.isEligible({ address: '0xa', points: 100, checkIns: 1 }, cfg), true);
assert.equal(L.isEligible({ address: '0xa', points: 99, checkIns: 5 }, cfg), false);
assert.equal(L.isEligible({ address: '0xa', points: 500, checkIns: 0 }, cfg), false);
assert.equal(L.isEligible({ address: '0xa', points: 500, checkIns: 5, banned: true }, cfg), false);
assert.equal(L.isEligible({ address: '0xa', points: 500, checkIns: 5, escrowUnresolved: true }, cfg), false);
console.log('eligibility OK (>=100 pts, >=1 check-in, banned/escrow excluded)');

// Ranking + pool below top 500
// Synthetic ranked list (test fixture only): 850 holders, decaying points.
const entries = Array.from({ length: 850 }, (_, i) => ({
  address: `0x${(i + 1).toString(16).padStart(40, '0')}`,
  points: Math.max(0, Math.round(20000 * Math.exp(-i / 230))),
  checkIns: Math.max(0, Math.round(30 * Math.exp(-i / 300))),
  banned: i === 17, escrowUnresolved: i === 42,
}));
const ranked = L.rankEntries(entries);
assert.equal(ranked.length, 850);
assert.equal(ranked[0].tier, 'OG');
assert.equal(ranked[499].tier, 'FCFS');
assert.equal(ranked[500].tier, null);
const pool = L.eligibleBelowTop500(ranked, cfg);
assert.ok(pool.every((e) => e.points >= 100 && e.checkIns >= 1 && !e.banned));
console.log(`ranking OK (850 fixture entries, random pool = ${pool.length})`);

// Draw determinism + commitment
const seed = 'test-seed-2026';
const a = L.drawRandomWinners(pool, seed, 200);
const b = L.drawRandomWinners(pool, seed, 200);
assert.deepEqual(a.winners.map((w) => w.address), b.winners.map((w) => w.address));
assert.equal(a.listHash, b.listHash);
assert.equal(a.listHash, L.listHashOf(pool.map((e) => e.address)));
assert.equal(new Set(a.winners.map((w) => w.address)).size, a.winners.length);
const c = L.drawRandomWinners(pool, 'other-seed', 200);
assert.notDeepEqual(c.winners.map((w) => w.address), a.winners.map((w) => w.address));
assert.match(L.seedCommitmentOf(seed), /^0x[0-9a-f]{64}$/);
console.log(`draw determinism OK (${a.winners.length} winners, listHash ${a.listHash.slice(0, 18)}…, seed changes result)`);
console.log('ALL LEADERBOARD TESTS PASSED');
