import { useEffect, useState } from 'preact/hooks';
import { useT } from './i18n.js';
import {
  Button, ErrorNote, H1, Icon, Loading, Money, Seal, SplitBar, TxProgress,
  StatusTag, fmtDate, parseUsd, sealKind, splitOf, usePageTitle, useAction, useApp, useLoad,
} from './ui.jsx';

// An approved work waits for its creator. A work that needs an action comes first.
const ORDER = ['approved', 'pending', 'published', 'rejected', 'delisted'];
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** What will happen, in four short lines. The shares come from the config. */
function Intro() {
  const t = useT();
  const { cfg } = useApp();
  const ip = cfg.ipOwnerBps / 100;
  const platform = cfg.platformBps / 100;
  const vars = { ip, platform, creator: 100 - ip - platform };
  return (
    <ol class="flow">
      {['flow1', 'flow2', 'flow3', 'flow4'].map((k) => <li key={k}>{t(`create.${k}`, vars)}</li>)}
    </ol>
  );
}

function Profile() {
  const t = useT();
  const { client, me, refreshMe } = useApp();
  const [name, setName] = useState(me.profile?.displayName ?? '');
  const [adult, setAdult] = useState(!!me.profile?.adult);
  const [s, run] = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => client.saveProfile({ displayName: name.trim(), adult }), 'done.profile', refreshMe); }}>
      <label for="display-name">{t('create.name')}</label>
      <input id="display-name" value={name} maxLength={40} required onInput={(e) => setName(e.target.value)} />
      <label class="check"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /> {t('create.adult')}</label>
      <Button type="submit" busy={s.busy} disabled={!name.trim() || !adult}>{t('create.profile_save')}</Button>
      <TxProgress s={s} />
    </form>
  );
}

function License() {
  const t = useT();
  const { client, refreshMe } = useApp();
  const text = useLoad(() => fetch('/legal/sale-v1.txt').then((r) => r.text()), []);
  const [s, run] = useAction();
  return (
    <>
      <pre class="scroll panel" tabIndex={0} aria-label={t('create.license_label')}>{text.data ?? t('common.loading')}</pre>
      <Button busy={s.busy} disabled={text.data === undefined} onClick={() => run((step) => client.acquireLicense('sale', { onStep: step }), 'done.license', refreshMe)}>
        {t('create.license_get')}
      </Button>
      <TxProgress s={s} />
    </>
  );
}

