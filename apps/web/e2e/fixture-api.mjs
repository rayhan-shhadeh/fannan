// TEST-ONLY fixture API for the web e2e suite. It is NOT the FANNAN backend and its data is fictional.
// Field names mirror the real responses (apps/api: publicFields, categoryFields, profileView, GET /artists page).
import http from 'node:http';

export function startFixtureApi(port) {
  const origin = `http://127.0.0.1:${port}`;
  const page = (data) => ({ data, pagination: { hasMore: false, nextCursor: null } });
  const categories = ['Traditional Crafts', 'Modern Art', 'Digital Art', 'Photography', 'Textile Design']
    .map((name, i) => ({ id: `cat_fixture-${i}`, name, slug: `fixture-${i}`, parentId: null, childrenCount: 0 }));
  const artists = [
    ['ليلى الخليلي', 'رام الله', 'تطريز تقليدي بخيوط الحرير وألوان الأرض.'],
    ['Nour Haddad', 'Bethlehem', 'Olive-wood carving shaped by three generations of family craft.'],
    ['A very long artist display name that must wrap on a narrow phone screen without overflowing the card', null, 'A long statement that goes on and on so that the three-line clamp has to cut the text somewhere sensible for the reader to scan quickly.'],
    ['سامي', null, null], ['Rana', 'Haifa', null], ['منى القاسم', 'القدس', 'خزف مزخرف بأنماط الطبيعة الفلسطينية.'],
    ['Omar Barghouti Studio', 'Nablus', 'Contemporary prints.'], ['هديل', 'غزة', 'رسم بالألوان المائية.'],
  ].map(([displayName, location, statement], i) => ({
    id: `art_fixture${String(i).padStart(18, '0')}`, displayName, slug: `artist-fixture-${i}`, statement, location, avatarMediaId: null, status: 'approved', links: [],
  }));
  const artwork = [
    ['Olive Branch Embroidery', 'Nour Haddad', 12550, true], ['لوحة الزيتون', 'ليلى الخليلي', 89900, true],
    ['Untitled (no price yet)', 'Rana', null, false], ['Hand-painted ceramic bowl with a very long descriptive title that wraps', 'Omar Barghouti Studio', 4000, true],
  ].map(([title, name, amountMinor, withMedia], i) => ({
    id: `prd_fixture${String(i).padStart(17, '0')}`, artistId: `art_fixture${String(i).padStart(18, '0')}`, artist: { id: `art_fixture${String(i).padStart(18, '0')}`, displayName: name },
    title, price: amountMinor === null ? null : { amountMinor, currency: 'ILS' }, status: 'published',
    media: withMedia ? [{ id: `img_fixture${i}`, alt: `Fixture artwork ${i + 1}`, mimeType: 'image/svg+xml', url: `${origin}/img/${i}.svg` }] : [],
  }));
  const extra = Array.from({ length: 10 }, (_, i) => ({
    id: `prd_fixture${String(i + 4).padStart(17, '0')}`, artistId: artwork[i % 4].artistId, artist: artwork[i % 4].artist,
    title: `Fixture piece ${i + 5}`, price: { amountMinor: 10000 + i * 5000, currency: 'ILS' }, status: 'published',
    media: [{ id: `img_fixture${i + 4}`, alt: `Fixture artwork ${i + 5}`, mimeType: 'image/svg+xml', url: `${origin}/img/${(i + 4) % 4}.svg` }],
  }));
  const catalog = [...artwork, ...extra].map((item, i) => ({ ...item, categoryIds: [`cat_fixture-${i % 5}`], stock: { quantityAvailable: i % 3 === 0 ? 0 : 1, available: i % 3 !== 0 } }));
  const mediums = ['Embroidery', 'زيتون', 'Ceramic'];
  const browse = (url, search) => {
    const q = url.searchParams.get('q')?.toLowerCase();
    let rows = catalog.filter((item) => (!q || item.title.toLowerCase().includes(q))
      && (!url.searchParams.get('category-id') || item.categoryIds.includes(url.searchParams.get('category-id')))
      && (!url.searchParams.get('availability') || item.stock.available === (url.searchParams.get('availability') === 'in-stock'))
      && (!url.searchParams.get('min-price') || (item.price?.amountMinor ?? -1) >= Number(url.searchParams.get('min-price')))
      && (!url.searchParams.get('max-price') || (item.price?.amountMinor ?? Infinity) <= Number(url.searchParams.get('max-price'))));
    const sort = url.searchParams.get('sort');
    if (sort === 'price-asc' || sort === 'price-desc') rows = [...rows].sort((x, y) => ((x.price?.amountMinor ?? 1e12) - (y.price?.amountMinor ?? 1e12)) * (sort === 'price-asc' ? 1 : -1));
    const limit = Number(url.searchParams.get('limit') ?? 20);
    const offset = Number(url.searchParams.get('cursor')?.replace(/^c/, '') ?? 0);
    const slice = rows.slice(offset, offset + limit);
    const more = offset + limit < rows.length;
    const data = search ? slice.map(({ id, title, artist, price, media }) => ({ type: 'product', id, title, thumbnail: media[0] ?? null, artist, price, score: 1, highlights: [] })) : slice;
    return { data, pagination: { hasMore: more, nextCursor: more ? `c${offset + limit}` : null } };
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, origin);
    const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const image = url.pathname.match(/^\/img\/(\d)\.svg$/);
    if (image) return send(200, `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="460"><rect width="400" height="460" fill="#BDE5C8"/><circle cx="200" cy="200" r="90" fill="#8C1D40"/></svg>`, 'image/svg+xml');
    const route = url.pathname.match(/^\/(populated|empty|error)\/api\/v1\/(products|categories|artists|search|search\/filters)$/);
    if (!route) return send(404, { error: { code: 'NOT_FOUND' } });
    const [, mode, resource] = route;
    if (mode === 'error') return send(503, { error: { code: 'TEMPORARILY_UNAVAILABLE' } });
    if (resource === 'search/filters') return send(200, { categories: mode === 'empty' ? [] : categories, media: mode === 'empty' ? [] : mediums, currency: 'ILS', kinds: ['physical', 'digital'], availability: ['in-stock', 'out-of-stock'] });
    if (resource === 'products' || resource === 'search') return send(200, mode === 'empty' ? page([]) : browse(url, resource === 'search'));
    return send(200, page(mode === 'empty' ? [] : { categories, artists }[resource]));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
