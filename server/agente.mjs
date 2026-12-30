/* O agente que atende os pedidos da tela: o Claude Code ou o Codex instalado na máquina,
   chamado só quando a pessoa aperta o botão.

   O Claude Code roda preso à pasta do projeto e sem terminal (`--restricted`): lê, procura e
   edita arquivo, mais nada. O Codex trabalha por comandos, dentro da caixa de areia dele, que
   só deixa escrever na pasta do projeto. Um pedido por vez, pra saber qual mudança é de quem.
   O texto de antes fica em memória, e é isso que o "desfazer" devolve. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { applyPatch, structuredPatch } from 'diff';
import { idiomaAtual, tx } from './idioma.mjs';
import { guardarPreferencia, preferencias } from './preferencias.mjs';

const FERRAMENTAS = 'Read,Edit,Write,Grep,Glob';
const ARGS = [
  '-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config',
  '--permission-mode', 'acceptEdits', '--tools', FERRAMENTAS,
  '--disallowedTools', 'Read(**/.env*)', 'Edit(**/.env*)', 'Write(**/.env*)',
  '--no-session-persistence',
];
const TETO = 10 * 60 * 1000;
const WIN = process.platform === 'win32';
/* No Windows o Codex vem do npm como .cmd, que só abre pelo shell. Os argumentos são fixos: o
   pedido da pessoa entra pelo stdin, nunca pela linha de comando. */
const AGENTES = {
  claude: { nome: 'Claude Code', cmd: 'claude', args: ARGS },
  codex: { nome: 'Codex', cmd: 'codex', args: ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-'], shell: WIN, fotografa: true },
};

/* O Codex não avisa antes de escrever, então o "antes" é uma foto dos arquivos de texto do
   projeto na hora do pedido. O que o git ignora fica de fora. */
const DE_TEXTO = /\.(css|scss|sass|less|pcss|m?[jt]sx?|cjs|cts|mts|json|html?|vue|svelte|astro|mdx?|ya?ml|toml|txt|svg|php|liquid|erb|twig|njk)$/i;
function arquivosDe(root) {
  const g = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64e6 });
  let nomes = g.status === 0 ? g.stdout.split('\0').filter(Boolean) : null;
  if (!nomes) {
    nomes = [];
    const anda = (d) => {
      for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.name === 'node_modules') continue;
        if (e.isDirectory()) anda(join(d, e.name));
        else nomes.push(join(d, e.name));
      }
    };
    anda('');
  }
  return nomes.filter((n) => DE_TEXTO.test(n)).map((n) => resolve(root, n));
}
const carimbo = (a) => {
  try {
    const s = statSync(a);
    return s.size > 1e6 ? null : `${s.mtimeMs}-${s.size}`;
  } catch {
    return null;
  }
};
/* Pelo shell do Windows, matar o processo mata só o shell e deixa o agente rodando. */
const matar = (p, shell) => (shell && WIN ? spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }) : p.kill());

const ler = (a) => (existsSync(a) ? readFileSync(a, 'utf8') : null);
/* Leva pra `texto` a mudança que transforma `de` em `para`. false = não encaixa mais. */
function levar(texto, de, para) {
  if (texto === de) return para;
  if (texto === null || de === null || para === null) return false;
  return applyPatch(texto, structuredPatch('a', 'a', de, para, '', '', { context: 2 }));
}

