import { useT } from './i18n.js';
import { ErrorNote, H1, Loading, WorkTile, usePageTitle, useApp, useLoad } from './ui.jsx';

export function Shop({ query }) {
  const t = useT();
  const { client, cfg, me } = useApp();
  usePageTitle(t('app.title'));
  const { data, error, loading } = useLoad(() => client.shop(), [client, me?.address]);
  // The filter lives in the URL: "#/?cat=icon". An unknown value means "all".
  const cat = cfg.categories.includes(query.get('cat')) ? query.get('cat') : '';
  const pick = (c) => { location.hash = c ? `#/?cat=${c}` : '#/'; };
  const shown = data?.filter((w) => !cat || w.category === cat);
  const count = (c) => data.filter((w) => !c || w.category === c).length;
  return (
    <>
      <H1>{t('shop.title')}</H1>
      <p class="lead">{t('shop.lead')}</p>
      <ErrorNote error={error} />
      {loading && <Loading />}
      {data?.length === 0 && (
        <p class="empty">{t('shop.empty')} <a href="#/create">{t('shop.empty_link')}</a></p>
      )}
      {data?.length > 0 && (
        <div class="segmented chips" role="group" aria-label={t('shop.filter')}>
          {['', ...cfg.categories].map((c) => (
            <button key={c} type="button" aria-pressed={c === cat} onClick={() => pick(c)}>
              {c ? t(`cat.${c}`) : t('shop.all')} <span class="n">{count(c)}</span>
            </button>
          ))}
        </div>
      )}
      {shown?.length === 0 && data.length > 0 && (
        <p class="empty">{t('shop.filter_empty', { name: t(`cat.${cat}`) })} <a href="#/" onClick={(e) => { e.preventDefault(); pick(''); }}>{t('shop.filter_clear')}</a></p>
      )}
      <ul class="grid plain">
        {shown?.map((w) => <li key={w.id}><WorkTile work={w} owned={w.purchased} /></li>)}
      </ul>
    </>
  );
}
