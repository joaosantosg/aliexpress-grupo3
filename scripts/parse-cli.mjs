// Uso: pbpaste | npm run parse   (ou: npm run parse -- arquivo.txt [--sem-achou])
import { readFile } from 'node:fs/promises';
import { processText } from '../src/pipeline.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const text = file ? await readFile(file, 'utf8') : await new Promise((ok) => {
  let s = '';
  process.stdin.on('data', (c) => (s += c)).on('end', () => ok(s));
});

const checkStatus = args.includes('--status');
const result = await processText(text, { useAchou: !args.includes('--sem-achou'), checkStatus });
if (args.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const { stats, achou } = result;
  console.log(`links: ${stats.linksFound} | grupos: ${stats.groups} | resolvidos: ${stats.resolved} | no Achou: ${stats.matchedAchou}${achou.error ? ` (erro Achou: ${achou.error})` : ''}\n`);
  for (const g of result.groups) {
    const title = g.live?.title ?? g.achou?.title ?? g.product?.title ?? g.titleHint ?? '(sem título)';
    console.log(`• ${title}`);
    console.log(`  ${g.link}  [${g.kind}${g.spreadType ? ` / ${g.spreadType}` : ''}]  ${g.shareGroupCode ?? g.productId ?? g.error ?? ''}`);
    console.log(`  por ${g.mentions.map((m) => m.author ?? '?').join(', ')}  |  visto ${g.firstSeenAt ?? '?'}  |  expira ~${g.expiresEstimate ?? '?'}`);
    if (g.live) console.log(g.live.ok ? `  Página: ${g.live.status} ${g.live.members}/${g.live.size} | ${g.live.price} (de ${g.live.originalPrice}) | termina ${g.live.endsAt} | envio ${g.live.shipFrom}${g.live.ended ? ' | período encerrado' : ''}` : `  Página: falhou (${g.live.error})`);
    if (g.achou) console.log(`  Achou: ${g.achou.price} | ${g.achou.members} | expira ${g.achou.expiresAt} | frete grátis: ${g.achou.freeShipping}`);
    if (g.replies.length) console.log(`  relatos: ${g.replies.map((r) => `${r.author}${r.types.length ? ` [${r.types}]` : ''}: ${r.text}`).join(' / ')}`);
    console.log();
  }
}

if (checkStatus) await (await import('../src/group-page.mjs')).closeBrowser();
