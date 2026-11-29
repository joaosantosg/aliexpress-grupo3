# Pesquisa da spike: organizador de "Grupo de 3" do AliExpress

> **Atualização (2026-11-29, tarde): a conclusão da seção 1 estava errada.** Um Chrome headless **sem login** abre a página `/ssr/` e recebe em `window.__STREAMING_DATA__` o bloco do grupo: `groupStatus` (OPENED, OPEN_SUCCESS), `groupMemberNum`, `groupMinNum`, `groupEndTime`, além de productId, SKU, título, imagem, preço do grupo e preço cheio em BRL e `ship_from`. O 404 acontecia só com curl (cliente sem JS e sem cookies). Validação com o Achou.pro: 6 de 6 grupos lidos, membros iguais ou mais novos que os do Achou, horário de término com diferença de 0 a 9 min, cerca de 2 s por grupo. Implementado em `src/group-page.mjs`. O "ID do grupo" exibido na página (`BR3zwj2v`) é o base64 decodificado do `shareGroupCode` (`SGC_QlIzendqMnY`). Ver a seção 8.

Data: 2026-11-29. Fontes: 4 pesquisas em paralelo e 2 testes diretos meus. Os relatórios brutos ficaram em `/tmp/ali-spike/` (01-links, 03-concorrentes, 04-pelando). O relatório de APIs está resumido aqui.

## 1. Anatomia do link de grupo (testado)

O link `a.aliexpress.com/_xxxx` responde **302** sem login. Uma única requisição sem seguir o redirect já devolve os parâmetros abaixo.

| Parâmetro | Exemplo | Uso |
|---|---|---|
| `shareGroupCode` | `SGC_QlIzemZxaDQ` | **ID do grupo**, chave de deduplicação |
| `shareId` / `social_params` | `22239409778` | id do compartilhamento |
| `spreadType` | `M2AGroupbuy`, `ordershare`, `orderlistshare`, `socialShare` | tipo de convite |
| `bizType` | `SpainM2A`, `sharegroup`, `ProductDetail` | contexto |
| `invitationCode` | blob base64 opaco | não identifica o produto |
| `sk` | `_mqZpGyx` | shortcode |

Destinos encontrados:
- **Tipo A (7 de 8):** `/ssr/300000777/wjBQstd82G?...shareGroupCode=...`. É a página de convite, a mesma para todos os grupos. **Não traz productId.**
- **Tipo B (1 de 8):** `/item/<productId>.html?channel=groupDeal`. Traz o produto, mas não o grupo.

**Teste decisivo:** peguei um grupo **ativo** (2/3 membros, capturado havia 2 minutos) e abri a página SSR com curl. O retorno foi `302 → /p/error/404.html`, com o header `x-rule-name: AE_GLOBAL_UNLOGIN`. Ou seja: **sem sessão logada a página do grupo não abre**, mesmo com o grupo ativo. Produto, preço do grupo, vagas e expiração só saem com uma sessão do AliExpress (navegador headless logado) ou pelo app.

A página de produto (`/item/...`) é renderizada no cliente. O preço vem de `mtop.aliexpress.pdp.pc.query`, que tem assinatura e anti-bot (`lzd_sec`). Do HTML dá para tirar só o `og:title` e as imagens.

## 2. Regras do Grupo de 3 (fontes de terceiros)
- 3 compradores em 24 h. Se o grupo não fechar, o pedido é cancelado e reembolsado.
- Funciona basicamente no app.
- Frete e elegibilidade variam por conta e região, como mostram os comentários do Pelando ("troca a conta"). Nenhuma fonte oficial confiável explica isso.

## 3. Concorrentes

| | Achou.pro | GroupBuy Finder | NerdOfertas |
|---|---|---|---|
| Entrada | colar link (guest, PWA) | app e web (Flutter), login | site e bot de Telegram |
| Dados | título, preço, foto, **vagas 2/3**, **expira em**, frete grátis, "do Brasil", desconto estimado | grupos de até 100, comentários, push | "próximo grupo" do mesmo produto, alertas |
| Como obtém | job assíncrono de "captura SSR" (`/ssr-jobs/{id}`) e reverificação (`/offers/{id}/verify-group`) | API .NET atrás de Cloudflare | reverifica a cada clique |
| Monetização | Awin (afiliado AliExpress) | pontos e boost | afiliado |

Pelo campo `ssr_captured_at` e pelo teste da seção 1, **o Achou.pro quase certamente abre a página do grupo com navegador headless e sessão logada.** Esse é o "segredo" do produto e também o ponto mais frágil: conta pode ser banida e o anti-bot pode mudar.

O Achou.pro expõe uma API pública sem autenticação (`api.emrede.social/alide3/v1/offers`). **Não recomendo usá-la como fonte**: são dados de terceiro, sem permissão, e ela pode fechar a qualquer momento. Serve só como referência do modelo de dados:
`share_group_code, title, price_value, image_url, group_members{joined,size}, expires_at, free_shipping, ship_from, usual_price, discount_pct, status, category`.

Open source: não existe nada específico para group buy. Os repositórios úteis como referência são:
- `sudheer-ranga/aliexpress-product-scraper` (JS)
- `ofekb/n8n-nodes-aliexpress-affiliate` (TS, Affiliate API)
- `sergioteula/python-aliexpress-api`

## 4. Pelando

