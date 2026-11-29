import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractFromText, cleanShortLink } from '../src/extract.mjs';
import { parseAliUrl } from '../src/resolve.mjs';

const NOW = Date.parse('2026-11-29T15:00:00Z');
const sample = readFileSync(new URL('./fixtures/pelando-exemplo.txt', import.meta.url), 'utf8');

test('extrai os 9 links do exemplo do Pelando (8 distintos)', () => {
  const e = extractFromText(sample, { now: NOW });
  assert.equal(e.length, 9);
  assert.equal(new Set(e.map((x) => x.url)).size, 8);
});

test('tira o "Imagem" grudado no shortcode', () => {
  const e = extractFromText(sample, { now: NOW });
  assert.ok(e.some((x) => x.url === 'https://a.aliexpress.com/_mMOw3OL'));
  assert.deepEqual(cleanShortLink('https://a.aliexpress.com/_mMOw3OLImagem').candidates, ['https://a.aliexpress.com/_mMOw3OL']);
});

test('autor, horário e título vêm do comentário', () => {
  const e = extractFromText(sample, { now: NOW });
  const fonte = e.find((x) => x.shortcode === '_mMuhTDZ');
  assert.equal(fonte.author, 'usuario01');
  assert.equal(fonte.titleHint, 'Fonte ESSENGER 20w');
  assert.equal(fonte.postedAt, '2026-11-29T00:00:00.000Z');
  const ssd = e.find((x) => x.shortcode === '_m0c3waf');
  assert.equal(ssd.titleHint, 'SSD');
});

test('respostas sem link viram relatos com tipo', () => {
  const e = extractFromText(sample, { now: NOW });
  const fonte = e.find((x) => x.shortcode === '_mMuhTDZ');
  assert.equal(fonte.replies.length, 2);
  assert.deepEqual(fonte.replies[0].types, ['frete']);
  const tomada = e.find((x) => x.shortcode === '_mrOeSrp');
  assert.deepEqual(tomada.replies[0].types, ['esgotado']);
});

test('funciona com texto solto, sem formato de comentário', () => {
  const e = extractFromText('olha esse https://a.aliexpress.com/_mqZpGyx, e esse s.click.aliexpress.com/e/_DlAbCde.');
  assert.deepEqual(e.map((x) => x.url), ['https://a.aliexpress.com/_mqZpGyx', 'https://s.click.aliexpress.com/e/_DlAbCde']);
});

test('aceita JSON-LD do Pelando', () => {
  const json = JSON.stringify({
    '@type': 'DiscussionForumPosting',
    comment: [{ '@type': 'Comment', author: { name: 'ana' }, dateCreated: '2026-11-29T10:00:00Z', text: 'Fone bluetooth\na.aliexpress.com/_mAbCdEf', comment: [{ author: { name: 'bia' }, text: '@ana esgotou' }] }],
  });
  const [e] = extractFromText(json);
  assert.equal(e.author, 'ana');
  assert.equal(e.titleHint, 'Fone bluetooth');
  assert.deepEqual(e.replies[0].types, ['esgotado']);
});

test('lê os parâmetros do convite de grupo', () => {
  const p = parseAliUrl('https://www.aliexpress.com/ssr/300000777/wjBQstd82G?spreadType=M2AGroupbuy&shareGroupCode=SGC_QlIzemZxaDQ&shareId=22239409778&bizType=SpainM2A');
  assert.equal(p.kind, 'convite_grupo');
  assert.equal(p.shareGroupCode, 'SGC_QlIzemZxaDQ');
  const item = parseAliUrl('https://pt.aliexpress.com/item/1005012189256681.html?channel=groupDeal');
  assert.equal(item.kind, 'produto_grupo');
  assert.equal(item.productId, '1005012189256681');
});
