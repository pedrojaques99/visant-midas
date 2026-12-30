/* O que é da pessoa e não do projeto: o idioma do editor e o agente que ela usa. Mora na pasta
   dela (~/.midas.json), então vale em todo projeto e não suja o repo de ninguém. */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const arquivo = () => process.env.MIDAS_PREFERENCIAS || join(homedir(), '.midas.json');

export function preferencias() {
  try {
    return JSON.parse(readFileSync(arquivo(), 'utf8')) || {};
  } catch {
    return {};
  }
}
export function guardarPreferencia(nova) {
  writeFileSync(arquivo(), JSON.stringify({ ...preferencias(), ...nova }, null, 2) + '\n');
}
