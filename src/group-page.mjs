// Lê o estado de um grupo abrindo a página /ssr/ num Chrome headless.
// Descoberta da spike: mesmo sem login, a página renderizada traz em
// window.__STREAMING_DATA__ um bloco com groupStatus, groupMemberNum,
// groupMinNum, groupEndTime e os dados do produto (id, SKU, preço BRL).
// O curl leva 302 para 404 (regra AE_GLOBAL_UNLOGIN); o navegador não.
//
// Risco: depende de automação de navegador contra os termos do AliExpress e
// de um formato interno que pode mudar. Usar só na spike, com baixa frequência.

import { chromium, devices } from 'playwright';

let browserPromise = null;
const cache = new Map(); // url -> { at, data }
const TTL_MS = 5 * 60 * 1000;

function getBrowser() {
  browserPromise ??= chromium.launch({ channel: 'chrome', headless: true });
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) (await browserPromise).close().catch(() => {});
  browserPromise = null;
}

// Executado dentro da página: procura o bloco do grupo e devolve só os campos
// que interessam. Os apelidos dos membros (groupLines) são descartados.
function pickGroupData() {
  const store = window.__STREAMING_DATA__ || {};
  for (const block of Object.values(store)) {
    for (const d of block?.data ?? []) {
      if (!d || !('groupStatus' in d)) continue;
      const item = d.groupItemInfo?.[0] ?? {};
      let shipFrom = null;
      let skuId = null;
      try {
        const ext = new URL(item.detailUrl.startsWith('//') ? `https:${item.detailUrl}` : item.detailUrl).searchParams.get('pdp_ext_f');
        const parsed = JSON.parse(ext);
        shipFrom = parsed.ship_from ?? null;
        skuId = parsed.sku_id ?? null;
      } catch {}
      let groupLabel = null;
      try {
        groupLabel = JSON.parse(d.materialMap).groupTypeCopyWriting ?? null;
      } catch {}
      const toBRL = (info) => (info ? `R$${info.split('|')[0].replace(/^R\$/, '')}` : null);
      return {
        groupId: d.groupId,
        status: d.groupStatus, // OPENED, OPEN_SUCCESS (cheio), CLOSED, OPEN_FAILED, ITEM_ERROR
        members: d.groupMemberNum,
        size: d.groupMinNum,
        endsAt: d.groupEndTime ? new Date(d.groupEndTime).toISOString() : null,
        mode: d.groupMode,
        label: groupLabel,
        productId: item.id ? String(item.id) : null,
        skuId,
        title: item.title ?? null,
        image: item.imageUrl ? (item.imageUrl.startsWith('//') ? `https:${item.imageUrl}` : item.imageUrl) : null,
        price: toBRL(item.localizedMinPriceInfo),
        priceCents: item.summaryMinPriceCent?.cent ?? null,
        originalPrice: toBRL(item.localizedOriMinPriceInfo),
        shipFrom,
        promotion: item.innerPisPromotionType ?? null,
      };
    }
  }
  return null;
}

export async function readGroupPage(url, { timeoutMs = 30000 } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

  const browser = await getBrowser();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  // Não precisamos de imagem, fonte nem mídia: deixa a página mais leve.
  await page.route('**/*', (route) =>
    ['image', 'font', 'media'].includes(route.request().resourceType()) ? route.abort() : route.continue(),
  );
  let data;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page
      .waitForFunction(
        () =>
          Object.values(window.__STREAMING_DATA__ || {}).some((b) => (b?.data ?? []).some((d) => d && 'groupStatus' in d)) ||
          /j[áa] terminou|Que pena/i.test(document.body?.innerText ?? ''),
        null,
        { timeout: 8000 },
      )
      .catch(() => {});
    const group = await page.evaluate(pickGroupData);
    const text = await page.evaluate(() => document.body?.innerText ?? '');
    data = {
      ok: Boolean(group),
      finalUrl: page.url(),
      ended: /per[íi]odo de compra em grupo deste item j[áa] terminou/i.test(text),
      ...(group ?? { error: /error\/404/.test(page.url()) ? '404' : 'bloco do grupo não encontrado' }),
    };
  } catch (err) {
    data = { ok: false, error: err.message.split('\n')[0] };
  } finally {
    await ctx.close().catch(() => {});
  }
  cache.set(url, { at: Date.now(), data });
  return data;
}
