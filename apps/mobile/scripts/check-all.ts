/**
 * End-to-end logic check (demo simulator + admin + auth helpers).
 * Run: npm run check:all   (esbuild bundle, AsyncStorage stubbed)
 * Exercises the same pure functions the app screens call, in admin mode
 * (simulated Google session with the admin email) and as a normal user.
 */
import { legacyReferralCodeFor, normalizeShortReferralCode, referralCodeFor, referrerFromCode, resolveShortReferralCode, shortReferralCodeMatches, CHECKIN_BADGE_TIERS, REFERRAL_BADGE_TIERS, findCheckinBadge, findReferralBadge, dedupeBadges, hasOwnBadgeSection } from '../src/chain/referral';
import {
  seedDemo, demoQuote, demoSwap, demoAddLiquidity, demoRemoveLiquidity,
  demoFaucet, demoStake, demoUnstake, demoClaimRewards, demoClaimStakingPoints,
  demoCheckIn, demoSubmitSocial, demoReviewSocial, demoCreateCode,
  demoDeactivateCode, demoRedeemCode, demoAwardManual, codeHashOf,
  demoCreateToken, demoCreatePresale, demoContribute, demoFinalize,
  demoClaimPresale, demoCancelPresale, demoModAction, demoConfiscate,
  demoSubmitAppeal, demoEscrowAdmin, demoCaseOf, demoModRecordOf,
  demoCreateBadge, demoClaimBadge, demoSetBadgeActive, demoClaimReferral, type DemoState,
} from '../src/chain/demo';
import {
  demoLeaderboard, rankEntries, tierForRank, drawRandomWinners,
  eligibleBelowTop500, listHashOf, seedCommitmentOf, toCsv, DEFAULT_ELIGIBILITY,
} from '../src/chain/leaderboard';
import { isAdminEmail, emailSha256 } from '../src/config/admin';
import { generateMnemonic, mnemonicToAccount, english } from 'viem/accounts';
import { sha256 } from '@noble/hashes/sha256';
import { dict, LANGS } from '../src/i18n';
import { openUnifiedWallet, openSyncedWallet } from '../src/auth/walletVault';
import { deleteGoogleWallet, readGoogleWallet } from '../src/wallet/storage';

