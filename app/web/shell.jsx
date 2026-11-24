// The top bar, the account menu, and the connect dialog.
import { useEffect, useRef, useState } from 'preact/hooks';
import { createDevWalletProvider, discoverWallets } from './client.js';
import { useT } from './i18n.js';
import { Addr, Button, Dialog, Icon, Mark, Money, TxProgress, fmtUsd, short, signing, useAction, useApp } from './ui.jsx';

const NAV = [['', 'nav.shop', 'bag'], ['create', 'nav.create', 'sticker'], ['me', 'nav.me', 'user']];

// The standard anvil accounts. They exist on the local test chain only.
const DEV = [
  ['dev.owner', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'],
  ['dev.creator_a', '0x90F79bf6EB2c4f870365E785982E1f101E93b906'],
  ['dev.creator_b', '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65'],
  ['dev.buyer', '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc'],
  ['dev.platform', '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'],
];

export function TopBar({ route }) {
  const t = useT();
  const { me, lang, setLang, openConnect } = useApp();
  const nav = [...NAV, ...(me && (me.isIpOwner || me.isApprover) ? [['review', 'nav.review', 'stamp']] : [])];
  const active = route.name === 'work' ? '' : route.name;
  // The server sends `todo`. An old server does not, and then no badge shows.
  const todo = { create: me?.todo?.approved, review: me?.todo?.pending };
  return (
    <header class="topbar">
      <div class="topbar-in">
        <a class="wordmark" href="#/" aria-label="Kyoka 許可"><Mark /><span>Kyoka</span></a>
        <nav class="nav" aria-label={t('nav.label')}>
          {nav.map(([name, key, icon]) => (
            <a key={name} href={`#/${name}`} aria-current={active === name ? 'page' : undefined}>
              <Icon name={icon} size={18} />{t(key)}
              {todo[name] > 0 && <><span class="tag tag-lemon count" aria-hidden="true">{todo[name]}</span><span class="sr">{t('nav.todo', { n: todo[name] })}</span></>}
            </a>
          ))}
        </nav>
        <div class="topbar-right">
          <div class="segmented lang" role="group" aria-label={t('lang.label')}>
            <button type="button" lang="ja" aria-pressed={lang === 'ja'} onClick={() => setLang('ja')}>JA</button>
            <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button>
          </div>
          {me ? <AccountMenu /> : <Button variant="secondary" onClick={openConnect}>{t('account.start')}</Button>}
        </div>
      </div>
    </header>
  );
}

function AccountMenu() {
  const t = useT();
  const { me, cfg, client, refreshMe, signOut } = useApp();
  const [open, setOpen] = useState(false);
  const [faucet, run] = useAction();
  const root = useRef();
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => (e.type === 'keydown' ? e.key === 'Escape' : !root.current.contains(e.target)) && setOpen(false);
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, [open]);
  return (
    <div class="account" ref={root}>
      <button type="button" class="btn btn-secondary btn-small account-btn" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        <Icon name="user" size={18} />
        <span class="account-name">{me.profile?.displayName ?? short(me.address)}</span>
        <span class="muted account-bal">{fmtUsd(me.balance)} USDSC</span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div class="menu panel">
          <p class="menu-name">{me.profile?.displayName}</p>
          <p><Addr value={me.address} kind="address" /></p>
          <p><span class="muted">{t('account.balance')}</span> <Money v={me.balance} /></p>
          {cfg.payToken.mintable && (
            <>
              <Button variant="secondary" busy={faucet.busy} onClick={() => run(signing(() => client.faucet()), 'done.faucet', refreshMe)}><Icon name="coins" size={18} />{t('account.faucet')}</Button>
              <TxProgress s={faucet} />
            </>
          )}
          <Button variant="secondary" onClick={signOut}>{t('account.signout')}</Button>
        </div>
      )}
    </div>
  );
}

