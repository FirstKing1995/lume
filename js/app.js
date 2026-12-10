import '../foliate/view.js'
import { Overlayer } from '../foliate/overlayer.js'
import * as CFI from '../foliate/epubcfi.js'
import { $, $$, el, icone, aviso, guarda, textoIdioma, autores, formatoDe, FORMATOS, corDe, prepararArquivo, lerMetadados, reduzirCapa } from './util.js'
import { db } from './db.js'

// =====================================================================
// Ajustes
// =====================================================================
const PADRAO = { tema: 'sepia', tamanho: 100, fonte: 'original', espaco: 1.55, margem: 7, fluxo: 'paginated', zoom: 'fit-page', justificar: true, tela: false, vel: 1 }
const ajustes = { ...PADRAO, ...guarda.ler('ajustes', {}) }
const salvarAjustes = () => guarda.gravar('ajustes', ajustes)

const TEMAS = {
  claro: { fundo: '#ffffff', texto: '#1a1a1a', texto2: '#8a8a8a', link: '#1a5fb4', escuro: false },
  sepia: { fundo: '#f4ecd8', texto: '#4b3a2b', texto2: '#9a8670', link: '#8a4b14', escuro: false },
  escuro: { fundo: '#2b2a28', texto: '#ddd6c9', texto2: '#8f877a', link: '#9cc3f5', escuro: true },
  preto: { fundo: '#000000', texto: '#b8b8b8', texto2: '#6a6a6a', link: '#8ab4f8', escuro: true },
}
const CORES = { amarelo: '#f5d453', verde: '#8fd18b', azul: '#8cc2f0', rosa: '#f3a0c4' }
const FONTES = {
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
}

const aplicarTemaUI = () => {
  const t = TEMAS[ajustes.tema]
  document.body.classList.toggle('ui-escuro', t.escuro)
  $('meta[name=theme-color]').content = t.escuro ? '#1c1b19' : '#f6f1e7'
  const l = $('#leitor')
  l.style.setProperty('--fundo-livro', t.fundo)
  l.style.setProperty('--cor-livro-2', t.texto2)
}

