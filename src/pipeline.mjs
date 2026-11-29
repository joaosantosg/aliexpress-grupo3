import { extractFromText } from './extract.mjs';
import { resolveLink, fetchProductTitle, mapLimit } from './resolve.mjs';
import { achouIndex, summarizeAchou } from './achou.mjs';

const GROUP_TTL_MS = 24 * 3600e3;

// Texto colado → lista de grupos deduplicados e enriquecidos.
export async function processText(text, { useAchou = true, checkStatus = false, now = Date.now() } = {}) {
  const entries = extractFromText(text, { now });
  const resolved = await mapLimit(entries, 3, (e) => resolveLink(e));

  const groups = new Map();
  entries.forEach((entry, i) => {
    const r = resolved[i];
    const key = r.shareGroupCode ?? (r.productId ? `produto:${r.productId}` : entry.url);
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        shareGroupCode: r.shareGroupCode ?? null,
        productId: r.productId ?? null,
        kind: r.ok ? r.kind : 'nao_resolvido',
        spreadType: r.spreadType ?? null,
        link: entry.url,
        finalUrl: r.finalUrl ?? null,
        error: r.ok ? null : r.error,
        titleHint: null,
        mentions: [],
        replies: [],
      };
      groups.set(key, g);
    }
    g.titleHint ??= entry.titleHint;
    g.mentions.push({ author: entry.author, postedAt: entry.postedAt, isReply: entry.isReply, titleHint: entry.titleHint });
    g.replies.push(...entry.replies.map((x) => ({ ...x, at: x.at ? new Date(x.at).toISOString() : null })));
  });

  const list = [...groups.values()];

  // Título oficial para links que já apontam para o produto (tipo B).
  await mapLimit(
    list.filter((g) => g.productId),
    2,
    async (g) => {
      const og = await fetchProductTitle(g.productId);
      g.product = og;
    },
  );

  // Estado real do grupo pela página /ssr/ (Chrome headless, opcional e lento: ~2 s por grupo).
  if (checkStatus) {
    const { readGroupPage } = await import('./group-page.mjs');
    await mapLimit(
      list.filter((g) => g.kind === 'convite_grupo' && g.finalUrl),
      2,
      async (g) => {
        g.live = await readGroupPage(g.finalUrl);
        if (g.live.productId) g.productId ??= g.live.productId;
      },
    );
  }

  let achou = { enabled: useAchou, error: null, total: null };
  if (useAchou) {
    try {
      const idx = await achouIndex();
      achou.total = idx.total;
      for (const g of list) g.achou = g.shareGroupCode ? summarizeAchou(idx.byCode.get(g.shareGroupCode)) : null;
    } catch (err) {
      achou.error = err.message;
    }
  }

  for (const g of list) {
    const times = g.mentions.map((m) => m.postedAt).filter(Boolean).sort();
    g.firstSeenAt = times[0] ?? null;
    // Estimativa: grupo dura 24 h a partir da criação. Usamos o primeiro
    // comentário como aproximação, porque a criação real não é visível.
    g.expiresEstimate = g.firstSeenAt ? new Date(Date.parse(g.firstSeenAt) + GROUP_TTL_MS).toISOString() : null;
    g.reportTypes = [...new Set(g.replies.flatMap((r) => r.types))];
  }

  list.sort((a, b) => (b.firstSeenAt ?? '').localeCompare(a.firstSeenAt ?? ''));
  return {
    stats: {
      linksFound: entries.length,
      groups: list.length,
      resolved: list.filter((g) => g.kind !== 'nao_resolvido').length,
      matchedAchou: list.filter((g) => g.achou).length,
      liveChecked: list.filter((g) => g.live?.ok).length,
    },
    achou,
    groups: list,
  };
}
