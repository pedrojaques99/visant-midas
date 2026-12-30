/* O idioma do editor. O texto é escrito em português no código, dentro de `tx()`, e o inglês
   mora em idiomas/en.mjs com a frase em português de chave. Frase sem tradução sai em português
   em vez de quebrar, e o test/idiomas.test.mjs reprova antes.

   Quem manda, nesta ordem: BURIL_IDIOMA, o que a pessoa escolheu no ⌘K (~/.buril.json), e o
   idioma do computador. */
import en from '../idiomas/en.mjs';
import { guardarPreferencia, preferencias } from './preferencias.mjs';

const TEXTOS = { pt: {}, en };
const valido = (x) => (Object.hasOwn(TEXTOS, x) ? x : null);

export function idiomaAtual() {
  return valido(process.env.BURIL_IDIOMA) || valido(preferencias().idioma) || (/^pt/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'pt' : 'en');
}
export const dicionario = () => TEXTOS[idiomaAtual()];
export const tx = (s, ...v) => (dicionario()[s] ?? s.replace(/\|\|.*$/, '')).replace(/\{(\d)\}/g, (m, i) => (i in v ? v[i] : m));

export function trocarIdioma(idioma) {
  if (!valido(idioma)) return { erro: 'idioma?' };
  guardarPreferencia({ idioma });
  return { ok: true, idioma };
}
