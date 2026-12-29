/* A barra no navegador de verdade (Chrome instalado na máquina), gravando num repo de
   mentira. Cada teste aqui é um defeito que já aconteceu no uso real em 29/12/2026.
   Sem Chrome, os testes são pulados. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { vercelStegaCombine } from '@vercel/stega';
import { criarServidor } from '../server/nucleo.mjs';
import { criar as htmlJson } from '../adapters/html-json.mjs';

const COPY = {
  'hero.rotulo': 'Carteira de membro',
  'hero.titulo': 'Título velho',
  'hero.sub': 'Olá, {nome}',
  'hero.botao': 'Entrar',
  'card.texto': 'Texto do card',
  'aba.texto': 'Apareceu depois',
  'fim.texto': 'Lá embaixo',
};
const PAGINA = `<!doctype html><html><head><style>body{font:16px sans-serif;margin:60px}
.up{text-transform:uppercase}.rola{height:120px;overflow:auto}.rola div{height:600px}</style></head><body>
<p class="up"><span data-copy="hero.rotulo">Carteira de membro</span></p>
<h1 class="titulo" data-copy="hero.titulo">Título velho</h1>
<p><span data-copy="hero.sub">Olá, Pedro</span></p>
<button id="b"><svg width="9" height="9"></svg><span data-copy="hero.botao">Entrar</span></button>
<a href="/outra.html"><b data-copy="card.texto">Texto do card</b></a>
<div class="rola"><div><i data-copy="fim.texto">Lá embaixo</i></div></div>
<main></main>
</body></html>`;

let nav, server, base, root, semChrome;
const lerCopy = (arq = 'copy.json') => JSON.parse(readFileSync(join(root, arq), 'utf8'));

before(async () => {
  try {
    nav = await chromium.launch({ channel: 'chrome' });
  } catch {
    semChrome = true;
    return;
  }
  root = mkdtempSync(join(tmpdir(), 'copy-edit-barra-'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'index.html'), PAGINA);
  writeFileSync(join(root, 'outra.html'), PAGINA);
  writeFileSync(join(root, 'styles.css'), '.titulo {\n  color: red;\n}\n');
  server = criarServidor(
    root,
    htmlJson(root, {
      paginas: [
        { copy: 'copy.json', html: 'index.html' },
        { copy: 'outra.json', html: 'outra.html' },
      ],
      css: 'styles.css',
    })
  );
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await nav?.close();
  await new Promise((r) => (server ? server.close(r) : r()));
  server?.closeAllConnections?.();
});

const caso = (nome, fn) =>
  test(nome, async (t) => {
    if (semChrome) return t.skip('sem Chrome');
    writeFileSync(join(root, 'copy.json'), JSON.stringify(COPY, null, 2) + '\n');
    writeFileSync(join(root, 'outra.json'), JSON.stringify({ ...COPY, 'hero.titulo': 'Título da outra' }, null, 2) + '\n');
    const p = await nav.newPage({ viewport: { width: 1200, height: 800 } });
    const erros = [];
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(base + '/index.html');
    await p.waitForSelector('.ce-barra');
    await p.waitForTimeout(150);
    try {
      await fn(p);
      assert.deepEqual(erros, []);
    } finally {
      await p.close();
    }
  });
const alvo = (k) => `[data-copy="${k}"]`;
const ate = async (f, ms = 3000) => {
  const fim = Date.now() + ms;
  for (;;) {
    try {
      return await f();
    } catch (e) {
      if (Date.now() > fim) throw e;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
};

caso('clica, digita, Enter: grava no arquivo; Ctrl+Z devolve', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Título novo');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.titulo'], 'Título novo'));
  assert.equal(await p.getAttribute(alvo('hero.titulo'), 'contenteditable'), null);
  await p.waitForTimeout(100);
  await p.keyboard.press('Control+Z');
  await ate(() => assert.equal(lerCopy()['hero.titulo'], 'Título velho'));
  await ate(async () => assert.equal(await p.textContent(alvo('hero.titulo')), 'Título velho'));
});

caso('Esc cancela sem gravar', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.keyboard.type('xxx');
  await p.keyboard.press('Escape');
  assert.equal(await p.textContent(alvo('hero.titulo')), 'Título velho');
  assert.equal(lerCopy()['hero.titulo'], 'Título velho');
});

caso('rótulo em maiúscula por CSS grava como foi escrito', async (p) => {
  await p.click(alvo('hero.rotulo'));
  await p.keyboard.press('End');
  await p.keyboard.type(' novo');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.rotulo'], 'Carteira de membro novo'));
});

caso('frase com variável abre o texto do arquivo e mantém a variável', async (p) => {
  await p.click(alvo('hero.sub'));
  await p.waitForSelector('.ce-campo[data-aberto="1"]');
  assert.equal(await p.inputValue('.ce-campo textarea'), 'Olá, {nome}');
  await p.fill('.ce-campo textarea', 'Oi, {nome}');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.sub'], 'Oi, {nome}'));
});

caso('botão edita no campo, mantém o ícone e não dispara o clique', async (p) => {
  await p.evaluate(() => (document.querySelector('#b').onclick = () => (window.clicou = 1)));
  await p.click(alvo('hero.botao'));
  await p.waitForSelector('.ce-campo[data-aberto="1"]');
  await p.fill('.ce-campo textarea', 'Acessar');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.botao'], 'Acessar'));
  assert.equal(await p.locator('#b svg').count(), 1);
  assert.equal(await p.evaluate(() => window.clicou), undefined);
});

caso('texto que apareceu depois também edita', async (p) => {
  await p.evaluate(() => (document.querySelector('main').innerHTML = '<p data-copy="aba.texto">Apareceu depois</p>'));
  await p.click(alvo('aba.texto'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Editado');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['aba.texto'], 'Editado'));
});

caso('trocou de rota sem recarregar: grava no arquivo da página nova', async (p) => {
  await p.evaluate((k) => {
    history.pushState({}, '', '/outra.html');
    document.querySelector(k).textContent = 'Título da outra';
  }, alvo('hero.titulo'));
  await p.waitForTimeout(600);
  await p.click(alvo('hero.titulo'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Outra editada');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy('outra.json')['hero.titulo'], 'Outra editada'));
  assert.equal(lerCopy()['hero.titulo'], 'Título velho');
});

caso('save recusado: a tela volta, e o que foi digitado fica no campo com o motivo', async (p) => {
  await p.route('**/__copy/salvar', (r) => r.fulfill({ status: 400, json: { erro: 'mudou no disco' } }));
  await p.click(alvo('hero.titulo'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Perdido?');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.ce-campo[data-erro="1"]');
  assert.equal(await p.inputValue('.ce-campo textarea'), 'Perdido?');
  assert.match(await p.textContent('.ce-campo'), /mudou no disco/);
  assert.equal(await p.textContent(alvo('hero.titulo')), 'Título velho');
  assert.equal(await p.locator('.ce-desfazer').isDisabled(), true);
});

