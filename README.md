# copy-edit

Edita o texto do teu site clicando nele. O que muda na tela vai direto pro arquivo do projeto.

![Clicar no título, escrever, salvar e desfazer](docs/demo.gif)

Roda só na tua máquina, durante o desenvolvimento. Nada dele vai pro site publicado.

## Testa em um minuto

Precisa de Node 20 ou mais novo.

```
git clone https://github.com/pedrojaques99/visant-copy-edit
cd visant-copy-edit
npm install
npm run exemplo
```

Abre o endereço que aparece no terminal, clica num texto, escreve e aperta Enter. Depois olha o `exemplo/copy.json`.

## O que ele faz

| Tecla | Faz |
|---|---|
| Clique | Edita o texto. Enter salva, Esc cancela |
| C | Comenta num ponto da tela |
| R | Rabisca em cima da página e manda junto com o pedido |
| F | Abre os comentários |
| K | Lista todos os textos, inclusive os que não aparecem na tela |
| M | Mostra a página na largura do celular |
| E | Pausa o editor pra usar o site normal |
| ⌘Z ou Ctrl+Z | Desfaz o último texto salvo |

Os comentários ficam em `docs/COMENTARIOS-IA.md`. O Claude Code, ou outro agente, lê o arquivo, faz a mudança e responde ali mesmo.

Passar o mouse num texto também mostra duas alças: uma muda a largura, a outra o espaço até o próximo bloco.

## Usa no teu projeto

Na raiz do projeto:

```
npx github:pedrojaques99/visant-copy-edit
```

Ele descobre como o projeto guarda os textos e escreve um `copy-edit.config.mjs`.

| Teu projeto | Funciona? |
|---|---|
| Next.js com next-intl | Sim, com [três ajustes no app](docs/REFERENCIA.md#ligar-num-app-next-intl) |
| i18next ou arquivos de idioma próprios | Sim, com `copy-edit ligar` |
| HTML com `data-copy` e um `copy.json` | Sim |
| Next.js com o texto escrito no código | Roda antes `copy-edit migrar --dry`, que mostra a mudança sem gravar |
| Qualquer outro app | Só comentário e rabisco |

## Bom saber

- O servidor só aceita conexão da própria máquina (127.0.0.1).
- Ele grava arquivo, mas nunca faz commit. Confere no `git diff`.
- Se o texto mudou no arquivo desde que a página abriu, ele avisa em vez de escrever por cima.
- Em frase com variável, como `Olá, {nome}`, ele abre o texto original pra variável não se perder.

Configuração, migração e detalhes de cada formato: [docs/REFERENCIA.md](docs/REFERENCIA.md).

Feito pela [Visant](https://visant.co). Licença MIT.
