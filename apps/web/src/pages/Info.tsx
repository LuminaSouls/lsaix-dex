import { CONTRACTS, EXPLORER_URL, OFFICIAL_LINKS, SUPPORT_EMAIL, ZERO, contractLabel, explorerAddressUrl, type ContractKey } from '../config';
import { infoSections, REPO_URL } from '../content/info';
import { useApp } from '../state/AppContext';
import { DemoBadge, TestnetBadge } from '../components/ui';
import { OfficialLinksList } from '../components/OfficialLinks';
import { shortAddr } from '../lib/format';

/** Shared Info page: How to Use / Project Links & Accounts /
 *  Transparency & Fees / Security & Audit / Help & Support.
 *  Drawer deep-links via #/info?section=howto (Shell scrolls to #sec-howto). */
export function InfoPage() {
  const { t, lang, section } = useApp();
  const deployedContracts = (Object.keys(CONTRACTS) as ContractKey[])
    .filter((k) => CONTRACTS[k] !== ZERO);
  const linkList = (rows: [string, string][]) => (
    <div className="list">
      {rows.map(([label, url]) => (
        <div key={url} className="list-item">
          <span className="grow"><b>{label}</b><br /><span className="xs muted mono">{url}</span></span>
          <a className="btn sm" href={url} target="_blank" rel="noopener noreferrer">↗</a>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <div className="page-head">
        <div className="row wrap"><h1 style={{ margin: 0 }}>{t('info')}</h1><TestnetBadge /><DemoBadge /></div>
      </div>
      <div className="grid" style={{ gap: 16 }}>
        {infoSections(lang).map((sec) => (
          <section key={sec.id} id={`sec-${sec.id}`} className="card info-section"
            style={section?.name === sec.id ? { borderColor: 'var(--gold)' } : undefined}>
            <h2>{sec.icon} {sec.title}</h2>
            <p className="muted">{sec.intro}</p>
            {sec.blocks.map((b) => (
              <div key={b.h}>
                <h3 className="gold">{b.h}</h3>
                <ul className="info-list">
                  {b.lines.map((line, i) => <li key={i}>{line}</li>)}
                </ul>
              </div>
            ))}
            {sec.id === 'links' && (
              <>
                <OfficialLinksList />
                {linkList([[t('repoLink'), REPO_URL]])}
                <div className="list">
                  <div className="list-item">
                    <span className="grow"><b>{t('supportEmail')}</b><br />
                      <span className="xs muted mono">{SUPPORT_EMAIL}</span></span>
                    <a className="btn sm" href={`mailto:${SUPPORT_EMAIL}`}>✉</a>
                  </div>
                </div>
                <h3 className="gold" style={{ marginTop: 16 }}>{t('contractsOnExplorer')}</h3>
                {deployedContracts.length === 0 ? (
                  <p className="muted">{t('contractsAfterDeploy')}</p>
                ) : (
                  <div className="list">
                    {deployedContracts.map((k) => (
                      <div key={k} className="list-item">
                        <span className="grow small"><b>{contractLabel(k, lang)}</b></span>
                        <a className="mono small" target="_blank" rel="noopener noreferrer"
                          href={explorerAddressUrl(CONTRACTS[k])}>
                          {shortAddr(CONTRACTS[k])} ↗
                        </a>
                      </div>
                    ))}
                  </div>
                )}
                <p><a href={EXPLORER_URL} target="_blank" rel="noopener noreferrer">
                  explorer.testnet.chain.robinhood.com ↗</a></p>
              </>
            )}
            {sec.id === 'transparency' && linkList([[t('transparencyRepo'), REPO_URL]])}
            {sec.id === 'help' && (
              <>
                <div className="list">
                  <div className="list-item">
                    <span className="grow"><b>{t('supportEmail')}</b><br />
                      <span className="xs muted mono">{SUPPORT_EMAIL}</span></span>
                    <a className="btn sm" href={`mailto:${SUPPORT_EMAIL}`}>✉</a>
                  </div>
                </div>
                {linkList([['X — @LuminaSoulsNFT', OFFICIAL_LINKS.x], [t('discord'), OFFICIAL_LINKS.discord]])}
              </>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
