// Utilidades compartilhadas entre o leitor e o admin.

export const $ = (s, el = document) => el.querySelector(s)
export const $$ = (s, el = document) => [...el.querySelectorAll(s)]

export const el = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'class') e.className = v
    else if (k === 'text') e.textContent = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else e.setAttribute(k, v === true ? '' : v)
  }
  for (const f of filhos.flat()) if (f != null) e.append(f)
  return e
}

export const icone = nome => {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'ic')
  const use = document.createElementNS(ns, 'use')
  use.setAttribute('href', '#i-' + nome)
  svg.append(use)
  return svg
}

let tAviso
export const aviso = (msg, ms = 2600) => {
  const a = $('#aviso')
  if (!a) return
  a.textContent = msg
  a.classList.add('mostra')
  clearTimeout(tAviso)
  tAviso = setTimeout(() => a.classList.remove('mostra'), ms)
}

// localStorage com prefixo (o domínio github.io é dividido com outros sites)
const P = 'lume.'
export const guarda = {
  ler(chave, padrao = null) {
    try { const v = localStorage.getItem(P + chave); return v == null ? padrao : JSON.parse(v) }
    catch { return padrao }
  },
  gravar(chave, valor) {
    try { localStorage.setItem(P + chave, JSON.stringify(valor)) } catch { /* cheio */ }
  },
  apagar(chave) { localStorage.removeItem(P + chave) },
}

// Metadados do foliate podem vir como string, objeto por idioma ou lista
export const textoIdioma = x => {
  if (!x) return ''
  if (typeof x === 'string') return x
  const k = Object.keys(x)
  return x[k[0]] ?? ''
}
const umContribuidor = c => typeof c === 'string' ? c : textoIdioma(c?.name)
export const autores = c => Array.isArray(c)
  ? c.map(umContribuidor).filter(Boolean).join(', ')
  : umContribuidor(c)

export const formatoDe = nome => {
  const n = nome.toLowerCase()
  if (n.endsWith('.fb2.zip')) return 'fbz'
  return (n.match(/\.([a-z0-9]+)$/)?.[1] ?? '').replace('prc', 'mobi')
}

export const FORMATOS = ['epub', 'pdf', 'mobi', 'azw', 'azw3', 'fb2', 'fbz', 'cbz', 'txt']

export const tamanhoLegivel = b => b > 1048576
  ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB'
  : Math.max(1, Math.round(b / 1024)) + ' KB'

export const slug = s => (s || 'livro')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  .slice(0, 60) || 'livro'

// Cor de capa gerada a partir do título
export const corDe = s => {
  let h = 0
  for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) >>> 0
  const tons = ['#6d3b23', '#2f4a3a', '#2c3e5c', '#5a2f45', '#4a4032', '#7a4a1e', '#34495e', '#3d2f5a']
  return tons[h % tons.length]
}

// ---------- TXT para FB2 (o foliate não abre TXT direto) ----------
const escXml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const decodificar = buf => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) }
  catch { return new TextDecoder('windows-1252').decode(buf) }
}

export const txtParaFb2 = async (arquivo, titulo) => {
  const texto = decodificar(await arquivo.arrayBuffer()).replace(/\r\n?/g, '\n')
  const titulo_ = titulo || arquivo.name.replace(/\.txt$/i, '')
  const ehCabecalho = l => l.length < 80 && /^(cap[ií]tulo|chapter|parte|part|livro|pr[oó]logo|ep[ií]logo|pref[aá]cio|introdu[cç][aã]o)\b/i.test(l.trim())
  // parágrafos: blocos separados por linha em branco; se não houver, cada linha
  let blocos = texto.split(/\n\s*\n/)
  if (blocos.length < 3) blocos = texto.split('\n')
  const secoes = []
  let atual = { titulo: null, ps: [] }
  for (const b of blocos) {
    const t = b.replace(/\s*\n\s*/g, ' ').trim()
    if (!t) continue
    if (ehCabecalho(t)) {
      if (atual.ps.length || atual.titulo) secoes.push(atual)
      atual = { titulo: t, ps: [] }
    } else atual.ps.push(t)
  }
  secoes.push(atual)
  // sem capítulos: divide em blocos de ~60 parágrafos para não pesar
  let final = secoes
  if (secoes.length === 1 && secoes[0].ps.length > 80) {
    final = []
    for (let i = 0; i < secoes[0].ps.length; i += 60)
      final.push({ titulo: `Parte ${final.length + 1}`, ps: secoes[0].ps.slice(i, i + 60) })
  }
  const corpo = final.map(s => `<section>${s.titulo ? `<title><p>${escXml(s.titulo)}</p></title>` : ''}${s.ps.map(p => `<p>${escXml(p)}</p>`).join('')}</section>`).join('')
  const xml = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>${escXml(titulo_)}</book-title><lang>pt</lang></title-info></description><body>${corpo}</body></FictionBook>`
  return new File([xml], titulo_.replace(/[^\w\-]+/g, '_') + '.fb2', { type: 'application/x-fictionbook+xml' })
}

// Prepara qualquer arquivo para o foliate
export const prepararArquivo = async (arquivo, titulo) =>
  formatoDe(arquivo.name) === 'txt' ? txtParaFb2(arquivo, titulo) : arquivo

// Lê título, autor e capa de um arquivo de livro
export const lerMetadados = async arquivo => {
  const { makeBook } = await import('../foliate/view.js')
  const livro = await makeBook(await prepararArquivo(arquivo))
  const titulo = textoIdioma(livro.metadata?.title) || arquivo.name.replace(/\.[^.]+$/, '')
  const autor = autores(livro.metadata?.author)
  let capa = null
  try { capa = await livro.getCover?.() } catch { /* sem capa */ }
  try { livro.destroy?.() } catch { /* ok */ }
  return { titulo, autor, capa }
}

// Reduz a capa para JPEG leve
export const reduzirCapa = async (blob, largura = 360) => {
  if (!blob) return null
  try {
    const bmp = await createImageBitmap(blob)
    const esc = Math.min(1, largura / bmp.width)
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * esc)
    c.height = Math.round(bmp.height * esc)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82))
  } catch { return null }
}
