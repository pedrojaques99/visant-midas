#!/usr/bin/env node
/* Visant Midas — sobe o editor local de copy no repo onde foi chamado.
 *
 *   npx --yes github:pedrojaques99/visant-midas         (o `npm run copy:edit`)
 *   node ../visant-midas/bin/midas.mjs              (o `copy:edit:local`)
 *   visant-midas 4321                                          porta fixa
 *   visant-midas --detectar                                    só diz o que acharia
 *   visant-midas migrar [--dry]                               texto do JSX → JSON (migrar/)
 *   visant-midas ligar [arquivo]                              escreve no repo o trecho do stega (i18n próprio)
 *   visant-midas --help
 *
 * Lê `midas.config.mjs` da raiz do repo (process.cwd()). A config diz qual
 * adapter usar e passa pra ele o que é do repo (onde mora a copy, qual build e
 * qual lint rodar). Sem config, a detecção (server/detectar.mjs) descobre,
 * ESCREVE a config que achou e sobe com ela: adivinhar de novo a cada subida
 * num editor que grava arquivo é pedir pra ele mudar de ideia sozinho. Com
 * config no repo, a config manda.
 *
 * O pacote NÃO entra no package.json dos repos, de propósito: a Vercel builda
 * os dois e não tem acesso a este repo privado. Uma devDependency de
 * `github:` privado derruba o `npm install` do deploy. O npx usa a credencial
 * git de quem está na máquina, que é o único lugar onde o editor existe.
 */
import { tx } from '../server/idioma.mjs';
import { existsSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { criarServidor, trancar } from '../server/nucleo.mjs';
import { caminhoConfig, detectar, textoConfig } from '../server/detectar.mjs';

const ADAPTERS = ['html-json', 'next-intl', 'i18n-objeto', 'so-comentario'];
const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  console.log(tx('Visant Midas: edita o teu site direto na página\n\nuso: visant-midas [porta]\n     visant-midas --detectar        mostra o que a detecção acharia, sem gravar nada\n     visant-midas migrar [--dry] [--ignorar app/x,app/y] [--marca "Nome"]\n                              texto do JSX → next-intl + copy/<rota>.json (ver README);\n                              em repo com i18n próprio, no arquivo de idioma dele\n     visant-midas ligar [arquivo]  escreve o trecho que marca as mensagens (i18n próprio)\n\nRoda na raiz do repo. Com midas.config.mjs, ela manda:\n\n  export default {\n    adapter: \'html-json\' | \'next-intl\' | \'i18n-objeto\',\n    opcoes: { ... }   // ver adapters/<nome>.mjs\n  }\n\nSem config, detecta (next-intl, depois HTML com data-copy), escreve a config\nsugerida e sobe com ela.\n\nSó escuta em 127.0.0.1. Não commita nada.'));
  process.exit(0);
}

const root = process.cwd();
const arqConfig = caminhoConfig(root);
const nomeConfig = basename(arqConfig);

if (args[0] === 'migrar') {
  const { executar } = await import('../migrar/cli.mjs');
  process.exit(await executar(root, args.slice(1)));
}

if (args[0] === 'ligar') {
  const { ligar } = await import('../server/ligar.mjs');
  const r = ligar(root, args[1]);
  console.log('\n' + r.texto + '\n');
  process.exit(r.ok ? 0 : 1);
}

if (args.includes('--detectar')) {
  const achado = detectar(root);
  if (!achado.adapter) {
    console.log(`\n  ${achado.motivo}\n`);
    process.exit(1);
  }
  if (existsSync(arqConfig)) console.log(tx('\n  (este repo já tem {0}, e é ela que manda; abaixo, só o que a detecção acharia)', nomeConfig));
  console.log('\n' + textoConfig(achado));
  process.exit(0);
}

if (!existsSync(arqConfig)) {
  const achado = detectar(root);
  if (!achado.adapter) {
    console.error(`\n  ✖ visant-midas: ${achado.motivo}\n`);
    process.exit(1);
  }
  writeFileSync(arqConfig, textoConfig(achado));
  console.log('');
  console.log(tx('  Sem midas.config.mjs aqui. Detectei {0}:', achado.adapter));
  for (const n of achado.notas) console.log('    · ' + n);
  console.log(tx('  Escrevi midas.config.mjs com isso. Confira e comite; a próxima subida lê dele.'));
}

const config = (await import(pathToFileURL(arqConfig).href)).default;
if (!ADAPTERS.includes(config?.adapter)) {
  console.error(tx('\n  ✖ visant-midas: adapter "{0}" não existe. Use um de: {1}.\n', config?.adapter, ADAPTERS.join(', ')));
  process.exit(1);
}
const { criar } = await import(`../adapters/${config.adapter}.mjs`);
const adapter = await criar(root, config.opcoes || {});

const tranca = trancar(root);
if (!tranca.ok) {
  console.error('');
  console.error(tx('  Já tem um copy:edit de pé neste repo (PID {0}).', tranca.dono));
  console.error('  Dois editores escrevendo o mesmo JSON se sobrescrevem,');
  console.error(tx('  então este aqui não vai subir. Use o que já está aberto, ou'));
  console.error(tx('  encerre ele antes (Ctrl+C na janela dele).'));
  console.error('');
  process.exit(1);
}

const porta = Number(args.find((a) => /^\d+$/.test(a))) || adapter.porta || 0;
const server = criarServidor(root, adapter);
let parar = () => {};

const sair = () => {
  tranca.soltar();
  try {
    parar();
  } catch {
    /* o filho já saiu */
  }
  process.exit(0);
};
process.on('exit', tranca.soltar);
process.on('SIGINT', sair);
process.on('SIGTERM', sair);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  ${adapter.portaOcupada(porta)}\n`);
    process.exit(1);
  }
  console.error(e);
  process.exit(1);
});

server.listen(porta, '127.0.0.1', () => {
  parar = adapter.aoSubir(server.address().port, sair) || (() => {});
});
