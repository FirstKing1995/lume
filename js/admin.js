import { $, el, icone, aviso, formatoDe, FORMATOS, tamanhoLegivel, slug, lerMetadados, reduzirCapa } from './util.js'

// ---------------------------------------------------------------------
// Configuração e token (só neste aparelho)
// ---------------------------------------------------------------------
const CHAVE = 'lume.admin'
const LIMITE = 95 * 1024 * 1024
const repoPadrao = () => {
  // em firstking1995.github.io/lume/ o repositório é FirstKing1995/lume
  const dono = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : ''
  const nome = location.pathname.split('/').filter(Boolean)[0] || 'lume'
  return dono ? `${dono}/${nome}` : 'FirstKing1995/lume'
}
const lerConfig = () => {
  try { return JSON.parse(localStorage.getItem(CHAVE) || sessionStorage.getItem(CHAVE) || 'null') } catch { return null }
}
let cfg = lerConfig()

const status = (id, msg, tipo = '') => { const p = $(id); p.textContent = msg; p.className = 'status ' + tipo }

// ---------------------------------------------------------------------
// API do GitHub
// ---------------------------------------------------------------------
async function gh(caminho, opcoes = {}) {
  const r = await fetch(`https://api.github.com/repos/${cfg.repo}${caminho}`, {
    ...opcoes,
    cache: 'no-store', // o navegador guardava a resposta por 60 s e o envio seguinte partia de uma versão velha
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opcoes.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!r.ok) {
    let msg = `${r.status}`
    try { msg += ' ' + (await r.json()).message } catch { /* ok */ }
    const e = new Error(msg); e.status = r.status; throw e
  }
  return r.status === 204 ? null : r.json()
}

const paraBase64 = blob => new Promise((ok, erro) => {
  const fr = new FileReader()
  fr.onload = () => ok(String(fr.result).split(',')[1] || '')
  fr.onerror = () => erro(fr.error)
  fr.readAsDataURL(blob)
})

const espera = ms => new Promise(r => setTimeout(r, ms))

// Um commit só com várias mudanças: [{ path, blob } | { path, texto } | { path, apagar: true }].
// `montar(catalogo)` recebe o catálogo lido do mesmo commit que serve de base e devolve as mudanças.
// Se o ramo mudou no meio (422/409), lê tudo de novo e tenta outra vez; os arquivos já enviados não sobem de novo.
async function commitar(montar, mensagem, aoProgredir) {
  for (let tentativa = 0; ; tentativa++) {
    try {
      const ref = await gh(`/git/ref/heads/${encodeURIComponent(cfg.ramo)}`)
      const base = await gh(`/git/commits/${ref.object.sha}`)
      const mudancas = montar(await lerCatalogo(ref.object.sha))
      const arvore = []
      let n = 0
      for (const m of mudancas) {
        if (m.apagar) { arvore.push({ path: m.path, mode: '100644', type: 'blob', sha: null }); continue }
        aoProgredir?.(m, ++n, mudancas.length)
        if (!m.sha) {
          const corpo = m.texto != null
            ? { content: m.texto, encoding: 'utf-8' }
            : { content: await paraBase64(m.blob), encoding: 'base64' }
          m.sha = (await gh('/git/blobs', { method: 'POST', body: JSON.stringify(corpo) })).sha
        }
        arvore.push({ path: m.path, mode: '100644', type: 'blob', sha: m.sha })
      }
      const nova = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base.tree.sha, tree: arvore }) })
      const commit = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: mensagem, tree: nova.sha, parents: [ref.object.sha] }) })
      await gh(`/git/refs/heads/${encodeURIComponent(cfg.ramo)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) })
      return
    } catch (e) {
      if ((e.status === 422 || e.status === 409) && tentativa < 4) { await espera(1500 * (tentativa + 1)); continue }
      throw e
    }
  }
}

async function lerCatalogo(ref = cfg.ramo) {
  try {
    const r = await gh(`/contents/catalogo.json?ref=${encodeURIComponent(ref)}`)
    const bytes = Uint8Array.from(atob(r.content.replace(/\n/g, '')), c => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (e) {
    if (e.status === 404) return { livros: [] }
    throw e
  }
}
const textoCatalogo = cat => JSON.stringify({ atualizado: new Date().toISOString(), livros: cat.livros }, null, 2) + '\n'

// ---------------------------------------------------------------------
// Conexão
// ---------------------------------------------------------------------
async function conectar() {
  status('#status-conexao', 'Conectando...')
  try {
    const info = await fetch(`https://api.github.com/repos/${cfg.repo}`, { cache: 'no-store', headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' } })
    if (info.status === 401) throw new Error('Token inválido ou expirado.')
    if (info.status === 404) throw new Error('Repositório não encontrado ou o token não tem acesso a ele.')
    const dados = await info.json()
    if (dados.permissions && !dados.permissions.push) throw new Error('O token não tem permissão de escrita (Contents: Read and write).')
    status('#status-conexao', `Conectado a ${dados.full_name}.`, 'ok')
    $('#btn-sair').hidden = false
    $('#token').value = '••••••••••••'
    $('#sec-envio').hidden = false
    $('#sec-publicados').hidden = false
    await carregarPublicados()
  } catch (e) {
    status('#status-conexao', e.message, 'erro')
    $('#sec-envio').hidden = true
    $('#sec-publicados').hidden = true
  }
}

