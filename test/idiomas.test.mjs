/* Toda frase do editor passa por `tx()` e tem tradução, e nenhuma tradução perde um valor. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ts } from 'ts-morph';
import en from '../idiomas/en.mjs';
import { tx } from '../server/idioma.mjs';

const RAIZ = new URL('../', import.meta.url);
const arquivos = ['client', 'server', 'writers', 'adapters', 'bin'].flatMap((p) => readdirSync(new URL(p, RAIZ)).filter((a) => /\.m?js$/.test(a)).map((a) => `${p}/${a}`));

const chaves = new Map();
const dinamicas = [];
const soltas = []; // texto com acento na tela, fora do tx()
for (const a of arquivos) {
  const sf = ts.createSourceFile(a, readFileSync(new URL(a, RAIZ), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const anda = (n) => {
    if (a.startsWith('client/') && !/ditado|ponte/.test(a) && (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && /[À-ÖØ-öø-ÿ]/.test(n.text) && !(ts.isCallExpression(n.parent) && n.parent.expression.getText() === 'tx')) soltas.push(`${a}: ${n.text}`);
    if (ts.isCallExpression(n) && n.expression.getText() === 'tx') {
      const s = n.arguments[0];
      if (ts.isStringLiteralLike(s)) chaves.set(s.text, a);
      else dinamicas.push(`${a}: ${n.getText()}`);
    }
    ts.forEachChild(n, anda);
  };
  anda(sf);
}
const valores = (s) => [...new Set(s.match(/\{\d\}/g) || [])].sort().join();

test('toda frase do código tem inglês, e o dicionário não guarda sobra', () => {
  assert.ok(chaves.size > 400);
  assert.deepEqual(dinamicas, []);
  assert.deepEqual(soltas, []);
  assert.deepEqual([...chaves].filter(([k]) => !Object.hasOwn(en, k)).map(([k, a]) => `${a}: ${k}`), []);
  assert.deepEqual(Object.keys(en).filter((k) => !chaves.has(k)), []);
});

test('a tradução leva os mesmos valores, e não sobrou português nela', () => {
  for (const [k, v] of Object.entries(en)) {
    assert.equal(valores(v), valores(k), k);
    if (k !== 'Editor em português') assert.doesNotMatch(v, /[ãõçáéíóúêâô]/i, v);
  }
});

test('tx: troca os valores nos dois idiomas, e o contexto não aparece', () => {
  assert.equal(tx('Linha||texto'), 'Linha');
  assert.equal(tx('Largura {0}px', 12), 'Largura 12px');
  process.env.BURIL_IDIOMA = 'en';
  assert.equal(tx('Linha||texto'), 'Line height');
  assert.equal(tx('Largura {0}px', 12), 'Width 12px');
  process.env.BURIL_IDIOMA = 'pt';
});
