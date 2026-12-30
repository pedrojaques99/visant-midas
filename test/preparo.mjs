/* Os testes não leem nem mudam as preferências de quem roda, e falam sempre português. */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.BURIL_PREFERENCIAS ??= join(tmpdir(), `buril-prefs-${process.pid}.json`);
process.env.BURIL_IDIOMA ??= 'pt';