$('#repo').value = cfg?.repo || repoPadrao()
$('#ramo').value = cfg?.ramo || 'main'
$('#nome-repo-dica').textContent = ($('#repo').value.split('/')[1] || 'lume')

$('#form-conexao').addEventListener('submit', e => {
  e.preventDefault()
  const token = $('#token').value.trim()
  cfg = {
    repo: $('#repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, ''),
    ramo: $('#ramo').value.trim() || 'main',
    token: token.startsWith('•') && cfg?.token ? cfg.token : token,
  }
  localStorage.removeItem(CHAVE); sessionStorage.removeItem(CHAVE)
  ;($('#lembrar').checked ? localStorage : sessionStorage).setItem(CHAVE, JSON.stringify(cfg))
  conectar()
})
$('#btn-sair').addEventListener('click', () => {
  localStorage.removeItem(CHAVE); sessionStorage.removeItem(CHAVE)
  cfg = null
  $('#token').value = ''
  $('#btn-sair').hidden = true
  $('#sec-envio').hidden = true
  $('#sec-publicados').hidden = true
  status('#status-conexao', 'Token apagado deste aparelho.')
})

// ---------------------------------------------------------------------
// Fila de envio
// ---------------------------------------------------------------------
let fila = []

async function adicionarArquivos(arquivos) {
  for (const arquivo of arquivos) {
    const formato = formatoDe(arquivo.name)
    const item = { arquivo, formato, titulo: arquivo.name.replace(/\.[^.]+$/, ''), autor: '', capa: null, estado: '', erro: '' }
    if (!FORMATOS.includes(formato)) { item.estado = 'erro'; item.erro = 'Formato não suportado' }
    else if (arquivo.size > LIMITE) { item.estado = 'erro'; item.erro = 'Arquivo maior que 95 MB' }
    fila.push(item)
    renderFila()
    if (item.estado === 'erro') continue
    try {
      const m = await lerMetadados(arquivo)
      item.titulo = m.titulo || item.titulo
      item.autor = m.autor || ''
      item.capa = await reduzirCapa(m.capa)
    } catch (e) {
      console.error(e)
      item.erro = 'Não consegui ler os dados do arquivo (pode ter DRM). Ele será enviado assim mesmo.'
    }
    renderFila()
  }
}

function renderFila() {
  const ul = $('#fila')
  ul.replaceChildren(...fila.map((item, i) => {
    const mini = el('div', { class: 'mini' })
    if (item.capa) { const u = URL.createObjectURL(item.capa); mini.append(el('img', { src: u, alt: '', onload: () => URL.revokeObjectURL(u) })) }
    else mini.textContent = item.formato.toUpperCase()
    const t = el('input', { class: 't', value: item.titulo, 'aria-label': 'Título', oninput: e => (item.titulo = e.target.value) })
    const a = el('input', { value: item.autor, placeholder: 'Autor', 'aria-label': 'Autor', oninput: e => (item.autor = e.target.value) })
    const info = `${item.formato.toUpperCase()} · ${tamanhoLegivel(item.arquivo.size)}${item.erro ? ' · ' + item.erro : ''}`
    const lado = item.estado === 'ok' ? el('span', { class: 'estado ok', text: 'Publicado' })
      : item.estado === 'enviando' ? el('span', { class: 'estado', text: 'Enviando' })
      : el('button', { class: 'btn-ic', 'aria-label': 'Tirar da lista', onclick: () => { fila.splice(i, 1); renderFila() } }, icone('fechar'))
    return el('li', {}, mini, el('div', { class: 'dados' }, t, a, el('small', { text: info, class: item.estado === 'erro' ? 'estado erro' : '' })), lado)
  }))
  const pendentes = fila.filter(f => !f.estado)
  $('#acoes-fila').hidden = !fila.length
  $('#btn-publicar').disabled = !pendentes.length
  $('#btn-publicar').textContent = pendentes.length > 1 ? `Publicar ${pendentes.length} livros` : 'Publicar'
}

$('#arquivos').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; adicionarArquivos(f) })
const zona = $('#soltar')
zona.addEventListener('dragover', e => { e.preventDefault(); zona.classList.add('sobre') })
zona.addEventListener('dragleave', () => zona.classList.remove('sobre'))
zona.addEventListener('drop', e => { e.preventDefault(); zona.classList.remove('sobre'); adicionarArquivos([...e.dataTransfer.files]) })
$('#btn-limpar').addEventListener('click', () => { fila = fila.filter(f => f.estado === 'enviando'); renderFila() })

