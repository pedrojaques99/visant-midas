/* Os testes não leem nem mudam as preferências de quem roda, e falam sempre português. */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MIDAS_PREFERENCIAS ??= join(tmpdir(), `midas-prefs-${process.pid}.json`);
process.env.MIDAS_IDIOMA ??= 'pt';
