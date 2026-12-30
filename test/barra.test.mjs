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
const PAGINA = `<!doctype html><html><head><link rel="stylesheet" href="styles.css"><style>body{font:16px sans-serif;margin:60px}
.up{text-transform:uppercase}.rola{height:120px;overflow:auto}.rola div{height:600px}</style></head><body>
<p class="up"><span data-copy="hero.rotulo">Carteira de membro</span></p>
<h1 class="titulo" data-copy="hero.titulo">Título velho</h1>
<p><span data-copy="hero.sub">Olá, Pedro</span></p>
<button id="b"><svg width="9" height="9"></svg><span data-copy="hero.botao">Entrar</span></button>
<a href="/outra.html"><b data-copy="card.texto">Texto do card</b></a>
<div class="rola"><div><i data-copy="fim.texto">Lá embaixo</i></div></div>
<main></main>
</body></html>`;

const CSS0 = ':root {\n  --tinta: #112233;\n  --azul: #0000ff;\n  --space-2: 8px;\n  --space-4: 1rem;\n  --space-6: 24px;\n  --text-lg: 20px;\n  --text-xl: clamp(30px, 4vw, 48px);\n  --radius-md: 8px;\n  --shadow-1: 0 8px 24px #00000033;\n  --s: 0.97;\n}\n.titulo {\n  color: red;\n  font-size: clamp(20px, 5vw, 40px);\n}\n';
let nav, server, base, root, semChrome;
const lerCopy = (arq = 'copy.json') => JSON.parse(readFileSync(join(root, arq), 'utf8'));

