// Shown while a new search/filter/page streams in. Locale is not available here, so the label is bilingual-safe.
export default function Loading() {
  return (
    <main id="main" className="discovery" aria-busy="true">
      <p role="status" className="loading-note"><span aria-hidden="true">✦</span> <span lang="en">Loading…</span> <span lang="ar">جارٍ التحميل…</span></p>
    </main>
  );
}
