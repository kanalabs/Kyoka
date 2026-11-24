import { useState } from 'preact/hooks';
import { useT } from './i18n.js';
import { Addr, Button, ErrorNote, H1, Icon, Loading, Money, SplitBar, WorkTile, fmtDate, fmtUsd, usePageTitle, useApp, useLoad } from './ui.jsx';

const sharesOf = (s) => ({ creator: s.creatorShare, ip: s.ipOwnerShare, platform: s.platformShare });

function SignIn() {
  const t = useT();
  const { openConnect } = useApp();
  return <><p class="lead">{t('me.signin')}</p><Button onClick={openConnect}>{t('account.start')}</Button></>;
}

function Library() {
  const t = useT();
  const { client, me } = useApp();
  const { data, error, loading } = useLoad(() => client.library(), [client, me.address]);
  return (
    <>
      <ErrorNote error={error} />
      {loading && <Loading />}
      {data?.length === 0 && <p class="empty">{t('me.library_empty')} <a href="#/">{t('me.library_link')}</a></p>}
      <ul class="grid plain">
        {data?.map((w) => (
          <li key={w.id}>
            <WorkTile work={w}>
              <a class="btn btn-secondary tile-dl" href={`/files/${w.contentHash}/original`} download><Icon name="download" size={18} />{t('work.download')}</a>
            </WorkTile>
          </li>
        ))}
      </ul>
    </>
  );
}

function Rows({ sales, mine }) {
  const t = useT();
  const { lang } = useApp();
  return (
    <ul class="plain rows">
      {sales.map((s) => (
        <li key={`${s.tx}${s.assetId}`} class="panel row-sale">
          <p>
            {s.workId ? <a href={`#/work/${s.workId}`}>{s.title}</a> : s.title}
            {' · '}<Money v={s.price} />
            {s.createdAt && <span class="muted"> · {fmtDate(s.createdAt, lang)}</span>}
          </p>
          <SplitBar shares={sharesOf(s)} compact />
          <p>{t('me.received')} <strong>{fmtUsd(s[mine])} USDSC</strong></p>
        </li>
      ))}
    </ul>
  );
}

function Earnings() {
  const t = useT();
  const { client, me } = useApp();
  const { data, error, loading } = useLoad(() => client.earnings(), [client, me.address]);
  return (
    <>
      <ErrorNote error={error} />
      {loading && <Loading />}
      {data && (
        <>
          <section aria-labelledby="earn-creator">
            <h2 id="earn-creator">{t('me.earn_creator')}</h2>
            <p class="total"><span class="muted">{t('me.total')}</span> <Money v={data.asCreator.total} /></p>
            {data.asCreator.sales.length === 0 ? <p class="empty">{t('me.earn_empty')}</p> : <Rows sales={data.asCreator.sales} mine="creatorShare" />}
          </section>
          {data.asIpOwner && (
            <section aria-labelledby="earn-owner">
              <h2 id="earn-owner">{t('me.earn_owner')}</h2>
              <p class="total"><span class="muted">{t('me.total')}</span> <Money v={data.asIpOwner.total} /></p>
              {data.asIpOwner.sales.length === 0 ? <p class="empty">{t('me.earn_empty')}</p> : <Rows sales={data.asIpOwner.sales} mine="ipOwnerShare" />}
            </section>
          )}
        </>
      )}
    </>
  );
}

function Ledger() {
  const t = useT();
  const { client, lang } = useApp();
  const { data, error, loading } = useLoad(() => client.ledger(), [client]);
  return (
    <>
      <p class="lead muted">{t('me.ledger_lead')}</p>
      <ErrorNote error={error} />
      {loading && <Loading />}
      {data && (
        <>
          <section class="panel" aria-labelledby="ledger-total">
            <h2 id="ledger-total">{t('me.ledger_total')}</h2>
            <p>{t('me.ledger_count', { n: data.totals.count })} <Money v={data.totals.volume} /></p>
            <SplitBar shares={{ creator: data.totals.creator, ip: data.totals.ipOwner, platform: data.totals.platform }} />
          </section>
          {data.sales.length === 0 ? <p class="empty">{t('me.ledger_empty')}</p> : (
            <div class="panel table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t('me.col_work')}</th><th scope="col">{t('me.col_date')}</th><th scope="col">{t('me.col_price')}</th>
                    <th scope="col">{t('split.creator')}</th><th scope="col">{t('split.ip')}</th><th scope="col">{t('split.platform')}</th>
                    <th scope="col">{t('me.col_tx')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sales.map((s) => (
                    <tr key={`${s.tx}${s.assetId}`}>
                      <th scope="row">{s.workId ? <a href={`#/work/${s.workId}`}>{s.title}</a> : s.title}</th>
                      <td class="left">{fmtDate(s.createdAt, lang)}</td><td>{fmtUsd(s.price)}</td><td>{fmtUsd(s.creatorShare)}</td><td>{fmtUsd(s.ipOwnerShare)}</td><td>{fmtUsd(s.platformShare)}</td>
                      <td><Addr value={s.tx} kind="tx" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function MePage() {
  const t = useT();
  const { me } = useApp();
  usePageTitle(`${t('me.title')} | Kyoka`);
  const [tab, setTab] = useState('library');
  const tabs = [['library', 'me.tab_library', Library], ['earnings', 'me.tab_earnings', Earnings], ['ledger', 'me.tab_ledger', Ledger]];
  const Body = tabs.find(([k]) => k === tab)[2];
  return (
    <>
      <H1>{t('me.title')}</H1>
      <div class="segmented tabs">
        {tabs.map(([k, key]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{t(key)}</button>
        ))}
      </div>
      <div>
        {!me && tab !== 'ledger' ? <SignIn /> : <Body />}
      </div>
    </>
  );
}
