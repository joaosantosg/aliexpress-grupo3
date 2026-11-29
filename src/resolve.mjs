// Resolve um link do AliExpress seguindo só os redirects necessários, sem login.
// Para o link curto basta o primeiro 302: a URL de destino já traz o
// shareGroupCode. A página do grupo (/ssr/...) não é aberta, porque sem sessão
// ela redireciona para 404.

const UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SHORT_HOST_RE = /^(a|s\.click)\.aliexpress\.com$/i;
const cache = new Map();

async function head(url, timeoutMs = 8000) {
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'manual',
    headers: { 'user-agent': UA, 'accept-language': 'pt-BR,pt;q=0.9' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  // Não lemos o corpo: só interessa o Location.
  res.body?.cancel().catch(() => {});
  return { status: res.status, location: res.headers.get('location') };
}

export function parseAliUrl(urlStr) {
  let u;
  try {
    u = new URL(urlStr);
  } catch {
    return { kind: 'invalido' };
  }
  const q = u.searchParams;
  const item = u.pathname.match(/\/item\/(\d+)\.html/);
  const productId = item?.[1] ?? q.get('productId') ?? null;
  const shareGroupCode = q.get('shareGroupCode');
  let kind = 'outro';
  if (u.pathname.startsWith('/ssr/')) kind = 'convite_grupo';
  else if (productId) kind = q.get('channel') === 'groupDeal' ? 'produto_grupo' : 'produto';
  else if (u.pathname.includes('error/404')) kind = 'erro_404';
  return {
    kind,
    productId,
    shareGroupCode,
    shareId: q.get('shareId') ?? q.get('social_params'),
    spreadType: q.get('spreadType'),
    bizType: q.get('bizType') ?? q.get('businessType'),
    srcSns: q.get('srcSns'),
    finalUrl: urlStr,
  };
}

// Tenta cada candidato (ex.: shortcode com e sem sufixo grudado) até um dar 30x.
export async function resolveLink(entry) {
  const key = entry.candidates.join('|');
  if (cache.has(key)) return cache.get(key);

  const result = (async () => {
    const hops = [];
    let lastError = null;
    for (const candidate of entry.candidates) {
      let url = candidate;
      try {
        for (let i = 0; i < 4; i++) {
          const host = new URL(url).hostname;
          if (!SHORT_HOST_RE.test(host)) break;
          const { status, location } = await head(url);
          hops.push({ url, status });
          if (!location || status < 300 || status >= 400) {
            url = null;
            break;
          }
          url = new URL(location, url).toString();
        }
        if (url) {
          const parsed = parseAliUrl(url);
          if (parsed.kind !== 'erro_404') return { ok: true, usedUrl: candidate, hops, ...parsed };
        }
      } catch (err) {
        lastError = err.name === 'TimeoutError' ? 'timeout' : err.message;
      }
    }
    return { ok: false, error: lastError ?? 'sem redirect válido', hops };
  })();

  cache.set(key, result);
  return result;
}

// Na página de produto (tipo B) o og:title vem no HTML, sem login.
export async function fetchProductTitle(productId) {
  const k = `og:${productId}`;
  if (cache.has(k)) return cache.get(k);
  const p = (async () => {
    try {
      const res = await fetch(`https://pt.aliexpress.com/item/${productId}.html`, {
        // Com UA mobile a página vem sem og:title.
        headers: { 'user-agent': DESKTOP_UA, 'accept-language': 'pt-BR' },
        signal: AbortSignal.timeout(10000),
      });
      const html = await res.text();
      const meta = (prop) => {
        const tag = html.match(new RegExp(`<meta[^>]+property="${prop}"[^>]*>`, 'i'))?.[0];
        return tag?.match(/content="([^"]+)"/i)?.[1] ?? null;
      };
      const title = meta('og:title');
      return { title: title?.replace(/\s*-\s*AliExpress.*$/i, '') ?? null, image: meta('og:image') };
    } catch {
      return { title: null, image: null };
    }
  })();
  cache.set(k, p);
  return p;
}

// Executa tarefas com concorrência limitada para não martelar o AliExpress.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
