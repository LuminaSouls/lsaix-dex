import { useEffect, useRef, useState } from 'react';
import { safeHttpsUrl } from '../lib/security';
import { OFFICIAL_LINKS } from '../config';
import { NFT_SOUL_IMAGE } from '../assets/images';

// Real collection artwork served from the official project domain; the bundled
// soul image is only a fallback if a remote image fails to load.
const COLLECTION_IDS = [1203, 5000, 15, 1500, 7, 3, 42, 99] as const;
const collectionUri = (id: number) => `https://luminasouls.xyz/nft/${id}.webp`;

function CollectionImage({ id }: { id: number }) {
  const [bad, setBad] = useState(false);
  return (
    <img
      src={bad ? NFT_SOUL_IMAGE : collectionUri(id)}
      alt={`Lumina Soul #${id}`}
      loading="lazy"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setBad(true)}
      style={{ width: '100%', aspectRatio: '1', objectFit: 'contain', display: 'block' }}
    />
  );
}

const CAROUSEL_MS = 3000;

// Swipeable hero carousel: every soul shown in full (contain, never cropped),
// auto-advances every few seconds, pauses while the user interacts.
function CollectionCarousel() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const resumeRef = useRef<number | undefined>(undefined);
  const indexRef = useRef(0);
  indexRef.current = index;

  const goTo = (i: number, smooth = true) => {
    const track = trackRef.current;
    if (!track) return;
    const next = ((i % COLLECTION_IDS.length) + COLLECTION_IDS.length) % COLLECTION_IDS.length;
    track.scrollTo({ left: next * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
    setIndex(next);
  };

  useEffect(() => {
    if (paused) return;
    const t = window.setInterval(() => goTo(indexRef.current + 1), CAROUSEL_MS);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused]);

  const pauseBriefly = () => {
    setPaused(true);
    window.clearTimeout(resumeRef.current);
    resumeRef.current = window.setTimeout(() => setPaused(false), 6000);
  };

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div
        ref={trackRef}
        dir="ltr"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        onTouchStart={pauseBriefly}
        onPointerDown={pauseBriefly}
        style={{
          display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory',
          scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch', background: '#120826',
        }}
      >
        {COLLECTION_IDS.map((id) => (
          <figure key={id} style={{ margin: 0, flex: '0 0 100%', scrollSnapAlign: 'center', position: 'relative' }}>
            <CollectionImage id={id} />
            <figcaption dir="ltr" style={{
              position: 'absolute', insetInlineStart: 12, bottom: 12, padding: '4px 12px',
              borderRadius: 999, background: 'rgba(10,4,28,.72)', color: 'var(--gold)', fontWeight: 800,
            }}>#{id}</figcaption>
          </figure>
        ))}
      </div>
      <div dir="ltr" style={{ display: 'flex', justifyContent: 'center', gap: 8, padding: '12px 0' }}>
        {COLLECTION_IDS.map((id, i) => (
          <button key={id} type="button" aria-label={`Lumina Soul #${id}`}
            onClick={() => { pauseBriefly(); goTo(i); }}
            style={{
              width: i === index ? 22 : 9, height: 9, borderRadius: 999, border: 'none', cursor: 'pointer',
              padding: 0, transition: 'width .25s ease',
              background: i === index ? 'var(--gold)' : 'rgba(245,196,81,.35)',
            }} />
        ))}
      </div>
    </div>
  );
}
import { useApp } from '../state/AppContext';
import { loadSettings } from '../lib/settings';

