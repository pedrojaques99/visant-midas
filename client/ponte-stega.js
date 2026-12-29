/* Ponte entre um app React (next-intl) e a barra. Servida em
 * /__copy/ponte-stega.js pelo @visant/copy-edit; o layout do app só a carrega
 * com COPY_EDIT=1, que só o `npm run copy:edit` liga. Nasceu no Club
 * (scripts/copy-edit/club.js) e mudou de casa sem mudar de comportamento.
 *
 * A barra acha o texto editável por `[data-copy="chave"]`, que no HTML estático
 * (visantismo) já vem do build. No app o HTML não tem isso: o i18n/request.ts
 * esconde a chave dentro do próprio texto em caractere invisível
 * (@vercel/stega). Este arquivo lê a chave de volta e põe o `data-copy` no
 * elemento, e só DEPOIS carrega a barra, que encontra o mesmo contrato que tem
 * no HTML estático.
 *
 * Roda depois da hidratação de propósito: atributo posto antes dela é "atributo
 * a mais vindo do servidor" pro React, e o console enche de aviso falso.
 */
import { vercelStegaDecode, vercelStegaClean } from '/__copy/stega.mjs';

const ATRIBUTOS = ['placeholder', 'aria-label', 'title', 'alt'];

/* O payload é { k: chave } (next-intl) ou { k, l: idioma } (i18n de objeto,
   server/marcar.mjs). O idioma importa porque a mesma chave mora num arquivo
   por idioma, e o save tem que cair no arquivo do texto que está na tela. */
function payloadDe(texto) {
  if (!texto) return null;
  try {
    const d = vercelStegaDecode(texto);
    return d && typeof d.k === 'string' ? { k: d.k, l: typeof d.l === 'string' ? d.l : null } : null;
  } catch {
    return null;
  }
}

/* O payload do RSC (`self.__next_f.push(...)`) vai em <script> no HTML e carrega
   os MESMOS textos, com a chave invisível junto. Sem este filtro o <script>
   ganhava `data-copy`, virava alvo da barra e entrava na contagem "N na tela". */
const FORA = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
/* Texto dentro de <svg> (ex.: <text> com filtro de tinta) não tem innerText nem
   aceita contenteditable: virava alvo e o blur da barra quebrava com
   "Cannot read properties of undefined (reading 'replace')". */
const soVisivel = {
  acceptNode: (n) => {
    const pai = n.parentElement;
    return !pai || FORA.has(pai.tagName) || pai instanceof SVGElement
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT;
  },
};

/* SÓ O QUE MUDOU (29/12/2026). A versão anterior relia a página inteira, decodificando
   todo texto, a cada mutação do app e 4 vezes por segundo enquanto a hidratação não
   assentava: numa tela com relógio, vídeo ou contador isso não parava nunca. Agora cada
   texto é lido uma vez, e a chave fica guardada aqui, no nó. Lido, o texto perde os
   caracteres invisíveis na tela: eram dezenas por palavra, e o navegador desenhava todos. */
const chaveDoTexto = new WeakMap(); // Text -> { k, l }
const chaveDoAtributo = new WeakMap(); // Element -> { k, l, a }
const marcados = new Set();
const espera = new Set(); // elementos que o React ainda não hidratou

const editandoAqui = (el) => !!el.closest('[data-ce-editando]');

function marcar(el) {
  /* Só vira alvo o elemento cujo texto INTEIRO é aquela frase: a barra edita o texto do
     elemento todo. "ativa" que divide o <span> com a descrição de leitor de tela gravaria
     as duas juntas. Esses ficam pro painel de textos, como o que é só de leitor de tela. */
  let d = null;
  if (!el.closest('.sr-only')) {
    const tudo = el.textContent.trim();
    for (const n of el.childNodes) {
      const c = n.nodeType === 3 && chaveDoTexto.get(n);
      if (c && n.nodeValue.trim() === tudo) d = { ...c, a: null };
    }
  }
  d = d || chaveDoAtributo.get(el) || null;
  const por = (nome, v) => {
    if (v) el.dataset[nome] !== v && (el.dataset[nome] = v);
    else if (nome in el.dataset) delete el.dataset[nome];
  };
  if (!d && !marcados.has(el)) return;
  por('copy', d && d.k);
  por('copyAttr', d && d.a);
  por('copyL', d && d.l);
  d ? marcados.add(el) : marcados.delete(el);
}

