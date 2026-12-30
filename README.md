# Buril

[![Buril: edita o teu site direto na página](docs/buril.png)](https://ui.visantlabs.com/buril)

**[Testa na própria página, sem instalar nada](https://ui.visantlabs.com/buril)**

Mexe no teu site como se fosse o Figma, direto na página. Ajusta na mão o que tu já sabe e pede pro agente o resto.

![Selecionar o título, ajustar o tamanho, pedir uma mudança e ver o antes](docs/demo.gif)

Roda só na tua máquina, durante o desenvolvimento. Nada dele vai pro site publicado.

## Testa em um minuto

Precisa de Node 20 ou mais novo.

```
git clone https://github.com/pedrojaques99/buril
cd buril
npm install
npm run exemplo
```

Abre o endereço que aparece no terminal, clica num texto, escreve e aperta Enter. Depois olha o `exemplo/copy.json`.

## Como se usa

Os gestos são os do Figma.

| Gesto | Faz |
|---|---|
| Clique | Seleciona e abre as propriedades |
| Clique de novo, ou Enter | Edita o texto. Enter salva, Esc cancela |
| Arrastar o nome de um campo | Muda o número. Também aceita conta: `16*2`, `+8` |
| Duplo clique no nome | Volta ao valor original |
| Alt ao arrastar um espaço | Muda os dois lados. Alt+Shift, os quatro |
| Segurar Alt | Mede a distância até o que está no mouse |
| Tab | Vai pro próximo texto |
| Shift+Enter | Seleciona o bloco de fora |
| ⌘Z ou Ctrl+Z | Desfaz |

Ajuste de estilo é prévia até tu apertar **Aplicar**. Dá pra segurar um botão e ver o antes.

**O painel.** Texto, cor (as do projeto primeiro, conta-gotas e opacidade), tamanho, margem e respiro dos quatro lados, cantos, borda, sombra e a organização dos itens de um bloco. Tudo muda na página enquanto tu arrasta.

**Repetir nos parecidos.** Ajustou um título? O painel mostra quantos parecidos existem na página e repete o ajuste em todos.

**Pedir pro agente.** Escreve o que tu quer mudar no elemento selecionado. O agente trabalha ali mesmo, conta o que fez e tu escolhe: ficou bom, desfazer ou pedir mais um ajuste.

Enquanto ele mexe, os números do painel mudam na tua frente. O elemento fica travado até ele terminar, e o resto da página continua teu. Desfazer tira só o que o agente fez.

Mais teclas: C comenta, R rabisca na tela, F abre os comentários, K lista todos os textos, M mostra no celular, E pausa o editor.

## O agente

É o [Claude Code](https://claude.com/claude-code) instalado na tua máquina, com a tua conta. Ele só roda quando tu aperta o botão, e cada pedido gasta do teu plano.

Ele lê e edita arquivos dentro da pasta do projeto. Não usa o terminal e não abre arquivos `.env`. Sem o Claude Code, o resto funciona igual, e os pedidos ficam guardados em `docs/COMENTARIOS-IA.md` pra outro agente ler.

Pra desligar, põe `agente: false` nas `opcoes` da config.

## Usa no teu projeto

Na raiz do projeto:

```
npx github:pedrojaques99/buril
```

Ele descobre como o projeto guarda os textos e escreve um `buril.config.mjs`.

| Teu projeto | Funciona? |
|---|---|
| Next.js com next-intl | Sim, com [três ajustes no app](docs/REFERENCIA.md#ligar-num-app-next-intl) |
| i18next ou arquivos de idioma próprios | Sim, com `buril ligar` |
| HTML com `data-copy` e um `copy.json` | Sim |
| Next.js com o texto escrito no código | Roda antes `buril migrar --dry`, que mostra a mudança sem gravar |
| Qualquer outro app | Só comentário e rabisco |

## Bom saber

- O servidor só aceita conexão da própria máquina (127.0.0.1).
- Ele grava arquivo, mas nunca faz commit. Confere no `git diff`.
- Se o texto mudou no arquivo desde que a página abriu, ele avisa em vez de escrever por cima.
- Em frase com variável, como `Olá, {nome}`, ele abre o texto original pra variável não se perder.

Configuração, migração e detalhes de cada formato: [docs/REFERENCIA.md](docs/REFERENCIA.md).

## O nome

Buril é a ponta de aço que o gravador empurra no metal pra abrir o desenho, e é daí que vem "burilar". A IA te entrega o site rápido, só que meio igual aos outros, então o que deixa ele com a tua cara é o que tu mexe depois.

Até dezembro de 2026 ele se chamava `copy-edit`. O comando e o `copy-edit.config.mjs` antigos continuam funcionando.

Feito pela [Visant](https://visant.co). Licença MIT.
