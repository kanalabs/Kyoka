import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createClient, createDevWalletProvider, discoverWallets } from './client.js';
import { LangCtx, makeT } from './i18n.js';
import { ErrorNote, AppCtx, Mark, nav, same } from './ui.jsx';
import { ConnectDialog, Footer, Notices, TopBar } from './shell.jsx';
import { Shop } from './shop.jsx';
import { Work } from './work.jsx';
import { Create } from './create.jsx';
import { Review } from './review.jsx';
import { MePage } from './me.jsx';

// "#/work/3" and "#/?cat=icon". The part after "?" is the query of the screen.
const parse = () => {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [name = '', id] = path.split('/');
  return { name, id, query: new URLSearchParams(query) };
};
const keyOf = (r) => `${r.name}/${r.id ?? ''}`;

// The wallet that the user used last time. Null when it is not there.
async function savedProvider(c) {
  const saved = localStorage.getItem('kyoka_wallet') ?? '';
  return saved.startsWith('dev:') && c.devWallet
    ? createDevWalletProvider(c.rpcUrl, saved.slice(4))
    : (await discoverWallets()).find((w) => w.info.rdns === saved)?.provider;
}

function App() {
  const [lang, setLangState] = useState(() => localStorage.getItem('kyoka_lang') ?? 'ja');
  const [route, setRoute] = useState(parse);
  const [cfg, setCfg] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [me, setMe] = useState(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [walletLost, setWalletLost] = useState(false); // a session exists, but the wallet is gone
  const [wrongChain, setWrongChain] = useState(false);
  const [accountChanged, setAccountChanged] = useState(false);
  const current = useRef(keyOf(route));
  const latest = useRef();
  const anon = useRef(createClient({ baseUrl: '', provider: null }));
  const [client, setClient] = useState(anon.current);
  const t = useMemo(() => makeT(lang), [lang]);

  const setLang = (l) => { localStorage.setItem('kyoka_lang', l); setLangState(l); };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    const on = () => {
      const next = parse();
      // A change of the filter keeps the scroll and the focus. A change of the screen resets both.
      if (keyOf(next) !== current.current) {
        current.current = keyOf(next);
        nav.focus = true;
        window.scrollTo(0, 0);
        if (latest.current.me) latest.current.refreshMe().catch(() => {}); // the counts in the menu
      }
      setRoute(next);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Start: load the config, then restore the session when the saved wallet is still there.
  useEffect(() => {
    (async () => {
      try {
        const c = await anon.current.config();
        const m = await anon.current.me();
        if (m) {
          const r = await attach(c, m);
          if (r === 'other') { await anon.current.signOut(); setAccountChanged(true); setCfg(c); return; }
          setWalletLost(r === 'lost'); // the user can read, and the app asks for the wallet when an action needs it
        }
        setMe(m);
        setCfg(c);
      } catch (e) { setBootError(e); }
    })();
  }, []);

  /** Connects the saved wallet to the session of `m`. Gives "ok", "lost" (no wallet), or "other" (another account). */
  async function attach(c, m) {
    const provider = await savedProvider(c);
    const next = provider && createClient({ baseUrl: '', provider });
    const address = await next?.connect().catch(() => null);
    if (!address) return 'lost';
    if (!same(address, m.address)) return 'other';
    setClient(next);
    return 'ok';
  }

  const app = {
    cfg, client, me, lang, setLang, walletLost, wrongChain, accountChanged,
    openConnect: () => setConnectOpen(true),
    dismissAccountChanged: () => setAccountChanged(false),
    refreshMe: async () => setMe(await client.me()),
    async reconnect() {
      const r = await attach(cfg, me).catch(() => 'lost');
      if (r === 'ok') setWalletLost(false);
      else if (r === 'other') { await anon.current.signOut(); setMe(null); setClient(anon.current); setWalletLost(false); setAccountChanged(true); }
      else setConnectOpen(true);
    },
    async switchChain() { await client.connect(); setWrongChain(false); },
    async connectWith(provider, key, step) {
      const c = createClient({ baseUrl: '', provider });
      step('connect');
      await c.connect();
      step('sign');
      const m = await c.signIn();
      localStorage.setItem('kyoka_wallet', key);
      setClient(c);
      setMe(m);
      setWalletLost(false); setWrongChain(false); setAccountChanged(false);
    },
    /** `reason` is "account" when the wallet changed its account. */
    async signOut(reason) {
      await client.signOut();
      localStorage.removeItem('kyoka_wallet');
      setClient(anon.current);
      setMe(null);
      setWalletLost(false); setWrongChain(false); setAccountChanged(reason === 'account');
      location.hash = '#/';
    },
  };
  latest.current = app;

  // Events of an injected wallet. The local test wallet has none: its `on` does nothing.
  useEffect(() => {
    const p = client.provider;
    if (!p?.on || !me) return undefined;
    const onAccounts = (a) => { if (!same(a?.[0], me.address)) latest.current.signOut('account'); };
    const onChain = (id) => setWrongChain(Number(id) !== cfg.chainId);
    p.on('accountsChanged', onAccounts);
    p.on('chainChanged', onChain);
    return () => { p.removeListener?.('accountsChanged', onAccounts); p.removeListener?.('chainChanged', onChain); };
  }, [client, me?.address]);

  if (!cfg) {
    // The same view as the static markup in index.html: the mark, and one line of text.
    return (
      <LangCtx.Provider value={t}>
        <main class="boot"><Mark size={72} />{bootError ? <ErrorNote error={bootError} /> : <p class="muted">{t('common.loading')}</p>}</main>
      </LangCtx.Provider>
    );
  }
  const Screen = { '': Shop, work: Work, create: Create, review: Review, me: MePage }[route.name] ?? Shop;
  return (
    <LangCtx.Provider value={t}>
      <AppCtx.Provider value={app}>
        <a class="skip btn btn-small" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main').focus(); }}>{t('common.skip')}</a>
        <TopBar route={route} />
        <Notices />
        <main class="page" id="main" tabIndex={-1}>
          <Screen key={route.name + route.id} id={route.id} query={route.query} />
        </main>
        <Footer />
        {connectOpen && <ConnectDialog onClose={() => setConnectOpen(false)} />}
      </AppCtx.Provider>
    </LangCtx.Provider>
  );
}

render(<App />, document.getElementById('app'));
