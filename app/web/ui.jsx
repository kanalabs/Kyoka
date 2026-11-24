// Shared pieces: formatting, hooks, Seal, SplitBar, WorkTile, Button, Money, TxProgress, Dialog.
import { createContext } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { useT } from './i18n.js';
import { ICONS } from './icon-data.js';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);
export const IP_NAME = 'Moriusa';

// ---------------------------------------------------------------- money
const UNIT = 1_000_000n;

/** "12500000" to "12.50". At least 2 decimals, at most 6. */
export function fmtUsd(v) {
  const n = BigInt(v);
  const frac = (n % UNIT).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${(n / UNIT).toLocaleString('en-US')}.${frac}`;
}

/** "12.5" to "12500000". Returns null when the text is not a valid amount. */
export function parseUsd(s) {
  const m = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(s.trim());
  return m ? (BigInt(m[1]) * UNIT + BigInt((m[2] ?? '').padEnd(6, '0'))).toString() : null;
}

export const toYen = (v, rate) => Math.round((Number(v) / 1e6) * rate).toLocaleString('ja-JP');

/** The split of one price, with the basis points of the market. The creator gets the rest. */
export function splitOf(price, cfg) {
  const p = BigInt(price);
  const ip = (p * BigInt(cfg.ipOwnerBps)) / 10000n;
  const platform = (p * BigInt(cfg.platformBps)) / 10000n;
  return { creator: (p - ip - platform).toString(), ip: ip.toString(), platform: platform.toString() };
}

/** A date for the current language, from milliseconds. A missing value (an old server) gives an empty text. */
export const fmtDate = (ms, lang) => (ms ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(ms) : '');

export const short = (s) => (s.length > 14 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);
export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const serialOf = (id) => String(id).padStart(6, '0');

// ---------------------------------------------------------------- hooks
/** Loads data. It keeps the old data while it reloads. */
export function useLoad(fn, deps) {
  const [st, set] = useState({});
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fn().then((data) => live && set({ data }), (error) => live && set({ error }));
    return () => { live = false; };
  }, [...deps, n]);
  return { ...st, loading: st.data === undefined && !st.error, reload: () => setN((x) => x + 1) };
}

/** Sets the title of the page. Each screen calls it. */
export function usePageTitle(text) {
  useEffect(() => { document.title = text; }, [text]);
}

// A route change raises this flag. The next H1 that mounts takes the focus. The first load does not.
export const nav = { focus: false };

/** The page heading. A keyboard or screen reader user lands here after a route change. */
export function H1({ children, ...rest }) {
  const ref = useRef();
  useEffect(() => {
    if (nav.focus) { nav.focus = false; ref.current.focus(); }
  }, []);
  return <h1 tabIndex={-1} ref={ref} {...rest}>{children}</h1>;
}

export const isRejected = (e) => e?.code === 4001 || e?.code === 'user_rejected';

/**
 * State of one action that signs or sends. `run(fn, doneKey, after)` calls `fn(step)`.
 * `doneKey` is a key or a function of the result. A rejected request ends quietly.
 */
export function useAction() {
  const app = useApp();
  const [s, set] = useState({});
  const run = async (fn, doneKey, after) => {
    set({ busy: true, step: 'working' });
    try {
      const r = await fn((step) => set({ busy: true, step }));
      set({ done: typeof doneKey === 'function' ? doneKey(r) : doneKey });
      await after?.(r);
    } catch (e) {
      set(isRejected(e) ? {} : { error: e });
      if (e?.code === 'no_wallet') app.reconnect(); // the wallet is gone: ask for it now
    }
  };
  return [s, run];
}

/** Wraps an action that has no `onStep` but asks the user to confirm in the wallet. */
export const signing = (fn) => (step) => { step('confirm'); return fn(); };

// ---------------------------------------------------------------- small parts
/** One icon of the Kyoka set. It takes the text color. It is decoration: the text beside it carries the meaning. */
export function Icon({ name, size = 20 }) {
  return (
    <svg class="ic" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {ICONS[name].map(([Tag, attrs], i) => <Tag key={i} {...attrs} />)}
    </svg>
  );
}

/** The Kyoka mark: a red seal with 可, and the Indigo misregistration behind it. */
export function Mark({ size = 36 }) {
  return (
    <svg class="mark" width={size} height={size} viewBox="0 0 72 72" aria-hidden="true">
      <g transform="rotate(-6 36 36)">
        <rect x="9.5" y="9.5" width="58" height="58" rx="14" class="ink-indigo" />
        <g transform="translate(3 3)">
          <rect x="3" y="3" width="58" height="58" rx="14" class="ink-shu" />
          <rect x="8.25" y="8.25" width="47.5" height="47.5" rx="9.5" class="ink-line" stroke-width="1.5" />
          <g transform="translate(1.6 -2.2)" class="ink-line" stroke-width="5.6">
            <path d="M15.5 21.2H48.5" /><path d="M19.3 31.3H31.2V44.2H19.3Z" /><path d="M42.2 21.2V44.6Q42.2 48.6 38.2 48.6H34.4" />
          </g>
        </g>
      </g>
    </svg>
  );
}

export function errText(t, e) {
  const key = `err.${e?.code}`;
  return t.has(key) ? t(key) : t('err.generic', { msg: e?.message ?? '' });
}

export function ErrorNote({ error }) {
  const t = useT();
  return error ? <p class="note note-err" role="alert"><Icon name="alert" />{errText(t, error)}</p> : null;
}

/** The live line next to an action: current step, result, or error. */
export function TxProgress({ s }) {
  const t = useT();
  return (
    <div class="tx" aria-live="polite">
      {s.busy && <p class="note">{t(`step.${s.step}`)}</p>}
      {s.done && <p class="note note-ok"><Icon name="check" />{t(s.done)}</p>}
      <ErrorNote error={s.error} />
    </div>
  );
}

/** The one button. `variant` is "primary" (one for each view), "secondary", or "small". */
export function Button({ variant = 'primary', busy, disabled, children, ...rest }) {
  return <button type="button" class={`btn btn-${variant}`} disabled={busy || disabled} {...rest}>{children}</button>;
}

export function Money({ v, stack }) {
  const { cfg } = useApp();
  const t = useT();
  return (
    <span class={`money${stack ? ' money-stack' : ''}`}>
      <span class="money-usd">{fmtUsd(v)} USDSC</span>{' '}
      <span class="money-jpy">{t('money.approx', { n: toYen(v, cfg.jpyPerUsd) })}</span>
    </span>
  );
}

function Copy({ text }) {
  const t = useT();
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* no clipboard */ }
  };
  return (
    <>
      <button type="button" class={`btn btn-small btn-icon copy${ok ? ' is-done' : ''}`} title={t('copy.do')} onClick={copy}><Icon name={ok ? 'check' : 'copy'} size={16} /><span class="sr">{ok ? t('copy.done') : t('copy.do')}</span></button>
      <span class="sr" aria-live="polite">{ok ? t('copy.done') : ''}</span>
    </>
  );
}

/** A shortened value with a copy button. `kind` is "address" or "tx" for an explorer link. */
export function Addr({ value, kind }) {
  const { cfg } = useApp();
  const href = kind && cfg.explorerUrl ? `${cfg.explorerUrl}/${kind}/${value}` : null;
  return (
    <span class="addr">
      {href ? <a class="ext" href={href} target="_blank" rel="noreferrer noopener" title={value}>{short(value)}<Icon name="external" size={14} /></a> : <span title={value}>{short(value)}</span>}
      <Copy text={value} />
    </span>
  );
}

export function Dialog({ title, onClose, children }) {
  const box = useRef();
  useEffect(() => {
    const prev = document.activeElement;
    const list = () => [...box.current.querySelectorAll('button, a[href], input, select, textarea')].filter((x) => !x.disabled);
    (list()[0] ?? box.current).focus();
    const back = () => (prev?.isConnected ? prev : document.querySelector('#main h1'))?.focus?.(); // the opener may be gone
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const f = list();
      if (!f.length) { e.preventDefault(); return; }
      const [first, last] = [f[0], f[f.length - 1]];
      if (!box.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); back(); };
  }, []);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="dialog panel" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1} ref={box}>
        <h2 id="dialog-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the seal
/** The 証紙 seal. `pending` draws the dashed Indigo outline with 審査中. `stamp` plays the one motion. */
export function Seal({ serial, pending, large, stamp }) {
  const t = useT();
  const no = `No. ${serialOf(serial)}`;
  let ticks = '';
  for (let x = 28; x <= 222; x += 8) ticks += `M${x} 5V13M${x} 137V145`;
  for (let y = 28; y <= 122; y += 8) ticks += `M5 ${y}H13M237 ${y}H245`;
  const main = pending ? t('seal.pending') : t('seal.official');
  return (
    <svg class={`seal${pending ? ' seal-pending' : ''}${large ? ' seal-large' : ''}${stamp ? ' stamp' : ''}`}
      viewBox="0 0 250 150" role="img" aria-label={`${main} ${IP_NAME} ${no}`}>
      <rect x="2" y="2" width="246" height="146" rx="16" class="seal-back" />
      <g class="seal-ink">
        <rect x="2" y="2" width="246" height="146" rx="16" class="seal-outer" />
        <rect x="16" y="16" width="218" height="118" rx="8" class="seal-inner" />
        {!pending && <path d={ticks} class="seal-ticks" />}
        <text x="125" y="66" text-anchor="middle" class="seal-main">{main}</text>
        <text x="125" y="92" text-anchor="middle" class="seal-ip">{IP_NAME}</text>
        <text x="125" y="119" text-anchor="middle" class="seal-no">{no}</text>
      </g>
    </svg>
  );
}

/** Which seal a work shows: "approved", "pending", or null. */
/** The tag of a status. Lemon: on sale, or the creator must act. Dashed: in review. Plain: closed. */
export function StatusTag({ status }) {
  const t = useT();
  const look = { approved: ' tag-lemon', published: ' tag-lemon', pending: ' tag-pending' }[status] ?? '';
  return <span class={`tag${look} badge badge-${status}`}>{t(`status.${status}`)}</span>;
}

export const sealKind = (status) => (status === 'published' || status === 'approved' ? 'approved' : status === 'pending' ? 'pending' : null);

// ---------------------------------------------------------------- the split bar
/** `shares` is `{ creator, ip, platform }` in USDSC units. `compact` hides the three lines. */
export function SplitBar({ shares, compact, label }) {
  const { cfg } = useApp();
  const t = useT();
  const total = BigInt(shares.creator) + BigInt(shares.ip) + BigInt(shares.platform);
  const parts = ['creator', 'ip', 'platform'];
  const pct = (v) => (total === 0n ? 0 : Math.round(Number((BigInt(v) * 10000n) / total)) / 100);
  const summary = parts.map((k) => `${t(`split.${k}`)} ${fmtUsd(shares[k])}`).join(', ');
  return (
    <div class="split">
      {label && <p class="split-label">{label}</p>}
      <div class="split-bar" role="img" aria-label={summary}>
        {parts.map((k) => <span key={k} class={`seg seg-${k}`} style={{ flexGrow: Number(shares[k]) || 0 }} />)}
      </div>
      {!compact && (
        <ul class="split-list">
          {parts.map((k) => (
            <li key={k}>
              <span class={`swatch seg-${k}`} aria-hidden="true" />
              <span class="split-name">{t(`split.${k}`)} {pct(shares[k])}%</span>
              <span class="split-amt">{fmtUsd(shares[k])} USDSC <span class="money-jpy">{t('money.approx', { n: toYen(shares[k], cfg.jpyPerUsd) })}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the tile
export function WorkTile({ work, owned, children }) {
  const t = useT();
  const { cfg } = useApp();
  const kind = sealKind(work.status);
  return (
    <div class="tile-wrap">
      <a class="tile panel panel-tile" href={`#/work/${work.id}`}>
        <span class="tile-img">
          <img src={work.previewUrl} alt={work.title} loading="lazy" />
          <span class="tag tag-lemon price-tag">{fmtUsd(work.price)} USDSC</span>
          {owned && <span class="tag owned">{t('tile.owned')}</span>}
        </span>
        <span class="tile-meta">
          <strong class="tile-title">{work.title}</strong>
          <span class="muted">{t('tile.by', { name: work.creatorName })}</span>
          <span class="muted">{t('money.approx', { n: toYen(work.price, cfg.jpyPerUsd) })}</span>
        </span>
      </a>
      {kind && <span class="tile-seal"><Seal serial={work.id} pending={kind === 'pending'} /></span>}
      {children}
    </div>
  );
}

export const Loading = () => <p class="muted loading"><Icon name="clock" size={16} />{useT()('common.loading')}</p>;
