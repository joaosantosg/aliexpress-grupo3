// Extrai links do AliExpress de qualquer texto colado (comentários do Pelando,
// WhatsApp, Telegram, JSON-LD...) junto com o contexto de cada um.

// Domínios aceitos. O link curto (a.aliexpress.com/_x) é o caso principal.
const LINK_RE =
  /(?:https?:\/\/)?(?:(?:a|s\.click)\.aliexpress\.com\/(?:e\/)?_[A-Za-z0-9]+|(?:[a-z]{2,3}\.|m\.|www\.)?aliexpress\.(?:com|us)(?:\.br)?\/[^\s<>"'()]+|dpl\.pelando\.com\.br\/r\/[A-Za-z0-9._-]+)/gi;

// Palavras que costumam grudar no fim do link quando se copia da página
// (ex.: "a.aliexpress.com/_mMOw3OLImagem do comentário").
const GLUED_SUFFIX_RE = /(Imagem|Reagir|Responder|Novo|Link|Grupo)$/;

// Linhas de interface ou texto padrão que não servem como título.
const NOISE_LINE_RE =
  /^(reagir|responder|imagem do coment[áa]rio|\d+|novo link|link|grupo para compra:?)$/i;
const BOILERPLATE_RE = [
  /quer economizar ainda mais.*?abaixo!?/gi,
  /participe da compra em grupo do seu amigo.*?abaixo!?/gi,
  /acabei de encontrar isso no aliexpress:?/gi,
  /imagem do coment[áa]rio/gi,
  /\bnovo link\b/gi,
];

// Cabeçalho de comentário no formato copiado do Pelando:
//   autor
//   · 15h
const TIME_LINE_RE = /^·\s*(agora|\d+\s*(?:min|m|h|d|sem|mês|meses|a))\s*$/i;

export function normalizeUrl(raw) {
  let url = raw.trim().replace(/[.,;:!?)\]]+$/, '');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  return url;
}

// Separa o shortcode, tirando palavras grudadas no final.
export function cleanShortLink(url) {
  const m = url.match(/^(https:\/\/(?:a|s\.click)\.aliexpress\.com\/(?:e\/)?_)([A-Za-z0-9]+)$/i);
  if (!m) return { url, candidates: [url] };
  let code = m[2];
  const stripped = code.replace(GLUED_SUFFIX_RE, '');
  if (stripped !== code && stripped.length >= 5) code = stripped;
  const candidates = [m[1] + code];
  // Todos os shortcodes observados têm 7 caracteres. Se sobrar mais, guardamos
  // o corte em 7 como plano B para a resolução.
  if (code.length > 7) candidates.push(m[1] + code.slice(0, 7));
  return { url: candidates[0], candidates, shortcode: `_${code}` };
}

