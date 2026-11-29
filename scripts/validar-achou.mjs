// Compara o que o Chrome headless lê da página do grupo com o que o Achou.pro
// mostra para o mesmo shareGroupCode.  Uso: npm run validar -- [quantidade=5]
import { achouIndex } from '../src/achou.mjs';
import { readGroupPage, closeBrowser } from '../src/group-page.mjs';
import { mapLimit } from '../src/resolve.mjs';

const n = Number(process.argv[2] ?? 5);
const idx = await achouIndex();
const offers = [...idx.byCode.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, n);
console.log(`Achou: ${idx.total} grupos ativos. Validando os ${offers.length} mais recentes...\n`);

const rows = await mapLimit(offers, 2, async (o) => {
  const url = new URL(o.affiliate_url).searchParams.get('ued');
  const t0 = Date.now();
  const g = await readGroupPage(url);
  const ms = Date.now() - t0;
  const endDiffMin = g.endsAt && o.expires_at ? Math.round((Date.parse(g.endsAt) - Date.parse(o.expires_at)) / 60000) : null;
  return {
    titulo: (g.title ?? o.title).slice(0, 38),
    ok: g.ok,
    membros: `${g.members ?? '?'}/${g.size ?? '?'} vs ${o.group_members?.display}`,
    status: g.status ?? g.error,
    preco: `${g.price ?? '?'} vs ${o.price_display}`,
    fim_dif_min: endDiffMin,
    envio: `${g.shipFrom ?? '?'} vs ${o.ship_from ?? '?'}`,
    ms,
  };
});
console.table(rows);
const ok = rows.filter((r) => r.ok).length;
console.log(`\nleitura ok: ${ok}/${rows.length}`);
await closeBrowser();
