/* O agente que atende os pedidos da tela: o Claude Code instalado na máquina, chamado só
   quando a pessoa aperta o botão.

   Ele roda preso à pasta do projeto e sem terminal (`--restricted`): lê, procura e edita
   arquivo, mais nada. Um pedido por vez, pra saber qual mudança é de quem. Antes de cada
   edição o arquivo é guardado em memória, e é isso que o "desfazer" devolve. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';

const FERRAMENTAS = 'Read,Edit,Write,Grep,Glob';
const ARGS = [
  '-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config',
  '--permission-mode', 'acceptEdits', '--tools', FERRAMENTAS,
  '--disallowedTools', 'Read(**/.env*)', 'Edit(**/.env*)', 'Write(**/.env*)',
  '--no-session-persistence',
];
const TETO = 10 * 60 * 1000;

export function criarAgente(root, { config, fila, depois = async () => {} } = {}) {
  const comando = Array.isArray(config?.comando) ? config.comando : null;
  const trabalhos = [];
  let atual = null;
  let tem;

  function disponivel() {
    if (config === false) return false;
    if (comando) return true;
    if (tem === undefined) {
      const r = spawnSync('claude', ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
      tem = r.status === 0;
    }
    return tem;
  }

  const dentro = (arq) => {
    const abs = isAbsolute(arq) ? arq : resolve(root, arq);
    const r = relative(root, abs);
    return r && !r.startsWith('..') && !isAbsolute(r) ? abs : null;
  };

  function pedido(c) {
    return `Você está ajustando a interface deste projeto a pedido de um designer que está olhando a página no navegador.

Página: ${c.pagina}
Elemento selecionado: ${c.seletor}
Texto do elemento: ${JSON.stringify(c.trecho || '')}
${c.detalhes ? `O que se mede na tela agora:\n${c.detalhes}\n` : ''}
Pedido do designer:
${c.texto}

Como fazer:
- Ache no código o que gera esse elemento. \`data-copy="a.b"\` é a chave do texto num arquivo de copy.
- Faça a menor mudança que atende o pedido, com os tokens, classes e componentes que o projeto já usa.
- Valor exato no pedido é pra respeitar. Tamanho fluido (clamp, breakpoints) continua fluido.
- Evite !important: ajuste onde o valor atual é definido, se só este elemento usa.
- Não mexa em nada que ele não pediu. Se o pedido não der pra atender, não edite e diga por quê.
- Termine com UMA frase curta em português, sem termo técnico nem nome de arquivo, dizendo o que mudou.`;
  }

  function guardar(t, nome, entrada) {
    const abs = dentro(entrada.file_path || '');
    if (!abs || t.antes.has(abs)) return;
    let texto = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
    /* Edição de arquivo que ele não leu antes: o evento pode chegar depois da escrita. */
    if (nome === 'Edit' && texto !== null && entrada.old_string && !texto.includes(entrada.old_string) && entrada.new_string)
      texto = texto.replace(entrada.new_string, () => entrada.old_string);
    t.antes.set(abs, texto);
  }

  function evento(t, e) {
    if (e.type === 'result') {
      t.texto = String(e.result || '').trim();
      if (e.is_error) t.erro = t.texto || 'O agente parou no meio.';
      return;
    }
    if (e.type !== 'assistant') return;
    for (const b of e.message?.content || []) {
      if (b.type !== 'tool_use') continue;
      if (b.name === 'Read' || b.name === 'Edit' || b.name === 'Write') guardar(t, b.name, b.input || {});
      if (b.name === 'Edit' || b.name === 'Write') {
        const abs = dentro(b.input?.file_path || '');
        if (abs) t.mexidos.add(abs);
      }
      t.passo = b.name === 'Edit' || b.name === 'Write' ? 'Fazendo a mudança' : b.name === 'Read' ? 'Lendo o projeto' : 'Achando esta parte no projeto';
    }
  }

  function proximo() {
    if (atual) return;
    const t = trabalhos.find((x) => x.estado === 'espera');
    if (!t) return;
    atual = t;
    t.estado = 'rodando';
    t.passo = 'Entendendo o pedido';
    const [cmd, ...args] = comando || ['claude', ...ARGS];
    const p = spawn(cmd, args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    t.processo = p;
    const relogio = setTimeout(() => {
      t.erro = 'Passou de 10 minutos e parei.';
      p.kill();
    }, TETO);
    let resto = '';
    let falha = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      const linhas = (resto + d).split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        try {
          evento(t, JSON.parse(l));
        } catch {
          /* linha que não é evento */
        }
      }
    });
    p.stderr.on('data', (d) => (falha = (falha + d).slice(-400)));
    p.stdin.on('error', () => {});
    p.stdin.end(pedido(t.pedido));
    let acabou = false;
    const fim = async (codigo) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(relogio);
      t.processo = null;
      const mudou = [...t.mexidos].filter((a) => (existsSync(a) ? readFileSync(a, 'utf8') : null) !== t.antes.get(a));
      t.depois = new Map(mudou.map((a) => [a, existsSync(a) ? readFileSync(a, 'utf8') : null]));
      t.arquivos = mudou.map((a) => relative(root, a).replace(/\\/g, '/'));
      if (codigo !== 0 && !t.erro) t.erro = falha.trim() || 'O agente parou no meio.';
      try {
        if (mudou.length) await depois();
      } catch (e) {
        t.erro = e.message;
      }
      t.estado = t.parado ? 'parado' : t.erro ? 'erro' : 'pronto';
      if (t.estado === 'pronto') fila.status({ id: t.id, estado: mudou.length ? 'feito' : 'lido', autor: 'ia', texto: t.texto || 'Pronto.' });
      atual = null;
      proximo();
    };
    p.on('error', (e) => {
      t.erro = e.message;
      fim(1);
    });
    p.on('close', fim);
  }

  const achar = (id) => trabalhos.findLast((t) => t.id === Number(id));
  return {
    disponivel,
    listar: () =>
      trabalhos.slice(-20).map((t) => ({
        id: t.id, estado: t.estado, passo: t.passo, texto: t.texto, erro: t.erro, arquivos: t.arquivos,
        seletor: t.pedido.seletor, pagina: t.pedido.pagina, pedido: t.pedido.texto,
      })),
    fazer({ id, detalhes }) {
      if (!disponivel()) return { erro: 'Não achei o Claude Code nesta máquina.' };
      const c = fila.ler().find((x) => x.id === Number(id));
      if (!c) return { erro: 'Esse pedido não existe mais.' };
      const t = achar(id);
      if (t && (t.estado === 'espera' || t.estado === 'rodando')) return { ok: true };
      trabalhos.push({
        id: c.id, estado: 'espera', passo: 'Na fila', texto: '', erro: '', arquivos: [],
        pedido: { ...c, detalhes: String(detalhes || '').slice(0, 2000) }, antes: new Map(), mexidos: new Set(), depois: new Map(),
      });
      proximo();
      return { ok: true };
    },
    parar({ id }) {
      const t = achar(id);
      if (!t) return { erro: 'Esse pedido não está rodando.' };
      t.parado = true;
      if (t.estado === 'espera') t.estado = 'parado';
      else if (t.processo) t.processo.kill();
      return { ok: true };
    },
    async desfazer({ id }) {
      const t = achar(id);
      if (!t || !t.depois.size) return { erro: 'Não tem o que desfazer.' };
      if (atual) return { erro: 'Espera o agente terminar o pedido atual.' };
      for (const [a, texto] of t.depois)
        if ((existsSync(a) ? readFileSync(a, 'utf8') : null) !== texto)
          return { erro: `${basename(a)} mudou depois disso, então não mexi. Desfaz pelo git.` };
      for (const a of t.depois.keys()) t.antes.get(a) === null ? rmSync(a) : writeFileSync(a, t.antes.get(a));
      t.depois.clear();
      t.estado = 'desfeito';
      await depois();
      fila.status({ id: t.id, estado: 'aberto', autor: 'ia', texto: 'Desfeito.' });
      return { ok: true };
    },
    encerrar: () => atual?.processo?.kill(),
  };
}

