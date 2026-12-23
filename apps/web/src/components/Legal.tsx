import { useState } from 'react';
import type { Lang } from '../i18n';
import { useApp } from '../state/AppContext';

/**
 * Formal market-risk notice shown inside the Terms in every supported
 * language (12). Typed as Record<Lang, string> so a missing language is a
 * compile error, not a silent English fallback.
 */
export const MARKET_RISK_NOTICE: Record<Lang, string> = {
  en: 'Market-risk notice: Upon launch, digital assets and NFTs are subject to market volatility and may lose part or all of their value. The project does not guarantee profits, does not promise substantial or any returns, and bears no liability for market losses you may incur, including losses arising from buying, selling, or holding NFTs after launch. You alone are responsible for your decisions; do not commit funds you cannot afford to lose.',
  ar: 'تنبيه بشأن مخاطر السوق: عند الإطلاق، تخضع الأصول الرقمية والرموز غير القابلة للاستبدال (NFTs) لتقلبات السوق، وقد تفقد جزءًا من قيمتها أو قيمتها كاملة. لا يضمن المشروع تحقيق أرباح، ولا يَعِد بعوائد كبيرة أو بأي عوائد، ولا يتحمل المسؤولية عن خسائر السوق التي قد تلحق بك، بما في ذلك الخسائر الناشئة عن شراء الرموز غير القابلة للاستبدال أو بيعها أو الاحتفاظ بها بعد الإطلاق. أنت وحدك المسؤول عن قراراتك؛ فلا تُخصِّص أموالًا لا تستطيع تحمّل خسارتها.',
  es: 'Aviso de riesgo de mercado: Tras el lanzamiento, los activos digitales y los NFT están sujetos a la volatilidad del mercado y pueden perder parte o la totalidad de su valor. El proyecto no garantiza beneficios, no promete rendimientos elevados ni de ningún tipo, y no asume responsabilidad por las pérdidas de mercado que puedas sufrir, incluidas las derivadas de comprar, vender o mantener NFT después del lanzamiento. Tú eres el único responsable de tus decisiones; no comprometas fondos que no puedas permitirte perder.',
  fr: 'Avis relatif au risque de marché : Après le lancement, les actifs numériques et les NFT sont soumis à la volatilité du marché et peuvent perdre une partie ou la totalité de leur valeur. Le projet ne garantit aucun bénéfice, ne promet aucun rendement important ni aucun rendement, et n’assume aucune responsabilité pour les pertes de marché que vous pourriez subir, y compris celles résultant de l’achat, de la vente ou de la détention de NFT après le lancement. Vous êtes seul responsable de vos décisions ; n’engagez pas de fonds que vous ne pouvez pas vous permettre de perdre.',
  de: 'Hinweis zum Marktrisiko: Nach dem Start unterliegen digitale Vermögenswerte und NFTs Marktschwankungen und können einen Teil oder ihren gesamten Wert verlieren. Das Projekt garantiert keine Gewinne, verspricht keine hohen oder sonstigen Erträge und übernimmt keine Haftung für Marktverluste, die Ihnen entstehen können, einschließlich Verlusten aus dem Kauf, Verkauf oder Halten von NFTs nach dem Start. Sie allein sind für Ihre Entscheidungen verantwortlich; setzen Sie keine Mittel ein, deren Verlust Sie sich nicht leisten können.',
  pt: 'Aviso de risco de mercado: Após o lançamento, os ativos digitais e os NFTs estão sujeitos à volatilidade do mercado e podem perder parte ou todo o seu valor. O projeto não garante lucros, não promete retornos elevados nem quaisquer retornos, e não assume responsabilidade por perdas de mercado que você possa sofrer, incluindo perdas decorrentes da compra, venda ou manutenção de NFTs após o lançamento. Você é o único responsável pelas suas decisões; não comprometa fundos que não possa se dar ao luxo de perder.',
  ru: 'Уведомление о рыночном риске: После запуска цифровые активы и NFT подвержены рыночной волатильности и могут потерять часть или всю свою стоимость. Проект не гарантирует прибыль, не обещает высоких или каких-либо доходов и не несёт ответственности за рыночные убытки, которые вы можете понести, включая убытки от покупки, продажи или удержания NFT после запуска. Вы несёте единоличную ответственность за свои решения; не вкладывайте средства, потерю которых вы не можете себе позволить.',
  tr: 'Piyasa riski bildirimi: Lansmandan sonra dijital varlıklar ve NFT’ler piyasa dalgalanmalarına tabidir ve değerlerinin bir kısmını veya tamamını kaybedebilir. Proje kâr garantisi vermez, yüksek veya herhangi bir getiri vaat etmez ve lansmandan sonra NFT satın alma, satma veya elde tutmaktan kaynaklananlar da dahil olmak üzere uğrayabileceğiniz piyasa kayıplarından sorumlu değildir. Kararlarınızdan yalnızca siz sorumlusunuz; kaybetmeyi göze alamayacağınız fonları ayırmayın.',
  zh: '市场风险提示：上线后，数字资产和 NFT 会受到市场波动的影响，可能损失部分或全部价值。本项目不保证盈利，不承诺高额或任何收益，也不承担您可能遭受的市场损失，包括上线后购买、出售或持有 NFT 所产生的损失。您应对自己的决定负全部责任；请勿投入您无法承受损失的资金。',
  ja: '市場リスクに関する通知：ローンチ後、デジタル資産およびNFTは市場の変動の影響を受け、価値の一部または全部を失う可能性があります。本プロジェクトは利益を保証せず、多額の収益やいかなる収益も約束せず、ローンチ後にNFTを購入、売却、または保有することにより生じる損失を含め、お客様が被る可能性のある市場損失について責任を負いません。決定に対する責任はお客様のみにあります。失う余裕のない資金を投じないでください。',
  ko: '시장 위험 고지: 출시 이후 디지털 자산과 NFT는 시장 변동성의 영향을 받으며 가치의 일부 또는 전부를 잃을 수 있습니다. 본 프로젝트는 수익을 보장하지 않으며, 높은 수익이나 어떠한 수익도 약속하지 않고, 출시 후 NFT를 구매, 판매 또는 보유함으로써 발생하는 손실을 포함하여 귀하가 입을 수 있는 시장 손실에 대해 책임을 지지 않습니다. 귀하의 결정에 대한 책임은 전적으로 귀하에게 있습니다. 잃어도 감당할 수 없는 자금을 투입하지 마십시오.',
  hi: 'बाज़ार जोखिम सूचना: लॉन्च के बाद डिजिटल परिसंपत्तियाँ और NFT बाज़ार के उतार-चढ़ाव के अधीन होते हैं और अपने मूल्य का एक हिस्सा या पूरा मूल्य खो सकते हैं। यह परियोजना लाभ की गारंटी नहीं देती, बड़े या किसी भी प्रकार के प्रतिफल का वादा नहीं करती, और लॉन्च के बाद NFT खरीदने, बेचने या रखने से होने वाले नुकसान सहित बाज़ार में आपको हो सकने वाले किसी भी नुकसान के लिए उत्तरदायी नहीं है। आपके निर्णयों के लिए आप स्वयं ही जिम्मेदार हैं; ऐसे धन का उपयोग न करें जिसे खोना आप वहन नहीं कर सकते।',
};