function SubmitForm({ onSubmitted }) {
  const t = useT();
  const { client, cfg, refreshMe } = useApp();
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(cfg.categories[0]);
  const [price, setPrice] = useState('5');
  const [human, setHuman] = useState(false);
  const [dims, setDims] = useState(null); // the size that the browser reads: { w, h } or { bad: true }
  const [round, setRound] = useState(0);
  const [s, run] = useAction();
  useEffect(() => {
    setDims(null);
    if (!file) { setUrl(null); return undefined; }
    const u = URL.createObjectURL(file);
    setUrl(u);
    const img = new Image();
    img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => setDims({ bad: true });
    img.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const { minPx, maxPx, maxBytes } = cfg.limits;
  const units = parseUsd(price);
  const priceOk = units && BigInt(units) >= BigInt(cfg.limits.minPrice) && BigInt(units) <= BigInt(cfg.limits.maxPrice);
  // The server checks the same rules again. Here the user sees the one problem at once.
  const problem = !file ? null
    : !TYPES.includes(file.type) ? 'err.bad_file_type'
      : file.size > Number(maxBytes) ? 'err.file_too_large'
        : dims?.bad ? 'err.bad_image'
          : dims && (Math.min(dims.w, dims.h) < Number(minPx) || Math.max(dims.w, dims.h) > Number(maxPx)) ? 'create.dim_bad' : null;
  const ready = file && dims && !dims.bad && !problem && title.trim() && priceOk && human;
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData();
    form.set('file', file);
    form.set('title', title.trim());
    form.set('category', category);
    form.set('price', units);
    form.set('humanMade', 'true');
    // The form keeps its values when the server refuses. It clears only after a success.
    run(() => client.submitWork(form), (w) => (w.status === 'approved' ? 'done.submit_auto' : 'done.submit'), async (w) => {
      setFile(null); setTitle(''); setHuman(false); setRound(round + 1);
      onSubmitted(w);
      await refreshMe();
    });
  };
  return (
    <form onSubmit={submit} class="submit">
      <label for="file">{t('create.file')}</label>
      <p id="file-rules" class="help">{t('create.file_rules', { min: minPx, max: maxPx, mb: Number(maxBytes) / 1048576 })}</p>
      {/* The real file input covers the drop area with opacity 0. Click, keyboard, and drag-and-drop go to it. */}
      <div class={`drop${file ? ' has-file' : ''}`}>
        {url && !problem ? <img class="thumb" src={url} alt={t('create.preview_alt')} /> : <Icon name="upload" size={28} />}
        <span class="drop-text">
          <strong class="wrap">{file ? file.name : t('create.drop')}</strong>
          <span class="muted">{file ? `${(file.size / 1048576).toFixed(2)} MB${dims?.w ? ` · ${dims.w}×${dims.h} px` : ''} · ${t('create.drop_change')}` : t('create.drop_hint')}</span>
        </span>
        <input key={round} id="file" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="file-rules" onChange={(e) => setFile(e.target.files[0] ?? null)} />
      </div>
      {problem && <p class="note note-err" role="alert"><Icon name="alert" />{t(problem, { w: dims?.w, h: dims?.h })}</p>}
      <label for="title">{t('create.title')}</label>
      <input id="title" value={title} maxLength={80} required onInput={(e) => setTitle(e.target.value)} />
      <label for="category">{t('create.category')}</label>
      <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
        {cfg.categories.map((c) => <option key={c} value={c}>{t(`cat.${c}`)}</option>)}
      </select>
      <label for="price">{t('create.price')}</label>
      <p id="price-help" class="help">{t('create.price_help', { min: Number(cfg.limits.minPrice) / 1e6, max: Number(cfg.limits.maxPrice) / 1e6 })}</p>
      <input id="price" inputMode="decimal" value={price} aria-describedby="price-help" onInput={(e) => setPrice(e.target.value)} />
      {priceOk && (
        <>
          <p><Money v={units} /></p>
          <SplitBar shares={splitOf(units, cfg)} label={t('create.split_preview')} />
        </>
      )}
      {!priceOk && <p class="note note-err"><Icon name="alert" />{t('err.bad_price')}</p>}
      <label class="check"><input type="checkbox" checked={human} onChange={(e) => setHuman(e.target.checked)} /> {t('create.human')}</label>
      <p class="help">{t('create.auto_note')}</p>
      <Button type="submit" busy={s.busy} disabled={!ready}>{t('create.submit')}</Button>
      <TxProgress s={s} />
    </form>
  );
}

function MyWork({ w, onChange }) {
  const t = useT();
  const { client, lang, refreshMe } = useApp();
  const [s, run] = useAction();
  const kind = sealKind(w.status);
  return (
    <li class="mywork panel" id={`work-${w.id}`} tabIndex={-1}>
      <img class="thumb" src={w.previewUrl} alt={w.title} />
      <div class="mywork-body">
        <p><strong>{w.title}</strong></p>
        <p class="status"><StatusTag status={w.status} /> <span class="muted">{t(`cat.${w.category}`)}</span></p>
        {w.createdAt && <p class="muted">{t('create.submitted', { date: fmtDate(w.createdAt, lang) })}</p>}
        {w.status === 'rejected' && <p>{t('create.reason', { reason: w.rejectReason })}</p>}
        {w.status === 'approved' && (
          <Button busy={s.busy} onClick={() => run((step) => client.publishWork(w.id, { onStep: step }), 'done.publish', async () => { onChange(); await refreshMe(); })}>
            {t('create.publish')}
          </Button>
        )}
        {w.status === 'published' && <a href={`#/work/${w.id}`}>{t('create.open')}</a>}
        <TxProgress s={s} />
      </div>
      {kind && <Seal serial={w.id} pending={kind === 'pending'} />}
    </li>
  );
}

export function Create() {
  const t = useT();
  const { me, client, openConnect } = useApp();
  usePageTitle(`${t('nav.create')} | Kyoka`);
  const works = useLoad(() => (me ? client.myWorks() : Promise.resolve([])), [client, me?.address]);
  if (!me) {
    return <><H1>{t('create.title_page')}</H1><Intro /><Button onClick={openConnect}>{t('account.start')}</Button></>;
  }
  const list = works.data && ORDER.flatMap((st) => works.data.filter((w) => w.status === st));
  const approved = list?.filter((w) => w.status === 'approved') ?? [];
  const showApproved = (e) => {
    e.preventDefault();
    const li = document.getElementById(`work-${approved[0].id}`);
    li.scrollIntoView({ block: 'center' });
    li.focus();
  };
  const done = [!!(me.profile?.adult && me.profile.displayName), me.member, !!me.agreements?.sale];
  const current = done.indexOf(false);
  const steps = [['create.step_profile', Profile], ['create.step_member', Membership], ['create.step_license', License]];
  return (
    <>
      <H1>{t('create.title_page')}</H1>
      {approved.length > 0 && (
        <p class="panel todo" role="status">
          {t(approved.length === 1 ? 'create.approved_one' : 'create.approved_many', { n: approved.length })}{' '}
          <a href="#/create" onClick={showApproved}>{t('create.approved_go')}</a>
        </p>
      )}
      {current !== -1 && <Intro />}
      <p class="lead">{t('create.lead')}</p>
      <ol class="checklist">
        {steps.map(([key, Body], i) => (
          <li key={key} class={`panel ${done[i] ? 'is-done' : i === current ? 'is-now' : 'is-locked'}`}>
            <h2>
              <span class="step-no" aria-hidden="true">{done[i] ? <Icon name="check" size={16} /> : i + 1}</span>
              {t(key)} <span class="step-state">{t(done[i] ? 'create.state_done' : i === current ? 'create.state_now' : 'create.state_locked')}</span>
            </h2>
            {i === current && <div class="step-body"><Body /></div>}
          </li>
        ))}
        <li class={`panel ${current === -1 ? 'is-now' : 'is-locked'}`}>
          <h2>
            <span class="step-no" aria-hidden="true">4</span>
            {t('create.step_submit')} <span class="step-state">{t(current === -1 ? 'create.state_now' : 'create.state_locked')}</span>
          </h2>
          {current === -1 && <div class="step-body"><SubmitForm onSubmitted={works.reload} /></div>}
        </li>
      </ol>

      <h2 class="section">{t('create.mine')}</h2>
      <ErrorNote error={works.error} />
      {works.loading && <Loading />}
      {works.data?.length === 0 && <p class="empty">{t('create.mine_empty')}</p>}
      <ul class="plain mine">
        {list?.map((w) => <MyWork key={w.id} w={w} onChange={works.reload} />)}
      </ul>
    </>
  );
}

function Membership() {
  const t = useT();
  const { client, refreshMe } = useApp();
  const [s, run] = useAction();
  return (
    <>
      <p>{t('create.member_text')}</p>
      <Button busy={s.busy} onClick={() => run((step) => client.join({ onStep: step }), 'done.join', refreshMe)}>{t('create.member_get')}</Button>
      <TxProgress s={s} />
    </>
  );
}