const cssDoLivro = () => {
  const t = TEMAS[ajustes.tema]
  const fonte = FONTES[ajustes.fonte]
  return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html { color-scheme: ${t.escuro ? 'dark' : 'light'}; font-size: ${ajustes.tamanho}% !important; }
    html, body { background: ${t.fundo} !important; color: ${t.texto} !important; }
    ${t.escuro ? `body * { color: inherit !important; background-color: transparent !important; border-color: ${t.texto2} !important; }` : ''}
    a:link, a:visited { color: ${t.link} !important; }
    ${fonte ? `body, body * { font-family: ${fonte} !important; } pre, code, kbd { font-family: ui-monospace, monospace !important; }` : ''}
    p, li, blockquote, dd, div { line-height: ${ajustes.espaco} !important; }
    p, li, blockquote, dd {
      text-align: ${ajustes.justificar ? 'justify' : 'start'};
      -webkit-hyphens: auto; hyphens: auto;
      widows: 2; orphans: 2;
    }
    [align="left"] { text-align: left; } [align="right"] { text-align: right; } [align="center"] { text-align: center; }
    img, svg, video { max-width: 100%; height: auto; }
    pre { white-space: pre-wrap !important; }
    aside[epub|type~="footnote"], aside[epub|type~="endnote"], aside[epub|type~="note"], aside[epub|type~="rearnote"] { display: none; }
    ::selection { background: ${t.escuro ? '#5b4a2a' : '#f5d45399'}; }
  `
}

// =====================================================================
// Estante
// =====================================================================
let catalogo = []
let locais = []
let abaAtual = 'todos'
const urlsCapa = []

const progresso = id => guarda.ler('prog.' + id)
const estaLido = id => guarda.ler('lido.' + id) || (progresso(id)?.fraction ?? 0) >= 0.995

async function carregarCatalogo() {
  try {
    const r = await fetch('catalogo.json?t=' + Date.now(), { cache: 'no-store' })
    if (!r.ok) throw new Error(r.status)
    const dados = await r.json()
    catalogo = (dados.livros || []).map(l => ({ ...l, origem: 'site' }))
  } catch {
    try {
      const c = await caches.match('catalogo.json', { ignoreSearch: true })
      if (c) catalogo = ((await c.json()).livros || []).map(l => ({ ...l, origem: 'site' }))
    } catch { /* sem cache */ }
  }
}

async function carregarLocais() {
  try {
    locais = (await db.listar()).map(l => ({ ...l, origem: 'aparelho' }))
  } catch { locais = [] }
}

const todos = () => [...catalogo, ...locais]

function capaDe(livro, pequena) {
  const c = el('div', { class: 'capa' })
  let src = null
  if (livro.origem === 'site' && livro.capa) src = livro.capa
  else if (livro.capaBlob) { src = URL.createObjectURL(livro.capaBlob); urlsCapa.push(src) }
  if (src) {
    const img = el('img', { src, alt: '', loading: 'lazy', decoding: 'async' })
    img.addEventListener('error', () => { img.remove(); preencherCapa(c, livro) })
    c.append(img)
  } else preencherCapa(c, livro)
  if (!pequena && livro.origem === 'aparelho') c.append(el('span', { class: 'selo', title: 'Só neste aparelho' }, icone('aparelho')))
  else if (!pequena && estaLido(livro.id)) c.append(el('span', { class: 'selo' }, icone('check'), 'LIDO'))
  return c
}
function preencherCapa(c, livro) {
  c.classList.add('gerada')
  c.style.background = `linear-gradient(160deg, ${corDe(livro.titulo)}, #1d1a16)`
  c.append(el('strong', { text: livro.titulo }), el('small', { text: livro.autor || (livro.formato || '').toUpperCase() }))
}

function renderEstante() {
  urlsCapa.splice(0).forEach(u => URL.revokeObjectURL(u))
  const filtro = $('#filtro').value.trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

  let lista = todos()
  if (abaAtual === 'lendo') lista = lista.filter(l => progresso(l.id) && !estaLido(l.id))
  if (abaAtual === 'lidos') lista = lista.filter(l => estaLido(l.id))
  if (abaAtual === 'meus') lista = lista.filter(l => l.origem === 'aparelho')
  if (filtro) lista = lista.filter(l => norm(l.titulo).includes(filtro) || norm(l.autor).includes(filtro))

  // lidos recentemente primeiro, depois os mais novos
  lista.sort((a, b) => (progresso(b.id)?.quando ?? 0) - (progresso(a.id)?.quando ?? 0)
    || String(b.adicionado ?? '').localeCompare(String(a.adicionado ?? '')))

  // "Continuar lendo"
  const cont = $('#continuar')
  cont.replaceChildren()
  const ultimo = todos()
    .filter(l => progresso(l.id) && !estaLido(l.id))
    .sort((a, b) => progresso(b.id).quando - progresso(a.id).quando)[0]
  if (ultimo && abaAtual === 'todos' && !filtro) {
    const p = progresso(ultimo.id)
    cont.append(
      capaDe(ultimo, true),
      el('div', { style: 'flex:1;min-width:0' },
        el('div', { class: 'rotulo', text: 'Continuar lendo' }),
        el('h3', { text: ultimo.titulo }),
        el('p', { text: `${ultimo.autor ? ultimo.autor + ' · ' : ''}${Math.round(p.fraction * 100)}% lido` }),
        el('div', { class: 'barra-prog' }, el('i', { style: `width:${Math.round(p.fraction * 100)}%` }))))
    cont.onclick = () => abrirLivro(ultimo)
    cont.hidden = false
  } else cont.hidden = true

  const estante = $('#estante')
  estante.replaceChildren(...lista.map(livro => {
    const p = progresso(livro.id)
    const card = el('button', { class: 'livro', 'aria-label': livro.titulo },
      capaDe(livro),
      p && !estaLido(livro.id) ? el('div', { class: 'barra-prog' }, el('i', { style: `width:${Math.round(p.fraction * 100)}%` })) : null,
      el('span', { class: 'nome', text: livro.titulo }),
      el('span', { class: 'autor', text: livro.autor || '' }))
    card.addEventListener('click', () => abrirLivro(livro))
    card.addEventListener('contextmenu', e => { e.preventDefault(); opcoesLivro(livro) })
    return card
  }))

  const vazio = $('#vazio')
  if (!lista.length) {
    vazio.textContent = filtro ? 'Nenhum livro encontrado com essa busca.'
      : abaAtual === 'lendo' ? 'Nenhum livro em andamento. Abra um livro para começar.'
      : abaAtual === 'lidos' ? 'Os livros que você terminar aparecem aqui.'
      : abaAtual === 'meus' ? 'Toque no botão + para abrir um livro que está no seu aparelho.'
      : 'A estante está vazia. Toque no botão + para abrir um livro do seu aparelho.'
    vazio.hidden = false
  } else vazio.hidden = true
}

function opcoesLivro(livro) {
  const d = $('#dlg-livro')
  $('#dl-titulo').textContent = livro.titulo
  $('#dl-autor').textContent = livro.autor || ''
  const lido = estaLido(livro.id)
  $('#dl-lido').textContent = lido ? 'Marcar como não lido' : 'Marcar como lido'
  $('#dl-remover').hidden = livro.origem !== 'aparelho'
  $('#dl-abrir').onclick = () => { d.close(); abrirLivro(livro) }
  $('#dl-lido').onclick = () => {
    if (lido) { guarda.apagar('lido.' + livro.id); const p = progresso(livro.id); if (p?.fraction >= 0.995) guarda.apagar('prog.' + livro.id) }
    else guarda.gravar('lido.' + livro.id, true)
    d.close(); renderEstante()
  }
  $('#dl-zerar').onclick = () => {
    guarda.apagar('prog.' + livro.id); guarda.apagar('lido.' + livro.id)
    d.close(); renderEstante(); aviso('Progresso zerado')
  }
  $('#dl-remover').onclick = async () => {
    if (!confirm(`Remover "${livro.titulo}" deste aparelho?`)) return
    await db.remover(livro.id)
    for (const k of ['prog.', 'lido.', 'notas.', 'marcas.']) guarda.apagar(k + livro.id)
    d.close(); await carregarLocais(); renderEstante(); aviso('Livro removido')
  }
  d.showModal()
}

async function importarArquivos(arquivos) {
  let ultimo = null
  for (const arq of arquivos) {
    const fmt = formatoDe(arq.name)
    if (!FORMATOS.includes(fmt)) { aviso(`Formato não suportado: ${arq.name}`); continue }
    aviso(`Lendo ${arq.name}`)
    try {
      const { titulo, autor, capa } = await lerMetadados(arq)
      const id = 'ap-' + (arq.name + arq.size).replace(/[^\w]+/g, '').slice(-40) + arq.size
      const livro = { id, titulo, autor, formato: fmt, nome: arq.name, tamanho: arq.size, adicionado: new Date().toISOString(), blob: arq, capaBlob: await reduzirCapa(capa) }
      await db.salvar(livro)
      ultimo = { ...livro, origem: 'aparelho' }
    } catch (e) {
      console.error(e)
      aviso(`Não consegui abrir ${arq.name}. O arquivo pode estar com DRM ou danificado.`, 4000)
    }
  }
  await carregarLocais()
  renderEstante()
  if (ultimo && arquivos.length === 1) abrirLivro(ultimo)
  else if (ultimo) aviso('Livros adicionados à estante')
}

// =====================================================================
// Obter o arquivo (com cache para ler sem internet)
// =====================================================================
async function obterArquivo(livro, aoProgredir) {
  if (livro.origem === 'aparelho') {
    const reg = await db.pegar(livro.id)
    if (!reg?.blob) throw new Error('Arquivo não encontrado no aparelho')
    return new File([reg.blob], reg.nome || 'livro.' + reg.formato)
  }
  const nome = livro.arquivo.split('/').pop()
  const cache = 'caches' in self ? await caches.open('lume-livros') : null
  let resp = await cache?.match(livro.arquivo)
  if (!resp) {
    const r = await fetch(livro.arquivo)
    if (!r.ok) throw new Error('Falha ao baixar (' + r.status + ')')
    const total = Number(r.headers.get('content-length')) || livro.tamanho || 0
    const leitor = r.body?.getReader()
    let blob
    if (leitor && total) {
      const partes = []; let recebido = 0
      for (;;) {
        const { done, value } = await leitor.read()
        if (done) break
        partes.push(value); recebido += value.length
        aoProgredir?.(Math.min(1, recebido / total))
      }
      blob = new Blob(partes)
    } else blob = await r.blob()
    try { await cache?.put(livro.arquivo, new Response(blob)) } catch { /* sem espaço */ }
    return new File([blob], nome)
  }
  return new File([await resp.blob()], nome)
}

// =====================================================================
// Leitor
// =====================================================================
let view = null
let livroAtual = null
let notas = []
let marcas = []
let tocLinks = []
let tSalvar = null
let marcouAnotacao = false
let selecaoAtual = null // { cfi, texto, index } ou { anotacao }
let wakeLock = null

const leitor = $('#leitor')

function mostrarTela(id) {
  $$('.tela').forEach(t => t.classList.toggle('ativa', t.id === id))
}

async function abrirLivro(livro) {
  if (view) fecharLeitor(true)
  livroAtual = livro
  mostrarTela('leitor')
  leitor.classList.add('limpo')
  $('#carregando').hidden = false
  $('#carregando p').textContent = 'Abrindo livro'
  $('#l-titulo').textContent = livro.titulo
  $('#l-capitulo').textContent = livro.autor || ''
  $('#pagina-rodape').textContent = ''
  history.pushState({ leitor: livro.id }, '')

  try {
    const bruto = await obterArquivo(livro, f => { $('#carregando p').textContent = `Baixando ${Math.round(f * 100)}%` })
    $('#carregando p').textContent = 'Abrindo livro'
    const arquivo = await prepararArquivo(bruto, livro.titulo)

    view = document.createElement('foliate-view')
    $('#palco').replaceChildren(view)
    await view.open(arquivo)

    notas = guarda.ler('notas.' + livro.id, [])
    marcas = guarda.ler('marcas.' + livro.id, [])

    view.addEventListener('load', aoCarregarSecao)
    view.addEventListener('relocate', aoMudarPosicao)
    view.addEventListener('create-overlay', e => {
      for (const n of notas) if (n.index === e.detail.index) view.addAnnotation(n)
    })
    view.addEventListener('draw-annotation', e => {
      const { draw, annotation } = e.detail
      draw(Overlayer.highlight, { color: CORES[annotation.cor] || CORES.amarelo })
    })
    view.addEventListener('show-annotation', e => {
      const n = notas.find(x => x.value === e.detail.value)
      if (!n) return
      marcouAnotacao = true
      mostrarSelecao({ anotacao: n })
    })
    view.addEventListener('external-link', e => { e.preventDefault(); window.open(e.detail.a.href, '_blank', 'noopener') })

    aplicarAjustesLeitor()

    const titulo = textoIdioma(view.book.metadata?.title)
    if (titulo && livro.origem === 'aparelho') $('#l-titulo').textContent = titulo

    montarSumario()
    $('#deslizar').dir = view.book.dir || 'ltr'

    const prog = progresso(livro.id)
    await view.init({ lastLocation: prog?.cfi, showTextStart: !prog })
    if (ajustes.tela) ligarTela()
  } catch (e) {
    console.error(e)
    aviso(e?.name === 'UnsupportedTypeError' || /not supported/i.test(e?.message)
      ? 'Formato não reconhecido. Arquivos com DRM da Amazon não abrem.'
      : 'Não foi possível abrir este livro. Verifique a conexão e tente de novo.', 4500)
    fecharLeitor()
    return
  } finally {
    $('#carregando').hidden = true
  }
}

function fecharLeitor(semHistorico) {
  pararTTS()
  fecharPaineis()
  esconderSelecao()
  desligarTela()
  if (view) {
    salvarProgressoAgora()
    try { view.close() } catch { /* ok */ }
    view.remove()
    view = null
  }
  livroAtual = null
  mostrarTela('biblioteca')
  if (!semHistorico) renderEstante()
}

function aplicarAjustesLeitor() {
  aplicarTemaUI()
  if (!view) return
  const fixo = view.isFixedLayout
  $('#p-ajustes .ajustes').classList.toggle('fixo', fixo)
  view.classList.toggle('inverter', fixo && TEMAS[ajustes.tema].escuro && livroAtual?.formato === 'pdf')
  if (fixo) view.renderer.setAttribute('zoom', ajustes.zoom)
  else {
    const r = view.renderer
    r.setAttribute('flow', ajustes.fluxo)
    r.setAttribute('gap', ajustes.margem + '%')
    r.setAttribute('margin', '28px')
    r.setAttribute('max-inline-size', '680px')
    r.setAttribute('max-column-count', '2')
    r.setAttribute('animated', '')
    r.setStyles?.(cssDoLivro())
  }
  atualizarControlesAjustes()
}

function aoCarregarSecao({ detail: { doc, index } }) {
  doc.addEventListener('keydown', teclado)
  // toques: bordas viram a página, o meio mostra o menu
  doc.addEventListener('click', e => {
    setTimeout(() => {
      if (marcouAnotacao) { marcouAnotacao = false; return }
      const sel = doc.getSelection()
      if (sel && !sel.isCollapsed) return
      if (e.target.closest?.('a[href]')) return
      if (!$('#selecao').hidden) { esconderSelecao(); return }
      const frame = doc.defaultView?.frameElement
      const x = (frame?.getBoundingClientRect().left ?? 0) + e.clientX * (frame ? frame.getBoundingClientRect().width / frame.clientWidth || 1 : 1)
      const largura = window.innerWidth
      if (x < largura * 0.28) { view?.goLeft(); leitor.classList.add('limpo') }
      else if (x > largura * 0.72) { view?.goRight(); leitor.classList.add('limpo') }
      else leitor.classList.toggle('limpo')
    }, 0)
  })
  // seleção de texto
  const verificar = () => setTimeout(() => {
    const sel = doc.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    const texto = sel.toString().trim()
    if (!texto) return
    try {
      mostrarSelecao({ cfi: view.getCFI(index, range), texto, index })
    } catch (e) { console.error(e) }
  }, 30)
  doc.addEventListener('pointerup', verificar)
  doc.addEventListener('touchend', verificar)
  doc.addEventListener('selectionchange', () => {
    const sel = doc.getSelection()
    if (sel && !sel.isCollapsed && sel.toString().trim()) verificar()
  })
}

function aoMudarPosicao({ detail }) {
  const { fraction, location, tocItem, pageItem, time } = detail
  const pct = Math.round((fraction ?? 0) * 100)
  $('#deslizar').value = fraction ?? 0
  $('#l-pct').textContent = pct + '%'
  if (tocItem?.label) $('#l-capitulo').textContent = tocItem.label.trim()

  const fixo = view?.isFixedLayout
  let pos = ''
  if (fixo && detail.section?.total) pos = `Página ${detail.section.current + 1} de ${detail.section.total}`
  else if (pageItem?.label) pos = `Página ${pageItem.label}`
  else if (location?.total) pos = `Posição ${location.current + 1} de ${location.total}`
  $('#l-pos').textContent = pos

  let rodape = `${pct}%`
  if (fixo) rodape = pos
  else if (time?.section != null) {
    const m = Math.round(time.section)
    rodape = m > 0 ? `${m} min restantes no capítulo · ${pct}%` : `Fim do capítulo · ${pct}%`
  } else if (pageItem?.label) rodape = `${pageItem.label} · ${pct}%`
  $('#pagina-rodape').textContent = rodape

  const ativo = tocItem?.href
  for (const a of tocLinks) a.classList.toggle('atual', a.dataset.href === ativo)

  atualizarBotaoMarca()
  clearTimeout(tSalvar)
  tSalvar = setTimeout(salvarProgressoAgora, 500)
}

function salvarProgressoAgora() {
  clearTimeout(tSalvar)
  const loc = view?.lastLocation
  if (!loc?.cfi || !livroAtual) return
  guarda.gravar('prog.' + livroAtual.id, { cfi: loc.cfi, fraction: loc.fraction ?? 0, quando: Date.now() })
  if ((loc.fraction ?? 0) >= 0.995) guarda.gravar('lido.' + livroAtual.id, true)
}

function teclado(e) {
  if (!view || e.target.closest?.('input, textarea, select')) return
  const k = e.key
  if (k === 'ArrowLeft' || k === 'PageUp') view.goLeft()
  else if (k === 'ArrowRight' || k === 'PageDown' || k === ' ') { e.preventDefault(); view.goRight() }
  else if (k === 'Escape') { if (!fecharPaineis()) history.back() }
}
document.addEventListener('keydown', e => { if ($('#leitor').classList.contains('ativa')) teclado(e) })

// ---------- sumário ----------
function montarSumario() {
  tocLinks = []
  const raiz = $('#sumario')
  const montar = itens => itens.map(item => {
    const a = el('a', { href: '#', text: (item.label || '').trim() || 'Sem título', 'data-href': item.href || '' })
    a.addEventListener('click', e => {
      e.preventDefault()
      if (item.href) view.goTo(item.href).catch(console.error)
      fecharPaineis()
    })
    tocLinks.push(a)
    return el('li', {}, a, item.subitems?.length ? el('ol', {}, montar(item.subitems)) : null)
  })
  const toc = view.book.toc || []
  raiz.replaceChildren(...(toc.length ? montar(toc) : [el('li', { class: 'status', text: 'Este livro não tem sumário. Use a barra de progresso para navegar.' })]))
}

// ---------- marcadores ----------
const intervaloAtual = () => {
  const cfi = view?.lastLocation?.cfi
  if (!cfi) return null
  try { return [CFI.collapse(cfi), CFI.collapse(cfi, true)] } catch { return null }
}
const marcaNaPagina = () => {
  const iv = intervaloAtual()
  if (!iv) return null
  return marcas.find(m => { try { return CFI.compare(m.cfi, iv[0]) >= 0 && CFI.compare(m.cfi, iv[1]) <= 0 } catch { return false } })
}
function atualizarBotaoMarca() { $('#btn-marcar').classList.toggle('ativo', !!marcaNaPagina()) }

$('#btn-marcar').addEventListener('click', () => {
  if (!view) return
  const existente = marcaNaPagina()
  if (existente) {
    marcas = marcas.filter(m => m !== existente)
    aviso('Marcador removido')
  } else {
    const loc = view.lastLocation
    const iv = intervaloAtual()
    if (!iv) return
    const trecho = (loc.range?.toString() || '').replace(/\s+/g, ' ').trim().slice(0, 140)
    marcas.push({ cfi: iv[0], fraction: loc.fraction ?? 0, capitulo: loc.tocItem?.label?.trim() || '', trecho, quando: Date.now() })
    marcas.sort((a, b) => a.fraction - b.fraction)
    aviso('Página marcada')
  }
  guarda.gravar('marcas.' + livroAtual.id, marcas)
  atualizarBotaoMarca()
})

// ---------- destaques e notas ----------
function mostrarSelecao(s) {
  selecaoAtual = s
  const editando = !!s.anotacao
  $('#selecao [data-acao=apagar]').hidden = !editando
  $('#selecao [data-acao=definir]').hidden = editando
  $('#selecao [data-acao=ouvir]').hidden = editando
  $('#selecao').hidden = false
}
function esconderSelecao() {
  $('#selecao').hidden = true
  selecaoAtual = null
}
function limparSelecaoTexto() {
  try { view?.deselect() } catch { /* ok */ }
}
function salvarNotas() { guarda.gravar('notas.' + livroAtual.id, notas) }

async function criarDestaque(cor, nota = '') {
  const s = selecaoAtual
  if (!s) return null
  if (s.anotacao) {
    s.anotacao.cor = cor
    await view.addAnnotation(s.anotacao)
    salvarNotas()
    return s.anotacao
  }
  const n = { value: s.cfi, cor, texto: s.texto, nota, index: s.index, capitulo: view.lastLocation?.tocItem?.label?.trim() || '', fraction: view.lastLocation?.fraction ?? 0, quando: Date.now() }
  notas.push(n)
  notas.sort((a, b) => a.fraction - b.fraction)
  salvarNotas()
  await view.addAnnotation(n)
  return n
}

$('#selecao').addEventListener('click', async e => {
  const b = e.target.closest('button')
  if (!b || !selecaoAtual) return
  const s = selecaoAtual
  if (b.dataset.cor) {
    await criarDestaque(b.dataset.cor)
    limparSelecaoTexto(); esconderSelecao()
    return
  }
  const acao = b.dataset.acao
  if (acao === 'copiar') {
    try { await navigator.clipboard.writeText(s.texto || s.anotacao?.texto || ''); aviso('Texto copiado') }
    catch { aviso('Não foi possível copiar') }
    limparSelecaoTexto(); esconderSelecao()
  } else if (acao === 'definir') {
    const palavra = (s.texto || '').split(/\s+/).slice(0, 4).join(' ')
    const pt = (view.language?.canonical || 'pt').startsWith('pt')
    window.open('https://www.google.com/search?q=' + encodeURIComponent((pt ? 'significado de ' : 'define ') + palavra), '_blank', 'noopener')
    esconderSelecao()
  } else if (acao === 'ouvir') {
    const cfi = s.cfi
    limparSelecaoTexto(); esconderSelecao()
    iniciarTTS(cfi)
  } else if (acao === 'apagar') {
    await view.deleteAnnotation(s.anotacao)
    notas = notas.filter(n => n !== s.anotacao)
    salvarNotas(); esconderSelecao(); aviso('Destaque apagado')
  } else if (acao === 'nota') {
    $('#nota-trecho').textContent = s.texto || s.anotacao?.texto || ''
    $('#nota-texto').value = s.anotacao?.nota || ''
    $('#dlg-nota').showModal()
    setTimeout(() => $('#nota-texto').focus(), 50)
  }
})

$('#nota-salvar').addEventListener('click', async () => {
  const texto = $('#nota-texto').value.trim()
  const s = selecaoAtual
  if (s?.anotacao) { s.anotacao.nota = texto; salvarNotas() }
  else if (s) await criarDestaque('amarelo', texto)
  $('#dlg-nota').close()
  limparSelecaoTexto(); esconderSelecao()
  aviso('Nota salva')
})

let listaNotas = 'destaques'
function renderNotas() {
  const ul = $('#lista-notas')
  const itens = listaNotas === 'destaques' ? notas : marcas
  $('#btn-exportar').hidden = listaNotas !== 'destaques' || !notas.length
  if (!itens.length) {
    ul.replaceChildren(el('li', { class: 'vazio', text: listaNotas === 'destaques'
      ? 'Segure uma palavra e arraste para selecionar um trecho. Depois escolha uma cor para destacar.'
      : 'Toque no ícone de marcador no topo para guardar a página atual.' }))
    return
  }
  ul.replaceChildren(...itens.map(item => {
    const ir = () => { view.goTo(item.value || item.cfi).catch(console.error); fecharPaineis() }
    const conteudo = listaNotas === 'destaques'
      ? el('div', { class: 'conteudo', onclick: ir },
          el('div', { class: 'trecho', style: `--cor:${CORES[item.cor] || CORES.amarelo}`, text: item.texto }),
          item.nota ? el('div', { class: 'nota', text: item.nota }) : null,
          el('small', { text: `${item.capitulo ? item.capitulo + ' · ' : ''}${Math.round(item.fraction * 100)}%` }))
      : el('div', { class: 'conteudo', onclick: ir },
          el('div', { class: 'trecho', style: '--cor:var(--acento)', text: item.trecho || 'Página marcada' }),
          el('small', { text: `${item.capitulo ? item.capitulo + ' · ' : ''}${Math.round(item.fraction * 100)}%` }))
    const apagar = el('button', { class: 'btn-ic', 'aria-label': 'Apagar' }, icone('lixo'))
    apagar.addEventListener('click', async () => {
      if (listaNotas === 'destaques') {
        await view.deleteAnnotation(item)
        notas = notas.filter(n => n !== item); salvarNotas()
      } else {
        marcas = marcas.filter(m => m !== item); guarda.gravar('marcas.' + livroAtual.id, marcas); atualizarBotaoMarca()
      }
      renderNotas()
    })
    return el('li', {}, conteudo, apagar)
  }))
}
$$('#p-notas .seg button').forEach(b => b.addEventListener('click', () => {
  listaNotas = b.dataset.lista
  $$('#p-notas .seg button').forEach(x => x.classList.toggle('ativa', x === b))
  renderNotas()
}))
$('#btn-exportar').addEventListener('click', () => {
  const linhas = [`# ${livroAtual.titulo}`, livroAtual.autor ? `${livroAtual.autor}\n` : '']
  for (const n of notas) {
    linhas.push(`> ${n.texto}`)
    if (n.nota) linhas.push(`\nNota: ${n.nota}`)
    linhas.push(`\n(${n.capitulo ? n.capitulo + ', ' : ''}${Math.round(n.fraction * 100)}%)\n`)
  }
  const blob = new Blob([linhas.join('\n')], { type: 'text/plain;charset=utf-8' })
  const a = el('a', { href: URL.createObjectURL(blob), download: `destaques-${livroAtual.titulo.replace(/[^\w\-]+/g, '-').toLowerCase()}.txt` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
})

// ---------- busca no livro ----------
let buscaId = 0
$('#form-busca').addEventListener('submit', async e => {
  e.preventDefault()
  const termo = $('#termo').value.trim()
  if (!termo || !view) return
  $('#termo').blur()
  const meu = ++buscaId
  const ul = $('#resultados')
  ul.replaceChildren()
  let total = 0
  $('#busca-status').textContent = 'Buscando...'
  try {
    for await (const r of view.search({ query: termo })) {
      if (meu !== buscaId) return
      if (r === 'done') break
      if (r.progress != null) { $('#busca-status').textContent = `Buscando... ${Math.round(r.progress * 100)}%`; continue }
      const itens = r.subitems ?? [r]
      if (r.label) ul.append(el('li', { class: 'grupo', text: r.label }))
      for (const it of itens) {
        total++
        const ex = it.excerpt || {}
        const b = el('button', {}, ex.pre || '', el('mark', { text: ex.match || termo }), ex.post || '')
        b.addEventListener('click', () => { view.goTo(it.cfi).catch(console.error); fecharPaineis(false) })
        ul.append(el('li', {}, b))
      }
    }
    $('#busca-status').textContent = total ? `${total} resultado${total > 1 ? 's' : ''}` : 'Nada encontrado.'
  } catch (err) {
    console.error(err)
    $('#busca-status').textContent = 'A busca não funciona neste arquivo.'
  }
})

// ---------- painéis ----------
let painelAberto = null
function abrirPainel(nome) {
  fecharPaineis()
  esconderSelecao()
  painelAberto = nome
  $('#veu').hidden = false
  $('#p-' + nome).hidden = false
  if (nome === 'notas') renderNotas()
  if (nome === 'sumario') setTimeout(() => $('#sumario a.atual')?.scrollIntoView({ block: 'center' }), 50)
  if (nome === 'buscar') setTimeout(() => $('#termo').focus(), 80)
}
function fecharPaineis(limparBusca = true) {
  if (!painelAberto) return false
  $$('.painel').forEach(p => (p.hidden = true))
  $('#veu').hidden = true
  if (painelAberto === 'buscar' && limparBusca) { buscaId++; try { view?.clearSearch() } catch { /* ok */ } }
  painelAberto = null
  return true
}
$$('[data-painel]').forEach(b => b.addEventListener('click', () => abrirPainel(b.dataset.painel)))
$('#btn-buscar').addEventListener('click', () => abrirPainel('buscar'))
$('#veu').addEventListener('click', () => fecharPaineis())
$$('.fechar-painel').forEach(b => b.addEventListener('click', () => fecharPaineis()))

// ---------- barra de progresso ----------
$('#deslizar').addEventListener('change', e => view?.goToFraction(parseFloat(e.target.value)))
$('#deslizar').addEventListener('input', e => { $('#l-pct').textContent = Math.round(e.target.value * 100) + '%' })

$('#btn-voltar').addEventListener('click', () => history.back())
window.addEventListener('popstate', () => {
  if (fecharPaineis()) { history.pushState({ leitor: livroAtual?.id }, ''); return }
  if ($('#leitor').classList.contains('ativa')) fecharLeitor()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') salvarProgressoAgora()
  else if (ajustes.tela && view) ligarTela()
})
window.addEventListener('pagehide', salvarProgressoAgora)

// ---------- ajustes ----------
function atualizarControlesAjustes() {
  $$('[data-tema]').forEach(b => b.classList.toggle('ativa', b.dataset.tema === ajustes.tema))
  $$('[data-fonte]').forEach(b => b.classList.toggle('ativa', b.dataset.fonte === ajustes.fonte))
  $$('[data-espaco]').forEach(b => b.classList.toggle('ativa', Number(b.dataset.espaco) === ajustes.espaco))
  $$('[data-margem]').forEach(b => b.classList.toggle('ativa', Number(b.dataset.margem) === ajustes.margem))
  $$('[data-fluxo]').forEach(b => b.classList.toggle('ativa', b.dataset.fluxo === ajustes.fluxo))
  $$('[data-zoom]').forEach(b => b.classList.toggle('ativa', b.dataset.zoom === ajustes.zoom))
  $('#fonte-val').textContent = ajustes.tamanho + '%'
  $('#opt-justificar').checked = ajustes.justificar
  $('#opt-tela').checked = ajustes.tela
  $('#tts-vel').value = String(ajustes.vel)
}
const mudar = (k, v) => { ajustes[k] = v; salvarAjustes(); aplicarAjustesLeitor() }
$('#p-ajustes').addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.tema) mudar('tema', b.dataset.tema)
  else if (b.dataset.fonte) mudar('fonte', b.dataset.fonte)
  else if (b.dataset.espaco) mudar('espaco', Number(b.dataset.espaco))
  else if (b.dataset.margem) mudar('margem', Number(b.dataset.margem))
  else if (b.dataset.fluxo) mudar('fluxo', b.dataset.fluxo)
  else if (b.dataset.zoom) mudar('zoom', b.dataset.zoom)
  else if (b.id === 'fonte-menos') mudar('tamanho', Math.max(60, ajustes.tamanho - 10))
  else if (b.id === 'fonte-mais') mudar('tamanho', Math.min(250, ajustes.tamanho + 10))
})
$('#opt-justificar').addEventListener('change', e => mudar('justificar', e.target.checked))
$('#opt-tela').addEventListener('change', e => {
  mudar('tela', e.target.checked)
  e.target.checked ? ligarTela() : desligarTela()
})

