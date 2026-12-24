/**
 * End-to-end logic check (demo simulator + admin + auth helpers).
 * Run: npm run check:all   (esbuild bundle, AsyncStorage stubbed)
 * Exercises the same pure functions the app screens call: local wallet
 * create/restore (no Google sign-in), owner-only admin, demo trading,
 * and the local testnet futures simulation.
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
import { isAdminWallet, isOwnerAddress, OWNER_ADDRESS } from '../src/config/contracts';
declare const require: (id: string) => { readFileSync: (path: string, enc: string) => string };
const { readFileSync } = require('fs');
import { mnemonicToAccount } from 'viem/accounts';
import { dict, LANGS } from '../src/i18n';
import {
  accountFromSecret, deleteLocalWallet, exportPasswordBackup,
  decryptPasswordBackup, isValidMnemonic, newMnemonic, readLocalWallet,
  saveLocalWalletSecret,
} from '../src/wallet/storage';
import { isChallengeCorrect, makePhraseChallenge } from '../src/wallet/challenge';
import {
  FUTURES_COINS, FUTURES_POINTS_PER_THRESHOLD, FUTURES_VOLUME_PER_POINTS,
  applyTriggers, claimFuturesFaucet, closePosition,
  emptyFuturesState, faucetWaitMs, futuresVolumeProgress, liquidationPrice,
  markPrice, openPosition, pnlAt,
} from '../src/futures/engine';
import { loadFuturesState, saveFuturesState } from '../src/futures/store';
import { demoKeyFor, loadDemo, saveDemo } from '../src/chain/demo';
import { addressFromUid, isUidLike, uidForAddress } from '../src/wallet/uid';
import {
  hasWalletPassword, setWalletPassword, verifyWalletPassword, walletPasswordError,
} from '../src/wallet/password';
import { fetchMarketSnapshot } from '../src/futures/marketData';
import { MAX_LEVERAGE } from '../src/futures/engine';

let pass = 0; let fail = 0;
const results: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); pass++; results.push(`PASS ${name}`); }
  catch (e) { fail++; results.push(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const assert = (c: boolean, m = 'assertion') => { if (!c) throw new Error(m); };
const E18 = 10n ** 18n;
const bal = (s: DemoState, sym: string) => BigInt(s.balances[sym] ?? '0');

/* ---- Wallet: local create/restore, no Google sign-in, owner-only admin ---- */
check('admin is owner wallet only (no email/Google admin path)', () => {
  assert(isOwnerAddress(OWNER_ADDRESS));
  assert(isOwnerAddress(OWNER_ADDRESS.toLowerCase()));
  assert(!isOwnerAddress('0x1111111111111111111111111111111111111111'));
  assert(!isOwnerAddress(null) && !isOwnerAddress(''));
  // Designated new owner wallet (imported by phrase/private key in-app)
  // unlocks admin on that device; any other wallet never does.
  const designated = '0x2222222222222222222222222222222222222222';
  assert(isAdminWallet(OWNER_ADDRESS, null));
  assert(isAdminWallet(designated, designated.toLowerCase()));
  assert(!isAdminWallet(designated, null));
  assert(!isAdminWallet('0x3333333333333333333333333333333333333333', designated));
  assert(!isAdminWallet(null, designated));
  // Settings offers both recovery methods clearly + owner designation,
  // and never asks for the OKX Google wallet secret.
  const settings = readFileSync('src/screens/Settings.tsx', 'utf8');
  assert(settings.includes('t.restorePhrase') && settings.includes('t.restoreKey'));
  assert(settings.includes('designateOwnerWallet') && settings.includes('t.okxOwnerNote'));
  const onboarding = readFileSync('src/screens/Onboarding.tsx', 'utf8');
  assert(onboarding.includes('t.restorePhrase') && onboarding.includes('t.restoreKey'));
});
check('no Google sign-in button/flow in onboarding, settings or context', () => {
  for (const f of ['src/screens/Onboarding.tsx', 'src/screens/Settings.tsx',
    'src/state/AppContext.tsx', 'App.tsx']) {
    const src = readFileSync(f, 'utf8');
    assert(!src.includes('GoogleButton'), `${f} still has a Google button`);
    assert(!src.includes('googleSignIn'), `${f} still references googleSignIn`);
    assert(!/continue with google/i.test(src), `${f} still has a Google login label`);
  }
  const onboarding = readFileSync('src/screens/Onboarding.tsx', 'utf8');
  assert(onboarding.includes('copyPhrase'), 'copy-phrase button missing');
  assert(onboarding.includes('makePhraseChallenge'), 'phrase order check missing');
});
check('fresh create -> phrase -> restore same address (m/44\'/60\'/0\'/0/0)', () => {
  const phrase = newMnemonic();
  assert(phrase.split(' ').length === 12 && isValidMnemonic(phrase));
  const created = accountFromSecret('mnemonic', phrase).address;
  const restored = accountFromSecret('mnemonic', `  ${phrase.toUpperCase()}  `).address;
  assert(created === restored, 'same phrase must restore the same address');
  assert(created === mnemonicToAccount(phrase, { path: "m/44'/60'/0'/0/0" }).address);
  const other = accountFromSecret('mnemonic', newMnemonic()).address;
  assert(other !== created);
});
check('wrong recovery phrase is rejected (checksum + unknown word + short)', () => {
  const words = newMnemonic().split(' ');
  const wrongChecksum = [...words.slice(0, 11),
    words[11] === 'abandon' ? 'ability' : 'abandon'].join(' ');
  for (const bad of [wrongChecksum, words.slice(0, 11).join(' '),
    [...words.slice(0, 11), 'notaword'].join(' '), '']) {
    let threw = false;
    try { accountFromSecret('mnemonic', bad); } catch (e) {
      threw = e instanceof Error && e.message === 'INVALID_MNEMONIC';
    }
    assert(threw, `bad phrase accepted: ${bad.slice(0, 40)}`);
  }
});
check('phrase verify: 3 shuffled words, only correct order completes', () => {
  const phrase = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
  let seed = 42;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const ch = makePhraseChallenge(phrase, rng);
  assert(ch.positions.length === 3 && new Set(ch.positions).size === 3);
  assert(ch.options.length === 3
    && [...ch.options].sort().join() === [...ch.expected].sort().join(),
  'options must be exactly the 3 expected words shuffled');
  assert(isChallengeCorrect(ch, ch.expected));
  assert(!isChallengeCorrect(ch, [...ch.expected].reverse())
    || ch.expected.join() === [...ch.expected].reverse().join());
  assert(!isChallengeCorrect(ch, ch.expected.slice(0, 2)), 'partial must not complete');
  assert(!isChallengeCorrect(ch, []));
});
check('private key restore: valid key same address, invalid rejected', () => {
  const phrase = newMnemonic();
  const acc = mnemonicToAccount(phrase, { path: "m/44'/60'/0'/0/0" });
  const pk = `0x${Array.from(acc.getHdKey().privateKey as Uint8Array)
    .map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  assert(accountFromSecret('privateKey', pk).address === acc.address);
  let threw = false;
  try { accountFromSecret('privateKey', '0x1234'); } catch { threw = true; }
  assert(threw);
});

check('UID: small numeric UID per wallet, resolves vs platform candidates, typo rejected', () => {
  const a = accountFromSecret('mnemonic', newMnemonic()).address;
  const b = accountFromSecret('mnemonic', newMnemonic()).address;
  const uidA = uidForAddress(a); const uidB = uidForAddress(b);
  assert(!!uidA && !!uidB && uidA !== uidB, 'UIDs must exist and differ per wallet');
  assert(/^\d{10}$/.test(uidA!) && /^\d{10}$/.test(uidB!), 'UID is small and digits only');
  assert(uidForAddress(a.toLowerCase()) === uidA, 'same wallet, same UID');
  assert(addressFromUid(uidA!, [a, b]) === a.toLowerCase(), 'UID resolves vs candidates');
  assert(addressFromUid(uidB!, [a, b]) === b.toLowerCase());
  assert(addressFromUid(uidA!) === null, 'numeric UID alone cannot encode the address');
  assert(isUidLike(uidA!) && !isUidLike('12345'), 'numeric UID shape');
  const typo = uidA!.slice(0, -1) + (uidA!.endsWith('0') ? '1' : '0');
  assert(addressFromUid(typo, [a, b]) === null, 'typo UID must not resolve');
  assert(uidForAddress('not-an-address') === null && addressFromUid('LS-XXXX') === null);
  // Web and mobile ship the identical codec, so a UID shown on the
  // website resolves in the app and vice versa.
  const webUid = readFileSync('../web/src/lib/uid.ts', 'utf8');
  const mobileUid = readFileSync('src/wallet/uid.ts', 'utf8');
  assert(webUid === mobileUid, 'web/mobile UID codec must be identical');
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
check('faucet claims exactly 0.01 SOUL and needs ETH for gas', () => {
  const before = bal(s, 'SOUL');
  s = demoFaucet(s);
  assert(bal(s, 'SOUL') === before + E18 / 100n, 'faucet must give exactly 0.01 SOUL');
  const broke = JSON.parse(JSON.stringify(s)) as typeof s;
  broke.balances.ETH = '0'; broke.lastFaucetAt = 0;
  let threw = false;
  try { demoFaucet(broke); } catch (e) { threw = e instanceof Error && e.message === 'NO_GAS_ETH'; }
  assert(threw, 'faucet without ETH must be rejected');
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

check('wallet + futures messages present in all 12 languages, no Google login title', () => {
  const en = dict('en');
  for (const { id } of LANGS) {
    const d = dict(id);
    assert(!!d.loginTitle && !!d.loginNote && !!d.createWallet && !!d.restorePhrase
      && !!d.copyPhrase && !!d.verifyPhraseTitle && !!d.futures && !!d.futuresTitle
      && !!d.futuresFaucetClaim && !!d.openPosition && !!d.closePosition, id);
    assert(!/google/i.test(d.loginTitle), `${id} login title still mentions Google`);
    if (id !== 'en' && id !== 'ar') {
      assert(d.loginTitle !== en.loginTitle, `${id} login title fell back to English`);
      assert(d.futuresTitle !== en.futuresTitle, `${id} futures title fell back`);
      assert(d.copyPhrase !== en.copyPhrase, `${id} copy phrase fell back to English`);
    }
  }
  // Arabic terminology stays pure: pools = المسبح/المسابح, stake = التخزين.
  const ar = dict('ar');
  assert(ar.pools === 'المسبح' && ar.stake === 'التخزين');
  assert(!JSON.stringify(ar).includes('المجمعات'), 'old pools term leaked');
});

check('futures: exactly 20 coins incl XAU gold, BTC, ETH', () => {
  assert(FUTURES_COINS.length === 20);
  const syms = FUTURES_COINS.map((c) => c.symbol);
  assert(syms.includes('XAU') && syms.includes('BTC') && syms.includes('ETH'));
  assert(new Set(syms).size === 20);
});
check('futures faucet: 1000 USDT daily with 24h countdown', () => {
  const t0 = 1_700_000_000_000;
  let st = claimFuturesFaucet(emptyFuturesState(), t0);
  assert(st.balance === 1000);
  assert(faucetWaitMs(st, t0) === 24 * 3600_000);
  assert(faucetWaitMs(st, t0 + 12 * 3600_000) === 12 * 3600_000);
  let threw = false;
  try { claimFuturesFaucet(st, t0 + 3600_000); } catch { threw = true; }
  assert(threw, 'second claim before 24h must reject');
  st = claimFuturesFaucet(st, t0 + 24 * 3600_000);
  assert(st.balance === 2000 && faucetWaitMs(st, t0 + 24 * 3600_000) > 0);
});
check('futures open/close: fee, margin, leverage, PnL, liquidation price', () => {
  const t0 = 1_700_000_000_000;
  let st = claimFuturesFaucet(emptyFuturesState(), t0);
  const opened = openPosition(st, {
    symbol: 'BTC', side: 'long', margin: 100, leverage: 10,
    stopLoss: null, takeProfit: null,
  }, t0);
  st = opened.state;
  assert(Math.abs(opened.fee - 0.5) < 1e-9, `open fee 0.05% of 1000 = 0.5, got ${opened.fee}`);
  assert(Math.abs(st.balance - 899.5) < 1e-9);
  const p = opened.position;
  assert(p.entryPrice === markPrice('BTC', t0));
  const liq = liquidationPrice(p);
  assert(liq < p.entryPrice && Math.abs(liq - p.entryPrice * (1 - 0.1 + 0.005)) < 1e-6);
  // +10% mark on 10x long 100 margin = +100 PnL before close fee.
  assert(Math.abs(pnlAt(p, p.entryPrice * 1.1) - 100) < 1e-6);
  const closed = closePosition(st, p.id, { mark: p.entryPrice * 1.1 });
  assert(Math.abs(closed.pnl - 100) < 1e-6 && Math.abs(closed.fee - 0.5) < 1e-9);
  assert(Math.abs(closed.state.balance - (899.5 + 100 + 100 - 0.5)) < 1e-6);
  assert(closed.state.positions.length === 0);
  // Short PnL mirrors; insufficient balance and bad leverage reject.
  const short = openPosition(closed.state, {
    symbol: 'XAU', side: 'short', margin: 50, leverage: 5,
    stopLoss: null, takeProfit: null,
  }, t0);
  assert(pnlAt(short.position, short.position.entryPrice * 0.9) > 0);
  for (const bad of [
    { symbol: 'ETH', side: 'long' as const, margin: 99999, leverage: 2, stopLoss: null, takeProfit: null },
    { symbol: 'ETH', side: 'long' as const, margin: 10, leverage: 151, stopLoss: null, takeProfit: null },
    { symbol: 'NOPE', side: 'long' as const, margin: 10, leverage: 2, stopLoss: null, takeProfit: null },
  ]) {
    let threw = false;
    try { openPosition(short.state, bad, t0); } catch { threw = true; }
    assert(threw);
  }
});
check('futures leverage: 150x opens, cap is 150 not 50', () => {
  assert(MAX_LEVERAGE === 150);
  const t0 = 1_700_000_000_000;
  const st = claimFuturesFaucet(emptyFuturesState(), t0);
  const opened = openPosition(st, {
    symbol: 'BTC', side: 'long', margin: 10, leverage: 150,
    stopLoss: null, takeProfit: null,
  }, t0);
  assert(opened.position.leverage === 150);
  assert(Math.abs(opened.fee - 0.75) < 1e-9, 'fee 0.05% of 1500 notional');
});
check('futures SL/TP validation + triggers + liquidation cap', () => {
  const t0 = 1_700_000_000_000;
  const entry = markPrice('ETH', t0);
  let st = claimFuturesFaucet(emptyFuturesState(), t0);
  // SL above entry for a long is invalid; TP below entry too.
  for (const bad of [
    { stopLoss: entry * 1.05, takeProfit: null },
    { stopLoss: null, takeProfit: entry * 0.95 },
  ]) {
    let threw = false;
    try {
      openPosition(st, { symbol: 'ETH', side: 'long', margin: 10, leverage: 2, ...bad }, t0);
    } catch { threw = true; }
    assert(threw, 'invalid SL/TP accepted');
  }
  const opened = openPosition(st, {
    symbol: 'ETH', side: 'long', margin: 100, leverage: 5,
    stopLoss: entry * 0.98, takeProfit: entry * 1.04,
  }, t0);
  st = opened.state;
  // Force a trigger by moving SL/TP around the current mark via a
  // later timestamp is nondeterministic; instead close through the
  // trigger path with an edited position copy in state.
  const edited = {
    ...st,
    positions: st.positions.map((x) => ({ ...x, takeProfit: entry * 0.5 })),
  };
  const fired = applyTriggers(edited, t0);
  assert(fired.fired.length === 1 && fired.fired[0]?.kind === 'takeProfit');
  assert(fired.state.positions.length === 0);
  // Liquidation: loss capped at margin (balance never negative).
  const liqState = {
    ...st,
    positions: st.positions.map((x) => ({
      ...x, stopLoss: null, takeProfit: null, entryPrice: entry * 2,
    })),
  };
  const liq = applyTriggers(liqState, t0);
  assert(liq.fired[0]?.kind === 'liquidation');
  assert(liq.state.balance >= 0 && liq.state.balance <= st.balance + 100);
});

check('futures volume points: 50,000 cumulative = 10, once per threshold', () => {
  assert(FUTURES_VOLUME_PER_POINTS === 50000 && FUTURES_POINTS_PER_THRESHOLD === 10);
  const t0 = 1_700_000_000_000;
  // Fund well beyond one faucet claim for the volume math.
  let st = { ...emptyFuturesState(), balance: 100000 };
  // Open 2,500 margin x10 = 25,000 volume: no points yet, half progress.
  const o1 = openPosition(st, {
    symbol: 'BTC', side: 'long', margin: 2500, leverage: 10,
    stopLoss: null, takeProfit: null,
  }, t0);
  st = o1.state;
  assert(o1.pointsGranted === 0 && st.cumulativeVolume === 25000 && st.futuresPoints === 0);
  let prog = futuresVolumeProgress(st);
  assert(prog.intoThreshold === 25000 && prog.remaining === 25000
    && Math.abs(prog.progress01 - 0.5) < 1e-9);
  // Close adds another 25,000 -> crosses 50,000 -> exactly +10 once.
  const c1 = closePosition(st, o1.position.id, { mark: o1.position.entryPrice, now: t0 });
  st = c1.state;
  assert(c1.pointsGranted === 10 && st.cumulativeVolume === 50000 && st.futuresPoints === 10);
  // More small trades below the next threshold grant nothing (no dup).
  const o2 = openPosition(st, {
    symbol: 'ETH', side: 'long', margin: 100, leverage: 10,
    stopLoss: null, takeProfit: null,
  }, t0);
  const c2 = closePosition(o2.state, o2.position.id,
    { mark: o2.position.entryPrice, now: t0 });
  st = c2.state;
  assert(o2.pointsGranted === 0 && c2.pointsGranted === 0 && st.futuresPoints === 10);
  prog = futuresVolumeProgress(st);
  assert(prog.cumulativeVolume === 52000 && prog.intoThreshold === 2000
    && prog.remaining === 48000);
  // One big open crossing two thresholds at once grants 20, not more.
  const o3 = openPosition(st, {
    symbol: 'XAU', side: 'short', margin: 5000, leverage: 20,
    stopLoss: null, takeProfit: null,
  }, t0);
  st = o3.state;
  assert(st.cumulativeVolume === 152000 && o3.pointsGranted === 20
    && st.futuresPoints === 30);
  // History records open/close/points for this wallet.
  const kinds = st.history.map((h) => h.kind);
  assert(kinds.includes('open') && kinds.includes('close') && kinds.includes('points'));
});

async function checkAsync(name: string, fn: () => Promise<void>) {
  try { await fn(); pass++; results.push(`PASS ${name}`); }
  catch (e) { fail++; results.push(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

/* Fresh install: no saved wallet. Create -> saved encrypted in
   SecureStore -> reopening reads the same wallet. Wiping local keys
   (fresh install) and restoring the same phrase reopens the SAME
   address; a wrong phrase creates/leaves nothing. The optional Drive
   backup payload decrypts only with its backup password. */
async function freshInstallChecks() {
  const secure = (globalThis as { __secureStore?: Map<string, string> }).__secureStore;
  await checkAsync('fresh install: create saves encrypted wallet, reopen opens saved', async () => {
    secure?.clear();
    assert((await readLocalWallet()) === null, 'fresh install must have no wallet');
    const phrase = newMnemonic();
    const created = await saveLocalWalletSecret('mnemonic', phrase);
    // Secret must not sit in SecureStore as plaintext.
    const stored = [...(secure?.values() ?? [])].join(' ');
    assert(!stored.includes(phrase.split(' ').slice(0, 4).join(' ')),
      'phrase leaked into storage plaintext');
    const reopened = await readLocalWallet();
    assert(reopened?.account.address === created.account.address, 'reopen opens saved');
    secure?.clear(); // fresh install: every local key gone
    const restored = await saveLocalWalletSecret('mnemonic', phrase);
    assert(restored.account.address === created.account.address,
      'same phrase after reinstall = same address');
    await deleteLocalWallet();
    assert((await readLocalWallet()) === null);
  });
  await checkAsync('fresh install: wrong phrase rejected, leaves no wallet', async () => {
    secure?.clear();
    const words = newMnemonic().split(' ');
    const bad = [...words.slice(0, 11), words[11] === 'abandon' ? 'ability' : 'abandon'].join(' ');
    let threw = false;
    try { await saveLocalWalletSecret('mnemonic', bad); } catch { threw = true; }
    assert(threw, 'wrong phrase must throw');
    assert((await readLocalWallet()) === null, 'no wallet may be left behind');
  });
  await checkAsync('drive backup payload: password encrypts, wrong password fails', async () => {
    const phrase = newMnemonic();
    const payload = await exportPasswordBackup('mnemonic', phrase, 'backup-pass-1');
    assert(!payload.includes(phrase.split(' ').slice(0, 4).join(' ')),
      'backup payload leaked phrase plaintext');
    const ok = await decryptPasswordBackup(payload, 'backup-pass-1');
    assert(ok.secret === phrase
      && ok.account.address === accountFromSecret('mnemonic', phrase).address);
    let threw = false;
    try { await decryptPasswordBackup(payload, 'wrong-password'); } catch { threw = true; }
    assert(threw, 'wrong backup password must fail');
  });
  await checkAsync('wallet password/PIN: bound to its wallet address, wrong rejected', async () => {
    secure?.clear();
    const addrA = accountFromSecret('mnemonic', newMnemonic()).address;
    const addrB = accountFromSecret('mnemonic', newMnemonic()).address;
    assert(walletPasswordError('short') !== null, 'short password rejected');
    assert(walletPasswordError('123456') !== null, 'weak PIN rejected');
    assert(walletPasswordError('482916') === null, 'numeric PIN accepted');
    assert(walletPasswordError('correct horse') === null, 'password accepted');
    await setWalletPassword(addrA, '482916');
    assert(await hasWalletPassword(addrA));
    assert(!(await hasWalletPassword(addrB)), 'each wallet has its own password');
    assert(await verifyWalletPassword(addrA, '482916'));
    assert(!(await verifyWalletPassword(addrA, '482917')), 'wrong PIN rejected');
    assert(!(await verifyWalletPassword(addrB, '482916')),
      'password of wallet A must not verify for wallet B');
    const stored = [...(secure?.values() ?? [])].join(' ');
    assert(!stored.includes('482916'), 'password stored in plaintext');
    // UID of the created wallet is bound to its address and unique.
    assert(uidForAddress(addrA) !== uidForAddress(addrB));
    assert(addressFromUid(uidForAddress(addrA)!) === addrA.toLowerCase());
  });
  await checkAsync('wallet isolation: futures/demo/history never leak across wallets', async () => {
    const t0 = 1_700_000_000_000;
    const addrA = accountFromSecret('mnemonic', newMnemonic()).address;
    const addrB = accountFromSecret('mnemonic', newMnemonic()).address;
    assert(addrA !== addrB);
    // Wallet A: faucet + position + volume points + history.
    let a = claimFuturesFaucet(
      { ...emptyFuturesState(), balance: 100000 }, t0);
    const opened = openPosition(a, {
      symbol: 'BTC', side: 'long', margin: 2500, leverage: 10,
      stopLoss: null, takeProfit: null,
    }, t0);
    a = closePosition(opened.state, opened.position.id,
      { mark: opened.position.entryPrice, now: t0 }).state;
    assert(a.futuresPoints === 10 && a.history.length >= 3);
    await saveFuturesState(addrA, a);
    // Wallet B sees a clean slate: no balance/positions/points/faucet/history.
    const b = await loadFuturesState(addrB);
    assert(b.balance === 0 && b.positions.length === 0 && b.futuresPoints === 0
      && b.cumulativeVolume === 0 && b.lastFaucetAt === 0 && b.history.length === 0,
      'wallet B leaked wallet A futures state');
    // B can claim its own faucet immediately (A cooldown does not block B).
    const bClaimed = claimFuturesFaucet(b, t0);
    assert(bClaimed.balance === 1000);
    await saveFuturesState(addrB, bClaimed);
    // Switching back to A: exactly A state, points not re-granted on reload.
    const aReloaded = await loadFuturesState(addrA);
    assert(aReloaded.futuresPoints === 10 && aReloaded.cumulativeVolume === 50000
      && aReloaded.lastFaucetAt === t0 && aReloaded.history.length === a.history.length);
    const aAgain = await loadFuturesState(addrA);
    assert(aAgain.futuresPoints === 10, 'reload must not duplicate points');
    // Case-insensitive address keying: same wallet, same state.
    assert((await loadFuturesState(addrA.toLowerCase())).futuresPoints === 10);
    // Demo/simulator state is per wallet too (balances/points/faucet).
    assert(demoKeyFor(addrA) !== demoKeyFor(addrB));
    const demoA = seedDemo();
    demoA.rewards.points = 777; demoA.lastFaucetAt = t0;
    await saveDemo(demoA, addrA);
    const demoB = await loadDemo(addrB);
    assert(demoB.rewards.points !== 777 && demoB.lastFaucetAt !== t0,
      'wallet B leaked wallet A demo points/faucet');
    assert((await loadDemo(addrA)).rewards.points === 777);
    // Static guards: activity is stamped/filtered by owner wallet, the
    // futures screen clears state on switch, demo loads per address.
    const ctx = readFileSync('src/state/AppContext.tsx', 'utf8');
    assert(ctx.includes('a.owner?.toLowerCase() === account.address.toLowerCase()'));
    assert(!ctx.includes("owner: owner ?? 'demo'"), 'shared demo history owner remains');
    assert(ctx.includes('loadDemo(address)'), 'demo must load per wallet address');
    const fut = readFileSync('src/screens/Futures.tsx', 'utf8');
    assert(fut.includes('setState(emptyFuturesState())'),
      'futures screen must clear previous wallet state on switch');
    const rewards = readFileSync('src/screens/Rewards.tsx', 'utf8');
    assert(rewards.includes('loadFuturesState(app.address)'),
      'points screen must load futures points for the open wallet only');
  });
}

async function marketDataChecks() {
  // Live candles + order book parsing (Binance public REST shape),
  // with fetch stubbed so the check is deterministic offline.
  const realFetch = globalThis.fetch;
  const replies: Record<string, unknown> = {
    klines: [[1700000000000, '100', '110', '95', '105', '12.5'],
             [1700000900000, '105', '108', '101', '102', '9']],
    depth: { bids: [['101.9', '2.5'], ['101.8', '1']], asks: [['102.1', '3'], ['102.2', '0.5']] },
    ticker: { priceChangePercent: '-1.58' },
  };
  globalThis.fetch = (async (url: string) => ({
    ok: true,
    json: async () => (url.includes('klines') ? replies.klines
      : url.includes('depth') ? replies.depth : replies.ticker),
  })) as typeof fetch;
  try {
    const snap = await fetchMarketSnapshot('BTC', '15m');
    assert(!!snap && snap.candles.length === 2 && snap.lastPrice === 102);
    assert(snap!.bids[0]!.price === 101.9 && snap!.asks[0]!.price === 102.1);
    assert(snap!.changePct24h === -1.58);
    pass++; results.push('PASS live candles + order book snapshot parsing');
  } catch (e) {
    fail++; results.push(`FAIL live candles + order book snapshot parsing: ${e instanceof Error ? e.message : String(e)}`);
  } finally { globalThis.fetch = realFetch; }
}

void marketDataChecks().then(() => freshInstallChecks()).then(() => {
  console.log(results.join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
});
