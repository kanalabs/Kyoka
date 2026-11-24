import { useState } from 'preact/hooks';
import { useT } from './i18n.js';
import { Addr, Button, ErrorNote, H1, Icon, Loading, Money, Seal, TxProgress, signing, usePageTitle, useAction, useApp, useLoad } from './ui.jsx';

const PRESETS = ['not_moriusa', 'guidelines', 'quality', 'ai'];

function Settings() {
  const t = useT();
  const { cfg, client } = useApp();
  const on = useLoad(() => (cfg.approver ? client.isApprover(cfg.approver) : Promise.resolve(false)), [client]);
  const [s, run] = useAction();
  const cats = cfg.autoApproveCategories.map((c) => t(`cat.${c}`)).join(', ');
  return (
    <section class="panel settings" aria-labelledby="settings-title">
      <h2 id="settings-title">{t('review.settings')}</h2>
      {!cfg.approver ? <p class="muted">{t('review.no_approver')}</p> : (
        <>
          <label class="check">
            <input type="checkbox" checked={!!on.data} disabled={s.busy || on.data === undefined}
              onChange={(e) => run(signing(() => client.setApprover(cfg.approver, e.target.checked)), 'done.setting', on.reload)} />
            {t('review.auto', { cats })}
          </label>
          <p class="muted">{t('review.auto_state')} <strong>{on.data === undefined ? '…' : t(on.data ? 'review.on' : 'review.off')}</strong></p>
          <TxProgress s={s} />
        </>
      )}
    </section>
  );
}

function Desk() {
  const t = useT();
  const { client, refreshMe } = useApp();
  const queue = useLoad(() => client.reviewQueue(), [client]);
  const [gone, setGone] = useState([]); // works that the user has judged. The list hides them before the reload ends.
  const [stamped, setStamped] = useState(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [s, run] = useAction();
  const list = (queue.data ?? []).filter((x) => !gone.includes(x.id));
  const w = stamped ?? list[0];
  const next = (id) => { setGone([...gone, id]); setRejecting(false); setReason(''); queue.reload(); refreshMe(); };

  if (queue.error) return <ErrorNote error={queue.error} />;
  if (queue.loading) return <Loading />;
  // The result of the last judgement shows beside the counter. The buttons below belong to the next work.
  const last = s.done && <p class="note note-ok" role="status"><Icon name="check" />{t(s.done)}</p>;
  if (!w) return <>{last}<p class="empty">{t('review.empty')}</p><ErrorNote error={s.error} /></>;
  const approve = () => run(signing(() => client.approve(w.id)), 'done.approve', () => {
    setStamped(w);
    setTimeout(() => { setStamped(null); next(w.id); }, 1400);
  });
  const checks = [
    t('review.check_file', { w: w.width, h: w.height }), t('review.check_dup'), t('review.check_title'),
    t('review.check_adult'), t('review.check_member'), t('review.check_human'),
  ];
  return (
    <>
      {last}
      <p class="muted">{t('review.left', { n: list.length })}</p>
      <div class="desk">
        <div class="desk-img panel panel-tile">
          <img src={`/files/${w.contentHash}/original`} alt={w.title} />
          {stamped && <span class="tile-seal desk-seal"><Seal serial={w.id} stamp /></span>}
        </div>
        <div class="panel desk-info">
          <h2>{w.title}</h2>
          <dl class="facts">
            <dt>{t('review.creator')}</dt><dd>{w.creatorName} <Addr value={w.creator} kind="address" /></dd>
            <dt>{t('review.category')}</dt><dd>{t(`cat.${w.category}`)}</dd>
            <dt>{t('review.price')}</dt><dd><Money v={w.price} /></dd>
            <dt>{t('review.hash')}</dt><dd><Addr value={w.contentHash} /></dd>
          </dl>
          <p><a href={`/files/${w.contentHash}/original`} target="_blank" rel="noreferrer noopener">{t('review.open_original')}</a></p>
          <h3>{t('review.checks')}</h3>
          <ul class="checks">{checks.map((c) => <li key={c}><Icon name="check" size={16} />{c}</li>)}</ul>
          {rejecting ? (
            <div>
              <p class="presets-label">{t('review.presets')}</p>
              <div class="presets">
                {PRESETS.map((k) => <button key={k} type="button" class="btn btn-small" onClick={() => setReason(t(`review.preset_${k}`))}>{t(`review.preset_${k}`)}</button>)}
              </div>
              <label for="reason">{t('review.reason')}</label>
              <textarea id="reason" rows="3" maxLength={300} value={reason} onInput={(e) => setReason(e.target.value)} />
              <div class="actions">
                <Button busy={s.busy} disabled={!reason.trim() || !!stamped}
                  onClick={() => run(() => client.reject(w.id, reason.trim()), 'done.reject', () => next(w.id))}>{t('review.reject_do')}</Button>
                <Button variant="secondary" onClick={() => setRejecting(false)}>{t('common.cancel')}</Button>
              </div>
            </div>
          ) : (
            <div class="actions">
              <Button busy={s.busy} disabled={!!stamped} onClick={approve}>{t('review.approve')}</Button>
              <Button variant="secondary" busy={s.busy} disabled={!!stamped} onClick={() => setRejecting(true)}>{t('review.reject')}</Button>
            </div>
          )}
          <TxProgress s={{ ...s, done: null }} />
        </div>
      </div>
    </>
  );
}

export function Review() {
  const t = useT();
  const { me, openConnect } = useApp();
  usePageTitle(`${t('review.title')} | Kyoka`);
  if (!me) return <><H1>{t('review.title')}</H1><p class="lead">{t('review.signin')}</p><Button onClick={openConnect}>{t('account.start')}</Button></>;
  if (!me.isIpOwner && !me.isApprover) return <><H1>{t('review.title')}</H1><p class="empty">{t('review.not_for_you')}</p></>;
  return (
    <>
      <H1>{t('review.title')}</H1>
      <Desk />
      {me.isIpOwner && <Settings />}
    </>
  );
}