$('#btn-publicar').addEventListener('click', async () => {
  const pendentes = fila.filter(f => !f.estado)
  if (!pendentes.length) return
  const btn = $('#btn-publicar')
  btn.disabled = true
  try {
    status('#status-envio', 'Lendo o catálogo...')
    // só para escolher nomes de arquivo que não colidam; o catálogo final é relido dentro do commit
    const cat = await lerCatalogo()
    const usados = new Set(cat.livros.map(l => l.id))
    const mudancas = []
    const novos = []
    for (const item of pendentes) {
      item.estado = 'enviando'
      let id = slug(item.titulo)
      while (usados.has(id)) id = slug(item.titulo) + '-' + Math.random().toString(36).slice(2, 6)
      usados.add(id)
      const ext = item.formato === 'fbz' ? 'fb2.zip' : item.formato
      const arquivo = `livros/${id}.${ext}`
      const capa = item.capa ? `capas/${id}.jpg` : null
      mudancas.push({ path: arquivo, blob: item.arquivo, nome: item.titulo })
      if (capa) mudancas.push({ path: capa, blob: item.capa, nome: item.titulo + ' (capa)' })
      novos.push({ id, titulo: item.titulo.trim() || 'Sem título', autor: item.autor.trim(), arquivo, capa, formato: item.formato, tamanho: item.arquivo.size, adicionado: new Date().toISOString() })
    }
    renderFila()
    // o catálogo é montado de novo a cada tentativa, a partir da versão mais recente
    const montar = atual => {
      const ids = new Set(novos.map(l => l.id))
      atual.livros = [...novos, ...atual.livros.filter(l => !ids.has(l.id))]
      return [...mudancas, { path: 'catalogo.json', texto: textoCatalogo(atual), nome: 'catálogo' }]
    }
    await commitar(montar, pendentes.length === 1 ? `Livro: ${pendentes[0].titulo}` : `Livros: ${pendentes.length} novos`,
      (m, n, total) => status('#status-envio', `Enviando ${m.nome || m.path} (${n} de ${total})...`))
    pendentes.forEach(p => (p.estado = 'ok'))
    renderFila()
    status('#status-envio', 'Publicado. A estante mostra os novos livros em cerca de 1 minuto.', 'ok')
    aviso('Livros publicados')
    await carregarPublicados()
  } catch (e) {
    console.error(e)
    pendentes.forEach(p => (p.estado = ''))
    renderFila()
    status('#status-envio', 'Falha ao publicar: ' + e.message + (e.status === 409 ? ' (o repositório mudou no meio do envio, tente de novo)' : ''), 'erro')
  } finally {
    btn.disabled = false
  }
})

// ---------------------------------------------------------------------
// Publicados: editar e remover
// ---------------------------------------------------------------------
let publicados = []
let edicoes = new Map() // id -> { titulo, autor, remover }

async function carregarPublicados() {
  try {
    const cat = await lerCatalogo()
    publicados = cat.livros
    edicoes = new Map()
    renderPublicados()
  } catch (e) {
    $('#publicados').replaceChildren(el('li', { class: 'status erro', text: 'Não consegui ler o catálogo: ' + e.message }))
  }
}