// Os links do Pelando vêm como dpl.pelando.com.br/r/<JWT>, com o link original
// no payload.
export function unwrapPelando(url) {
  const m = url.match(/dpl\.pelando\.com\.br\/r\/([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const json = Buffer.from(m[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const found = json.match(LINK_RE);
    return found ? found.find((u) => !u.includes('pelando')) ?? null : null;
  } catch {
    return null;
  }
}

function cleanTitle(lines) {
  let text = lines.join(' ');
  for (const re of BOILERPLATE_RE) text = text.replace(re, ' ');
  text = text.replace(LINK_RE, ' ').replace(/@\w+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length >= 3 ? text.slice(0, 140) : null;
}

function relativeToDate(rel, now) {
  if (!rel) return null;
  const r = rel.toLowerCase().replace(/\s+/g, '');
  if (r === 'agora') return new Date(now);
  const m = r.match(/^(\d+)(min|m|h|d|sem|mês|meses|a)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const mult = { min: 60e3, m: 60e3, h: 3600e3, d: 86400e3, sem: 7 * 86400e3, mês: 30 * 86400e3, meses: 30 * 86400e3, a: 365 * 86400e3 }[m[2]];
  return new Date(now - n * mult);
}

// Divide o texto em comentários quando ele segue o formato do Pelando.
// Se não seguir, o texto todo vira um bloco só.
function splitComments(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const next = (lines[i + 1] ?? '').trim();
    if (trimmed && /^[\w.\-]{2,40}$/.test(trimmed) && TIME_LINE_RE.test(next)) {
      current = {
        author: trimmed,
        relTime: next.match(TIME_LINE_RE)[1],
        indent: line.match(/^\s*/)[0].length,
        lines: [],
      };
      blocks.push(current);
      i++;
      continue;
    }
    if (!current) {
      current = { author: null, relTime: null, indent: 0, lines: [] };
      blocks.push(current);
    }
    current.lines.push(trimmed);
  }
  return blocks;
}

// Aceita JSON-LD (schema.org Comment/DiscussionForumPosting) colado inteiro.
function commentsFromJsonLd(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const out = [];
  const walk = (node, parentAuthor) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, parentAuthor));
    if (typeof node.text === 'string') {
      const author = node.author?.name ?? node.author?.alternateName ?? null;
      out.push({
        author,
        date: node.dateCreated ?? node.datePublished ?? null,
        isReply: Boolean(parentAuthor),
        lines: node.text.split(/\r?\n/).map((l) => l.trim()),
      });
      walk(node.comment, author ?? 'x');
      return;
    }
    Object.values(node).forEach((v) => walk(v, parentAuthor));
  };
  walk(data, null);
  return out.length ? out : null;
}

const REPORT_RULES = [
  ['esgotado', /esgot|lotad|cheio|encheu|acabou/i],
  ['frete', /frete/i],
  ['preco', /pre[çc]o|r\$\s*\d|t[áa]\s*\d/i],
];

// Função principal: devolve uma entrada por link encontrado e as respostas
// sem link anexadas ao comentário de origem (para relatos de frete/esgotado).
export function extractFromText(text, { now = Date.now() } = {}) {
  const jsonComments = commentsFromJsonLd(text.trim());
  const blocks = jsonComments
    ? jsonComments.map((c) => ({ ...c, at: c.date ? new Date(c.date) : null }))
    : splitComments(text).map((b, idx, arr) => ({
        ...b,
        at: relativeToDate(b.relTime, now),
        isReply: b.indent > Math.min(...arr.filter((x) => x.author).map((x) => x.indent), 0),
      }));

  const entries = [];
  let lastWithLink = null;

  for (const block of blocks) {
    const body = block.lines.filter((l) => l && !NOISE_LINE_RE.test(l));
    const joined = block.lines.join('\n');
    const found = [...joined.matchAll(LINK_RE)].map((m) => m[0]);

    if (!found.length) {
      // Resposta sem link: vira relato no último comentário com link.
      if (lastWithLink && block.author && block.isReply) {
        const reportText = cleanTitle(body) ?? '';
        const types = REPORT_RULES.filter(([, re]) => re.test(reportText)).map(([t]) => t);
        lastWithLink.forEach((e) =>
          e.replies.push({ author: block.author, at: block.at, text: reportText, types }),
        );
      }
      continue;
    }

    const title = cleanTitle(body.filter((l) => !LINK_RE.test(l) || l.replace(LINK_RE, '').trim()));
    const current = [];
    for (const raw of found) {
      let url = normalizeUrl(raw);
      const pelando = url.includes('dpl.pelando') ? unwrapPelando(url) : null;
      if (url.includes('dpl.pelando') && !pelando) continue;
      if (pelando) url = normalizeUrl(pelando);
      const short = cleanShortLink(url);
      const entry = {
        rawLink: raw,
        url: short.url,
        candidates: short.candidates,
        shortcode: short.shortcode ?? null,
        titleHint: title,
        author: block.author ?? null,
        postedAt: block.at ? block.at.toISOString() : null,
        isReply: Boolean(block.isReply),
        replies: [],
      };
      entries.push(entry);
      current.push(entry);
    }
    lastWithLink = current;
  }
  return entries;
}
