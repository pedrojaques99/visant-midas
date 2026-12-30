/* O Codex, pelos eventos que o `codex exec --json` emite (codex-rs/exec/src/exec_events.rs). Um
   processo de mentira fala a mesma língua: o que se testa aqui é o nosso lado. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarAgente } from '../server/agente.mjs';

let root;
let agente;
let itens;
const css = () => readFileSync(join(root, 'styles.css'), 'utf8');
const CSS = '.titulo {\n  color: red;\n}\n.rodape {\n  margin: 0;\n}\n';

before(() => {
  root = mkdtempSync(join(tmpdir(), 'midas-codex-'));
  writeFileSync(
    join(root, 'codex-falso.mjs'),
    `import { readFileSync, writeFileSync } from 'node:fs';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let p = ''; for await (const c of process.stdin) p += c;
const diz = (o) => console.log(JSON.stringify(o));
diz({ type: 'thread.started', thread_id: 'x' }); diz({ type: 'turn.started' });
if (p.includes('SEMLOGIN')) { diz({ type: 'turn.failed', error: { message: 'Your access token could not be refreshed. Please log out and sign in again.' } }); process.exit(1); }
diz({ type: 'item.completed', item: { id: '0', type: 'command_execution', command: 'rg titulo', status: 'completed' } });
writeFileSync('styles.css', readFileSync('styles.css', 'utf8').replace('red', 'green'));
writeFileSync('novo.css', '.a {}');
diz({ type: 'item.completed', item: { id: '1', type: 'file_change', status: 'completed', changes: [{ path: 'styles.css', kind: 'update' }] } });
if (p.includes('DEVAGAR')) await espera(700);
diz({ type: 'item.completed', item: { id: '2', type: 'agent_message', text: 'Deixei o título verde.' } });
diz({ type: 'turn.completed', usage: {} });
`
  );
});
const comecar = (texto) => {
  writeFileSync(join(root, 'styles.css'), CSS);
  itens = [{ id: 1, pagina: '/', seletor: '.titulo', texto }];
  agente = criarAgente(root, { config: { qual: 'codex', comando: [process.execPath, join(root, 'codex-falso.mjs')] }, fila: { ler: () => itens, status: () => ({}) } });
  agente.fazer({ id: 1 });
};
const ate = async (f) => {
  for (let i = 0; i < 100; i++) {
    const t = agente.listar().at(-1);
    if (f(t)) return t;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail('não chegou: ' + JSON.stringify(agente.listar()));
};
after(() => agente?.encerrar());

test('codex: conta o que mudou, avisa a edição na hora, e desfazer devolve tudo', async () => {
  comecar('pinta de verde');
  const t = await ate((x) => x.estado === 'pronto');
  assert.equal(t.texto, 'Deixei o título verde.');
  assert.deepEqual(t.arquivos.sort(), ['novo.css', 'styles.css']);
  assert.ok(t.edicoes > 0);
  assert.match(css(), /green/);
  assert.deepEqual(await agente.desfazer({ id: 1 }), { ok: true });
  assert.equal(css(), CSS);
  assert.throws(() => readFileSync(join(root, 'novo.css')));
});

test('codex: o que a pessoa grava no meio não é do agente, e sobrevive ao desfazer', async () => {
  comecar('DEVAGAR');
  await ate((x) => x.edicoes > 0);
  await agente.porFora(() => writeFileSync(join(root, 'styles.css'), css().replace('margin: 0', 'margin: 8px')));
  await ate((x) => x.estado === 'pronto');
  assert.deepEqual(await agente.desfazer({ id: 1 }), { ok: true });
  assert.equal(css(), CSS.replace('margin: 0', 'margin: 8px'));
});

test('codex: login vencido vira uma instrução, e nada muda', async () => {
  comecar('SEMLOGIN');
  const t = await ate((x) => x.estado === 'erro');
  assert.match(t.erro, /codex login/);
  assert.equal(css(), CSS);
});