before(async () => {
  try {
    nav = await chromium.launch({ channel: 'chrome' });
  } catch {
    semChrome = true;
    return;
  }
  root = mkdtempSync(join(tmpdir(), 'buril-barra-'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'index.html'), PAGINA);
  writeFileSync(join(root, 'outra.html'), PAGINA);
  /* Faz o papel do Claude Code: mesmos eventos, uma edição de verdade. */
  writeFileSync(
    join(root, 'agente-falso.mjs'),
    `import { readFileSync, writeFileSync } from 'node:fs';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let p = ''; for await (const c of process.stdin) p += c;
const diz = (o) => console.log(JSON.stringify(o));
const usa = (name, input) => diz({ type: 'assistant', message: { content: [{ type: 'tool_use', id: name === 'Edit' ? 't2' : 't1', name, input }] } });
usa('Read', { file_path: 'styles.css' }); await espera(500);
if (p.includes('DEMORA')) await espera(20000);
if (!p.includes('PERGUNTA')) {
  usa('Edit', { file_path: 'styles.css', old_string: 'red', new_string: 'green' });
  await espera(100);
  writeFileSync('styles.css', readFileSync('styles.css', 'utf8').replace('red', 'green'));
  diz({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2' }] } });
  if (p.includes('DEVAGAR')) await espera(4000);
}
diz({ type: 'result', is_error: false, result: 'Deixei o título verde.' });
`
  );
  server = criarServidor(
    root,
    htmlJson(root, {
      paginas: [
        { copy: 'copy.json', html: 'index.html' },
        { copy: 'outra.json', html: 'outra.html' },
      ],
      css: 'styles.css',
      agente: { comando: [process.execPath, join(root, 'agente-falso.mjs')] },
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
    writeFileSync(join(root, 'styles.css'), CSS0);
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
      /* Agente que um teste deixou rodando não pode travar o próximo. */
      const { trabalhos } = await (await fetch(base + '/__copy/agente')).json();
      for (const x of trabalhos.filter((k) => /rodando|espera/.test(k.estado))) await fetch(base + '/__copy/agente/parar', { method: 'POST', body: JSON.stringify({ id: x.id }) });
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
  await p.dblclick(alvo('hero.titulo'));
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
  await p.dblclick(alvo('hero.titulo'));
  await p.keyboard.type('xxx');
  await p.keyboard.press('Escape');
  assert.equal(await p.textContent(alvo('hero.titulo')), 'Título velho');
  assert.equal(lerCopy()['hero.titulo'], 'Título velho');
});

caso('rótulo em maiúscula por CSS grava como foi escrito', async (p) => {
  await p.dblclick(alvo('hero.rotulo'));
  await p.keyboard.press('End');
  await p.keyboard.type(' novo');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.rotulo'], 'Carteira de membro novo'));
});

caso('frase com variável abre o texto do arquivo e mantém a variável', async (p) => {
  await p.dblclick(alvo('hero.sub'));
  await p.waitForSelector('.ce-campo[data-aberto="1"]');
  assert.equal(await p.inputValue('.ce-campo textarea'), 'Olá, {nome}');
  await p.fill('.ce-campo textarea', 'Oi, {nome}');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.sub'], 'Oi, {nome}'));
});

caso('botão edita no campo, mantém o ícone e não dispara o clique', async (p) => {
  await p.evaluate(() => (document.querySelector('#b').onclick = () => (window.clicou = 1)));
  await p.dblclick(alvo('hero.botao'));
  await p.waitForSelector('.ce-campo[data-aberto="1"]');
  await p.fill('.ce-campo textarea', 'Acessar');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['hero.botao'], 'Acessar'));
  assert.equal(await p.locator('#b svg').count(), 1);
  assert.equal(await p.evaluate(() => window.clicou), undefined);
});

caso('texto que apareceu depois também edita', async (p) => {
  await p.evaluate(() => (document.querySelector('main').innerHTML = '<p data-copy="aba.texto">Apareceu depois</p>'));
  await p.dblclick(alvo('aba.texto'));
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
  await p.dblclick(alvo('hero.titulo'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Outra editada');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy('outra.json')['hero.titulo'], 'Outra editada'));
  assert.equal(lerCopy()['hero.titulo'], 'Título velho');
});

caso('save recusado: a tela volta, e o que foi digitado fica no campo com o motivo', async (p) => {
  await p.route('**/__copy/salvar', (r) => r.fulfill({ status: 400, json: { erro: 'mudou no disco' } }));
  await p.dblclick(alvo('hero.titulo'));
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
  await p.click(alvo('hero.titulo'));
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
  await p.dblclick(alvo('card.texto'));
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
  await p.dblclick('h1');
  await p.keyboard.press('End');
  await p.keyboard.press('Backspace');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(corpo?.valor, 'Título velh'));
  assert.equal(corpo.antes, 'Título velho');
  /* O nó de texto é o mesmo: é a referência que o React guarda. */
  assert.equal(await p.evaluate(() => document.querySelector('h1').firstChild === window.no), true);
  await p.waitForTimeout(300);
  assert.equal(await p.getAttribute('h1', 'data-copy'), 'hero.titulo');
  /* O app põe a frase dentro de outro bloco: ela é lida de novo, já limpa, e continua editável. */
  await p.evaluate(() => {
    const d = document.createElement('div');
    d.append(document.querySelector('h1'));
    document.body.prepend(d);
  });
  await p.waitForTimeout(200);
  assert.equal(await p.getAttribute('h1', 'data-copy'), 'hero.titulo');
  await p.evaluate(() => (window.no.nodeValue = 'Nome da pessoa'));
  await p.waitForFunction(() => !document.querySelector('h1').dataset.copy);
});

const css = () => readFileSync(join(root, 'styles.css'), 'utf8');
caso('um clique seleciona sem editar; Enter edita; Esc solta', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.waitForSelector('.ce-props[data-aberto="1"] .ce-num');
  assert.equal(await p.locator('[data-ce-editando]').count(), 0);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-ce-editando]');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.waitForSelector('.ce-props[data-aberto="0"]', { state: 'attached' });
});

caso('Tab vai pro próximo texto; Shift+Enter sobe pro bloco de fora', async (p) => {
  await p.click(alvo('hero.rotulo'));
  await p.keyboard.press('Tab');
  await p.waitForFunction(() => document.querySelector('.ce-props header b')?.textContent === 'Título velho');
  await p.click(alvo('hero.rotulo'));
  await p.keyboard.press('Shift+Enter');
  await p.waitForFunction(() => document.querySelector('.ce-props header b')?.textContent === 'Bloco');
});

