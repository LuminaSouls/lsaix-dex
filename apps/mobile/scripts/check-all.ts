/**
 * End-to-end logic check (on-chain testnet app: wallet + admin + auth
 * helpers + futures math). Run: npm run check:all (esbuild bundle,
 * AsyncStorage stubbed). Exercises the same pure functions the app
 * screens call: local wallet create/restore (no Google sign-in),
 * owner-only admin, referral codes, leaderboard draw, and the
 * LuminaFutures contract math mirrored in src/futures/math.ts.
 * There is no simulation/demo mode anymore; a static guard below
 * asserts it stays gone.
 */
import { legacyReferralCodeFor, normalizeShortReferralCode, referralCodeFor, referrerFromCode, resolveShortReferralCode, shortReferralCodeMatches, CHECKIN_BADGE_TIERS, REFERRAL_BADGE_TIERS, findCheckinBadge, findReferralBadge, dedupeBadges, hasOwnBadgeSection } from '../src/chain/referral';
import {
  rankEntries, tierForRank, drawRandomWinners,
  eligibleBelowTop500, listHashOf, seedCommitmentOf, toCsv, DEFAULT_ELIGIBILITY,
} from '../src/chain/leaderboard';
import { isAdminWallet, isOwnerAddress, OWNER_ADDRESS } from '../src/config/contracts';
declare const require: (id: string) => {
  readFileSync: (path: string, enc: string) => string;
  existsSync: (path: string) => boolean;
};
const { readFileSync, existsSync } = require('fs');
import { mnemonicToAccount } from 'viem/accounts';
import { dict, LANGS } from '../src/i18n';
import {
  accountFromSecret, deleteLocalWallet, deleteOneLocalWallet,
  exportPasswordBackup, decryptPasswordBackup, decryptAnyPasswordBackup,
  isValidMnemonic,
  listLocalWallets, newMnemonic, readLocalWallet, saveLocalWalletSecret,
  switchLocalWallet,
} from '../src/wallet/storage';
import { isChallengeCorrect, makePhraseChallenge } from '../src/wallet/challenge';
import {
  FUTURES_COINS, FUTURES_MAX_LEVERAGE, FUTURES_POINTS_PER_THRESHOLD,
  FUTURES_VOLUME_PER_POINTS, futuresFaucetWaitMs, futuresVolumeProgress,
  liquidationPrice, slTpError,
} from '../src/futures/math';
import { addressFromUid, isUidLike, uidForAddress } from '../src/wallet/uid';
import {
  hasWalletPassword, setWalletPassword, verifyWalletPassword, walletPasswordError,
} from '../src/wallet/password';
import { fetchMarketSnapshot } from '../src/futures/marketData';

