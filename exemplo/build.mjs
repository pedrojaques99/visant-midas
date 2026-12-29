/* Põe os textos do copy.json no modelo.html e escreve o index.html. */
import { readFileSync, writeFileSync } from 'node:fs';
const ler = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const copy = JSON.parse(ler('copy.json'));
const seguro = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
writeFileSync(
  new URL('index.html', import.meta.url),
  ler('modelo.html').replace(/(data-copy="([^"]+)">)/g, (tudo, abre, chave) => abre + seguro(copy[chave] ?? ''))
);
