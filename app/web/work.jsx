import { useState } from 'preact/hooks';
import { useT } from './i18n.js';
import {
  Addr, Button, ErrorNote, H1, Icon, StatusTag, Loading, Money, Seal, SplitBar, TxProgress,
  fmtDate, fmtUsd, parseUsd, same, sealKind, short, signing, splitOf, usePageTitle, useAction, useApp, useLoad,
} from './ui.jsx';

// A final action asks once more before it runs.
function ConfirmButton({ label, ask, run, state }) {
  const t = useT();
  const [sure, setSure] = useState(false);
  if (!sure) return <Button variant="secondary" busy={state.busy} onClick={() => setSure(true)}>{label}</Button>;
  return (
    <span class="confirm">
      <span>{ask}</span>
      <Button variant="secondary" busy={state.busy} onClick={() => { setSure(false); run(); }}>{label}</Button>
      <Button variant="secondary" onClick={() => setSure(false)}>{t('common.cancel')}</Button>
    </span>
  );
}

// The buyer says "I am 18 or older" here, at the point of purchase. The name is optional.
function AgeForm() {
  const t = useT();
  const { client, me, refreshMe } = useApp();
  const [name, setName] = useState(me.profile?.displayName ?? '');
  const [adult, setAdult] = useState(false);
  const [s, run] = useAction();
  return (
    <form class="age" onSubmit={(e) => { e.preventDefault(); run(() => client.saveProfile({ displayName: name.trim() || short(me.address), adult }), 'done.profile', refreshMe); }}>
      <p>{t('work.age_lead')}</p>
      <label for="buyer-name">{t('work.age_name')}</label>
      <input id="buyer-name" value={name} maxLength={40} placeholder={short(me.address)} onInput={(e) => setName(e.target.value)} />
      <label class="check"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> {t('create.adult')}</label>
      <Button type="submit" busy={s.busy} disabled={!adult}>{t('work.age_save')}</Button>
      <TxProgress s={s} />
    </form>
  );
}

