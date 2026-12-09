// Houdt per titel op de watchlist bij op welke streamingdiensten hij staat en sinds wanneer,
// en legt vast wanneer hij ergens bij komt ("in") of verdwijnt ("out").
//
// JustWatch-gegevens schommelen soms: een dienst staat er één keer niet, of één keer onterecht wel.
// Daarom telt een nieuwe dienst pas als hij twee runs achter elkaar te zien is, en een verdwenen dienst
// pas als hij minstens CONFIRM_GONE lang niet meer is gezien.

export const CONFIRM_GONE = 20 * 3600e3;          // 20 uur
const KEEP_EVENTS = 90 * 864e5;                    // gebeurtenissen 90 dagen bewaren
const MAX_EVENTS = 500;

const streamIds = o => o ? [...new Set([...(o.flatrate || []), ...(o.free || []), ...(o.ads || [])])].map(String) : null;

// state: { [imdb]: { [providerId]: { s: iso|null, l: ms, n: runs, ok: bevestigd } } }
// list:  watchlist-items met { imdb, offers }
// Geeft nieuwe gebeurtenissen terug: { at, imdb, k: "in"|"out", p: [providerId] }
export function track(state, list, now) {
  const iso = new Date(now).toISOString();
  const events = [];
  const onList = new Set();
  for (const x of list) {
    onList.add(x.imdb);
    const cur = streamIds(x.offers);
    if (!cur) continue;                            // aanbod onbekend: niets concluderen
    let st = state[x.imdb];
    if (!st) {                                     // nieuw op de lijst: stil beginnen, geen melding
      state[x.imdb] = Object.fromEntries(cur.map(id => [id, { s: null, l: now, n: 2, ok: true }]));
      continue;
    }
    const added = new Map(), gone = [];
    for (const id of cur) {
      const e = st[id];
      if (!e) { st[id] = { s: iso, l: now, n: 1, ok: false }; continue; }
      e.l = now; e.n++;
      if (!e.ok && e.n >= 2) { e.ok = true; added.set(id, e.s); }
    }
    for (const [id, e] of Object.entries(st)) {
      if (cur.includes(id)) continue;
      if (!e.ok) { delete st[id]; continue; }      // eenmalige verschijning: stil laten vallen
      if (now - e.l >= CONFIRM_GONE) { gone.push(id); delete st[id]; }
    }
    // Gebeurtenissen per moment samenvoegen (bijv. Netflix en Netflix met reclame tegelijk)
    const byTime = new Map();
    for (const [id, at] of added) { if (!byTime.has(at)) byTime.set(at, []); byTime.get(at).push(+id); }
    for (const [at, p] of byTime) events.push({ at, imdb: x.imdb, k: "in", p });
    if (gone.length) events.push({ at: iso, imdb: x.imdb, k: "out", p: gone.map(Number) });
  }
  for (const k of Object.keys(state)) if (!onList.has(k)) delete state[k];
  return events;
}

// Sinds wanneer elke dienst van een titel bekend is (alleen bevestigde, met bekende startdatum)
export function sinceOf(state, imdb) {
  const st = state[imdb]; if (!st) return null;
  const out = {};
  for (const [id, e] of Object.entries(st)) if (e.ok && e.s) out[id] = e.s;
  return Object.keys(out).length ? out : null;
}

export function mergeEvents(fresh, old, list, now) {
  const onList = new Set(list.map(x => x.imdb));
  const seen = new Set(), out = [];
  for (const e of [...fresh, ...(old || [])]) {
    const key = e.at + e.imdb + e.k + e.p.join(",");
    if (seen.has(key) || !onList.has(e.imdb) || now - Date.parse(e.at) > KEEP_EVENTS) continue;
    seen.add(key); out.push(e);
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_EVENTS);
}
