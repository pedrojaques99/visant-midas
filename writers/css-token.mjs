/* Token e estilo do editor: o que a barra manda pelos endpoints
 * /__copy/tokens, /__copy/token e /__copy/estilo, gravado num repo qualquer.
 *
 * Nasceu no Club (branch `editor-tokens`, scripts/visant-midas/tokens-estilo.mjs)
 * e virou genérico: o que era do Club (o tokens.map.json com espelha, diverge e
 * soDoClub) saiu daqui e entra pelos GANCHOS da config do repo. Aqui mora só o
 * que vale pra qualquer folha com `@theme {` ou `:root {` de topo.
 *
 * TOKEN
 *
 *   listarTokens()  lê os blocos de TOPO `@theme {` e `:root {` (coluna zero).
 *                   Regra aninhada que redeclara variável (o `--lift` de um
 *                   card) não é token, é estado local. Valor com `url(` (grão em
 *                   SVG inline) fica fora: não é escolha de paleta.
 *   salvarToken()   troca o VALOR de um token que já existe, e só ele: o
 *                   comentário da linha e o resto do arquivo ficam como estão.
 *                   Depois roda o portão do repo (comando na config); se
 *                   reprovar, TODO arquivo tocado volta como estava. Portão que
 *                   reprova depois do arquivo sujo deixa a árvore suja pra quem
 *                   nem sabe que o editor mexeu.
 *
 *   Ganchos (vêm da config do repo, todos opcionais):
 *     origem(nome)            rótulo de quem manda no token ('espelha', 'club'...);
 *                             vai na listagem e chega no aoGravar
 *     aoGravar({ nome, origem, antes, depois, root })
 *                             → { erro }  recusa sem tocar em nada
 *                             → { arquivos: [{ arquivo, conteudo }] }  grava
 *                               junto (e desfaz junto) outros arquivos que
 *                               guardam o mesmo valor
 *     checar                  o portão: string (comando de shell), array (args
 *                             do node) ou função () => { code, out }
 *
 * ESTILO, DOIS CAMINHOS
 *
 *   estiloNaFolha  HTML estático (visantismo): grava `prop: valor` na regra de
 *                  topo do seletor na folha do site. A classe existe no HTML
 *                  publicado, então o que o dono vê no editor é o que vai pro ar.
 *   estiloNaFila   app React com a ponte do stega (Club, sites de cliente): NÃO
 *                  grava CSS, vira pedido na fila docs/COMENTARIOS-IA.md. Ali o
 *                  `data-copy` só existe com o editor ligado (a ponte põe depois
 *                  da hidratação; em produção o HTML não tem), e o elemento só
 *                  tem utilitário do Tailwind. Uma regra `[data-copy="x"]` na
 *                  folha mudaria a tela do editor e NADA em produção: o dono
 *                  aprovaria o que vê, e o que vê não iria pro ar. O conserto real
 *                  é trocar a classe no componente, e isso é código com commit.
 */
import { tx } from '../server/idioma.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative } from 'node:path';
import postcss from 'postcss';

/* ── leitura ───────────────────────────────────────────────────────────── */

const BLOCO = /^(@theme|:root)\s*\{\r?\n([\s\S]*?)^\}/gm;
const DECL = /^[ \t]*(--[a-z0-9-]+)[ \t]*:[ \t]*([^;]*);/gim;

function declaracoes(css) {
  const achadas = [];
  for (const b of css.matchAll(BLOCO)) {
    const inicioCorpo = b.index + b[0].indexOf(b[2]);
    for (const d of b[2].matchAll(DECL)) {
      const fimValor = inicioCorpo + d.index + d[0].length - 1;
      achadas.push({ nome: d[1].slice(2), bruto: d[2], ini: fimValor - d[2].length, fim: fimValor });
    }
  }
  return achadas;
}

const limpo = (v) => v.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();

export function grupoDe(nome) {
  if (nome.startsWith('color-')) return 'cor';
  if (nome.startsWith('font-')) return 'fonte';
  if (nome.startsWith('radius')) return 'raio';
  if (/^(ease|dur)-/.test(nome)) return 'movimento';
  return 'outros';
}

const abs = (root, p) => (isAbsolute(p) ? p : join(root, p));
const rel = (root, p) => relative(root, p).replace(/\\/g, '/');

/* `{ grupo, nome, valor }` é o contrato da barra (nome sem `--`, ela monta o
   `var(--nome)`). `origem` vai a mais quando o repo tem o gancho: a barra
   ignora, e quem chama o endpoint à mão sabe antes de tentar. A última
   declaração vence, igual à cascata. */