export function Work({ id }) {
  const t = useT();
  const { client, cfg, me, lang, openConnect, refreshMe } = useApp();
  const { data: w, error, reload } = useLoad(() => client.work(id), [client, id, me?.address]);
  usePageTitle(w ? `${w.title} | Kyoka` : t('app.title'));
  const [stamp, setStamp] = useState(0);
  const [buy, runBuy] = useAction();
  const [faucet, runFaucet] = useAction();
  const [price, runPrice] = useAction();
  const [stop, runStop] = useAction();
  const [newPrice, setNewPrice] = useState('');

  if (error && !w) return <><H1>{t('work.missing_title')}</H1><ErrorNote error={error} /><p><a href="#/">{t('work.back')}</a></p></>;
  if (!w) return <Loading />;

  const reviewer = me && (me.isIpOwner || me.isApprover);
  const creator = me && same(me.address, w.creator);
  const canDownload = w.purchased || creator || reviewer;
  const kind = sealKind(w.status);
  const shares = splitOf(w.price, cfg);
  const newUnits = parseUsd(newPrice);
  const priceOk = newUnits && BigInt(newUnits) >= BigInt(cfg.limits.minPrice) && BigInt(newUnits) <= BigInt(cfg.limits.maxPrice);
  const done = () => { reload(); return refreshMe(); };

  let action;
  if (canDownload) {
    action = <a class="btn btn-primary" href={`/files/${w.contentHash}/original`} download><Icon name="download" />{t('work.download')}</a>;
  } else if (w.status !== 'published') {
    action = null;
  } else if (!me) {
    action = <Button onClick={openConnect}>{t('account.start')}</Button>;
  } else if (!me.profile?.adult) {
    action = <AgeForm />;
  } else if (BigInt(me.balance) < BigInt(w.price)) {
    // The buyer cannot pay. Say how much is missing, and offer the test money where it exists.
    action = (
      <>
        <p class="note note-err"><Icon name="alert" />{t('work.short', { n: fmtUsd(BigInt(w.price) - BigInt(me.balance)) })}</p>
        {cfg.payToken.mintable && (
          <Button variant="secondary" busy={faucet.busy} onClick={() => runFaucet(signing(() => client.faucet()), 'done.faucet', refreshMe)}><Icon name="coins" size={18} />{t('account.faucet')}</Button>
        )}
        <TxProgress s={faucet} />
      </>
    );
  } else {
    // Two steps, or one when the allowance is already enough.
    const steps = [...(BigInt(me.allowance ?? 0) < BigInt(w.price) ? [['allow', 'approve']] : []), ['pay', 'buy']];
    action = (
      <>
        <ol class="steps plain">
          {steps.map(([key, at], i) => {
            const now = buy.busy && buy.step === at;
            const past = buy.busy && at === 'approve' && buy.step === 'buy';
            return (
              <li key={key} aria-current={now ? 'step' : undefined} class={now ? 'is-now' : past ? 'is-done' : ''}>
                <span class="step-no" aria-hidden="true">{past ? <Icon name="check" size={16} /> : i + 1}</span>
                {t(`work.step_${key}`)}
                {(now || past) && <span class="step-state">{t(now ? 'work.step_now' : 'work.step_done')}</span>}
              </li>
            );
          })}
        </ol>
        <Button busy={buy.busy} onClick={() => runBuy((step) => client.buy(id, { onStep: step }), 'done.buy', async () => { setStamp(stamp + 1); await done(); })}>
          {t('work.buy_for', { n: fmtUsd(w.price) })}
        </Button>
      </>
    );
  }

  return (
    <>
      <p class="backlink"><a href="#/"><Icon name="back" size={16} />{t('work.back')}</a></p>
      <div class="work">
        <div class="work-img panel panel-tile">
          <img src={canDownload ? `/files/${w.contentHash}/original` : w.previewUrl} alt={w.title} />
        </div>
        <div class="slip panel">
          <H1 class="slip-title">{w.title}</H1>
          <p>{t('tile.by', { name: w.creatorName })} <span class="muted">· {t(`cat.${w.category}`)}</span></p>
          {w.publishedAt && <p class="muted">{t('work.published', { date: fmtDate(w.publishedAt, lang) })}</p>}
          {kind && (
            <div class="slip-seal">
              <Seal key={stamp} serial={w.id} pending={kind === 'pending'} large stamp={stamp > 0} />
              {w.publishTx && <p class="muted">{t('work.record')} <Addr value={w.publishTx} kind="tx" /></p>}
            </div>
          )}
          <p class="slip-price"><Money v={w.price} stack /></p>
          <SplitBar shares={shares} label={t('split.title')} />
          <div class="slip-action">
            {w.status !== 'published' && <p><StatusTag status={w.status} /></p>}
            {action}
            <TxProgress s={buy} />
            {w.purchased && !buy.done && <p class="note note-ok"><Icon name="check" />{t('work.owned')}</p>}
            {creator && w.status === 'published' && (
              <p class="muted">{t('work.yours')}</p>
            )}
          </div>

          {creator && w.status === 'published' && (
            <div class="manage">
              <label for="new-price">{t('work.price_label')}</label>
              <div class="row">
                <input id="new-price" inputMode="decimal" value={newPrice} placeholder={fmtUsd(w.price)} onInput={(e) => setNewPrice(e.target.value)} />
                <Button variant="secondary" busy={price.busy} disabled={!priceOk}
                  onClick={() => runPrice(signing(() => client.setPrice(w.assetId, newUnits)), 'done.price', done)}>{t('work.price_change')}</Button>
              </div>
            </div>
          )}
          {creator && <TxProgress s={price} />}
          {(creator || reviewer) && (
            <div class="manage">
              {w.status === 'published' && (
                <ConfirmButton label={creator ? t('work.stop') : t('work.takedown')} ask={t('work.confirm_final')} state={stop}
                  run={() => runStop(signing(() => client.delist(w.assetId)), creator ? 'done.stop' : 'done.takedown', done)} />
              )}
              <TxProgress s={stop} />
            </div>
          )}
        </div>
      </div>

      {w.publishTx && (
        <section class="panel chain" aria-labelledby="chain-title">
          <h2 id="chain-title">{t('chain.title')}</h2>
          <ol class="lineage">
            <li>
              <b>{t('chain.ip')}</b> <span>Moriusa</span>
              <Addr value={cfg.ipAssetId} />
            </li>
            <li>
              <b>{t('chain.license')}</b>
              <a href="/legal/sale-v1.txt" target="_blank" rel="noreferrer noopener">{t('chain.terms')}</a>
              <Addr value={cfg.saleTermsId} />
            </li>
            <li>
              <b>{t('chain.work')}</b>
              <span class="wrap">{w.ipid}</span>
              <span class="row-tight"><span class="muted">{t('chain.id')}</span> <Addr value={w.assetId} /></span>
              <span class="row-tight"><span class="muted">{t('chain.approver')}</span> {w.approver && <Addr value={w.approver} kind="address" />}</span>
              <span class="row-tight"><span class="muted">{t('chain.tx')}</span> <Addr value={w.publishTx} kind="tx" /></span>
            </li>
            <li><b>{t('chain.sales')}</b> <span>{w.sales}</span></li>
          </ol>
        </section>
      )}
    </>
  );
}