async function ligarTela() {
  try { wakeLock = await navigator.wakeLock?.request('screen') } catch { /* sem suporte */ }
}
function desligarTela() { try { wakeLock?.release() } catch { /* ok */ } wakeLock = null }

// =====================================================================
// Ouvir (leitura em voz alta pelo próprio aparelho)
// =====================================================================
const tts = { ativo: false, pausado: false, frases: [], i: 0, geracao: 0 }
const voz = () => {
  const vozes = speechSynthesis.getVoices()
  const lang = (view?.language?.canonical || document.documentElement.lang || 'pt-BR').toLowerCase()
  const base = lang.split('-')[0]
  return vozes.find(v => v.lang.toLowerCase() === lang)
    || vozes.find(v => v.lang.toLowerCase().replace('_', '-') === 'pt-br' && base === 'pt')
    || vozes.find(v => v.lang.toLowerCase().startsWith(base))
    || null
}
const ssmlParaTexto = ssml => {
  if (!ssml) return ''
  try { return new DOMParser().parseFromString(ssml, 'application/xml').documentElement.textContent || '' }
  catch { return ssml.replace(/<[^>]+>/g, ' ') }
}
const quebrarFrases = texto => {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  if (!limpo) return []
  const partes = limpo.match(/[^.!?…;:]+[.!?…;:]*["'»”’)]*\s*/g) || [limpo]
  const saida = []
  for (const p of partes) {
    if (p.length <= 220) { saida.push(p); continue }
    for (let i = 0; i < p.length; i += 200) saida.push(p.slice(i, i + 200))
  }
  return saida
}

async function iniciarTTS(cfiInicio) {
  if (!('speechSynthesis' in window)) { aviso('Seu navegador não tem leitura em voz alta.'); return }
  if (!view || view.isFixedLayout && livroAtual?.formato === 'cbz') { aviso('Este livro não tem texto para ler em voz alta.'); return }
  pararTTS()
  tts.ativo = true; tts.pausado = false
  $('#player').hidden = false
  atualizarPlay()
  try {
    await view.initTTS('sentence')
    let ssml
    if (cfiInicio) {
      const { anchor } = view.resolveNavigation(cfiInicio)
      const doc = view.renderer.getContents()[0]?.doc
      ssml = view.tts.from(anchor(doc))
    } else if (view.lastLocation?.range) ssml = view.tts.from(view.lastLocation.range)
    else ssml = view.tts.start()
    falarBloco(ssml)
  } catch (e) {
    console.error(e)
    aviso('Não consegui ler este trecho em voz alta.')
    pararTTS()
  }
}

async function falarBloco(ssml) {
  if (!tts.ativo) return
  if (ssml === undefined || ssml === null) {
    // fim da seção: vai para a próxima
    try {
      await view.renderer.nextSection()
      await new Promise(r => setTimeout(r, 300))
      view.tts = null
      await view.initTTS('sentence')
      ssml = view.tts.start()
      if (!ssml) { pararTTS(); return }
    } catch { pararTTS(); return }
  }
  tts.frases = quebrarFrases(ssmlParaTexto(ssml))
  tts.i = 0
  if (!tts.frases.length) { falarBloco(view.tts.next()); return }
  falarFrase()
}

function falarFrase() {
  if (!tts.ativo || tts.pausado) return
  if (tts.i >= tts.frases.length) { falarBloco(view.tts.next(true)); return }
  const geracao = ++tts.geracao
  const u = new SpeechSynthesisUtterance(tts.frases[tts.i])
  const v = voz()
  if (v) { u.voice = v; u.lang = v.lang } else u.lang = view?.language?.canonical || 'pt-BR'
  u.rate = ajustes.vel
  u.onend = () => { if (geracao !== tts.geracao) return; tts.i++; falarFrase() }
  u.onerror = ev => { if (geracao !== tts.geracao || ev.error === 'interrupted' || ev.error === 'canceled') return; tts.i++; falarFrase() }
  speechSynthesis.speak(u)
}

function pararTTS() {
  tts.ativo = false; tts.geracao++
  try { speechSynthesis.cancel() } catch { /* ok */ }
  $('#player').hidden = true
}
function atualizarPlay() {
  const b = $('#tts-play')
  b.replaceChildren(icone(tts.pausado ? 'play' : 'pausa'))
  b.setAttribute('aria-label', tts.pausado ? 'Continuar' : 'Pausar')
}
$('#btn-ouvir').addEventListener('click', () => { leitor.classList.add('limpo'); tts.ativo ? pararTTS() : iniciarTTS() })
$('#tts-fechar').addEventListener('click', pararTTS)
$('#tts-play').addEventListener('click', () => {
  tts.pausado = !tts.pausado
  tts.geracao++
  speechSynthesis.cancel()
  if (!tts.pausado) falarFrase()
  atualizarPlay()
})
$('#tts-prox').addEventListener('click', () => { tts.geracao++; speechSynthesis.cancel(); tts.pausado = false; atualizarPlay(); falarBloco(view.tts.next(true)) })
$('#tts-ant').addEventListener('click', () => {
  tts.geracao++; speechSynthesis.cancel(); tts.pausado = false; atualizarPlay()
  if (tts.i > 0) { tts.i = 0; falarFrase() } else falarBloco(view.tts.prev(true))
})
$('#tts-vel').addEventListener('change', e => {
  ajustes.vel = Number(e.target.value); salvarAjustes()
  if (tts.ativo && !tts.pausado) { tts.geracao++; speechSynthesis.cancel(); falarFrase() }
})
if ('speechSynthesis' in window) speechSynthesis.getVoices()

// =====================================================================
// Estante: eventos e início
// =====================================================================
$('#filtro').addEventListener('input', renderEstante)
$$('.aba').forEach(b => b.addEventListener('click', () => {
  abaAtual = b.dataset.aba
  $$('.aba').forEach(x => x.classList.toggle('ativa', x === b))
  renderEstante()
}))
$('#btn-importar').addEventListener('click', () => $('#arquivo').click())
$('#arquivo').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) importarArquivos(f) })
$('#btn-sobre').addEventListener('click', () => $('#dlg-sobre').showModal())
$$('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()))

// arrastar arquivos para a janela (computador)
document.addEventListener('dragover', e => e.preventDefault())
document.addEventListener('drop', e => {
  e.preventDefault()
  const f = [...(e.dataTransfer?.files || [])]
  if (f.length) importarArquivos(f)
})

aplicarTemaUI()
atualizarControlesAjustes()
await Promise.all([carregarCatalogo(), carregarLocais()])
renderEstante()

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {})
}

// atalho de depuração para testes
globalThis.lume = { get view() { return view }, abrirLivro, todos }