export function ConnectDialog({ onClose }) {
  const t = useT();
  const { cfg, connectWith } = useApp();
  const [wallets, setWallets] = useState(null);
  const [s, run] = useAction();
  useEffect(() => { discoverWallets().then(setWallets); }, []);
  const go = (provider, key) => run((step) => connectWith(provider, key, step), 'done.connect', onClose);
  return (
    <Dialog title={t('connect.title')} onClose={onClose}>
      <p>{t('connect.lead')}</p>
      {wallets === null && <p class="muted">{t('common.loading')}</p>}
      {wallets?.length === 0 && <p class="note">{t('connect.none')}</p>}
      <ul class="plain wallets">
        {wallets?.map(({ info, provider }) => (
          <li key={info.uuid}>
            <button type="button" class="btn btn-secondary wallet" disabled={s.busy} onClick={() => go(provider, info.rdns)}>
              {info.icon && <img src={info.icon} alt="" width="24" height="24" />}
              {info.name}
            </button>
          </li>
        ))}
      </ul>
      {cfg.devWallet && (
        <section aria-labelledby="dev-title">
          <h3 id="dev-title">{t('connect.dev_title')}</h3>
          <p class="muted">{t('connect.dev_note')}</p>
          <ul class="plain wallets">
            {DEV.map(([key, address]) => (
              <li key={address}>
                <button type="button" class="btn btn-secondary wallet" disabled={s.busy}
                  onClick={() => go(createDevWalletProvider(cfg.rpcUrl, address), `dev:${address}`)}>
                  <span>{t(key)}</span> <span class="muted">{short(address)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <TxProgress s={s} />
      <Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>
    </Dialog>
  );
}

/** The foot of each page: who we are, the license texts, the contract, the network, and the printer color bar. */
export function Footer() {
  const t = useT();
  const { cfg } = useApp();
  const net = { 31337: 'footer.net_local', 1946: 'footer.net_minato', 1868: 'footer.net_soneium' }[cfg.chainId];
  return (
    <footer class="footer">
      <div class="footer-in">
        <div class="footer-brand">
          <Mark size={28} />
          <p>{t('footer.about')}</p>
        </div>
        <dl class="footer-facts">
          <dt>{t('footer.terms')}</dt>
          <dd><a href="/legal/personal-v1.txt" target="_blank" rel="noreferrer noopener">{t('footer.terms_personal')}</a> · <a href="/legal/sale-v1.txt" target="_blank" rel="noreferrer noopener">{t('footer.terms_sale')}</a></dd>
          <dt>{t('footer.contract')}</dt>
          <dd><Addr value={cfg.market} kind="address" /></dd>
          <dt>{t('footer.network')}</dt>
          <dd>{net ? t(net) : t('footer.net_other', { id: cfg.chainId })}{cfg.payToken.mintable && <> · {t('footer.test_token')}</>}</dd>
        </dl>
        {/* The color bar of a print sheet: the three inks and a registration mark. */}
        <svg class="colorbar" width="92" height="20" viewBox="0 0 92 20" aria-hidden="true">
          <rect x="1" y="3" width="14" height="14" class="ink-shu" /><rect x="21" y="3" width="14" height="14" class="ink-indigo" /><rect x="41" y="3" width="14" height="14" class="ink-lemon" />
          <circle cx="78" cy="10" r="5.5" class="reg" /><path d="M68.5 10h19M78 .5v19" class="reg" />
        </svg>
      </div>
    </footer>
  );
}

/** Notices that stay until the user acts: the wallet is gone, the account changed, the network is wrong. */
export function Notices() {
  const t = useT();
  const { walletLost, wrongChain, accountChanged, reconnect, switchChain, dismissAccountChanged } = useApp();
  const [s, run] = useAction();
  if (!walletLost && !wrongChain && !accountChanged) return null;
  return (
    <div class="banner">
      {accountChanged && (
        <p class="note note-err" role="status">
          <Icon name="alert" />{t('notice.account')}
          <Button variant="small" onClick={dismissAccountChanged}>{t('common.close')}</Button>
        </p>
      )}
      {walletLost && (
        <p class="note note-err" role="status">
          <Icon name="alert" />{t('notice.reconnect')}
          <Button variant="small" onClick={reconnect}>{t('notice.reconnect_do')}</Button>
        </p>
      )}
      {wrongChain && (
        <p class="note note-err" role="status">
          <Icon name="alert" />{t('notice.network')}
          <Button variant="small" busy={s.busy} onClick={() => run(() => switchChain(), 'done.network')}>{t('notice.network_do')}</Button>
        </p>
      )}
      <TxProgress s={s} />
    </div>
  );
}