caso('tamanho pelo painel: prévia, um passo de desfazer, e o clamp continua clamp', async (p) => {
  const tam = () => p.evaluate(() => getComputedStyle(document.querySelector('h1')).fontSize);
  await p.click(alvo('hero.titulo'));
  const campo = p.locator('.ce-num[data-prop="font-size"]');
  const r = await campo.locator('span').boundingBox();
  await p.mouse.move(r.x + 10, r.y + 10);
  await p.mouse.down();
  await p.mouse.move(r.x + 50, r.y + 10, { steps: 6 });
  await p.mouse.up();
  assert.equal(await tam(), '60px');
  await p.keyboard.press('Control+Z');
  await ate(async () => assert.equal(await tam(), '40px'));
  await campo.locator('input').fill('60');
  await p.keyboard.press('Enter');
  assert.equal(await tam(), '60px');
  await p.click('.ce-ap-sim');
  await ate(() => assert.match(css(), /font-size: clamp\(30px, 7.5vw, 60px\);/));
});

caso('cor pelo painel grava o token', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.click('.ce-campo-cor[data-prop="color"] button');
  await p.click('.ce-popcor .ce-cor[title="azul"]');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.ce-popcor[data-aberto="1"]').count(), 0);
  assert.equal(await p.locator('.ce-props[data-aberto="1"]').count(), 1);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('h1')).color), 'rgb(0, 0, 255)');
  await p.click('.ce-ap-sim');
  await ate(() => assert.match(css(), /color: var\(--azul\);/));
});

caso('Alt mede a distância entre dois elementos', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.hover(alvo('hero.sub'));
  await p.keyboard.down('Alt');
  await p.waitForSelector('.ce-medidas b');
  const certo = await p.evaluate(() => {
    const y = (k) => document.querySelector(`[data-copy="${k}"]`).getBoundingClientRect();
    return String(Math.round(y('hero.sub').top - y('hero.titulo').bottom));
  });
  assert.equal(await p.textContent('.ce-medidas b'), certo);
  await p.keyboard.up('Alt');
  await p.waitForFunction(() => !document.querySelector('.ce-medidas').childElementCount);
});

caso('pedido: o agente mexe, o cartão conta o que mudou, e desfazer devolve o arquivo', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.fill('.ce-pedir textarea', 'Deixa verde');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.ce-obra > div p');
  await p.waitForSelector('.ce-pronto[data-aberto="1"]', { timeout: 15000 });
  assert.match(await p.textContent('.ce-pronto'), /Deixei o título verde/);
  assert.match(css(), /green/);
  await p.click('.ce-pronto button:text("Desfazer")');
  await ate(() => assert.equal(css(), CSS0));
});

caso('parar o agente no meio não muda nada', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.fill('.ce-pedir textarea', 'DEMORA');
  await p.click('.ce-pedir .ce-acao');
  await p.click('.ce-obra button', { timeout: 8000 });
  await p.waitForSelector('.ce-pronto[data-aberto="1"] b:text("Parei")', { timeout: 8000 });
  assert.equal(css(), CSS0);
});

caso('ajustou um, repete nos parecidos, e um Ctrl+Z volta todos', async (p) => {
  await p.evaluate(() => (document.querySelector('main').innerHTML = '<h4 class="um" data-copy="x.a">Um</h4><h4 class="dois" data-copy="x.b">Dois</h4><h4 class="tres" data-copy="x.c">Três</h4>'));
  const tam = () => p.$$eval('h4', (x) => x.map((e) => getComputedStyle(e).fontSize));
  await p.click('.um');
  await p.fill('.ce-num[data-prop="font-size"] input', '30');
  await p.keyboard.press('Enter');
  await p.click('.ce-repetir .ce-acao');
  assert.deepEqual(await tam(), ['30px', '30px', '30px']);
  await p.keyboard.press('Control+Z');
  await ate(async () => assert.deepEqual(await tam(), ['30px', '16px', '16px']));
});

caso('POST de outro site é recusado', async () => {
  const r = await fetch(base + '/__copy/salvar', {
    method: 'POST',
    headers: { origin: 'https://outro-site.com' },
    body: JSON.stringify({ pagina: '/index.html', chave: 'hero.titulo', valor: 'invadido' }),
  });
  assert.equal(r.status, 403);
  assert.equal(lerCopy()['hero.titulo'], 'Título velho');
});