export function listarTokens({ css, origem }) {
  const porNome = new Map();
  for (const d of declaracoes(readFileSync(css, 'utf8'))) porNome.set(d.nome, limpo(d.bruto));
  return [...porNome]
    .filter(([, valor]) => !valor.includes('url('))
    .map(([nome, valor]) => {
      const t = { grupo: grupoDe(nome), nome, valor };
      if (origem) t.origem = origem(nome);
      return t;
    });
}

/* ── token ─────────────────────────────────────────────────────────────── */

/* O portão do repo. String roda no shell (é o que a pessoa escreveria no
   terminal), array é `node <args>`, função é pro teste. Sem portão, passa. */
export function rodarPortao(root, checar) {
  if (!checar) return { code: 0, out: '' };
  if (typeof checar === 'function') return checar();
  const r = Array.isArray(checar)
    ? spawnSync(process.execPath, checar, { cwd: root, encoding: 'utf8' })
    : spawnSync(checar, { cwd: root, encoding: 'utf8', shell: true });
  return { code: r.status, out: (r.stderr || '') + (r.stdout || '') };
}

export function salvarToken(dados, { root, css, origem, aoGravar, checar }) {
  const nome = String(dados.nome || '').replace(/^--/, '');
  const valor = String(dados.valor || '').trim();
  const arqCss = rel(root, css);
  /* Mesmas guardas do visantismo, mais quebra de linha e comentário: o valor
     entra no meio de uma declaração e não pode fechar nem abrir outra. */
  if (!valor || /[;{}<>\r\n]|\/\*/.test(valor) || valor.length > 200) return { erro: tx('valor inválido') };

  const cssAntes = readFileSync(css, 'utf8');
  const alvo = declaracoes(cssAntes)
    .filter((d) => d.nome === nome)
    .at(-1);
  if (!alvo) return { erro: tx('token --{0} não existe no {1}', nome, arqCss) };
  const antes = limpo(alvo.bruto);
  if (antes === valor) return { ok: true, arquivo: arqCss, antes, depois: valor };

  const quem = origem ? origem(nome) : undefined;
  const extra = aoGravar ? aoGravar({ nome, origem: quem, antes, depois: valor, root }) || {} : {};
  if (extra.erro) return { erro: extra.erro };

  /* Foto de tudo que vai ser tocado ANTES de escrever qualquer coisa: o
     desfazer restaura a foto, não tenta recalcular o valor antigo. */
  const outros = (extra.arquivos || []).map((a) => ({ ...a, caminho: abs(root, a.arquivo) }));
  const fotos = [[css, cssAntes], ...outros.map((a) => [a.caminho, readFileSync(a.caminho, 'utf8')])];
  const desfazer = () => fotos.forEach(([p, t]) => writeFileSync(p, t));

  writeFileSync(css, cssAntes.slice(0, alvo.ini) + valor + cssAntes.slice(alvo.fim));
  for (const a of outros) writeFileSync(a.caminho, a.conteudo);

  const r = rodarPortao(root, checar);
  if (r.code !== 0) {
    desfazer();
    const motivo = String(r.out || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
    return { erro: tx('o portão de tokens reprovou, desfiz a troca: ') + motivo };
  }
  return {
    ok: true,
    arquivo: [arqCss, ...outros.map((a) => rel(root, a.caminho))].join(' + '),
    antes,
    depois: valor,
  };
}

/* ── estilo ────────────────────────────────────────────────────────────── */

/* A lista fechada: o que o painel sabe mexer, e nada além. A cor da marca (token) vem
   primeiro no painel; hex solto entra porque designer experimenta antes de virar token. */
const VAR = 'var\\(--[a-z0-9-]+\\)';
const NUM = '-?\\d{1,4}(?:\\.\\d{1,3})?';
const PASSO = 'calc\\(var\\(--spacing\\) \\* \\d{1,2}(?:\\.5)?\\)';
const MEDIDA = `(?:0|${NUM}(?:px|rem|em|%|vw|vh|ch)|${VAR}|${PASSO})`;
const COR = `(?:${VAR}|#[0-9a-f]{6}(?:[0-9a-f]{2})?|transparent|currentcolor)`;
const so = (...xs) => new RegExp(`^(?:${xs.join('|')})$`, 'i');
const lados = (f) => Object.fromEntries(['top', 'right', 'bottom', 'left'].map((l) => [f(l), so(MEDIDA, 'auto')]));

export const PROPS_ESTILO = {
  'max-width': so(MEDIDA, 'none'),
  width: so(MEDIDA, 'auto', 'fit-content'),
  height: so(MEDIDA, 'auto', 'fit-content'),
  color: so(COR),
  'background-color': so(COR),
  'font-family': /^var\(--font-[a-z0-9-]+\)$/i,
  'font-size': so('\\d{1,3}px', VAR),
  'font-weight': /^[1-9]00$/,
  'font-style': so('normal', 'italic'),
  'line-height': so('\\d(?:\\.\\d{1,2})?', VAR),
  'letter-spacing': so('-?\\d?(?:\\.\\d{1,3})?em', '0', VAR),
  'text-align': so('left', 'center', 'right', 'justify'),
  'text-transform': so('none', 'uppercase', 'lowercase', 'capitalize'),
  'text-decoration-line': so('none', 'underline', 'line-through'),
  display: so('block', 'flex', 'grid', 'inline-flex'),
  'flex-direction': so('row', 'column'),
  'flex-wrap': so('nowrap', 'wrap'),
  'justify-content': so('flex-start', 'center', 'flex-end', 'space-between'),
  'align-items': so('flex-start', 'center', 'flex-end', 'stretch'),
  gap: so(MEDIDA),
  ...lados((l) => `margin-${l}`),
  ...lados((l) => `padding-${l}`),
  'border-width': so(MEDIDA),
  'border-style': so('none', 'solid', 'dashed', 'dotted'),
  'border-color': so(COR),
  ...Object.fromEntries(['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => [`border-${c}-radius`, so(MEDIDA)])),
  opacity: /^(0(\.\d{1,2})?|1)$/,
  'box-shadow': new RegExp(`^(?:none|${VAR}|${NUM}px ${NUM}px ${NUM}px ${NUM}px ${COR})$`, 'i'),
  'object-fit': so('cover', 'contain', 'fill'),
};

/* .classe, ou [data-copy="chave"] pro texto que não tem classe. */
const SELETOR_FOLHA = /^(\.[a-z][a-z0-9-]*|\[data-copy="[a-z0-9._-]+"\])$/i;

/* Grava na PRIMEIRA regra de topo `seletor {` da folha (a de base, fora de
   @media). Sem regra de topo pro seletor, nasce uma no fim do arquivo. Valor
   vazio remove a declaração: é o desfazer de quem não tinha a propriedade. */
export function estiloNaFolha(dados, { root, css }) {
  const arq = rel(root, css);
  const seletor = String(dados.seletor || (dados.classe ? '.' + dados.classe : ''));
  const prop = String(dados.prop || '');
  let valor = String(dados.valor || '');
  if (!SELETOR_FOLHA.test(seletor)) return { erro: tx('seletor inválido') };
  if (!PROPS_ESTILO[prop]) return { erro: tx('propriedade fora da lista') };
  if (valor && !PROPS_ESTILO[prop].test(valor)) return { erro: tx('valor inválido') };
  const texto = readFileSync(css, 'utf8');
  /* postcss e não regex: a regra pode estar numa linha só, e o que não mudou sai igual. */
  const folha = postcss.parse(texto);
  const nl = texto.includes('\r\n') ? '\r\n' : '\n';
  const regra = folha.nodes.find((n) => n.type === 'rule' && n.selector === seletor);
  const ok = (antes, depois) => ({ ok: true, arquivo: arq, antes, depois });
  if (!regra) {
    if (!valor) return ok('', '');
    const sep = texto.endsWith(nl) ? '' : nl;
    writeFileSync(css, texto + sep + `${seletor} {${nl}  ${prop}: ${valor};${nl}}${nl}`);
    return ok('', `${prop}: ${valor};`);
  }
  const decls = regra.nodes.filter((n) => n.type === 'decl');
  const decl = decls.filter((n) => n.prop === prop).at(-1);
  const antes = decl ? `${prop}: ${decl.value};` : '';
  /* Tamanho que se ajusta à tela (clamp) continua se ajustando: um número fixo por cima
     deixaria o título de desktop enorme no celular. Todos os limites crescem juntos. */
  const escala = Number(dados.escala);
  if (prop === 'font-size' && !valor.startsWith('var(') && escala > 0 && decl && /clamp\(/.test(decl.value))
    valor = decl.value.replace(/(\d*\.?\d+)(px|rem|em|vw|vh|vi|ch)/g, (_, n, u) => Math.round(n * escala * 100) / 100 + u);
  if (!valor) decl && decl.remove();
  else if (decl && !decls.slice(decls.indexOf(decl) + 1).some((d) => prop.startsWith(d.prop + '-'))) decl.value = valor;
  else {
    /* Depois de um atalho (`padding: 20px`) o lado específico tem que vir por último. */
    if (decl) decl.remove();
    regra.append({ prop, value: valor });
    if (!regra.raws.semicolon) regra.raws.semicolon = true;
  }
  writeFileSync(css, folha.toString());
  return ok(antes, valor ? `${prop}: ${valor};` : '');
}

const SELETOR_CHAVE = /^\[data-copy="([A-Za-z0-9._-]+)"\]$/;

/* O utilitário do Tailwind que o componente deve ganhar, quando existe um
   óbvio: é o que a IA vai escrever no className. */
function classeTailwind(prop, nome) {
  if (prop === 'color' && nome.startsWith('color-')) return 'text-' + nome.slice(6);
  if (prop === 'background-color' && nome.startsWith('color-')) return 'bg-' + nome.slice(6);
  if (prop === 'border-color' && nome.startsWith('color-')) return 'border-' + nome.slice(6);
  if (prop === 'font-family' && nome.startsWith('font-')) return nome;
  if (prop === 'font-size' && nome.startsWith('text-')) return nome;
  if (prop === 'line-height' && nome.startsWith('leading-')) return nome;
  if (prop === 'letter-spacing' && nome.startsWith('tracking-')) return nome;
  if (prop === 'box-shadow' && nome.startsWith('shadow-')) return nome;
  const canto = nome.startsWith('radius-') && prop.match(/^border-(top|bottom)-(left|right)-radius$/);
  if (canto) return `rounded-${canto[1][0]}${canto[2][0]}-${nome.slice(7)}`;
  const espaco = nome.startsWith('spacing-') && prop.match(/^(?:(gap)|(margin|padding)-(top|right|bottom|left))$/);
  if (espaco) return (espaco[1] || espaco[2][0] + espaco[3][0]) + nome.slice(7);
  return '';
}

/* `fila` é o docs/COMENTARIOS-IA.md; `cabecalho` é o mesmo do Alt+clique;
   `chaveExiste(chave)` diz se a chave mora na copy; `paginaDe(chave)` diz em
   que rota a barra lista o pedido (é onde ela lista os comentários);
   `css` (opcional) valida o token do var(). */
export function estiloNaFila(dados, { css, fila, cabecalho = '', chaveExiste, paginaDe }) {
  const seletor = String(dados.seletor || '');
  const prop = String(dados.prop || '');
  const valor = String(dados.valor || '').trim();
  const s = seletor.match(SELETOR_CHAVE);
  if (!s) {
    return {
      erro:
        tx('aqui o estilo vai pela chave do texto ([data-copy="..."]), e veio "{0}". ', seletor || 'nada') +
        tx('Classe aqui é utilitário do Tailwind, que serve a dezenas de elementos. Alt+clique e peça pra IA.'),
    };
  }
  const chave = s[1];
  if (!chaveExiste(chave)) return { erro: tx('chave "{0}" não mora na copy deste repo', chave) };
  if (!PROPS_ESTILO[prop]) return { erro: tx('propriedade fora da lista') };
  if (valor && !PROPS_ESTILO[prop].test(valor)) return { erro: tx('valor inválido') };

  let token = '';
  if (valor.startsWith('var(')) {
    token = valor.slice(6, -1);
    if (css) {
      const t = listarTokens({ css }).find((k) => k.nome === token);
      if (!t) return { erro: tx('token --{0} não existe na folha', token) };
      if (/color$/.test(prop) && t.grupo !== 'cor') return { erro: tx('--{0} não é cor', token) };
    }
  }

  const pagina = paginaDe ? paginaDe(chave) : '/';
  const cabeca = `- [ ] \`${pagina}\` \`${seletor}\` · estilo ${prop}:`;
  const classe = token ? classeTailwind(prop, token) : '';
  const linha = valor
    ? `${cabeca} ${valor}` +
      (classe ? tx(' (no componente, a classe `{0}` no lugar da de {1} atual)', classe, prop) : '') +
      tx('. Mude o className do elemento desta chave, não a folha de estilo.\n')
    : '';

  /* Um pedido por chave e propriedade: aplicar de novo SUBSTITUI o pedido
     aberto, e valor vazio (o desfazer da barra) apaga. Pedido já feito ([x])
     fica, é histórico. */
  const atual = existsSync(fila) ? readFileSync(fila, 'utf8') : cabecalho;
  const linhas = atual.split(/(?<=\n)/);
  const semNumero = (l) => l.replace(/^- \[ \] #\d+ /, '- [ ] ');
  const i = linhas.findIndex((l) => semNumero(l).startsWith(cabeca));
  const antes = i >= 0 ? (semNumero(linhas[i]).slice(cabeca.length).match(/^ (\S+?)[.]? /) || ['', ''])[1] : '';
  if (i >= 0) linhas.splice(i, 1, linha);
  else if (linha) linhas.push((linhas.at(-1)?.endsWith('\n') || !linhas.at(-1) ? '' : '\n') + linha);
  else return { ok: true, arquivo: 'docs/COMENTARIOS-IA.md', antes: '', depois: '' };
  mkdirSync(dirname(fila), { recursive: true });
  writeFileSync(fila, linhas.join(''));
  return {
    ok: true,
    arquivo: 'docs/COMENTARIOS-IA.md',
    antes: antes ? `${prop}: ${antes};` : '',
    depois: valor ? `${prop}: ${valor};` : '',
    fila: true,
  };
}
