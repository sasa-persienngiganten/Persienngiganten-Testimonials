// Pulls Google reviews (4+ stars) into the Webflow "Testimonials Main Pages" collection.
// Env: GOOGLE_API_KEY, GOOGLE_PLACE_ID, WEBFLOW_TOKEN (site token with CMS read+write).
import { createHash } from 'node:crypto';

const COLLECTION_ID = '67d9740e843768e58a017b4e'; // Testimonials Main Pages
const MIN_RATING = 4;
const COMMENT_MAX = 300; // Webflow field limit

export function toFieldData(r) {
  const text = (r.originalText?.text || r.text?.text || '').trim();
  const body = text.length > COMMENT_MAX - 2 ? text.slice(0, COMMENT_MAX - 3).trimEnd() + '…' : text;
  return {
    name: r.authorAttribution.displayName.slice(0, 256),
    slug: 'google-' + createHash('sha1').update(r.name).digest('hex').slice(0, 12),
    comment: `"${body}"`,
    'review-date': r.publishTime,
    rating: r.rating,
    // Avatar field allows max 60x60; Google photo URLs take a size suffix.
    avatar: { url: r.authorAttribution.photoUri.replace(/=s\d+/, '=s60'), alt: r.authorAttribution.displayName },
  };
}

export const keep = (r) => r.rating >= MIN_RATING && (r.originalText?.text || r.text?.text || '').trim() !== '';

async function api(url, init = {}) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${url} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function main() {
  const { GOOGLE_API_KEY, GOOGLE_PLACE_ID, WEBFLOW_TOKEN } = process.env;
  if (!GOOGLE_API_KEY || !GOOGLE_PLACE_ID || !WEBFLOW_TOKEN) throw new Error('Missing GOOGLE_API_KEY, GOOGLE_PLACE_ID or WEBFLOW_TOKEN');

  // shortcut: Places API returns at most 5 reviews per call, so the collection builds up over daily runs; switch to the Business Profile API if every review is needed.
  const place = await api(`https://places.googleapis.com/v1/places/${GOOGLE_PLACE_ID}?languageCode=sv`, {
    headers: { 'X-Goog-Api-Key': GOOGLE_API_KEY, 'X-Goog-FieldMask': 'reviews' },
  });
  const reviews = (place.reviews || []).filter(keep);

  const wf = { Authorization: `Bearer ${WEBFLOW_TOKEN}`, 'Content-Type': 'application/json' };
  const existing = new Map(); // slug -> item
  for (let offset = 0; ; offset += 100) {
    const page = await api(`https://api.webflow.com/v2/collections/${COLLECTION_ID}/items?limit=100&offset=${offset}`, { headers: wf });
    page.items.forEach((i) => existing.set(i.fieldData.slug, i));
    if (offset + 100 >= page.pagination.total) break;
  }

  let added = 0;
  for (const r of reviews) {
    const fieldData = toFieldData(r);
    const item = existing.get(fieldData.slug);
    if (item) {
      // Backfills older items and follows reviewers who change their stars.
      if (item.fieldData.rating !== r.rating) {
        await api(`https://api.webflow.com/v2/collections/${COLLECTION_ID}/items/${item.id}/live`, {
          method: 'PATCH', headers: wf, body: JSON.stringify({ fieldData: { rating: r.rating } }),
        });
        console.log(`Rating updated: ${fieldData.name} -> ${r.rating}★`);
      }
      continue;
    }
    await api(`https://api.webflow.com/v2/collections/${COLLECTION_ID}/items/live`, {
      method: 'POST', headers: wf,
      body: JSON.stringify({ isArchived: false, isDraft: false, fieldData }),
    });
    added++;
    console.log(`Added: ${fieldData.name} (${r.rating}★, ${r.publishTime})`);
  }
  console.log(`Done. ${reviews.length} reviews with ${MIN_RATING}+ stars from Google, ${added} new.`);
}

if (process.argv[1]?.endsWith('sync.mjs')) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
