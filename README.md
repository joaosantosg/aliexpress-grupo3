# Central de Grupos de 3 · spike

Protótipo para organizar os links de compra em grupo ("Grupo de 3") do AliExpress que hoje se espalham pelos comentários de ofertas do [Pelando](https://www.pelando.com.br).

**O problema:** numa oferta "[Grupo de 3]" do Pelando, as pessoas vão colando nos comentários links de grupo de outros produtos, e tudo vira uma bagunça onde os grupos se perdem. Na oferta da Chave Hidráulica, 231 dos 241 comentários eram só links de grupo. Na do Carregador 18W, foram 32 links em 37 comentários em 3 horas, de 25 produtos diferentes, e **nenhum era do carregador**.

**O que a spike prova:** dá para pegar qualquer texto, extrair os links, identificar o grupo e o produto e ler o estado do grupo em tempo real (aberto, cheio, encerrado, vagas, término, preço e envio do Brasil).

## Como funciona
1. **Extração** ([src/extract.mjs](src/extract.mjs)): acha links `a.aliexpress.com/_…`, `s.click…` e `aliexpress.com/item/…` em texto solto, no formato copiado dos comentários do Pelando ou no JSON-LD da página. Corrige links colados grudados em outra palavra e associa respostas ("esgotou", "frete") ao comentário de origem.
2. **Resolução** ([src/resolve.mjs](src/resolve.mjs)): lê só o primeiro redirect do link curto. A URL de destino já traz o `shareGroupCode`, que é o ID do grupo e a chave para juntar repetidos.
3. **Estado do grupo** ([src/group-page.mjs](src/group-page.mjs)): abre a página pública do convite num Chrome headless, sem login, e lê o bloco de dados do grupo: `groupStatus` (OPENED, OPEN_SUCCESS, CLOSED, OPEN_FAILED, ITEM_ERROR), membros, tamanho, término, produto, SKU, preço do grupo e preço cheio em BRL, e origem do envio. Leva cerca de 25 s para 29 grupos (2 em paralelo), com cache de 5 min.
4. **Agrupamento** ([src/pipeline.mjs](src/pipeline.mjs)): junta tudo por grupo e ordena com os abertos primeiro.

## Rodando
Requer Node 20+ e Google Chrome instalado. O Playwright usa o Chrome do sistema.

```bash
npm install
npm start                                  # http://localhost:5177: cole o texto e clique em Organizar
npm test                                   # testes do extrator
pbpaste | npm run parse -- --status        # CLI: --status lê o estado de cada grupo
npm run pw:grupo -- <link>                 # experimento detalhado: salva HTML e print em /tmp/ali-spike/pw
```

## Documentos
- [Pesquisa da spike](docs/pesquisa-spike.md): anatomia do link, APIs do AliExpress e limites, Pelando, e o resultado do experimento com navegador.
- [Quem já faz isso](docs/concorrentes/README.md): Achou.pro, NerdOfertas e Group Buy Finder.

## Limitações
- É uma spike, não um serviço. Não tem banco, fila nem reverificação periódica.
- O formato da página de grupo não é documentado pelo AliExpress e pode mudar. Em produção, o ideal é usar uma API ou um acordo oficial.
- O frete varia por conta e região, então só aparece como relato da comunidade.
- Os apelidos mascarados dos membros que vêm na página do grupo são descartados.
