import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { useApp } from '../state/AppContext';
import { Card, Row, Screen, Sub, Title, s } from '../components/ui';
import { OFFICIAL_LINKS } from '../config/contracts';
import { colors } from '../theme';

// Real collection artwork served from the official project domain; the bundled
// soul image is only a fallback if a remote image fails to load.
const soulFallbackImg = require('../../assets/nft-soul.webp');
const COLLECTION_IDS = [1203, 5000, 15, 1500, 7, 3, 42, 99] as const;
const collectionUri = (id: number) => `https://luminasouls.xyz/nft/${id}.webp`;

function CollectionImage({ id }: { id: number }) {
  const [bad, setBad] = useState(false);
  return (
    <Image
      source={bad ? soulFallbackImg : { uri: collectionUri(id) }}
      onError={() => setBad(true)}
      accessibilityLabel={`Lumina Soul #${id}`}
      resizeMode="contain"
      style={{ width: '100%', aspectRatio: 1, borderRadius: 14 }}
    />
  );
}

const CAROUSEL_MS = 3000;

// Swipeable hero carousel: every soul shown in full (contain, never cropped),
// auto-advances every few seconds, pauses while the user interacts.
function CollectionCarousel() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [width, setWidth] = useState(0);
  const listRef = useRef<FlatList<number>>(null);
  const resumeRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const indexRef = useRef(0);
  indexRef.current = index;

  const goTo = (i: number) => {
    const next = ((i % COLLECTION_IDS.length) + COLLECTION_IDS.length) % COLLECTION_IDS.length;
    listRef.current?.scrollToIndex({ index: next, animated: true });
    setIndex(next);
  };

  useEffect(() => {
    if (paused || width === 0) return;
    const t = setInterval(() => goTo(indexRef.current + 1), CAROUSEL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, width]);

  const pauseBriefly = () => {
    setPaused(true);
    if (resumeRef.current) clearTimeout(resumeRef.current);
    resumeRef.current = setTimeout(() => setPaused(false), 6000);
  };

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ borderRadius: 16, overflow: 'hidden', backgroundColor: '#120826' }}
    >
      {width > 0 && (
        <FlatList
          ref={listRef}
          data={[...COLLECTION_IDS]}
          keyExtractor={(id) => String(id)}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onTouchStart={pauseBriefly}
          onMomentumScrollEnd={(e) => {
            if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
          }}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          renderItem={({ item: id }) => (
            <View style={{ width }}>
              <CollectionImage id={id} />
              <View style={{
                position: 'absolute', left: 12, bottom: 12, paddingHorizontal: 12, paddingVertical: 4,
                borderRadius: 999, backgroundColor: 'rgba(10,4,28,0.72)',
              }}>
                <Text style={{ color: colors.gold, fontWeight: '800', writingDirection: 'ltr' }}>#{id}</Text>
              </View>
            </View>
          )}
        />
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 12 }}>
        {COLLECTION_IDS.map((id, i) => (
          <Pressable
            key={id}
            accessibilityLabel={`Lumina Soul #${id}`}
            onPress={() => { pauseBriefly(); goTo(i); }}
            style={{
              width: i === index ? 22 : 9, height: 9, borderRadius: 999,
              backgroundColor: i === index ? colors.gold : 'rgba(245,196,81,0.35)',
            }}
          />
        ))}
      </View>
    </View>
  );
}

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

export default function NftMint() {
  const { lang, platformSettings: ps } = useApp();
  const L = lang === 'ar' ? STR.ar : STR.en;
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        <Title>✦ {L.title}</Title>
        <CollectionCarousel />
        <Card>
          <Row>
            <Text style={[s.value, { flex: 1 }]}>{L.supply}</Text>
            <View style={{ backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
              <Text style={{ color: colors.goldText, fontWeight: '800', fontSize: 12 }}>{L.ogFree}</Text>
            </View>
          </Row>
          <Sub>{L.intro}</Sub>
          <Sub>⚠️ {L.notListing}</Sub>
          <Sub>🗓️ {ps.nftMintDate || ps.nftMintPrice
            ? `${ps.nftMintDate} ${ps.nftMintPrice}`.trim() : L.tba}</Sub>
          {!!ps.nftAnnouncement && <Sub>{ps.nftAnnouncement}</Sub>}
        </Card>
        <Card>
          <Title>{L.dist}</Title>
          {L.tiers.map(([tier, range, desc]) => (
            <Row key={tier}>
              <Text style={{ color: colors.gold, fontWeight: '900', minWidth: 64 }}>{tier}</Text>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.value, { writingDirection: 'ltr', textAlign: 'left' }]}>{range}</Text>
                <Sub>{desc}</Sub>
              </View>
            </Row>
          ))}
        </Card>
        <Card>
          <Title>♛ {L.perks}</Title>
          <Sub>🚀 {L.perk1}</Sub>
          <Sub>◆ {L.perk2}</Sub>
          <Sub>★ {L.perk3}</Sub>
        </Card>
        <Card>
          <Title>{L.gallery}</Title>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {COLLECTION_IDS.map((id) => (
              <View key={id} style={{ flexBasis: '47%', flexGrow: 1, minWidth: 0, gap: 6 }}>
                <CollectionImage id={id} />
                <Text style={{ color: colors.gold, fontWeight: '800', writingDirection: 'ltr', textAlign: 'left' }}>
                  #{id}
                </Text>
              </View>
            ))}
          </View>
        </Card>
        <Card>
          <Pressable onPress={() => open(ps.nftOpenSeaUrl || OFFICIAL_LINKS.opensea)}>
            <Text style={{ color: colors.gold, fontWeight: '800' }}>{L.opensea} ↗</Text>
            <Text style={[s.label, { writingDirection: 'ltr', textAlign: 'left' }]}>{ps.nftOpenSeaUrl || OFFICIAL_LINKS.opensea}</Text>
          </Pressable>
        </Card>
      </ScrollView>
    </Screen>
  );
}