caso('o agente muda e a tela mostra antes de ele terminar; o elemento fica travado e o resto livre', async (p) => {
  let cargas = 0;
  p.on('load', () => cargas++);
  await p.click(alvo('hero.titulo'));
  await p.fill('.ce-pedir textarea', 'DEVAGAR');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.ce-props[data-travado="1"] .ce-travado');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.titulo')).color === 'rgb(0, 128, 0)', null, { timeout: 4000 });
  assert.equal(await p.locator('.ce-pronto[data-aberto="1"]').count(), 0);
  await p.dblclick(alvo('hero.titulo'));
  assert.equal(await p.locator('[contenteditable]').count(), 0);
  await p.dblclick(alvo('fim.texto'));
  await p.keyboard.press('Control+A');
  await p.keyboard.type('Outra coisa');
  await p.keyboard.press('Enter');
  await ate(() => assert.equal(lerCopy()['fim.texto'], 'Outra coisa'));
  await p.keyboard.press('Escape');
  await p.waitForSelector('.ce-pronto[data-aberto="1"] li:has-text("Cor")', { timeout: 9000 });
  assert.equal(cargas, 0);
  await p.click('.ce-pronto button:text("Desfazer")');
  await ate(() => assert.equal(css(), CSS0));
  assert.equal(lerCopy()['fim.texto'], 'Outra coisa');
});

caso('desfazer o agente guarda o ajuste que a pessoa fez no mesmo arquivo', async (p) => {
  await p.click(alvo('hero.titulo'));
  await p.fill('.ce-pedir textarea', 'DEVAGAR');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.ce-props[data-travado="1"]');
  await p.evaluate(() => fetch('/__copy/estilo', { method: 'POST', body: JSON.stringify({ seletor: '.up', prop: 'margin-top', valor: '33px' }) }));
  await p.waitForSelector('.ce-pronto[data-aberto="1"], .ce-obra > div', { state: 'attached' });
  await p.keyboard.press('Escape');
  await p.waitForSelector('.ce-pronto[data-aberto="1"]', { timeout: 9000 });
  await p.click('.ce-pronto button:text("Desfazer")');
  await ate(() => assert.match(css(), /color: red/));
  assert.match(css(), /margin-top: 33px/);
});

caso('painel: conta no campo, Alt muda os dois lados, e aplicar grava na regra', async (p) => {
  await p.click(alvo('hero.titulo'));
  const v = (prop) => p.$eval('.titulo', (e, x) => getComputedStyle(e)[x], prop);
  await p.fill('.ce-num[data-prop="padding-left"] input', '8*3');
  await p.keyboard.press('Enter');
  await ate(async () => assert.equal(await v('paddingLeft'), '24px'));
  const r = await p.locator('.ce-num[data-prop="padding-top"] input').boundingBox();
  await p.keyboard.down('Alt');
  await p.mouse.move(r.x + 10, r.y + 10);
  await p.mouse.down();
  await p.mouse.move(r.x + 40, r.y + 10, { steps: 4 });
  await p.mouse.up();
  await p.keyboard.up('Alt');
  await ate(async () => assert.notEqual(await v('paddingTop'), '0px'));
  assert.equal(await v('paddingTop'), await v('paddingBottom'));
  await p.keyboard.press('Control+Z');
  await ate(async () => assert.equal(await v('paddingTop'), '0px'));
  assert.equal(await v('paddingBottom'), '0px');
  await p.click('.ce-ap-sim');
  await ate(() => assert.match(css(), /\.titulo \{[^}]*padding-left: 24px;/));
});

caso('vídeo e imagem saem em pedaços e com cache', async () => {
  const r = await fetch(base + '/styles.css', { headers: { range: 'bytes=0-4' } });
  assert.equal(r.status, 206);
  const t = (await fetch(base + '/styles.css')).headers.get('etag');
  assert.equal((await fetch(base + '/styles.css', { headers: { 'if-none-match': t } })).status, 304);
  assert.equal((await fetch(base + '/.env')).status, 404);
});