export function criarAgente(root, { config, fila, depois = async () => {}, mudou: avisar = () => {} } = {}) {
  const comando = Array.isArray(config?.comando) ? config.comando : null;
  const trabalhos = [];
  let atual = null;
  let tem;

  /* Quais estão instalados. A ordem é a preferência de quem nunca escolheu. */
  const instalados = () =>
    (tem ??= Object.keys(AGENTES).filter((k) => spawnSync(AGENTES[k].cmd, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 8000, shell: AGENTES[k].shell }).status === 0));
  function qual() {
    if (config === false) return null;
    if (comando) return config.qual || 'claude';
    if (config?.qual) return instalados().includes(config.qual) ? config.qual : null;
    const minha = preferencias().agente;
    return instalados().includes(minha) ? minha : instalados()[0] || null;
  }
  const disponivel = () => !!qual();

  const dentro = (arq) => {
    const abs = isAbsolute(arq) ? arq : resolve(root, arq);
    const r = relative(root, abs);
    return r && !r.startsWith('..') && !isAbsolute(r) ? abs : null;
  };

  function pedido(c, doTerminal) {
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
${doTerminal ? '- Use o terminal só pra procurar e ler arquivo. Não rode build, teste, servidor nem git, e não abra `.env`.\n' : ''}- Não mexa em nada que ele não pediu. Se o pedido não der pra atender, não edite e diga por quê.
- Termine com UMA frase curta em ${idiomaAtual() === 'en' ? 'inglês (English)' : 'português'}, sem termo técnico nem nome de arquivo, dizendo o que mudou.`;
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

  /* Tira a foto, ou compara com ela: o que mudou desde então foi o agente. */
  function fotografar(t) {
    for (const a of arquivosDe(root)) {
      const c = carimbo(a);
      if (c) t.antes.set(a, ler(a)), t.carimbos.set(a, c);
    }
  }
  function comparar(t) {
    let novos = 0;
    for (const a of new Set([...t.antes.keys(), ...arquivosDe(root)])) {
      const c = carimbo(a);
      if (c === (t.carimbos.get(a) ?? null)) continue;
      t.carimbos.set(a, c);
      if (!t.antes.has(a)) t.antes.set(a, null);
      if (ler(a) === t.antes.get(a)) continue;
      t.mexidos.add(a);
      novos++;
    }
    return novos;
  }
  /* A edição acabou de cair no disco: a tela muda agora, e não só no fim. */
  function caiuNoDisco(t, quantas) {
    t.ao_vivo = (t.ao_vivo || Promise.resolve()).then(depois).catch(() => {}).then(() => {
      t.edicoes += quantas;
      avisar();
    });
  }

  function eventoCodex(t, e) {
    if (e.type === 'turn.failed') {
      const m = e.error?.message || '';
      t.erro = /access token|log ?in|sign in|401/i.test(m) ? tx('O login do Codex venceu. Roda "codex login" no terminal e pede de novo.') : m || tx('O agente parou no meio.');
      return;
    }
    const i = e.item;
    if (!i) return;
    if (i.type === 'agent_message') return void (e.type === 'item.completed' && (t.texto = String(i.text || '').trim()));
    if (i.type !== 'file_change' && i.type !== 'command_execution') return;
    t.passo = i.type === 'file_change' ? tx('Fazendo a mudança') : tx('Achando esta parte no projeto');
    if (e.type === 'item.completed') {
      const n = comparar(t);
      if (n) caiuNoDisco(t, n);
    }
    avisar();
  }

  function evento(t, e) {
    if (t.qual === 'codex') return eventoCodex(t, e);
    if (e.type === 'result') {
      t.texto = String(e.result || '').trim();
      if (e.is_error) t.erro = t.texto || tx('O agente parou no meio.');
      return;
    }
    if (e.type === 'user') {
      const caiu = (e.message?.content || []).filter((b) => b.type === 'tool_result' && !b.is_error && t.escritas.has(b.tool_use_id));
      if (caiu.length) caiuNoDisco(t, caiu.length);
      return;
    }
    if (e.type !== 'assistant') return;
    for (const b of e.message?.content || []) {
      if (b.type !== 'tool_use') continue;
      if (b.name === 'Edit' || b.name === 'Write') t.escritas.add(b.id);
      if (b.name === 'Read' || b.name === 'Edit' || b.name === 'Write') guardar(t, b.name, b.input || {});
      if (b.name === 'Edit' || b.name === 'Write') {
        const abs = dentro(b.input?.file_path || '');
        if (abs) t.mexidos.add(abs);
      }
      t.passo = b.name === 'Edit' || b.name === 'Write' ? tx('Fazendo a mudança') : b.name === 'Read' ? tx('Lendo o projeto') : tx('Achando esta parte no projeto');
    }
    avisar();
  }

  function proximo() {
    if (atual) return;
    const t = trabalhos.find((x) => x.estado === 'espera');
    if (!t) return;
    atual = t;
    t.estado = 'rodando';
    t.passo = tx('Entendendo o pedido');
    avisar();
    t.qual = qual();
    const quem = AGENTES[t.qual];
    const [cmd, ...args] = comando || [quem.cmd, ...quem.args];
    const shell = !comando && quem.shell;
    if (quem.fotografa) fotografar(t);
    const p = spawn(cmd, args, { cwd: root, windowsHide: true, shell, stdio: ['pipe', 'pipe', 'pipe'] });
    t.matar = () => matar(p, shell);
    t.processo = p;
    const relogio = setTimeout(() => {
      t.erro = tx('Passou de 10 minutos e parei.');
      t.matar();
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
    p.stdin.end(pedido(t.pedido, quem.fotografa));
    let acabou = false;
    const fim = async (codigo) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(relogio);
      t.processo = null;
      if (quem.fotografa) comparar(t);
      if (t.ao_vivo) await t.ao_vivo;
      const mudou = [...t.mexidos].filter((a) => ler(a) !== t.antes.get(a));
      t.depois = new Map(mudou.map((a) => [a, ler(a)]));
      t.arquivos = mudou.map((a) => relative(root, a).replace(/\\/g, '/'));
      if (codigo !== 0 && !t.erro) t.erro = falha.trim() || tx('O agente parou no meio.');
      try {
        if (mudou.length) await depois();
      } catch (e) {
        t.erro = e.message;
      }
      t.estado = t.parado ? 'parado' : t.erro ? 'erro' : 'pronto';
      if (t.estado === 'pronto') fila.status({ id: t.id, estado: mudou.length ? 'feito' : 'lido', autor: 'ia', texto: t.texto || tx('Pronto.') });
      atual = null;
      avisar();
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
    estado: () => ({ nome: AGENTES[qual()]?.nome || '', qual: qual(), outros: comando || config === false || config?.qual ? [] : instalados().filter((k) => k !== qual()).map((k) => ({ qual: k, nome: AGENTES[k].nome })) }),
    trocar({ qual: novo }) {
      if (config === false || comando || config?.qual || !instalados().includes(novo)) return { erro: tx('Esse agente não está instalado nesta máquina.') };
      guardarPreferencia({ agente: novo });
      avisar();
      return { ok: true };
    },
    listar: () =>
      trabalhos.slice(-20).map((t) => ({
        id: t.id, estado: t.estado, passo: t.passo, texto: t.texto, erro: t.erro, arquivos: t.arquivos, edicoes: t.edicoes,
        seletor: t.pedido.seletor, pagina: t.pedido.pagina, pedido: t.pedido.texto,
      })),
    fazer({ id, detalhes }) {
      if (!disponivel()) return { erro: tx('Não achei nem o Claude Code nem o Codex nesta máquina.') };
      const c = fila.ler().find((x) => x.id === Number(id));
      if (!c) return { erro: tx('Esse pedido não existe mais.') };
      const t = achar(id);
      if (t && (t.estado === 'espera' || t.estado === 'rodando')) return { ok: true };
      trabalhos.push({
        id: c.id, estado: 'espera', passo: tx('Na fila'), texto: '', erro: '', arquivos: [],
        pedido: { ...c, detalhes: String(detalhes || '').slice(0, 2000) }, antes: new Map(), mexidos: new Set(), depois: new Map(), escritas: new Set(), carimbos: new Map(), edicoes: 0,
      });
      proximo();
      return { ok: true };
    },
    parar({ id }) {
      const t = achar(id);
      if (!t) return { erro: tx('Esse pedido não está rodando.') };
      t.parado = true;
      if (t.estado === 'espera') (t.estado = 'parado'), avisar();
      else if (t.processo) t.matar();
      return { ok: true };
    },
    async desfazer({ id }) {
      const t = achar(id);
      if (!t || !t.depois.size) return { erro: tx('Não tem o que desfazer.') };
      if (atual) return { erro: tx('Espera o agente terminar o pedido atual.') };
      /* Tira só o que o agente pôs: o que mudou no mesmo arquivo depois disso fica. */
      const volta = [];
      for (const [a, texto] of t.depois) {
        const novo = levar(ler(a), texto, t.antes.get(a));
        if (novo === false) return { erro: tx('{0} mudou nesse mesmo trecho depois disso, então não mexi. Desfaz pelo git.', basename(a)) };
        volta.push([a, novo]);
      }
      for (const [a, novo] of volta) novo === null ? rmSync(a) : writeFileSync(a, novo);
      t.depois.clear();
      t.estado = 'desfeito';
      await depois();
      fila.status({ id: t.id, estado: 'aberto', autor: 'ia', texto: tx('Desfeito.') });
      avisar();
      return { ok: true };
    },
    /* O designer salvou enquanto o agente trabalha, talvez no mesmo arquivo: a mudança dele
       entra também na foto de antes, senão o desfazer do agente levaria ela junto. */
    async porFora(salvar) {
      const t = atual;
      if (!t) return salvar();
      /* Com a foto do projeto inteiro, só vale ler o que mudou de verdade neste save. */
      const fotos = [...t.antes].map(([a, foto]) => {
        const c = carimbo(a);
        return [a, c && c === t.carimbos.get(a) && !t.mexidos.has(a) ? foto : ler(a), c];
      });
      const r = await salvar();
      for (const [a, antes, c] of fotos) {
        if (carimbo(a) === c) continue;
        const agora = ler(a);
        if (agora === antes) continue;
        const nova = levar(t.antes.get(a), antes, agora);
        if (nova !== false) t.antes.set(a, nova);
      }
      return r;
    },
    encerrar: () => atual?.processo && atual.matar(),
  };
}