- Não há API pública, RSS nem webhook. O site é Astro com SSR.
- A página da oferta traz os comentários em **JSON-LD** (`script#discussion-schema`, schema.org), com autor, data, texto e respostas. Numa thread de grupo de 3, 231 de 241 comentários eram o texto padrão do app com um link `a.aliexpress.com/_X`. **Regex resolve a extração.**
- O Pelando reescreve os links para `dpl.pelando.com.br/r/<JWT>`. O link original aparece no texto e dentro do JWT.
- `robots.txt` permite `/d/` e `/t/`. Os termos (item 9) proíbem "uso não autorizado" do conteúdo. Ler a página que o próprio usuário abriu tem risco baixo. Coleta em massa e republicação são zona cinzenta.
- Integração nativa só por parceria. Não achei canal público de contato.

## 5. APIs AliExpress: opções e limites

| Opção | Custo | Limite | Aprovação | Entrega | Dados de grupo? |
|---|---|---|---|---|---|
| Resolver o 302 do link curto | grátis | nenhum conhecido (ser educado) | não | shareGroupCode, tipo, às vezes productId | só o ID |
| **Affiliate API** (`api-sg.aliexpress.com/sync`) | grátis | cota por app não documentada, até 50 ids por chamada | Portals + Open Platform com documento, 1 a 3 dias úteis (blogs) | título, imagens, preço em BRL, desconto, comissão, vendas; frete só com "Advanced API" | **não** |
| Dropshipping API | grátis | ? | conta dropshipper e OAuth, conflita com app de afiliado | descrição, estoque, SKUs | não |
| APIs no RapidAPI (AliGate, OmkarCloud) | grátis com 100 a 1.000 req/mês; ~US$7/mês | 1 req/s | não | produto, SKU, frete | não |
| Headless logado na página SSR | infra e conta | anti-bot, risco de ban | não | **tudo, inclusive vagas e expiração** | **sim** |

Afiliado: comissão de ~3 a 9% no Brasil, segundo blogs. **Não está confirmado se embrulhar o link de grupo em link de afiliado (`link.generate`/Awin) preserva o grupo.** Achou.pro e NerdOfertas fazem isso e dizem que funciona.

## 6. Conclusão: o que dá para fazer em cada nível

**Nível 0, sem conta (viável hoje):**
colar o comentário, extrair o link por regex, resolver o 302 e guardar o `shareGroupCode` (dedupe), o tipo e o productId quando houver. O título vem do texto do comentário (primeira linha) ou do `og:title` no tipo B. Status: "postado há X min" e expiração estimada em 24 h. Usuários reportam "esgotado/frete".

**Nível 1, com Affiliate API:**
título, imagem e preço oficiais **somente quando houver productId**, o que não acontece na maioria dos links (tipo A). Ganho limitado para esse caso de uso, mas abre monetização.

**Nível 2, headless com sessão:**
paridade com o Achou.pro (produto, preço do grupo, vagas, expiração, reverificação). É o mais valioso e o mais arriscado (ToS, conta, manutenção). **Precisa de uma mini-spike própria** antes de qualquer decisão.

## 7. Spike proposta (mínima)
1. Página única (ou CLI) onde se cola texto/JSON-LD de uma thread do Pelando. Extrai os links e os resolve com rate limit.
2. Lista agrupada por `shareGroupCode`, com título do comentário, autor, horário, tipo, "expira ~24 h" e o link original.
3. Bookmarklet que lê o `discussion-schema` da página do Pelando aberta e manda para a spike.
4. Experimento separado, manual: Playwright com uma conta de teste abrindo **um** link SSR, para medir o que aparece (produto, vagas, expiração) e qual chamada `mtop` traz esses dados. Decidir o nível 2 a partir disso.

## Pendências e incertezas
- Cota real da Affiliate API e o algoritmo de assinatura (HMAC vs SHA256: fontes divergem).
- Se o link de afiliado preserva o grupo.
- Se a sessão logada precisa ser de conta brasileira e se a página SSR exige o app (PHA).

## 8. Resultado do experimento com navegador (2026-11-29)
- Sem conta: `chromium` headless com perfil limpo, emulando um Pixel 7 em pt-BR, abre o convite. Aparece um modal de login por cima, mas os dados já estão no HTML.
- Campos úteis: `groupStatus`, `groupMemberNum`/`groupMinNum`, `groupEndTime` (epoch ms), `groupMode` (BR3), `groupItemInfo[0]` (id, title, imageUrl, localizedMinPriceInfo, localizedOriMinPriceInfo, `detailUrl` com `pdp_ext_f.ship_from` e `sku_id`), `innerPisPromotionType` (BR_GROUP_BUY_THREE).
- `groupLines` traz apelidos mascarados dos membros (ex.: `F***i`). **Não guardamos.**
- Status vistos: `OPENED` e `OPEN_SUCCESS` (cheio). O status de expirado ainda não foi observado. Há o texto "O período de compra em grupo deste item já terminou." e o código usa isso como sinal.
- Achou x página: o Achou fica defasado (mostrava 2/3 em grupos já cheios). Os preços às vezes divergem; provavelmente o Achou guarda o preço do momento da captura ou um preço com cupom.
- Os 7 convites do exemplo do Pelando já estavam `OPEN_SUCCESS` cerca de 15 h depois. Um deles era grupo de 100 pessoas (SSD).
- Risco: automação de navegador contra os termos do AliExpress e dependência de formato interno. Manter baixa frequência e cache (hoje 5 min).