function renderPublicados() {
  const f = $('#filtro-adm').value.trim().toLowerCase()
  const lista = publicados.filter(l => !f || (l.titulo + ' ' + l.autor).toLowerCase().includes(f))
  $('#qtd').textContent = `(${publicados.length})`
  const raw = `https://raw.githubusercontent.com/${cfg.repo}/${cfg.ramo}/`
  $('#publicados').replaceChildren(...lista.map(l => {
    const ed = edicoes.get(l.id) || {}
    const mini = el('div', { class: 'mini' })
    if (l.capa) mini.append(el('img', { src: raw + l.capa, alt: '', loading: 'lazy' }))
    else mini.textContent = (l.formato || '').toUpperCase()
    const marcar = (campo, valor) => {
      const atual = { ...(edicoes.get(l.id) || {}), [campo]: valor }
      edicoes.set(l.id, atual)
      renderBotaoSalvar()
      li.classList.toggle('alterado', atual.titulo != null || atual.autor != null)
    }
    const t = el('input', { class: 't', value: ed.titulo ?? l.titulo, 'aria-label': 'Título', oninput: e => marcar('titulo', e.target.value) })
    const a = el('input', { value: ed.autor ?? l.autor ?? '', placeholder: 'Autor', 'aria-label': 'Autor', oninput: e => marcar('autor', e.target.value) })
    const btn = el('button', { class: 'btn-ic', 'aria-label': ed.remover ? 'Desfazer remoção' : 'Remover livro' }, icone(ed.remover ? 'desfazer' : 'lixo'))
    btn.addEventListener('click', () => { marcar('remover', !ed.remover); renderPublicados() })
    const li = el('li', { class: (ed.remover ? 'removido ' : '') + (ed.titulo != null || ed.autor != null ? 'alterado' : '') },
      mini, el('div', { class: 'dados' }, t, a, el('small', { text: `${(l.formato || '').toUpperCase()} · ${tamanhoLegivel(l.tamanho || 0)} · ${new Date(l.adicionado).toLocaleDateString('pt-BR')}` })), btn)
    return li
  }))
  if (!lista.length) $('#publicados').append(el('li', { class: 'status', style: 'display:block', text: publicados.length ? 'Nada com esse filtro.' : 'Nenhum livro publicado ainda.' }))
  renderBotaoSalvar()
}
function renderBotaoSalvar() {
  const n = [...edicoes.values()].filter(e => e.remover || e.titulo != null || e.autor != null).length
  $('#btn-salvar-cat').hidden = !n
  const rem = [...edicoes.values()].filter(e => e.remover).length
  $('#btn-salvar-cat').textContent = rem ? `Salvar (${rem} para remover)` : 'Salvar alterações'
}
$('#filtro-adm').addEventListener('input', renderPublicados)

$('#btn-salvar-cat').addEventListener('click', async () => {
  const remover = publicados.filter(l => edicoes.get(l.id)?.remover)
  if (remover.length && !confirm(`Remover ${remover.length} livro(s) da estante? Os arquivos serão apagados do repositório (ficam no histórico do Git).`)) return
  const btn = $('#btn-salvar-cat')
  btn.disabled = true
  try {
    const montar = cat => {
      const mudancas = []
      cat.livros = cat.livros.filter(l => {
        const ed = edicoes.get(l.id)
        if (!ed) return true
        if (ed.remover) {
          mudancas.push({ path: l.arquivo, apagar: true })
          if (l.capa) mudancas.push({ path: l.capa, apagar: true })
          return false
        }
        if (ed.titulo != null) l.titulo = ed.titulo.trim() || l.titulo
        if (ed.autor != null) l.autor = ed.autor.trim()
        return true
      })
      mudancas.push({ path: 'catalogo.json', texto: textoCatalogo(cat) })
      return mudancas
    }
    await commitar(montar, remover.length ? `Remove ${remover.length} livro(s) e atualiza catálogo` : 'Atualiza catálogo')
    aviso('Alterações salvas')
    await carregarPublicados()
  } catch (e) {
    console.error(e)
    aviso('Falha ao salvar: ' + e.message, 5000)
  } finally {
    btn.disabled = false
  }
})

if (cfg?.token) conectar()