function lerTexto(n) {
  const el = n.parentElement;
  if (!el || FORA.has(el.tagName) || el instanceof SVGElement || editandoAqui(el)) return;
  const d = payloadDe(n.nodeValue);
  if (!d) {
    /* Já lido e limpo por nós: passar de novo (um pai que entrou depois) não pode apagar a marca. */
    if (chaveDoTexto.get(n)?.v === n.nodeValue) return void (marcados.has(el) || marcar(el));
    /* Texto novo sem chave: ou o editor acabou de escrever (a marca fica), ou o React
       reaproveitou o elemento ("Salvar" virou o nome da pessoa) e a marca antiga gravaria
       no lugar errado. */
    const nosso = window.__copyEdit.escrito.get(el) === n.nodeValue;
    if (nosso && el.dataset.copy) chaveDoTexto.set(n, { k: el.dataset.copy, l: el.dataset.copyL || null, v: n.nodeValue });
    else chaveDoTexto.delete(n);
    if (chaveDoTexto.has(n) || marcados.has(el)) marcar(el);
    return;
  }
  if (!hidratado(el)) return void espera.add(el);
  n.nodeValue = vercelStegaClean(n.nodeValue);
  chaveDoTexto.set(n, { ...d, v: n.nodeValue });
  marcar(el);
}

function lerAtributos(el) {
  if (FORA.has(el.tagName)) return;
  let achou = null;
  for (const a of ATRIBUTOS) {
    const v = el.getAttribute(a);
    const d = v && payloadDe(v);
    if (!d) continue;
    if (!hidratado(el)) return void espera.add(el);
    achou = achou || { ...d, a };
    el.setAttribute(a, vercelStegaClean(v));
  }
  if (!achou) return;
  chaveDoAtributo.set(el, achou);
  marcar(el);
}

function lerArvore(raiz) {
  if (raiz.nodeType === 3) return lerTexto(raiz);
  if (raiz.nodeType !== 1 || FORA.has(raiz.tagName)) return;
  lerAtributos(raiz);
  const andar = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, soVisivel);
  for (let n = andar.nextNode(); n; n = andar.nextNode()) if (n.nodeValue.length > 8) lerTexto(n);
  for (const el of raiz.querySelectorAll('[placeholder], [aria-label], [title], [alt]')) lerAtributos(el);
}

/* O idioma da página é o que a maioria dos textos marcados diz. Um texto
   perdido de outro idioma (o nome do idioma no seletor, por exemplo) não muda
   a página; a tela trocando de idioma muda, e aí a barra fica sabendo. */
function anunciarIdioma() {
  const conta = new Map();
  for (const el of marcados) if (el.dataset.copyL) conta.set(el.dataset.copyL, (conta.get(el.dataset.copyL) || 0) + 1);
  let l = null;
  for (const [x, n] of conta) if (!l || n > conta.get(l)) l = x;
  if (!l || l === window.__copyEdit.locale) return;
  window.__copyEdit.locale = l;
  window.dispatchEvent(new CustomEvent('copy-edit:locale', { detail: l }));
}

/* Hidratado = o nó pertence à árvore que o React JÁ COMMITOU.
 *
 * Só ter `__reactFiber$<id>` não basta (medido 07/10): o React grava essa chave
 * no passo de render, e a hidratação concorrente pode recomeçar e conferir o
 * mesmo nó de novo. Na segunda passada o `data-copy` já estava lá e o console
 * acusou mismatch na /conta inteira. A prova de commit é subir pelo `return`
 * até a raiz (tag 3, HostRoot) e ver que ela é a `current` do FiberRoot; antes
 * do commit a cadeia termina na raiz em obra, que é a `alternate`. Depois de
 * um re-render o nó pode estar pendurado na árvore velha, por isso vale o
 * fiber OU o `alternate` dele. */
const raizDe = (f) => {
  while (f && f.return) f = f.return;
  return f;
};
function hidratado(el) {
  const chave = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  if (!chave) return false;
  const f = el[chave];
  return [f, f && f.alternate].some((x) => {
    const r = raizDe(x);
    return !!r && r.tag === 3 && !!r.stateNode && r.stateNode.current === r;
  });
}

/* O valor que a barra manda como `antes` sai do textContent, com os caracteres
   invisíveis junto. O servidor também limpa, mas o painel mostra o que está aqui. */
window.__copyLimpar = vercelStegaClean;

/* Estilo e alça de largura gravam pela CHAVE, não pela primeira classe: aqui a
   classe é utilitário do Tailwind e o servidor recusa (ver alvoEstilo() na
   barra). A barra lê esta flag; sem ela, o comportamento é o do HTML estático. */
window.__copyEdit = { seletor: 'data-copy', locale: null, escrito: new WeakMap() };

function limparTitulo() {
  const limpo = vercelStegaClean(document.title);
  if (limpo !== document.title) document.title = limpo; // idempotente: não reentra
}

