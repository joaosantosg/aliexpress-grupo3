// Experimento: abrir UM link de grupo com uma sessão logada (conta de teste)
// e registrar o que a página mostra e quais chamadas trazem os dados do grupo.
//
//   npm run pw:login              abre o Chrome para você entrar com a conta de teste (só na 1ª vez)
//   npm run pw:grupo -- achou     usa um grupo ativo do Achou.pro (dá para comparar com dados conhecidos)
//   npm run pw:grupo -- <link>    usa um link seu (a.aliexpress.com/_x ou URL /ssr/...)
//   opções: --headless  --desktop
//
// O perfil fica em ~/.cache/aliexpress-grupo3/chrome-profile (fora do repositório:
// tem os cookies da conta). A saída vai para /tmp/ali-spike/pw/<data>/.

import { chromium, devices } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { achouIndex, summarizeAchou } from '../src/achou.mjs';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--'));
const headless = args.includes('--headless');
const desktop = args.includes('--desktop');
const PROFILE = join(homedir(), '.cache', 'aliexpress-grupo3', 'chrome-profile');
const KEYWORDS = /group|share|pintuan|member|invite|expire|countdown|slot|joined/i;

if (!target) {
  console.log('uso: npm run pw:login | npm run pw:grupo -- achou | npm run pw:grupo -- <link>');
  process.exit(1);
}

await mkdir(PROFILE, { recursive: true });
const ctx = await chromium.launchPersistentContext(PROFILE, {
  channel: 'chrome',
  headless,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  ...(desktop ? { viewport: { width: 1280, height: 900 } } : devices['Pixel 7']),
});

if (target === 'login') {
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto('https://login.aliexpress.com/');
  console.log('Entre com a CONTA DE TESTE na janela que abriu e depois feche o navegador.');
  await new Promise((ok) => ctx.on('close', ok));
  process.exit(0);
}

// Escolhe o link e, se possível, o "gabarito" do Achou para comparar.
let url = target;
let expected = null;
const idx = await achouIndex().catch(() => null);
if (target === 'achou') {
  if (!idx) throw new Error('não consegui ler a API do Achou');
  const offer = [...idx.byCode.values()]
    .filter((o) => o.group_members?.slots_remaining > 0 && Date.parse(o.expires_at) > Date.now() + 3600e3)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!offer) throw new Error('nenhum grupo ativo com vaga no Achou agora');
  url = new URL(offer.affiliate_url).searchParams.get('ued'); // URL /ssr/ original, sem o redirect da Awin
  expected = summarizeAchou(offer);
}
if (!/^https?:/.test(url)) url = `https://${url}`;

const outDir = `/tmp/ali-spike/pw/${new Date().toISOString().replace(/[:.]/g, '-')}`;
await mkdir(outDir, { recursive: true });

const page = ctx.pages()[0] ?? (await ctx.newPage());
const calls = [];
page.on('response', async (res) => {
  const u = res.url();
  const type = res.headers()['content-type'] ?? '';
  if (!/mtop|\/api\/|json/i.test(u + type)) return;
  const api = u.match(/mtop\.[a-z0-9.]+/i)?.[0] ?? new URL(u).pathname;
  let body = null;
  try {
    body = await res.text();
  } catch {}
  const interesting = KEYWORDS.test(api) || (body && KEYWORDS.test(body.slice(0, 20000)));
  calls.push({ api, status: res.status(), interesting, size: body?.length ?? 0 });
  if (interesting && body) await writeFile(join(outDir, `resp-${calls.length}-${api.replace(/[^\w.]/g, '_').slice(0, 60)}.txt`), body);
});

console.log(`abrindo ${url.slice(0, 120)}...`);
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => console.log('goto:', e.message));
await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(4000);

const finalUrl = page.url();
const text = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
await page.screenshot({ path: join(outDir, 'pagina.png'), fullPage: true }).catch(() => {});
await writeFile(join(outDir, 'pagina.txt'), text);
await writeFile(join(outDir, 'pagina.html'), await page.content().catch(() => ''));
await writeFile(join(outDir, 'chamadas.json'), JSON.stringify(calls, null, 2));

// Procura no texto da página os sinais que interessam.
const sgc = new URL(url).searchParams.get('shareGroupCode') ?? new URL(finalUrl).searchParams.get('shareGroupCode');
if (!expected && sgc && idx) expected = summarizeAchou(idx.byCode.get(sgc));
// O contador vem quebrado em dígitos, um por linha ("2\n3\n:\n4\n7...").
// Junta sequências de linhas com um único dígito ou ':'.
const flat = text.split('\n').reduce((acc, l) => {
  const t = l.trim();
  const single = /^[\d:]$/.test(t);
  if (single && acc.run) acc.out[acc.out.length - 1] += t;
  else acc.out.push(t);
  acc.run = single;
  return acc;
}, { out: [], run: false }).out.join('\n');
const contador = flat.match(/\b(\d{1,2}):(\d{2}):(\d{2})\b/);
const groupId = text.match(/ID do grupo:\s*(\w+)/i)?.[1] ?? null;
const found = {
  finalUrl,
  caiuNo404: /error\/404/i.test(finalUrl),
  modalLogin: /Entrar com chave-senha|Cadastre-se/i.test(text),
  titulo: text.split('\n').map((l) => l.trim()).find((l) => l.length > 20 && !/app|ofertas/i.test(l)) ?? null,
  tipoGrupo: text.match(/Grupo de \d+/i)?.[0] ?? null,
  idDoGrupo: groupId,
  idBateComSGC: groupId && sgc ? Buffer.from(sgc.replace('SGC_', ''), 'base64').toString().startsWith(groupId.slice(0, 6)) : null,
  ingressadosNoProduto: text.match(/([\d.,]+)\s+Grupo ingressado/i)?.[1] ?? null,
  membros: text.match(/\b[0-3]\s*\/\s*3\b/)?.[0] ?? null,
  faltam: text.match(/falta(?:m)?\s+\d+[^\n]{0,40}/i)?.[0] ?? null,
  contador: contador?.[0] ?? null,
  expiraEstimado: contador ? new Date(Date.now() + ((+contador[1]) * 3600 + (+contador[2]) * 60 + (+contador[3])) * 1000).toISOString() : null,
  precos: [...new Set(text.match(/R\$\s?\d+[.,]\d{2}/g) ?? [])].slice(0, 6),
  chamadasInteressantes: [...new Set(calls.filter((c) => c.interesting).map((c) => c.api))],
};
const report = { url, shareGroupCode: sgc, esperadoAchou: expected, encontrado: found };
await writeFile(join(outDir, 'resumo.json'), JSON.stringify(report, null, 2));

console.log(JSON.stringify(report, null, 2));
console.log(`\narquivos em ${outDir}`);
await ctx.close();
