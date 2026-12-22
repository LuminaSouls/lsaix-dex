import { useState } from 'react';
import { OFFICIAL_LINKS } from '../config';
import { NFT_SOUL_IMAGE } from '../assets/images';

// Real collection artwork served from the official project domain; the bundled
// soul image is only a fallback if a remote image fails to load.
const COLLECTION_IDS = [1203, 5000, 15, 1500, 7, 3, 42, 99] as const;
const collectionUri = (id: number) => `https://luminasouls.xyz/nft/${id}.webp`;

function CollectionImage({ id, hero = false }: { id: number; hero?: boolean }) {
  const [bad, setBad] = useState(false);
  return (
    <img
      src={bad ? NFT_SOUL_IMAGE : collectionUri(id)}
      alt={`Lumina Soul #${id}`}
      loading={hero ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => setBad(true)}
      style={hero
        ? { width: '100%', height: 'clamp(200px, 34vw, 340px)', objectFit: 'cover', display: 'block' }
        : { width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' }}
    />
  );
}
import { useApp } from '../state/AppContext';
import { loadSettings } from '../lib/settings';

const STR = {
  ar: {
    title: 'سك Lumina Souls NFTs',
    supply: '5,555 روحًا ذهبية مضيئة',
    intro: 'مجموعة Lumina Souls: ‏5,555 NFT على Robinhood Chain. دي صفحة معلومات السك الرسمية داخل المنصة — التوزيع والمزايا، وكل ما يخص الموعد والسعر.',
    notListing: 'ده مش وقت الإدراج: أي سعر أو تاريخ يظهر على OpenSea أو غيره مش مؤكد، ومتعتمدش عليه.',
    tba: 'التاريخ والوقت والسعر: غير مؤكدين بعد، وسيتم تأكيدهما رسميًا قبل السك.',
    ogFree: 'OG: السك مجاني',
    dist: 'توزيع السك حسب متصدري النقاط',
    tiers: [
      ['OG', 'أول 100', 'مكان مينت مضمون — السك مجاني'],
      ['WL', '101 – 250', 'قائمة بيضاء (Whitelist)'],
      ['FCFS', '251 – 500', 'أولوية حضور (First Come First Served)'],
      ['عشوائي', '200 إضافيين', 'اختيار عشوائي من خارج أول 500'],
    ],
    perks: 'مزايا الحاملين',
    perk1: 'مكافآت من أي Launchpad: حاملو الـNFT ليهم مكافآت من كل إطلاق عملة جديدة على المنصة.',
    perk2: '2% من عملة المشروع عند الإطلاق مخصصة لحاملي الـNFT.',
    perk3: 'مكافآت أخرى قادمة للحاملين سيتم الإعلان عنها رسميًا.',
    opensea: 'المجموعة على OpenSea',
    gallery: 'من أرواح المجموعة',
  },
  en: {
    title: 'Lumina Souls NFT Mint',
    supply: '5,555 glowing golden souls',
    intro: 'The Lumina Souls collection: 5,555 NFTs on Robinhood Chain. This is the official mint info page inside the platform — allocation, holder perks, and everything about date and price.',
    notListing: 'This is not listing time: any price or date shown on OpenSea or elsewhere is not confirmed — do not rely on it.',
    tba: 'Date, time and price: not confirmed yet, and will be officially confirmed before the mint.',
    ogFree: 'OG: free mint',
    dist: 'Mint allocation by points leaderboard',
    tiers: [
      ['OG', 'Top 100', 'Guaranteed mint spot — free mint'],
      ['WL', '101 – 250', 'Whitelist'],
      ['FCFS', '251 – 500', 'First Come First Served priority'],
      ['Random', '200 more', 'Randomly drawn from outside the top 500'],
    ],
    perks: 'Holder perks',
    perk1: 'Rewards from every Launchpad: NFT holders receive rewards from each new token launch on the platform.',
    perk2: '2% of the project token at launch is allocated to NFT holders.',
    perk3: 'More holder rewards are coming and will be announced officially.',
    opensea: 'Collection on OpenSea',
    gallery: 'From the collection',
  },
} as const;

export function NftMintPage() {
  const { lang } = useApp(); const ps = loadSettings();
  const L = lang === 'ar' ? STR.ar : STR.en;
  return (
    <>
      <h2 style={{ marginTop: 0 }}>✦ {L.title}</h2>
      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
        <CollectionImage id={COLLECTION_IDS[0]} hero />
      </div>
      <div className="card glow" style={{ marginBottom: 16 }}>
        <div className="row between wrap">
          <h3 style={{ margin: 0 }}>{L.supply}</h3>
          <span className="badge" style={{ background: 'var(--gold)', color: 'var(--gold-text)', fontWeight: 800 }}>{L.ogFree}</span>
        </div>
        <p className="muted" style={{ lineHeight: 1.8 }}>{L.intro}</p>
        <p style={{ lineHeight: 1.8 }}>⚠️ {L.notListing}</p>
        <p style={{ lineHeight: 1.8 }}>🗓️ {ps.nftMintDate || ps.nftMintPrice
          ? `${ps.nftMintDate} ${ps.nftMintPrice}`.trim() : L.tba}</p>
        {!!ps.nftAnnouncement && <p style={{ lineHeight: 1.8 }}>{ps.nftAnnouncement}</p>}
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>{L.dist}</h3>
        <div className="grid cols-4">
          {L.tiers.map(([tier, range, desc]) => (
            <div key={tier} className="card" style={{ minWidth: 0 }}>
              <div style={{ color: 'var(--gold)', fontWeight: 900, fontSize: 20 }}>{tier}</div>
              <div className="num" dir="ltr" style={{ fontWeight: 800 }}>{range}</div>
              <p className="small muted" style={{ lineHeight: 1.7 }}>{desc}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>♛ {L.perks}</h3>
        <p style={{ lineHeight: 1.8 }}>🚀 {L.perk1}</p>
        <p style={{ lineHeight: 1.8 }}>◆ {L.perk2}</p>
        <p style={{ lineHeight: 1.8 }}>★ {L.perk3}</p>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0 }}>{L.gallery}</h3>
        <div className="grid cols-4">
          {COLLECTION_IDS.map((id) => (
            <figure key={id} className="card" style={{ margin: 0, padding: 0, overflow: 'hidden', minWidth: 0 }}>
              <CollectionImage id={id} />
              <figcaption dir="ltr" style={{ padding: '8px 12px', color: 'var(--gold)', fontWeight: 800 }}>
                #{id}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
      <div className="card">
        <a href={ps.nftOpenSeaUrl || OFFICIAL_LINKS.opensea} target="_blank" rel="noreferrer"
          style={{ color: 'var(--gold)', fontWeight: 800 }}>{L.opensea} ↗</a>
        <p className="small muted num" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{ps.nftOpenSeaUrl || OFFICIAL_LINKS.opensea}</p>
      </div>
    </>
  );
}
