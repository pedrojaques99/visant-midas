/* O agente que atende os pedidos da tela: o Claude Code instalado na máquina, chamado só
   quando a pessoa aperta o botão.

   Ele roda preso à pasta do projeto e sem terminal (`--restricted`): lê, procura e edita
   arquivo, mais nada. Um pedido por vez, pra saber qual mudança é de quem. Antes de cada
   edição o arquivo é guardado em memória, e é isso que o "desfazer" devolve. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { applyPatch, structuredPatch } from 'diff';

const FERRAMENTAS = 'Read,Edit,Write,Grep,Glob';
const ARGS = [
  '-p', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config',
  '--permission-mode', 'acceptEdits', '--tools', FERRAMENTAS,
  '--disallowedTools', 'Read(**/.env*)', 'Edit(**/.env*)', 'Write(**/.env*)',
  '--no-session-persistence',
];
const TETO = 10 * 60 * 1000;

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
    if (e.type === 'user') {
      /* A edição acabou de cair no disco: a tela muda agora, e não só no fim. */
      const caiu = (e.message?.content || []).filter((b) => b.type === 'tool_result' && !b.is_error && t.escritas.has(b.tool_use_id));
      if (!caiu.length) return;
      t.ao_vivo = (t.ao_vivo || Promise.resolve()).then(depois).catch(() => {}).then(() => {
        t.edicoes += caiu.length;
        avisar();
      });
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
      t.passo = b.name === 'Edit' || b.name === 'Write' ? 'Fazendo a mudança' : b.name === 'Read' ? 'Lendo o projeto' : 'Achando esta parte no projeto';
    }
    avisar();
  }

  function proximo() {
    if (atual) return;
    const t = trabalhos.find((x) => x.estado === 'espera');
    if (!t) return;
    atual = t;
    t.estado = 'rodando';
    t.passo = 'Entendendo o pedido';
    avisar();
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
      if (t.ao_vivo) await t.ao_vivo;
      const mudou = [...t.mexidos].filter((a) => ler(a) !== t.antes.get(a));
      t.depois = new Map(mudou.map((a) => [a, ler(a)]));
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
    listar: () =>
      trabalhos.slice(-20).map((t) => ({
        id: t.id, estado: t.estado, passo: t.passo, texto: t.texto, erro: t.erro, arquivos: t.arquivos, edicoes: t.edicoes,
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
        pedido: { ...c, detalhes: String(detalhes || '').slice(0, 2000) }, antes: new Map(), mexidos: new Set(), depois: new Map(), escritas: new Set(), edicoes: 0,
      });
      proximo();
      return { ok: true };
    },
    parar({ id }) {
      const t = achar(id);
      if (!t) return { erro: 'Esse pedido não está rodando.' };
      t.parado = true;
      if (t.estado === 'espera') (t.estado = 'parado'), avisar();
      else if (t.processo) t.processo.kill();
      return { ok: true };
    },
    async desfazer({ id }) {
      const t = achar(id);
      if (!t || !t.depois.size) return { erro: 'Não tem o que desfazer.' };
      if (atual) return { erro: 'Espera o agente terminar o pedido atual.' };
      /* Tira só o que o agente pôs: o que mudou no mesmo arquivo depois disso fica. */
      const volta = [];
      for (const [a, texto] of t.depois) {
        const novo = levar(ler(a), texto, t.antes.get(a));
        if (novo === false) return { erro: `${basename(a)} mudou nesse mesmo trecho depois disso, então não mexi. Desfaz pelo git.` };
        volta.push([a, novo]);
      }
      for (const [a, novo] of volta) novo === null ? rmSync(a) : writeFileSync(a, novo);
      t.depois.clear();
      t.estado = 'desfeito';
      await depois();
      fila.status({ id: t.id, estado: 'aberto', autor: 'ia', texto: 'Desfeito.' });
      avisar();
      return { ok: true };
    },
    /* O designer salvou enquanto o agente trabalha, talvez no mesmo arquivo: a mudança dele
       entra também na foto de antes, senão o desfazer do agente levaria ela junto. */
    async porFora(salvar) {
      const t = atual;
      if (!t) return salvar();
      const fotos = [...t.antes.keys()].map((a) => [a, ler(a)]);
      const r = await salvar();
      for (const [a, antes] of fotos) {
        const agora = ler(a);
        if (agora === antes) continue;
        const nova = levar(t.antes.get(a), antes, agora);
        if (nova !== false) t.antes.set(a, nova);
      }
      return r;
    },
    encerrar: () => atual?.processo?.kill(),
  };
}