caso('rolagem de um painel interno esconde a caixa', async (p) => {
  await p.hover(alvo('fim.texto'));
  await p.waitForSelector('.ce-caixa[data-aberto="1"]');
  await p.evaluate(() => (document.querySelector('.rola').scrollTop = 40));
  await p.waitForFunction(() => document.querySelector('.ce-caixa').dataset.aberto === '0');
});

caso('alteração pendente não estica a barra, e aplicar grava no CSS', async (p) => {
  const antes = (await p.locator('.ce-barra').boundingBox()).width;
  await p.hover(alvo('hero.titulo'));
  const a = await p.locator('.ce-alca-espaco').boundingBox();
  await p.mouse.move(a.x + 5, a.y + 3);
  await p.mouse.down();
  await p.mouse.move(a.x + 5, a.y + 27, { steps: 4 });
  await p.mouse.up();
  await p.waitForSelector('.ce-aplicar[data-aberto="1"]');
  assert.equal((await p.locator('.ce-barra').boundingBox()).width, antes);
  await p.click('.ce-ap-sim');
  await ate(() => assert.match(readFileSync(join(root, 'styles.css'), 'utf8'), /margin-bottom: \d+px/));
});

caso('pausado: o link navega; depois do F5 continua pausado', async (p) => {
  await p.click(alvo('card.texto'));
  assert.match(p.url(), /index/);
  await p.keyboard.press('Escape');
  await p.keyboard.press('e');
  await p.click(alvo('card.texto'));
  await p.waitForURL('**/outra.html');
  await p.waitForSelector('body.ce-off .ce-barra');
});

caso('ponte: a chave invisível não vai pro arquivo, e texto trocado perde a marca', async (p) => {
  await p.route('**/app.html', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<body><h1>${vercelStegaCombine('Título velho', { k: 'hero.titulo' })}</h1>
<script>const f={tag:3};f.stateNode={current:f};document.querySelector('h1')['__reactFiber$x']=f</script>
<script type="module" src="/__copy/ponte-stega.js"></script></body>`,
    })
  );
  await p.route('**/__copy/chaves*', (r) => r.fulfill({ json: { arquivo: 'copy.json', chaves: COPY } }));
  let corpo;
  await p.route('**/__copy/salvar', (r) => {
    corpo = r.request().postDataJSON();
    r.fulfill({ json: { ok: true, erro: '', lint: [], vocab: [], arquivo: 'copy.json', valor: corpo.valor } });
  });
  await p.goto(base + '/app.html');
  await p.waitForSelector('.ce-barra');
  await p.evaluate(() => (window.no = document.querySelector('h1').firstChild));
  await p.click('h1');
  await p.keyboard.press('End');
  await p.keyboard.press('Backspace');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(corpo?.valor, 'Título velh'));
  assert.equal(corpo.antes, 'Título velho');
  /* O nó de texto é o mesmo: é a referência que o React guarda. */
  assert.equal(await p.evaluate(() => document.querySelector('h1').firstChild === window.no), true);
  await p.waitForTimeout(300);
  assert.equal(await p.getAttribute('h1', 'data-copy'), 'hero.titulo');
  await p.evaluate(() => (window.no.nodeValue = 'Nome da pessoa'));
  await p.waitForFunction(() => !document.querySelector('h1').dataset.copy);
});