function iniciar() {
  /* O título da aba também vem do JSON, com a chave invisível junto: na aba ela
     vira lixo visível. Limpa aqui (só existe no modo editor). */
  limparTitulo();
  /* E de novo a cada troca de rota: o App Router regrava o <title> na navegação
     do cliente, com a chave junto. Sem isto a aba volta a mostrar lixo e
     ferramenta que lê o título (extensão, automação) se recusa a abrir a aba. */
  /* Só o <head> e a chegada de um <title>: olhar todo texto do documento custava uma
     comparação a cada mudança de qualquer parte da tela. */
  new MutationObserver(limparTitulo).observe(document.head, { subtree: true, childList: true, characterData: true });
  new MutationObserver((ms) => {
    if (ms.some((m) => [...m.addedNodes].some((n) => n.nodeName === 'TITLE' || (n.querySelector && n.querySelector('title'))))) limparTitulo();
  }).observe(document.body, { subtree: true, childList: true });
  lerArvore(document.body);
  anunciarIdioma();
  vigiar();
  /* A régua de 375px abre a MESMA rota num iframe com `?ce=preview`: ali só
     precisa do `data-copy` pra rolar até a frase, não de uma segunda barra. */
  if (/[?&]ce=preview/.test(location.search)) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/__copy/editor.css';
  document.head.appendChild(css);
  const js = document.createElement('script');
  js.src = '/__copy/editor.js';
  document.body.appendChild(js);
}

/* Esperar a hidratação, e não o `load`: no `next dev` o chunk do client component chega
   DEPOIS dele, e atributo posto antes vira aviso de mismatch no console em cada texto.

   Basta a RAIZ estar commitada. Esperar todo texto da página (a versão anterior) prendia a
   barra pra sempre quando um pedaço não hidratava, e o editor simplesmente não aparecia.
   Agora cada texto espera a própria vez em `espera`.

   Sem teto de tempo, de propósito: com a aba em segundo plano o React só hidrata na volta. */
function quandoHidratar() {
  if ([document.body, ...document.body.children].some((el) => !FORA.has(el.tagName) && hidratado(el))) return iniciar();
  setTimeout(quandoHidratar, 60);
}

/* Depois de subir: texto trocado, aba ou modal que abriu. Olha só o que mudou. */
let relogio = null;
function reverEspera() {
  relogio = null;
  const lista = [...espera];
  espera.clear();
  for (const el of lista) if (el.isConnected) lerArvore(el);
  if (espera.size) relogio = setTimeout(reverEspera, document.hidden ? 1500 : 250);
  anunciarIdioma();
}
function vigiar() {
  const olho = new MutationObserver((ms) => {
    const vistos = new Set();
    for (const m of ms) {
      if (m.type === 'characterData') vistos.add(m.target);
      else if (m.type === 'attributes') vistos.add(m.target);
      else for (const n of m.addedNodes) vistos.add(n);
    }
    const antes = marcados.size;
    for (const n of vistos) {
      if (!n.isConnected || (n.nodeType === 1 && /^ce-|\sce-/.test(n.className))) continue;
      n.nodeType === 3 ? lerTexto(n) : lerArvore(n);
    }
    /* O que nós mesmos escrevemos agora não é novidade. */
    olho.takeRecords();
    for (const el of marcados) if (!el.isConnected) marcados.delete(el);
    if (marcados.size !== antes) anunciarIdioma();
    if (espera.size && !relogio) relogio = setTimeout(reverEspera, 100);
  });
  olho.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  if (espera.size && !relogio) relogio = setTimeout(reverEspera, 100);
}

/* A barra só sobe em rota que JÁ TEM copy/<rota>.json. Sem isso ela subia em
   toda página (visto na /entrar, "0 na tela"), e o `submit` que ela engole em
   captura enquanto está ligada travaria qualquer form nativo de rota que nem
   migrou. Quem sabe se a rota tem JSON é o servidor do editor (`chavesDaPagina`):
   `arquivo: null` é página normal, sem barra e sem `data-copy`. */
async function subir() {
  const r = await fetch('/__copy/chaves?pagina=' + encodeURIComponent(location.pathname))
    .then((x) => x.json())
    .catch(() => null);
  if (!r || !r.arquivo) {
    /* Entrou por uma rota sem texto no editor (o login, por exemplo): espera a próxima. */
    const aqui = location.pathname;
    const espera = setInterval(() => {
      if (location.pathname === aqui) return;
      clearInterval(espera);
      subir();
    }, 300);
    return;
  }
  quandoHidratar();
}
if (document.readyState === 'complete') subir();
else window.addEventListener('load', subir, { once: true });
