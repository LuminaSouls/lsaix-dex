import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { badgesDeployed } from '../config';
import { demoBadgeView, fetchBadges, safeBadgeImageUri, type BadgeView } from '../lib/badges';
import { sanitizeText } from '../lib/security';
import { shortAddr } from '../lib/format';
import { badgeArtKey, badgeDisplayName } from '../lib/referral';
import { BADGE_ART } from '../assets/badgeArt';

/** Edit profile: display name + avatar chosen ONLY from soulbound NFT
 *  badges this wallet already owns. Saved locally, tied to the account. */
export function ProfileEditor() {
  const app = useApp();
  const { lang, address, deployed, demo, googleProfile, userProfile, saveUserProfile, toast } = app;
  const ar = lang === 'ar';
  const L = {
    title: ar ? 'تعديل الملف الشخصي' : 'Edit profile',
    name: ar ? 'اسم العرض' : 'Display name',
    namePh: ar ? 'أدخل اسم العرض…' : 'Write your name…',
    avatar: ar ? 'صورة الملف الشخصي من شاراتك' : 'Profile picture from your NFT badges',
    hint: ar
      ? 'اختر صورة من الشارات التي قمت بسكها وحصلت عليها فقط، أو حمّل صورة من جهازك. لا يُسمح باستخدام الشارات المقفلة أو غير المسكوكة. تُحفظ البيانات محليًا على جهازك وترتبط بحسابك.'
      : 'Pick a picture only from badges you have minted and own, or upload your own. Locked/unminted badges are not allowed. Saved locally on your device, tied to your account.',
    none: ar ? 'لا توجد لديك شارات بعد. قم بسك شارة من قسم الشارات وستظهر هنا.' : 'No badges yet. Mint one from the Badges section and it will appear here.',
    loading: ar ? 'جارٍ تحميل شاراتك…' : 'Loading your badges…',
    googlePic: ar ? 'صورة جوجل' : 'Google picture',
    upload: ar ? 'حمّل صورة من جهازك' : 'Upload your own picture',
    uploadErr: ar ? 'هذه الصورة غير صالحة. يرجى اختيار صورة أخرى.' : 'That image is not valid, try another one.',
    save: ar ? 'حفظ الملف الشخصي' : 'Save profile',
    saved: ar ? 'تم حفظ الملف الشخصي ✅' : 'Profile saved ✅',
    signIn: ar ? 'سجّل الدخول باستخدام جوجل أولًا لتعديل ملفك الشخصي.' : 'Sign in with Google first to edit your profile.',
  };
  const [name, setName] = useState(userProfile.displayName);
  const [badgeId, setBadgeId] = useState<number | null>(userProfile.avatarBadgeId);
  const [image, setImage] = useState(userProfile.avatarImage);
  const [owned, setOwned] = useState<BadgeView[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(userProfile.displayName);
    setBadgeId(userProfile.avatarBadgeId);
    setImage(userProfile.avatarImage);
  }, [userProfile]);

  const load = useCallback(async () => {
    if (!deployed) {
      setOwned(demo.badges.list
        .filter((b) => demo.badges.owned.includes(b.id))
        .map((b) => demoBadgeView(b, true, false)));
      return;
    }
    if (!badgesDeployed || !address) { setOwned([]); return; }
    try {
      const all = await fetchBadges(address);
      const seen = new Set<string>();
      setOwned(all.filter((b) => {
        if (!b.owned) return false;
        const k = `${b.name}|${b.conditionType}|${b.threshold}`;
        if (seen.has(k)) return false;
        seen.add(k); return true;
      }));
    } catch { setOwned([]); }
  }, [deployed, address, demo]);
  useEffect(() => { void load(); }, [load]);

  if (!googleProfile && !address) {
    return (
      <div className="card">
        <h2>✦ {L.title}</h2>
        <p className="small muted">{L.signIn}</p>
      </div>
    );
  }
  const preview = image || googleProfile?.picture || '';
  const previewName = sanitizeText(name, 40) || googleProfile?.name
    || (address ? shortAddr(address) : '');
  const onUpload = (file: File | undefined) => {
    if (!file || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { if (file) toast(L.uploadErr, 'err'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx || !side) { toast(L.uploadErr, 'err'); return; }
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
      setBadgeId(null);
      setImage(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast(L.uploadErr, 'err'); };
    img.src = url;
  };
  const save = () => {
    saveUserProfile({
      displayName: sanitizeText(name, 40),
      avatarBadgeId: badgeId,
      avatarImage: image.startsWith('data:') && image.length <= 300000 ? image : safeBadgeImageUri(image),
    });
    toast(L.saved, 'ok');
  };

  return (
    <div className="card">
      <h2>✦ {L.title}</h2>
      <div className="row" style={{ alignItems: 'center', gap: 12, marginBottom: 12 }}>
        {preview ? (
          <img src={preview} alt="" width={64} height={64} referrerPolicy="no-referrer"
            style={{ borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--gold)' }}
            onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        ) : (
          <span className="drawer-avatar" aria-hidden style={{ width: 64, height: 64, fontSize: 28 }}>✦</span>
        )}
        <span className="grow" style={{ minWidth: 0 }}>
          <b style={{ fontSize: 18 }}>{previewName}</b>
          {!!googleProfile?.email && <span className="small muted" style={{ display: 'block' }}>{googleProfile.email}</span>}
        </span>
      </div>
      <label className="small muted" htmlFor="profile-name">{L.name}</label>
      <input id="profile-name" className="input" value={name} maxLength={40}
        placeholder={googleProfile?.name || L.namePh}
        onChange={(e) => setName(e.target.value)} style={{ margin: '6px 0 14px' }} />
      <div className="small muted" style={{ marginBottom: 8 }}>{L.avatar}</div>
      {owned === null ? (
        <p className="small muted">{L.loading}</p>
      ) : owned.length === 0 ? (
        <p className="small muted">{L.none}</p>
      ) : (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 10,
        }}>
          <button type="button" className="btn ghost" aria-pressed={badgeId === null}
            onClick={() => { setBadgeId(null); setImage(''); }}
            style={{
              flexDirection: 'column', gap: 6, padding: 8, height: 'auto',
              border: badgeId === null ? '2px solid var(--gold)' : undefined,
            }}>
            {googleProfile?.picture
              ? <img src={googleProfile.picture} alt="" width={56} height={56} referrerPolicy="no-referrer"
                style={{ borderRadius: '50%', objectFit: 'cover' }} />
              : <span aria-hidden style={{ fontSize: 28 }}>✦</span>}
            <span className="small">{L.googlePic}</span>
          </button>
          {owned.map((b) => {
            const uri = BADGE_ART[badgeArtKey(b) ?? ''] || safeBadgeImageUri(b.imageURI);
            const active = badgeId === b.id;
            return (
              <button key={b.id} type="button" className="btn ghost" aria-pressed={active}
                title={badgeDisplayName(b.name, lang)}
                onClick={() => { setBadgeId(b.id); setImage(uri); }}
                style={{
                  flexDirection: 'column', gap: 6, padding: 8, height: 'auto',
                  border: active ? '2px solid var(--gold)' : undefined,
                }}>
                {uri
                  ? <img src={uri} alt={badgeDisplayName(b.name, lang)} width={56} height={56} loading="eager" decoding="async" referrerPolicy="no-referrer"
                    style={{ display: 'block', borderRadius: 12, objectFit: 'cover', background: '#120826' }}
                    onError={(e) => {
                      const fallback = badgeArtKey(b) === 'first-day' ? './badge-first-day.webp' : '';
                      if (fallback && !e.currentTarget.src.endsWith('badge-first-day.webp')) e.currentTarget.src = fallback;
                      else e.currentTarget.style.display = 'none';
                    }} />
                  : <span aria-hidden style={{ fontSize: 28, color: 'var(--gold)' }}>⬟</span>}
                <span className="small" style={{
                  maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{active ? '✓ ' : ''}{badgeDisplayName(b.name, lang)}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="field" style={{ marginTop: 12 }}><span>{L.upload}</span>
        <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
          {ar ? 'اختر صورة' : 'Choose image'}
        </button>
        <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif"
          hidden aria-hidden="true" tabIndex={-1} style={{ display: 'none' }}
          onChange={(e) => onUpload(e.target.files?.[0])} /></div>
      <p className="small muted" style={{ marginTop: 10 }}>{L.hint}</p>
      <button className="btn primary" onClick={save} style={{ marginTop: 8 }}>{L.save}</button>
    </div>
  );
}