const STR = {
  ar: {
    title: 'سك مجموعة Lumina Souls',
    supply: '5,555 روحًا ذهبية مضيئة',
    intro: 'تضم مجموعة Lumina Souls عدد 5,555 رمزًا غير قابل للاستبدال على شبكة Robinhood Chain. تعرض هذه الصفحة المعلومات الرسمية الخاصة بالسك داخل المنصة، بما في ذلك التوزيع ومزايا الحاملين وموعد السك وسعره.',
    officialNotice: 'إشعار رسمي: لم يتم تأكيد موعد السك أو سعره حتى الآن. أي تاريخ أو سعر يظهر على OpenSea أو أي منصة أخرى غير معتمد ولا ينبغي الاعتماد عليه. سيتم الإعلان عن الموعد والسعر المؤكدين عبر القنوات الرسمية لمشروع Lumina Souls قبل بدء السك، وسيكون السك مجانيًا لفئة OG.',
    tba: 'موعد السك وسعره: لم يتم تأكيدهما بعد، وسيتم الإعلان عنهما رسميًا قبل بدء السك.',
    ogFree: 'فئة OG: السك مجاني',
    dist: 'توزيع السك وفق ترتيب النقاط',
    tiers: [
      ['OG', 'أول 100', 'مكان سك مضمون — السك مجاني'],
      ['WL', '101 – 250', 'القائمة البيضاء'],
      ['FCFS', '251 – 500', 'أولوية الأسبقية في الحضور'],
      ['عشوائي', '200 إضافيين', 'اختيار عشوائي من خارج أول 500'],
    ],
    perks: 'مزايا الحاملين',
    perk1: 'مكافآت من كل منصة إطلاق: يحصل حاملو الرموز على مكافآت من كل عملية إطلاق عملة جديدة على المنصة.',
    perk2: 'تخصيص 2% من عملة المشروع عند إطلاقها لحاملي الرموز.',
    perk3: 'مزايا إضافية للحاملين سيتم الإعلان عنها رسميًا.',
    opensea: 'المجموعة على OpenSea',
    gallery: 'نماذج من أرواح المجموعة',
  },
  en: {
    title: 'Lumina Souls NFT Mint',
    supply: '5,555 glowing golden souls',
    intro: 'The Lumina Souls collection comprises 5,555 NFTs on Robinhood Chain. This page presents the official mint information within the platform, including allocation, holder benefits, and details regarding the mint date and price.',
    officialNotice: 'Official notice: The mint date and price have not yet been confirmed. Any date or price shown on OpenSea or any other platform is unofficial and should not be relied upon. Lumina Souls will announce the confirmed date and price through its official channels before the mint begins. Minting will be free for the OG tier.',
    tba: 'Mint date and price: not yet confirmed; both will be announced officially before the mint begins.',
    ogFree: 'OG tier: free mint',
    dist: 'Mint allocation by points ranking',
    tiers: [
      ['OG', 'Top 100', 'Guaranteed mint spot — free mint'],
      ['WL', '101 – 250', 'Whitelist'],
      ['FCFS', '251 – 500', 'First-come, first-served priority'],
      ['Random', '200 more', 'Randomly drawn from outside the top 500'],
    ],
    perks: 'Holder benefits',
    perk1: 'Rewards from every launch: NFT holders receive rewards from each new token launch on the platform.',
    perk2: '2% of the project token at launch is allocated to NFT holders.',
    perk3: 'Additional holder benefits will be announced through official channels.',
    opensea: 'Collection on OpenSea',
    gallery: 'Souls from the collection',
  },
  es: {
    title: 'Acuñación NFT de Lumina Souls',
    supply: '5.555 almas doradas luminosas',
    intro: 'La colección Lumina Souls consta de 5.555 NFT en Robinhood Chain. Esta página presenta la información oficial de acuñación dentro de la plataforma, incluida la distribución, los beneficios para titulares y los detalles sobre la fecha y el precio.',
    officialNotice: 'Aviso oficial: la fecha y el precio de acuñación aún no han sido confirmados. Cualquier fecha o precio publicado en OpenSea o en cualquier otra plataforma no es oficial y no debe tomarse como referencia. Lumina Souls anunciará la fecha y el precio confirmados a través de sus canales oficiales antes del inicio de la acuñación. La acuñación será gratuita para el nivel OG.',
    tba: 'Fecha, hora y precio: aún sin confirmar; se anunciarán oficialmente antes de la acuñación.',
    ogFree: 'OG: acuñación gratuita',
    dist: 'Distribución de la acuñación según la clasificación por puntos',
    tiers: [
      ['OG', 'Primeros 100', 'Plaza de acuñación garantizada — acuñación gratuita'],
      ['WL', '101 – 250', 'Lista blanca'],
      ['FCFS', '251 – 500', 'Prioridad por orden de llegada'],
      ['Aleatorio', '200 adicionales', 'Selección aleatoria entre quienes estén fuera de los 500 primeros'],
    ],
    perks: 'Beneficios para titulares',
    perk1: 'Recompensas de cada lanzamiento: los titulares de NFT reciben recompensas de cada nuevo lanzamiento de tokens en la plataforma.',
    perk2: 'El 2 % del token del proyecto en su lanzamiento está asignado a los titulares de NFT.',
    perk3: 'Se anunciarán oficialmente más beneficios para titulares.',
    opensea: 'Colección en OpenSea',
    gallery: 'Almas de la colección',
  },
  fr: {
    title: 'Mint des NFT Lumina Souls',
    supply: '5 555 âmes dorées lumineuses',
    intro: 'La collection Lumina Souls comprend 5 555 NFT sur Robinhood Chain. Cette page présente les informations officielles relatives au mint sur la plateforme, notamment la répartition, les avantages des détenteurs ainsi que la date et le prix.',
    officialNotice: 'Avis officiel : la date et le prix du mint n’ont pas encore été confirmés. Toute date ou tout prix affiché sur OpenSea ou sur toute autre plateforme n’est pas officiel et ne doit pas être considéré comme une référence. Lumina Souls annoncera la date et le prix confirmés via ses canaux officiels avant le début du mint. Le mint sera gratuit pour le niveau OG.',
    tba: 'Date, heure et prix : non confirmés à ce stade ; ils seront annoncés officiellement avant le mint.',
    ogFree: 'OG : mint gratuit',
    dist: 'Répartition du mint selon le classement par points',
    tiers: [
      ['OG', '100 premiers', 'Place de mint garantie — mint gratuit'],
      ['WL', '101 – 250', 'Liste blanche'],
      ['FCFS', '251 – 500', 'Priorité selon l’ordre d’arrivée'],
      ['Aléatoire', '200 places supplémentaires', 'Tirage aléatoire parmi les participants classés au-delà des 500 premiers'],
    ],
    perks: 'Avantages des détenteurs',
    perk1: 'Récompenses de chaque lancement : les détenteurs de NFT reçoivent des récompenses lors de chaque nouveau lancement de jeton sur la plateforme.',
    perk2: '2 % du jeton du projet lors de son lancement sont alloués aux détenteurs de NFT.',
    perk3: 'D’autres avantages pour les détenteurs seront annoncés officiellement.',
    opensea: 'Collection sur OpenSea',
    gallery: 'Âmes de la collection',
  },
  de: {
    title: 'Lumina Souls NFT-Mint',
    supply: '5.555 leuchtende goldene Seelen',
    intro: 'Die Lumina Souls Kollektion umfasst 5.555 NFTs auf der Robinhood Chain. Diese Seite enthält die offiziellen Mint-Informationen innerhalb der Plattform, einschließlich Verteilung, Holder-Vorteilen sowie Angaben zu Termin und Preis.',
    officialNotice: 'Offizielle Mitteilung: Der Mint-Termin und der Mint-Preis wurden noch nicht bestätigt. Alle auf OpenSea oder anderen Plattformen angezeigten Termine oder Preise sind nicht offiziell und sollten nicht als Grundlage verwendet werden. Lumina Souls wird den bestätigten Termin und Preis vor Beginn des Mints über die offiziellen Kanäle bekannt geben. Der Mint ist für die OG-Stufe kostenlos.',
    tba: 'Termin, Uhrzeit und Preis: noch nicht bestätigt; die offizielle Bekanntgabe erfolgt vor dem Mint.',
    ogFree: 'OG: kostenloser Mint',
    dist: 'Mint-Verteilung nach Punkte-Rangliste',
    tiers: [
      ['OG', 'Erste 100', 'Garantierter Mint-Platz — kostenloser Mint'],
      ['WL', '101 – 250', 'Allowlist'],
      ['FCFS', '251 – 500', 'Priorität nach Reihenfolge der Ankunft'],
      ['Zufällig', '200 weitere', 'Zufällige Auswahl außerhalb der ersten 500'],
    ],
    perks: 'Vorteile für Holder',
    perk1: 'Belohnungen aus jedem Launch: NFT-Holder erhalten Belohnungen aus jedem neuen Token-Launch auf der Plattform.',
    perk2: '2 % des Projekt-Tokens werden beim Launch für NFT-Holder bereitgestellt.',
    perk3: 'Weitere Holder-Vorteile werden offiziell bekannt gegeben.',
    opensea: 'Kollektion auf OpenSea',
    gallery: 'Seelen aus der Kollektion',
  },
  pt: {
    title: 'Mint de NFT da Lumina Souls',
    supply: '5.555 almas douradas luminosas',
    intro: 'A coleção Lumina Souls é composta por 5.555 NFTs na Robinhood Chain. Esta página apresenta as informações oficiais do mint na plataforma, incluindo distribuição, benefícios para detentores e detalhes sobre data e preço.',
    officialNotice: 'Aviso oficial: a data e o preço do mint ainda não foram confirmados. Qualquer data ou preço exibido na OpenSea ou em qualquer outra plataforma não é oficial e não deve ser usado como referência. A Lumina Souls anunciará a data e o preço confirmados pelos seus canais oficiais antes do início do mint. O mint será gratuito para o nível OG.',
    tba: 'Data, hora e preço: ainda não confirmados; serão anunciados oficialmente antes do mint.',
    ogFree: 'OG: mint gratuito',
    dist: 'Distribuição do mint por classificação de pontos',
    tiers: [
      ['OG', 'Primeiros 100', 'Vaga de mint garantida — mint gratuito'],
      ['WL', '101 – 250', 'Lista branca'],
      ['FCFS', '251 – 500', 'Prioridade por ordem de chegada'],
      ['Aleatório', '200 adicionais', 'Seleção aleatória fora dos 500 primeiros'],
    ],
    perks: 'Benefícios para detentores',
    perk1: 'Recompensas de cada lançamento: os detentores de NFT recebem recompensas de cada novo lançamento de token na plataforma.',
    perk2: '2% do token do projeto no lançamento são destinados aos detentores de NFT.',
    perk3: 'Mais benefícios para detentores serão anunciados oficialmente.',
    opensea: 'Coleção na OpenSea',
    gallery: 'Almas da coleção',
  },
  ru: {
    title: 'Минт NFT Lumina Souls',
    supply: '5 555 сияющих золотых душ',
    intro: 'Коллекция Lumina Souls состоит из 5 555 NFT в сети Robinhood Chain. На этой странице представлена официальная информация о минте на платформе, включая распределение, преимущества владельцев, а также сведения о дате и цене.',
    officialNotice: 'Официальное уведомление: дата и цена минта пока не подтверждены. Любая дата или цена, указанная на OpenSea или любой другой платформе, не является официальной и не должна использоваться как ориентир. Lumina Souls объявит подтверждённые дату и цену через официальные каналы до начала минта. Минт для уровня OG будет бесплатным.',
    tba: 'Дата, время и цена: пока не подтверждены; официальное объявление будет опубликовано до начала минта.',
    ogFree: 'OG: бесплатный минт',
    dist: 'Распределение минта по рейтингу баллов',
    tiers: [
      ['OG', 'Первые 100', 'Гарантированное место в минте — бесплатно'],
      ['WL', '101 – 250', 'Белый список'],
      ['FCFS', '251 – 500', 'Приоритет по порядку обращения'],
      ['Случайный отбор', 'Ещё 200', 'Случайный выбор среди участников вне первой 500'],
    ],
    perks: 'Преимущества владельцев',
    perk1: 'Вознаграждения от каждого запуска: владельцы NFT получают вознаграждения от каждого нового запуска токена на платформе.',
    perk2: '2% токенов проекта при запуске выделяется владельцам NFT.',
    perk3: 'Дополнительные преимущества для владельцев будут объявлены официально.',
    opensea: 'Коллекция на OpenSea',
    gallery: 'Души из коллекции',
  },
  tr: {
    title: 'Lumina Souls NFT Mint',
    supply: '5.555 ışıldayan altın ruh',
    intro: 'Lumina Souls koleksiyonu, Robinhood Chain üzerinde 5.555 NFT’den oluşur. Bu sayfa; dağıtım, sahiplerine sağlanan avantajlar ile tarih ve fiyat bilgileri dahil olmak üzere platformdaki resmi mint bilgilerini sunar.',
    officialNotice: 'Resmi duyuru: Mint tarihi ve fiyatı henüz onaylanmamıştır. OpenSea veya başka herhangi bir platformda gösterilen tarih ya da fiyat resmi değildir ve referans alınmamalıdır. Lumina Souls, onaylanan tarih ve fiyatı mint başlamadan önce resmi kanalları aracılığıyla duyuracaktır. OG seviyesi için mint ücretsiz olacaktır.',
    tba: 'Tarih, saat ve fiyat: henüz onaylanmadı; mint öncesinde resmi olarak duyurulacaktır.',
    ogFree: 'OG: ücretsiz mint',
    dist: 'Puan sıralamasına göre mint dağıtımı',
    tiers: [
      ['OG', 'İlk 100', 'Garantili mint hakkı — ücretsiz mint'],
      ['WL', '101 – 250', 'Beyaz liste'],
      ['FCFS', '251 – 500', 'Geliş sırasına göre öncelik'],
      ['Rastgele', '200 ek kişi', 'İlk 500 dışında kalanlar arasından rastgele seçim'],
    ],
    perks: 'Sahiplerine sağlanan avantajlar',
    perk1: 'Her lansmandan ödüller: NFT sahipleri, platformdaki her yeni token lansmanından ödül alır.',
    perk2: 'Proje tokenının %2’si lansmanda NFT sahiplerine ayrılır.',
    perk3: 'Sahiplerine yönelik ek avantajlar resmi olarak duyurulacaktır.',
    opensea: 'OpenSea’deki koleksiyon',
    gallery: 'Koleksiyondan ruhlar',
  },
  zh: {
    title: 'Lumina Souls NFT 铸造',
    supply: '5,555 个闪耀的金色灵魂',
    intro: 'Lumina Souls 系列包含 Robinhood Chain 上的 5,555 枚 NFT。本页提供平台内官方铸造信息，包括分配方式、持有者权益以及日期和价格详情。',
    officialNotice: '官方通知：铸造日期和价格尚未确认。OpenSea 或任何其他平台显示的日期或价格均非官方信息，不应作为依据。Lumina Souls 将在铸造开始前通过官方渠道公布确认的日期和价格。OG 等级可免费铸造。',
    tba: '日期、时间和价格：尚未确认，将在铸造前正式公布。',
    ogFree: 'OG：免费铸造',
    dist: '按积分排行榜分配铸造名额',
    tiers: [
      ['OG', '前 100 名', '保证获得铸造名额——免费铸造'],
      ['WL', '101 – 250', '白名单'],
      ['FCFS', '251 – 500', '先到先得优先'],
      ['随机抽选', '额外 200 名', '从前 500 名之外的参与者中随机抽选'],
    ],
    perks: '持有者权益',
    perk1: '每次发行均可获得奖励：NFT 持有者可从平台每次新代币发行中获得奖励。',
    perk2: '项目代币发行时，2% 将分配给 NFT 持有者。',
    perk3: '更多持有者权益将通过官方渠道公布。',
    opensea: 'OpenSea 上的系列',
    gallery: '系列灵魂作品',
  },
  ja: {
    title: 'Lumina Souls NFTミント',
    supply: '輝く黄金の魂 5,555体',
    intro: 'Lumina Soulsコレクションは、Robinhood Chain上の5,555点のNFTで構成されています。このページでは、配分、保有者特典、日時と価格に関する情報を含む、プラットフォーム内の公式ミント情報を掲載しています。',
    officialNotice: '公式通知：ミント日時と価格はまだ確定していません。OpenSeaまたはその他のプラットフォームに表示される日時や価格は公式情報ではないため、参考にしないでください。Lumina Soulsは、ミント開始前に公式チャネルを通じて確定した日時と価格を発表します。OGティアのミントは無料です。',
    tba: '日時と価格：未確定です。ミント開始前に公式に発表されます。',
    ogFree: 'OG：無料ミント',
    dist: 'ポイントランキングによるミント配分',
    tiers: [
      ['OG', '上位100名', 'ミント枠保証 — 無料ミント'],
      ['WL', '101 – 250', 'ホワイトリスト'],
      ['FCFS', '251 – 500', '先着順の優先権'],
      ['ランダム', '追加200名', '上位500名以外からランダムに選出'],
    ],
    perks: '保有者特典',
    perk1: 'すべてのローンチから報酬：NFT保有者は、プラットフォーム上の新規トークンローンチごとに報酬を受け取ります。',
    perk2: 'プロジェクトトークンの2％がローンチ時にNFT保有者へ割り当てられます。',
    perk3: '保有者向けの追加特典は公式に発表されます。',
    opensea: 'OpenSeaのコレクション',
    gallery: 'コレクションの魂',
  },
  ko: {
    title: 'Lumina Souls NFT 민팅',
    supply: '빛나는 황금 영혼 5,555개',
    intro: 'Lumina Souls 컬렉션은 Robinhood Chain의 NFT 5,555개로 구성되어 있습니다. 이 페이지에서는 배분, 보유자 혜택, 날짜 및 가격 정보를 포함한 플랫폼 내 공식 민팅 정보를 제공합니다.',
    officialNotice: '공식 안내: 민팅 날짜와 가격은 아직 확정되지 않았습니다. OpenSea 또는 기타 플랫폼에 표시되는 날짜나 가격은 공식 정보가 아니므로 기준으로 삼지 마십시오. Lumina Souls는 민팅 시작 전에 공식 채널을 통해 확정된 날짜와 가격을 발표할 예정입니다. OG 등급은 무료로 민팅할 수 있습니다.',
    tba: '날짜, 시간 및 가격: 아직 확정되지 않았으며 민팅 전에 공식 발표될 예정입니다.',
    ogFree: 'OG: 무료 민팅',
    dist: '포인트 순위에 따른 민팅 배분',
    tiers: [
      ['OG', '상위 100명', '민팅 자리 보장 — 무료 민팅'],
      ['WL', '101 – 250', '화이트리스트'],
      ['FCFS', '251 – 500', '선착순 우선권'],
      ['무작위', '추가 200명', '상위 500명 외 참가자 중 무작위 선정'],
    ],
    perks: '보유자 혜택',
    perk1: '모든 런칭에서 보상: NFT 보유자는 플랫폼의 모든 신규 토큰 런칭에서 보상을 받습니다.',
    perk2: '프로젝트 토큰의 2%가 런칭 시 NFT 보유자에게 배정됩니다.',
    perk3: '보유자를 위한 추가 혜택은 공식 채널을 통해 발표될 예정입니다.',
    opensea: 'OpenSea 컬렉션',
    gallery: '컬렉션의 영혼',
  },
  hi: {
    title: 'Lumina Souls NFT मिंट',
    supply: '5,555 चमकती सुनहरी आत्माएँ',
    intro: 'Lumina Souls संग्रह में Robinhood Chain पर 5,555 NFT शामिल हैं। यह पृष्ठ प्लेटफ़ॉर्म के भीतर आधिकारिक मिंट जानकारी प्रस्तुत करता है, जिसमें वितरण, धारकों के लाभ तथा तिथि और मूल्य संबंधी विवरण शामिल हैं।',
    officialNotice: 'आधिकारिक सूचना: मिंट की तिथि और मूल्य की अभी पुष्टि नहीं हुई है। OpenSea या किसी अन्य प्लेटफ़ॉर्म पर दिखाई गई कोई भी तिथि या मूल्य आधिकारिक नहीं है और उस पर भरोसा नहीं किया जाना चाहिए। Lumina Souls मिंट शुरू होने से पहले अपने आधिकारिक माध्यमों से पुष्ट तिथि और मूल्य की घोषणा करेगा। OG स्तर के लिए मिंट निःशुल्क होगा।',
    tba: 'तिथि, समय और मूल्य: अभी पुष्ट नहीं हैं; मिंट से पहले आधिकारिक घोषणा की जाएगी।',
    ogFree: 'OG: निःशुल्क मिंट',
    dist: 'अंक रैंकिंग के अनुसार मिंट वितरण',
    tiers: [
      ['OG', 'पहले 100', 'गारंटीकृत मिंट स्थान — निःशुल्क मिंट'],
      ['WL', '101 – 250', 'व्हाइटलिस्ट'],
      ['FCFS', '251 – 500', 'पहले आने के आधार पर प्राथमिकता'],
      ['यादृच्छिक', 'अतिरिक्त 200', 'पहले 500 से बाहर के प्रतिभागियों में से यादृच्छिक चयन'],
    ],
    perks: 'धारकों के लाभ',
    perk1: 'प्रत्येक लॉन्च से पुरस्कार: NFT धारकों को प्लेटफ़ॉर्म पर प्रत्येक नए टोकन लॉन्च से पुरस्कार मिलते हैं।',
    perk2: 'लॉन्च के समय परियोजना टोकन का 2% NFT धारकों के लिए आवंटित है।',
    perk3: 'धारकों के लिए अतिरिक्त लाभों की आधिकारिक घोषणा की जाएगी।',
    opensea: 'OpenSea पर संग्रह',
    gallery: 'संग्रह की आत्माएँ',
  },
} as const;

export function NftMintPage() {
  const { lang } = useApp(); const ps = loadSettings();
  const L = STR[lang] ?? STR.en;
  return (
    <>
      <h2 style={{ marginTop: 0 }}>✦ {L.title}</h2>
      <CollectionCarousel />
      <div className="card glow" style={{ marginBottom: 16 }}>
        <div className="row between wrap">
          <h3 style={{ margin: 0 }}>{L.supply}</h3>
          <span className="badge" style={{ background: 'var(--gold)', color: 'var(--gold-text)', fontWeight: 800 }}>{L.ogFree}</span>
        </div>
        <p className="muted" style={{ lineHeight: 1.8 }}>{L.intro}</p>
        <p style={{ lineHeight: 1.8 }}>⚠️ {L.officialNotice}</p>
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
        <a href={safeHttpsUrl(ps.nftOpenSeaUrl,1024) || OFFICIAL_LINKS.opensea} target="_blank" rel="noreferrer"
          style={{ color: 'var(--gold)', fontWeight: 800 }}>{L.opensea} ↗</a>
        <p className="small muted num" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{safeHttpsUrl(ps.nftOpenSeaUrl,1024) || OFFICIAL_LINKS.opensea}</p>
      </div>
    </>
  );
}