let pass = 0; let fail = 0;
const results: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); pass++; results.push(`PASS ${name}`); }
  catch (e) { fail++; results.push(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const assert = (c: boolean, m = 'assertion') => { if (!c) throw new Error(m); };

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
  // Settings offers both recovery methods clearly, while the
  // owner/admin wallet section stays hidden from Settings entirely.
  const settings = readFileSync('src/screens/Settings.tsx', 'utf8');
  assert(settings.includes('t.restorePhrase') && settings.includes('t.restoreKey'));
  assert(!settings.includes('designateOwnerWallet') && !settings.includes('t.okxOwnerNote')
    && !settings.includes('t.ownerAdminTitle') && !settings.includes('app.ownerAddress'));
  // No duplicate native header above Settings (GlobalHeader + the
  // in-screen title already cover it; the extra header was a big
  // empty band at the top).
  const appTsx = readFileSync('App.tsx', 'utf8');
  assert(/name="Settings"[^>]*headerShown: false/.test(appTsx));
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

/* ---- Leaderboard / snapshot / draw / export ---- */
check('leaderboard tiers OG/WL/FCFS boundaries', () => {
  assert(tierForRank(1) === 'OG' && tierForRank(100) === 'OG');
  assert(tierForRank(101) === 'WL' && tierForRank(250) === 'WL');
  assert(tierForRank(251) === 'FCFS' && tierForRank(500) === 'FCFS');
  assert(tierForRank(501) === null);
});
check('leaderboard rank + deterministic random draw + CSV export', () => {
  // Synthetic ranked list (test fixture only): 850 holders, decaying points.
  const entries = Array.from({ length: 850 }, (_, i) => ({
    address: `0x${(i + 1).toString(16).padStart(40, '0')}`,
    points: Math.max(0, Math.round(20000 * Math.exp(-i / 230))),
    checkIns: Math.max(0, Math.round(30 * Math.exp(-i / 300))),
    banned: i === 17, escrowUnresolved: i === 42,
  }));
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
check('futures on-chain math: faucet wait, liquidation, SL/TP, volume points', () => {
  const t0 = 1_700_000_000_000;
  assert(futuresFaucetWaitMs(0, t0) === 0, 'never claimed = claimable');
  assert(futuresFaucetWaitMs(t0, t0) === 24 * 3600_000);
  assert(futuresFaucetWaitMs(t0, t0 + 12 * 3600_000) === 12 * 3600_000);
  assert(FUTURES_MAX_LEVERAGE === 150);
  const liq = liquidationPrice({ side: 'long', entryPrice: 100, leverage: 10 });
  assert(Math.abs(liq - 100 * (1 - 0.1 + 0.005)) < 1e-9, `liq ${liq}`);
  assert(liquidationPrice({ side: 'short', entryPrice: 100, leverage: 10 }) > 100);
  assert(slTpError('long', 100, 105, null) !== null, 'SL above entry invalid');
  assert(slTpError('long', 100, 95, 110) === null);
  assert(slTpError('short', 100, 95, null) !== null, 'SL below entry invalid for short');
  assert(FUTURES_VOLUME_PER_POINTS === 50000 && FUTURES_POINTS_PER_THRESHOLD === 10);
  const prog = futuresVolumeProgress(52000, 10);
  assert(prog.futuresPoints === 10 && prog.intoThreshold === 2000 && prog.remaining === 48000);
  assert(futuresVolumeProgress(152000, 0).futuresPoints === 30);
});
check('no simulation/demo mode remains in the app source', () => {
  for (const gone of ['src/chain/demo.ts', 'src/futures/engine.ts', 'src/futures/store.ts']) {
    assert(!existsSync(gone), `${gone} must stay deleted`);
  }
  for (const f of ['src/state/AppContext.tsx', 'src/screens/Futures.tsx',
    'src/screens/Rewards.tsx', 'src/components/ui.tsx']) {
    const src = readFileSync(f, 'utf8');
    assert(!/demoMode|DemoBanner|FuturesSim/.test(src), `${f} still references demo mode`);
  }
  const ctx = readFileSync('src/state/AppContext.tsx', 'utf8');
  assert(ctx.includes('a.owner?.toLowerCase() === account.address.toLowerCase()'),
    'activity stays filtered by owner wallet');
  const fut = readFileSync('src/screens/Futures.tsx', 'utf8');
  assert(fut.includes('setAcct(null); setPositions([])'),
    'futures screen clears previous wallet state on switch');
  // Drawer + hamburger pinned to the Arabic layout in every language.
  const drawer = readFileSync('src/components/Drawer.tsx', 'utf8');
  assert(!drawer.includes('rtl ?'), 'drawer layout must not flip with language');
  assert(drawer.includes("flexDirection: 'row-reverse'") && drawer.includes('right: 0'),
    'drawer stays on the right with Arabic row layout');
  // Referral code: tap copies, no copy icon, no selection/highlight,
  // and no "short code active" text.
  const ref = readFileSync('src/components/Referral.tsx', 'utf8');
  assert(!ref.includes('⧉'), 'copy icon must be gone');
  assert(ref.includes('selectable={false}'), 'referral code must not be selectable');
  assert(!ref.includes('رمزك القصير مفعّل') && !ref.includes('short code is active'),
    'code-active text must be gone');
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
    // Cross-client: a backup uploaded from the WEB app (top-level
    // address, no meta block) must restore in the mobile app — this
    // exact mismatch made site backups invisible/unreadable here.
    const webStyle = JSON.parse(payload) as Record<string, unknown>;
    delete webStyle.meta;
    const fromWeb = await decryptPasswordBackup(
      JSON.stringify(webStyle), 'backup-pass-1');
    assert(fromWeb.secret === phrase
      && fromWeb.account.address === ok.account.address,
      'web-format Drive backup must restore in the app');
    // And the unified envelope carries both address locations, so
    // the web reader (top-level) and mobile reader (meta) both see it.
    const unified = JSON.parse(payload) as {
      address?: string; meta?: { address?: string };
    };
    assert(unified.address === ok.account.address
      && unified.meta?.address === ok.account.address,
      'unified backup envelope must carry address + meta.address');
    // Same PIN, Arabic keyboard: Arabic-Indic digits and a stray
    // trailing space must open a backup set with ASCII digits (this
    // exact mismatch told the user his correct PIN was wrong).
    const pinPayload = await exportPasswordBackup('mnemonic', phrase, '48291637');
    const arabicDigits = '٤٨٢٩١٦٣٧';
    const viaArabic = await decryptPasswordBackup(pinPayload, arabicDigits);
    assert(viaArabic.secret === phrase, 'Arabic-digit PIN must open the backup');
    const viaSpace = await decryptPasswordBackup(pinPayload, ' 48291637 ');
    assert(viaSpace.secret === phrase, 'stray-space PIN must open the backup');
    // Uploading with an Arabic password is REFUSED (Arabic digits and
    // Arabic letters alike): the user must set it in English letters/
    // digits so the exact same bytes can be typed on web and mobile.
    // Restoring an old backup with Arabic input above still works.
    for (const arabicPassword of [arabicDigits, 'كلمةسر12345', 'Abc١٢٣٤٥']) {
      let rejected = '';
      try { await exportPasswordBackup('mnemonic', phrase, arabicPassword); }
      catch (e) { rejected = e instanceof Error ? e.message : String(e); }
      assert(rejected === 'BACKUP_PASSWORD_ARABIC',
        `Arabic upload password must be refused, got ${rejected || 'accepted'}`);
    }
    // English mixed-case password (the reported case) is accepted.
    const mixedPayload = await exportPasswordBackup('mnemonic', phrase, 'AbC123xYz9');
    assert((await decryptPasswordBackup(mixedPayload, 'AbC123xYz9')).secret === phrase,
      'English mixed-case backup password must open its backup');
    // Several Drive copies of the SAME wallet, each with its own
    // password: restore must try every copy, not only the newest.
    // Trying only the newest is what told the user his correct
    // English password was wrong.
    const olderCopy = await exportPasswordBackup('mnemonic', phrase, 'OldPass123');
    const newerCopy = await exportPasswordBackup('mnemonic', phrase, 'NewPass456');
    const viaOlder = await decryptAnyPasswordBackup(
      [newerCopy, olderCopy], 'OldPass123');
    assert(viaOlder.secret === phrase,
      'password of an older Drive copy must restore the same wallet');
    const viaNewer = await decryptAnyPasswordBackup(
      [newerCopy, olderCopy], 'NewPass456');
    assert(viaNewer.secret === phrase,
      'password of the newest Drive copy must restore the same wallet');
    // A copy of a DIFFERENT wallet is never tried/opened silently.
    const otherPhrase = newMnemonic();
    const otherCopy = await exportPasswordBackup('mnemonic', otherPhrase, 'OtherPass123');
    let otherThrew = false;
    try {
      await decryptAnyPasswordBackup([newerCopy, otherCopy], 'OtherPass123');
    } catch { otherThrew = true; }
    assert(otherThrew, 'different-wallet copy must not restore under found wallet');
  });
  await checkAsync('multiple wallets: add keeps both, switch, delete one only', async () => {
    secure?.clear();
    const phraseA = newMnemonic(); const phraseB = newMnemonic();
    const a = await saveLocalWalletSecret('mnemonic', phraseA);
    const b = await saveLocalWalletSecret('mnemonic', phraseB);
    assert(a.account.address !== b.account.address);
    let list = await listLocalWallets();
    assert(list.length === 2, 'both wallets saved, none overwritten');
    assert(list[0]?.address === b.account.address, 'newest is active');
    const backToA = await switchLocalWallet(a.account.address);
    assert(backToA.account.address === a.account.address
      && backToA.secret === phraseA, 'switch opens A with its own secret');
    list = await listLocalWallets();
    assert(list.length === 2 && list[0]?.address === a.account.address,
      'switch keeps both, A active, no duplicates');
    // Sign-out deletes only the open wallet; the other opens next.
    const promoted = await deleteOneLocalWallet(a.account.address);
    assert(promoted?.account.address === b.account.address
      && promoted.secret === phraseB, 'deleting active promotes the other wallet');
    list = await listLocalWallets();
    assert(list.length === 1 && list[0]?.address === b.account.address);
    const none = await deleteOneLocalWallet(b.account.address);
    assert(none === null && (await listLocalWallets()).length === 0);
    // Header arrow + raised sign-out are wired in the UI.
    const drawer = readFileSync('src/components/Drawer.tsx', 'utf8');
    assert(drawer.includes('▾') && drawer.includes('switchWallet')
      && drawer.includes('startAddWallet'), 'address arrow opens wallet switcher');
    assert(drawer.includes('insets.bottom + 72'),
      'sign-out raised above the Android navigation bar');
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
    assert(await hasWalletPassword(addrA), 'has password A');
    assert(!(await hasWalletPassword(addrB)), 'each wallet has its own password');
    assert(await verifyWalletPassword(addrA, '482916'), 'verify ASCII PIN');
    assert(await verifyWalletPassword(addrA, '٤٨٢٩١٦'),
      'same PIN in Arabic digits must verify');
    assert(await verifyWalletPassword(addrA, ' 482916 '),
      'same PIN with stray spaces must verify');
    assert(!(await verifyWalletPassword(addrA, '482917')), 'wrong PIN rejected');
    assert(!(await verifyWalletPassword(addrB, '482916')),
      'password of wallet A must not verify for wallet B');
    const stored = [...(secure?.values() ?? [])].join(' ');
    assert(!stored.includes('482916'), 'password stored in plaintext');
    // UID of the created wallet is bound to its address and unique.
    assert(uidForAddress(addrA) !== uidForAddress(addrB), 'UIDs differ');
    assert(addressFromUid(uidForAddress(addrA)!, [addrA, addrB]) === addrA.toLowerCase(), 'UID resolves to A');
  });
}

async function marketDataChecks() {
  // Live candles parsing (no order book) (Binance public REST shape),
  // with fetch stubbed so the check is deterministic offline.
  const realFetch = globalThis.fetch;
  const replies: Record<string, unknown> = {
    klines: [[1700000000000, '100', '110', '95', '105', '12.5'],
             [1700000900000, '105', '108', '101', '102', '9']],
    ticker: { priceChangePercent: '-1.58' },
  };
  globalThis.fetch = (async (url: string) => ({
    ok: true,
    json: async () => (url.includes('klines') ? replies.klines : replies.ticker),
  })) as typeof fetch;
  try {
    const snap = await fetchMarketSnapshot('BTC', '15m');
    assert(!!snap && snap.candles.length === 2 && snap.lastPrice === 102);
    assert(!('bids' in snap!) && !('asks' in snap!), 'snapshot must carry no order-book data');
    assert(snap!.changePct24h === -1.58);
    pass++; results.push('PASS live candles snapshot parsing (no order book)');
  } catch (e) {
    fail++; results.push(`FAIL live candles snapshot parsing (no order book): ${e instanceof Error ? e.message : String(e)}`);
  } finally { globalThis.fetch = realFetch; }
}

void marketDataChecks().then(() => freshInstallChecks()).then(() => {
  console.log(results.join('\n'));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
});