/**
 * Terms / Privacy links for the wallet start card and the footer.
 * Original look: both links side by side on one row, each in exactly
 * half the row, so long translations (German, French, Russian, Hindi…)
 * wrap inside their own half in all 12 languages instead of colliding
 * with the neighbouring link or leaving the screen.
 */
export function LegalLinks({ className = '' }: { className?: string }) {
  const { t, lang } = useApp();
  const [legal, setLegal] = useState<'terms' | 'privacy' | null>(null);
  return (
    <>
      <nav className={`legal-links ${className}`.trim()} aria-label={`${t('termsTitle')} / ${t('privacyTitle')}`}>
        <button type="button" className="legal-link" onClick={() => setLegal('terms')}>
          {t('termsTitle')}
        </button>
        <button type="button" className="legal-link" onClick={() => setLegal('privacy')}>
          {t('privacyTitle')}
        </button>
      </nav>
      {legal && (
        <div className="wallet-modal-backdrop" onClick={() => setLegal(null)}>
          <div className="wallet-modal legal-modal" onClick={(e) => e.stopPropagation()}
            role="dialog" aria-modal="true"
            aria-label={legal === 'terms' ? t('termsTitle') : t('privacyTitle')}>
            <h2>{legal === 'terms' ? t('termsTitle') : t('privacyTitle')}</h2>
            <p className="muted legal-body">
              {legal === 'terms' ? t('termsBody') : t('privacyBody')}
            </p>
            {legal === 'terms' && (
              <p className="notice legal-notice">{MARKET_RISK_NOTICE[lang]}</p>
            )}
            <button type="button" className="btn ghost block" onClick={() => setLegal(null)}>
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