const campo = (p, prop) => p.locator(`.ce-props .ce-num[data-prop="${prop}"]`);
caso('token: clicar no número abre a lista do projeto, e escolher grava o var()', async (p) => {
  await p.click(alvo('hero.titulo'));
  const c = campo(p, 'padding-top');
  await c.locator('input').click();
  const itens = p.locator('.ce-toks button');
  assert.deepEqual(await itens.locator('span').allTextContents(), ['space-2', 'space-4', 'space-6']);
  assert.deepEqual(await itens.locator('b').allTextContents(), ['8px', '16px', '24px']);
  await p.keyboard.press('Shift+ArrowUp');
  assert.equal(await p.locator('.ce-toks [data-perto] span').textContent(), 'space-2');
  await itens.nth(1).click();
  assert.equal(await p.locator('.ce-toks').count(), 0);
  assert.equal(await c.locator('input').inputValue(), '16');
  assert.match(await c.getAttribute('title'), /space-4/);
  await p.click('.ce-ap-sim');
  await ate(() => assert.match(readFileSync(join(root, 'styles.css'), 'utf8'), /padding-top: var\(--space-4\);/));
});

caso('token: valor fora do sistema aponta o mais perto, e o nome digitado vale', async (p) => {
  await p.click(alvo('hero.titulo'));
  const c = campo(p, 'font-size');
  const i = c.locator('input');
  await i.click();
  await i.fill('21');
  await i.press('Enter');
  assert.equal(await c.getAttribute('data-token'), 'fora');
  assert.equal(await c.locator('.ce-tok').textContent(), '≈ lg');
  await i.click();
  assert.equal(await p.locator('.ce-toks [data-perto] span').textContent(), 'text-lg');
  await i.fill('xl');
  await i.press('Enter');
  assert.equal(await c.locator('.ce-tok').textContent(), 'xl');
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('[data-copy="hero.titulo"]')).fontSize), '48px');
  await p.click('.ce-ap-sim');
  /* O clamp antigo sai inteiro: token não é escala do valor de antes. */
  await ate(() => assert.match(readFileSync(join(root, 'styles.css'), 'utf8'), /\.titulo \{[^}]*font-size: var\(--text-xl\);/));
});

caso('token: Esc fecha a lista e mantém a seleção; sombra entra pela lista', async (p) => {
  await p.click(alvo('hero.titulo'));
  await campo(p, 'padding-left').locator('input').click();
  await p.keyboard.press('Escape');
  assert.equal(await p.getAttribute('.ce-popcor', 'data-aberto'), '0');
  assert.equal(await p.getAttribute('.ce-props', 'data-aberto'), '1');
  await p.selectOption('.ce-props select[data-prop="box-shadow"]', 'var(--shadow-1)');
  assert.match(await p.evaluate(() => getComputedStyle(document.querySelector('[data-copy="hero.titulo"]')).boxShadow), /8px 24px/);
});

caso('⌘K abre no centro, troca o idioma e guarda a escolha', async (p) => {
  const fixo = process.env.BURIL_IDIOMA;
  delete process.env.BURIL_IDIOMA;
  try {
    await p.request.post(new URL('/__copy/idioma', p.url()).href, { data: { idioma: 'pt' }, headers: { origin: new URL(p.url()).origin } });
    await p.reload();
    await p.waitForSelector('.ce-barra');
    await p.keyboard.press('Control+k');
    const caixa = await p.locator('.ce-paleta-caixa').boundingBox();
    const { width } = p.viewportSize();
    assert.ok(Math.abs(caixa.x * 2 + caixa.width - width) < 24, 'fora do centro: ' + caixa.x);
    await p.keyboard.type('english');
    await Promise.all([p.waitForEvent('load'), p.keyboard.press('Enter')]);
    await p.waitForSelector('.ce-barra');
    assert.equal(await p.getAttribute('.ce-toggle', 'aria-label'), 'Pause editing');
    assert.equal(JSON.parse(readFileSync(process.env.BURIL_PREFERENCIAS, 'utf8')).idioma, 'en');
  } finally {
    process.env.BURIL_IDIOMA = fixo;
  }
});