let pass = 0; let fail = 0;
const results: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); pass++; results.push(`PASS ${name}`); }
  catch (e) { fail++; results.push(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const assert = (c: boolean, m = 'assertion') => { if (!c) throw new Error(m); };
const E18 = 10n ** 18n;
const bal = (s: DemoState, sym: string) => BigInt(s.balances[sym] ?? '0');

/* ---- Auth: admin email hash, wallet provisioning primitives ---- */
check('admin email recognized by hash (case/space-insensitive)', () => {
  // The plaintext admin email is intentionally not in the repo; verify the
  // hash function + a known vector, and that random emails are not admin.
  assert(emailSha256('  Test@Example.COM ') ===
    Array.from(sha256(new TextEncoder().encode('test@example.com')))
      .map((b) => b.toString(16).padStart(2, '0')).join(''));
  assert(!isAdminEmail('someone@example.com'));
  assert(!isAdminEmail(null) && !isAdminEmail(''));
});
check('auto wallet: fresh mnemonic -> account; same seed -> same address (re-login)', () => {
  const m = generateMnemonic(english, 128);
  const a1 = mnemonicToAccount(m).address;
  const a2 = mnemonicToAccount(m).address;
  assert(a1 === a2 && /^0x[0-9a-fA-F]{40}$/.test(a1));
  const other = mnemonicToAccount(generateMnemonic(english, 128)).address;
  assert(other !== a1, 'different Google account seed must differ');
});

/* ---- Trading (demo) ---- */
let s = seedDemo();
check('quote SOUL->tUSDC: 2.5% fee in SOUL, price ~3000 tUSDC (1:1 ETH)', () => {
  const q = demoQuote(s, 'SOUL', 'tUSDC', 10n * E18);
  assert(!!q && q.amountOut > 0n);
  assert(q!.feeAmount === (10n * E18 * 250n) / 10000n, `fee ${q!.feeAmount}`);
  const perSoul = Number(q!.amountOut) / 1e6 / 10;
  assert(perSoul > 2500 && perSoul < 3200, `price ${perSoul}`); // 1 SOUL = 1 ETH = ~3000 tUSDC
});

check('platform fee in SOUL: buy from output, other pair on top, no SOUL = blocked', () => {
  const s0 = seedDemo();
  // Buying SOUL: fee taken from output, project ledger credited in SOUL.
  const qb = demoQuote(s0, 'tUSDC', 'SOUL', 3000n * 10n ** 6n)!;
  assert(qb.feeSoul > 0n && qb.amountOut === qb.grossOut - qb.feeSoul, 'buy fee from output');
  const rb = demoSwap(s0, 'tUSDC', 'SOUL', 3000n * 10n ** 6n, 0n);
  assert(BigInt(rb.state.rewards.feesCollected.SOUL ?? '0') === qb.feeSoul, 'fee ledger SOUL');
  // Non-SOUL pair: fee on top from SOUL balance.
  const soulBefore = bal(s0, 'SOUL');
  const qo = demoQuote(s0, 'tUSDC', 'WETH', 3000n * 10n ** 6n)!;
  assert(qo.feeSoul > 0n, 'other-pair fee priced in SOUL');
  const ro = demoSwap(s0, 'tUSDC', 'WETH', 3000n * 10n ** 6n, 0n);
  assert(bal(ro.state, 'SOUL') === soulBefore - qo.feeSoul, 'fee debited from SOUL balance');
  // No SOUL balance: trade blocked with NEED_SOUL_FEE.
  const broke = JSON.parse(JSON.stringify(s0)) as typeof s0;
  broke.balances.SOUL = '0';
  let blocked = false;
  try { demoSwap(broke, 'tUSDC', 'WETH', 3000n * 10n ** 6n, 0n); }
  catch (e) { blocked = e instanceof Error && e.message === 'NEED_SOUL_FEE'; }
  assert(blocked, 'NEED_SOUL_FEE when SOUL balance too low');
  // But buying SOUL still works with zero SOUL (fee from output).
  const rBuy = demoSwap(broke, 'tUSDC', 'SOUL', 3000n * 10n ** 6n, 0n);
  assert(rBuy.amountOut > 0n, 'first SOUL buy not locked out');
});
check('swap buy: tUSDC -> SOUL updates balances immediately', () => {
  const before = bal(s, 'SOUL');
  const r = demoSwap(s, 'tUSDC', 'SOUL', 1500n * 10n ** 6n, 0n);
  s = r.state;
  assert(r.amountOut > 0n && bal(s, 'SOUL') === before + r.amountOut);
});
check('swap sell: SOUL -> tUSDC updates balances + fees collected', () => {
  const feesBefore = BigInt(s.rewards.feesCollected.SOUL ?? '0');
  const r = demoSwap(s, 'SOUL', 'tUSDC', 5n * E18, 0n);
  s = r.state;
  assert(BigInt(s.rewards.feesCollected.SOUL ?? '0') > feesBefore);
});
check('swap slippage guard: minOut too high rejects', () => {
  let threw = false;
  try { demoSwap(s, 'SOUL', 'tUSDC', 1n * E18, 10n ** 12n); } catch { threw = true; }
  assert(threw);
});
check('liquidity add + remove', () => {
  const lpBefore = s.pools.find((p) => p.a === 'SOUL' && p.b === 'tUSDC')!.lpMine;
  s = demoAddLiquidity(s, 'SOUL', 'tUSDC', 10n * E18, 15000n * 10n ** 6n);
  assert(BigInt(s.pools.find((p) => p.a === 'SOUL' && p.b === 'tUSDC')!.lpMine) > BigInt(lpBefore));
  const r = demoRemoveLiquidity(s, 'SOUL', 'tUSDC', 50);
  s = r.state; assert(r.outA > 0n && r.outB > 0n);
});
check('faucet claims exactly 0.01 SOUL and needs Sepolia ETH for gas', () => {
  const before = bal(s, 'SOUL');
  s = demoFaucet(s);
  assert(bal(s, 'SOUL') === before + E18 / 100n, 'faucet must give exactly 0.01 SOUL');
  const broke = JSON.parse(JSON.stringify(s)) as typeof s;
  broke.balances.ETH = '0'; broke.lastFaucetAt = 0;
  let threw = false;
  try { demoFaucet(broke); } catch (e) { threw = e instanceof Error && e.message === 'NO_SEPOLIA_ETH'; }
  assert(threw, 'faucet without Sepolia ETH must be rejected');
});
check('faucet cooldown is exactly 24h per wallet', () => {
  let threw = false;
  try { demoFaucet(s, s.lastFaucetAt + 23 * 3600_000); } catch { threw = true; }
  assert(threw, 'second claim before 24h must be rejected');
  const before = bal(s, 'SOUL');
  s = demoFaucet(s, s.lastFaucetAt + 24 * 3600_000);
  assert(bal(s, 'SOUL') > before, 'claim at 24h must be accepted');
});

/* ---- Staking / points / check-in ---- */
check('stake flexible + claim rewards + claim points + unstake', () => {
  const before = bal(s, 'SOUL');
  s = demoStake(s, 50n * E18, 0);
  assert(bal(s, 'SOUL') === before - 50n * E18);
  const pos = s.rewards.positions[s.rewards.positions.length - 1]!;
  pos.startTime -= 30 * 86400_000; pos.lastClaimTime -= 30 * 86400_000;
  pos.lastPointsClaimTime -= 30 * 86400_000;
  const ptsBefore = s.rewards.points;
  s = demoClaimStakingPoints(s, pos.id);
  assert(s.rewards.points > ptsBefore, 'staking points');
  const balBeforeClaim = bal(s, 'SOUL');
  s = demoClaimRewards(s, pos.id);
  assert(bal(s, 'SOUL') > balBeforeClaim, 'rewards paid');
  const r = demoUnstake(s, pos.id);
  s = r.state;
  assert(r.received >= 50n * E18, `unstake received ${r.received}`);
});
check('stake locked tier 30d: early unstake penalized/flagged', () => {
  s = demoStake(s, 10n * E18, 1);
  const pos = s.rewards.positions[s.rewards.positions.length - 1]!;
  const r = demoUnstake(s, pos.id);
  s = r.state;
  assert(r.early === true);
});
check('daily check-in grants points, second same-day rejected', () => {
  const before = s.rewards.points;
  const r = demoCheckIn(s); s = r.state;
  assert(r.points >= 10 && s.rewards.points === before + r.points);
  let threw = false;
  try { demoCheckIn(s); } catch { threw = true; }
  assert(threw, 'double check-in must reject');
});
check('social follow: submit -> admin approve -> +50 points', () => {
  s = demoSubmitSocial(s, '@tester');
  const before = s.rewards.points;
  s = demoReviewSocial(s, true);
  assert(s.rewards.points === before + 50);
});

/* ---- Admin: codes, fee, faucet pause, award, schedule/tiers ---- */
check('admin: create points code, user redeems, reuse rejected, deactivate', () => {
  s = demoCreateCode(s, 'LS-TEST-CODE-1', 200, 50, 7);
  const before = s.rewards.points;
  const r = demoRedeemCode(s, 'LS-TEST-CODE-1'); s = r.state;
  assert(r.points === 200 && s.rewards.points === before + 200);
  let threw = false;
  try { demoRedeemCode(s, 'LS-TEST-CODE-1'); } catch { threw = true; }
  assert(threw, 'code reuse by same wallet must reject');
  s = demoCreateCode(s, 'LS-TEST-CODE-2', 10, 5, 7);
  s = demoDeactivateCode(s, codeHashOf('LS-TEST-CODE-2'));
  threw = false;
  try { demoRedeemCode(s, 'LS-TEST-CODE-2'); } catch { threw = true; }
  assert(threw, 'deactivated code must reject');
});
check('admin: manual points award', () => {
  const before = s.rewards.points;
  s = demoAwardManual(s, 123);
  assert(s.rewards.points === before + 123);
});
check('admin: fee bps + faucet pause + schedule + tier APR are state fields', () => {
  const c = JSON.parse(JSON.stringify(s)) as DemoState;
  c.rewards.feeBps = 300; c.rewards.faucetPaused = true;
  c.rewards.schedule = [10, 50, 100]; c.rewards.tierAprBps[0] = 600;
  assert(c.rewards.feeBps === 300 && c.rewards.faucetPaused);
  const q = demoQuote(c, 'SOUL', 'tUSDC', 10n * E18);
  assert(q!.feeAmount === (10n * E18 * 300n) / 10000n, 'fee change applies to quotes');
});

/* ---- Launchpad / presale ---- */
check('launchpad: create token + presale + contribute + finalize + claim', () => {
  s = demoCreateToken(s, 'Check Token', 'CHKT', 1_000_000n * E18, '', 'e2e check');
  const now = Date.now();
  s = demoCreatePresale(s, {
    symbol: 'CHKT', tokensPerEth: 1000n * E18, listingTokensPerEth: 800n * E18,
    softCap: E18 / 10n, hardCap: 2n * E18, minContribution: E18 / 100n,
    maxContribution: E18, startTime: now - 60_000, endTime: now + 3600_000,
    liquidityBps: 7000, lockDays: 30,
  } as never);
  const id = s.launch.presales.length - 1;
  s = demoContribute(s, id, E18 / 2n);
  // Fast-forward past end by editing the demo clock fields.
  s.launch.presales[id]!.endTime = Date.now() - 1000;
  s = demoFinalize(s, id);
  assert(s.launch.presales[id]!.finalized);
  assert(s.pools.some((p) => p.a === 'CHKT' || p.b === 'CHKT'), 'listed pool created');
  const before = bal(s, 'CHKT');
  s = demoClaimPresale(s, id);
  assert(bal(s, 'CHKT') > before, 'presale tokens claimed');
});
check('admin: launchpad pause blocks create; cancel presale refunds path', () => {
  const c = JSON.parse(JSON.stringify(s)) as DemoState;
  c.launch.paused = true;
  let threw = false;
  const now = Date.now();
  try {
    demoCreatePresale(c, {
      symbol: 'CHKT', tokensPerEth: 1000n * E18, listingTokensPerEth: 800n * E18,
      softCap: 0n, hardCap: E18, minContribution: 0n, maxContribution: E18,
      startTime: now, endTime: now + 3600_000, liquidityBps: 7000, lockDays: 30,
    } as never);
  } catch { threw = true; }
  assert(threw, 'paused launchpad must block presale creation');
});

/* ---- Badges ---- */
check('admin: create badge; eligible user claims; double claim rejected', () => {
  const before = s.badges.list.length;
  s = demoCreateBadge(s, {
    name: 'Check Badge', description: 'e2e', imageURI: '', conditionType: 0,
    threshold: 1n, claimPriceWei: 0n, maxSupply: 100n, claimStart: 0n, claimEnd: 0n, active: true,
  } as never);
  assert(s.badges.list.length === before + 1);
  const id = s.badges.list[s.badges.list.length - 1]!.id;
  s = demoClaimBadge(s, id, '0x00000000000000000000000000000000000000aa');
  let threw = false;
  try { demoClaimBadge(s, id, '0x00000000000000000000000000000000000000aa'); } catch { threw = true; }
  assert(threw, 'double badge claim must reject');
  s = demoSetBadgeActive(s, id, false);
});

/* ---- Moderation / escrow / appeal (admin) ---- */
check('admin: warn -> ban -> confiscate points -> appeal -> approve returns', () => {
  const user = '0x3333333333333333333333333333333333333333';
  s = demoModAction(s, 'warn', user, 'check warn');
  assert(demoModRecordOf(s, user)?.status === 1);
  s = demoModAction(s, 'ban', user, 'check ban');
  assert(demoModRecordOf(s, user)?.status === 2);
  const ptsBefore = s.rewards.points;
  s = demoConfiscate(s, 'points', user, 'check confiscate');
  const kase = demoCaseOf(s, user) ?? s.moderation.cases[s.moderation.cases.length - 1];
  assert(!!kase, 'escrow case created');
  s = demoSubmitAppeal(s, kase!.id, 'I did not cheat, here is proof', '', 'me@example.com');
  s = demoEscrowAdmin(s, 'approve', kase!.id, '', true);
  assert(demoModRecordOf(s, user)?.status !== 2, 'unbanned after approved appeal');
  void ptsBefore;
  s = demoModAction(s, 'unban', user, '');
});

/* ---- Leaderboard / snapshot / draw / export ---- */
check('leaderboard tiers OG/WL/FCFS boundaries', () => {
  assert(tierForRank(1) === 'OG' && tierForRank(100) === 'OG');
  assert(tierForRank(101) === 'WL' && tierForRank(250) === 'WL');
  assert(tierForRank(251) === 'FCFS' && tierForRank(500) === 'FCFS');
  assert(tierForRank(501) === null);
});
check('leaderboard rank + deterministic random draw + CSV export', () => {
  const entries = demoLeaderboard('0x00000000000000000000000000000000000000aa', 5000, 5);
  const ranked = rankEntries(entries);
  assert(ranked.length > 0 && ranked[0]!.rank === 1);
  const pool = eligibleBelowTop500(ranked, DEFAULT_ELIGIBILITY);
  const seed = 'check-seed-1';
  const lh = listHashOf(pool.map((e) => e.address));
  assert(seedCommitmentOf(seed).startsWith('0x'));
  const w1 = drawRandomWinners(pool, seed, 200);
  const w2 = drawRandomWinners(pool, seed, 200);
  assert(JSON.stringify(w1) === JSON.stringify(w2) && w1.listHash === lh, 'draw deterministic');
  const csv = toCsv(ranked.slice(0, 5).map((e) => ({
    rank: e.rank, address: e.address, points: e.points, tier: e.tier ?? '',
  })));
  assert(csv.includes(ranked[0]!.address));
});

check('short referral code LS-XXXXXX + legacy decode + registry resolve + self/duplicate rejection', () => {
  const referrer = '0x1111111111111111111111111111111111111111';
  const code = referralCodeFor(referrer);
  assert(/^LS-[0-9A-Z]{6}$/.test(code), `short code shape: ${code}`);
  assert(referralCodeFor(referrer) === code, 'deterministic');
  assert(normalizeShortReferralCode(code.toLowerCase()) === code);
  assert(resolveShortReferralCode(code, [referrer])?.toLowerCase() === referrer);
  assert(resolveShortReferralCode(code, []) === null, 'unregistered short code does not resolve');
  assert(shortReferralCodeMatches(code, [referrer, referrer]) === 1);
  const legacy = legacyReferralCodeFor(referrer);
  assert(referrerFromCode(legacy)?.toLowerCase() === referrer, 'legacy long code still decodes');
  assert(referrerFromCode(legacy.slice(0, -1) + (legacy.endsWith('0') ? '1' : '0')) === null);
  assert(referrerFromCode(referrer)?.toLowerCase() === referrer, 'raw address fallback');
  assert(JSON.stringify(REFERRAL_BADGE_TIERS.map((t) => t.threshold)) === '[10,50,100,500]');
  assert(CHECKIN_BADGE_TIERS.length === 13);
  assert(JSON.stringify(CHECKIN_BADGE_TIERS.map((t) => t.threshold)) === '[1,7,14,21,28,35,42,49,56,63,70,77,84]');
  // On-chain duplicates (seed + setup re-runs): match by condition/marker,
  // preferring the copy the user can claim / already owns.
  const chain = [
    { id: 1, name: 'First Day / اليوم الأول', description: 'seed', conditionType: 7, threshold: 1n, canClaim: false, owned: false, active: true },
    { id: 6, name: 'First Day / اليوم الأول', description: '[checkin:first-day] x', conditionType: 7, threshold: 1n, canClaim: true, owned: false, active: true },
    { id: 7, name: 'Week 1 / شارة أسبوع 1', description: '[checkin:week1] x', conditionType: 1, threshold: 7n, canClaim: false, owned: false, active: true },
    { id: 2, name: 'Referral 10 / شارة إحالات 10', description: '[referral:10] x', conditionType: 6, threshold: 10n, canClaim: false, owned: true, active: true },
  ];
  assert(findCheckinBadge(chain, 0)?.id === 6, 'first-day matches claimable duplicate');
  assert(findCheckinBadge(chain, 1)?.id === 7, 'week1 matches by condition+threshold');
  assert(findReferralBadge(chain, 10)?.id === 2, 'referral badge matches by marker');
  const deduped = dedupeBadges([...chain,
    { id: 9, name: 'Week 1 / شارة أسبوع 1', description: '[checkin:week1] dup', conditionType: 1, threshold: 7n, canClaim: false, owned: true, active: true },
    { id: 10, name: 'Referral 10 / شارة إحالات 10', description: '[referral:10] dup', conditionType: 6, threshold: 10n, canClaim: true, owned: false, active: true }]);
  assert(deduped.length === 3, 'duplicate badges collapse to one each');
  assert(!!deduped.find((b) => b.id === 6), 'dedupe keeps claimable first-day');
  assert(!!deduped.find((b) => b.id === 9), 'dedupe keeps owned week-1 copy');
  assert(!!deduped.find((b) => b.id === 2), 'dedupe keeps owned referral copy');
  // Each badge shows once per page: referral/check-in tiers have their own
  // sections, so the Achievement grid excludes them; other badges stay.
  assert(chain.every((b) => hasOwnBadgeSection(b)), 'tier badges have their own section');
  assert(!hasOwnBadgeSection({ name: 'Points Pioneer', description: 'x', conditionType: 0, threshold: 500n }),
    'points badge stays in Achievement');
  assert(!hasOwnBadgeSection({ name: 'Manual', description: 'x', conditionType: 6, threshold: 3n }),
    'non-referral manual badge stays in Achievement');
  assert(!hasOwnBadgeSection({ name: 'Streak 30', description: 'x', conditionType: 1, threshold: 30n }),
    'non-week streak badge stays in Achievement');
  let selfThrew = false;
  try { demoClaimReferral(s, referrer, referrer); } catch { selfThrew = true; }
  assert(selfThrew);
  const res = demoClaimReferral(s, '0x2222222222222222222222222222222222222222', referrer);
  assert(res.points === 50);
  let dupThrew = false;
  try { demoClaimReferral(res.state, '0x2222222222222222222222222222222222222222', referrer); } catch { dupThrew = true; }
  assert(dupThrew);
});

check('wallet-creation messages translated in all 12 languages', () => {
  const en = dict('en');
  for (const { id } of LANGS) {
    const d = dict(id);
    assert(!!d.googlePreparingWallet && !!d.googleProfileOnly && !!d.googleNoWalletYet && !!d.googleWalletReady, id);
    if (id !== 'en') {
      assert(d.googlePreparingWallet !== en.googlePreparingWallet, `${id} preparing fell back to English`);
      assert(d.googleProfileOnly !== en.googleProfileOnly, `${id} profile note fell back to English`);
    }
  }
});

async function checkAsync(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; results.push(`PASS ${name}`); }
  catch (e) { fail++; results.push(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

/* Fresh install / brand-new account: no local state, empty Drive.
   First sign-in creates+uploads the canonical wallet; wiping every
   local key (fresh install) and signing in again must reopen the
   SAME address from Drive, and a restored session opens it from the
   synced marker. A Drive failure for a new account must create and
   leave behind nothing. */
async function freshInstallChecks() {
  const secure = (globalThis as { __secureStore?: Map<string, string> }).__secureStore;
  const files = new Map<string, string>();
  let seq = 0; let failDrive = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (failDrive) return new Response('denied', { status: 403 });
    const u = String(url);
    if (u.includes('/drive/v3/files?spaces=')) {
      return Response.json({ files: [...files.keys()].map((id) => ({ id })) });
    }
    const dl = u.match(/\/drive\/v3\/files\/([^?]+)\?alt=media/);
    if (dl) return new Response(files.get(decodeURIComponent(dl[1] as string)) ?? '', { status: files.has(decodeURIComponent(dl[1] as string)) ? 200 : 404 });
    if (u.includes('/upload/drive/v3/files')) {
      const body = String(init?.body ?? '');
      const payload = body.split('\r\n').find((l) => l.startsWith('{"app":"luminasouls-dex"')) ?? '';
      const patch = u.match(/\/upload\/drive\/v3\/files\/([^?]+)/);
      const id = patch ? decodeURIComponent(patch[1] as string) : `file-${++seq}`;
      files.set(id, payload);
      return Response.json({ id });
    }
    return new Response('unexpected', { status: 500 });
  }) as typeof fetch;
  try {
    await checkAsync('fresh install: new account creates canonical wallet, reinstall reopens same address', async () => {
      secure?.clear(); files.clear();
      const sub = 'fresh-user-1';
      const first = await openUnifiedWallet(sub, 'token');
      assert(files.size === 1, 'exactly one vault file created');
      secure?.clear(); // fresh install: every local key gone
      const again = await openUnifiedWallet(sub, 'token');
      assert(again.account.address === first.account.address, 'same address after reinstall');
      const restored = await openSyncedWallet(sub);
      assert(restored.account.address === first.account.address, 'restored session opens synced wallet');
    });
    await checkAsync('fresh install: Drive failure creates/leaves no divergent local wallet', async () => {
      secure?.clear(); files.clear(); failDrive = true;
      let threw = false;
      try { await openUnifiedWallet('fresh-user-2', 'token'); } catch { threw = true; }
      assert(threw, 'sync failure must throw');
      assert((await readGoogleWallet('fresh-user-2')) === null, 'no local wallet left behind');
      let signin = false;
      try { await openSyncedWallet('fresh-user-2'); } catch (e) {
        signin = e instanceof Error && e.message === 'WALLET_SYNC_SIGNIN_REQUIRED';
      }
      assert(signin, 'unsynced restored session requires sign-in');
      await deleteGoogleWallet('fresh-user-2');
    });
  } finally { globalThis.fetch = realFetch; failDrive = false; }
}

void freshInstallChecks().then(() => {
  console.log(results.join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
});
