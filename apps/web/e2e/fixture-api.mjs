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
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, origin);
    const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const image = url.pathname.match(/^\/img\/(\d)\.svg$/);
    if (image) return send(200, `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="460"><rect width="400" height="460" fill="#BDE5C8"/><circle cx="200" cy="200" r="90" fill="#8C1D40"/></svg>`, 'image/svg+xml');
    const route = url.pathname.match(/^\/(populated|empty|error)\/api\/v1\/(products|categories|artists)$/);
    if (!route) return send(404, { error: { code: 'NOT_FOUND' } });
    const [, mode, resource] = route;
    if (mode === 'error') return send(503, { error: { code: 'TEMPORARILY_UNAVAILABLE' } });
    const full = { products: artwork, categories, artists }[resource];
    return send(200, page(mode === 'empty' ? [] : full));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
