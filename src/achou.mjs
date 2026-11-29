// Validação cruzada com a API pública do Achou.pro (só leitura, GET sem auth).
// Uso apenas para conferir os resultados da spike. Não é fonte de produção:
// são dados de terceiros e o endpoint pode mudar ou fechar sem aviso.

const BASE = 'https://api.emrede.social/alide3/v1';
const TTL_MS = 5 * 60 * 1000;
const MAX_PAGES = 8; // 50 por página: cobre até 400 grupos ativos.

let snapshot = null; // { at, byCode: Map, total }
let inflight = null;

async function loadAll() {
  const byCode = new Map();
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetch(`${BASE}/offers?status=active&limit=50&offset=${page * 50}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`achou HTTP ${res.status}`);
    const data = await res.json();
    total = data.total ?? total;
    for (const o of data.offers ?? []) {
      if (o.share_group_code) byCode.set(o.share_group_code, o);
    }
    if (!data.has_more) break;
  }
  return { at: Date.now(), byCode, total };
}

export async function achouIndex({ force = false } = {}) {
  if (!force && snapshot && Date.now() - snapshot.at < TTL_MS) return snapshot;
  inflight ??= loadAll()
    .then((s) => (snapshot = s))
    .finally(() => (inflight = null));
  return inflight;
}

// Reduz a oferta do Achou aos campos que interessam para comparar.
export function summarizeAchou(o) {
  if (!o) return null;
  return {
    title: o.product_canonical_title ?? o.title,
    price: o.price_display,
    usualPrice: o.usual_price_display,
    discountPct: o.discount_pct,
    image: o.image_url,
    members: o.group_members?.display ?? null,
    slotsRemaining: o.group_members?.slots_remaining ?? null,
    expiresAt: o.expires_at,
    freeShipping: o.free_shipping,
    shipFrom: o.ship_from,
    status: o.status,
    capturedAt: o.ssr_captured_at,
    category: o.category,
  };
}
