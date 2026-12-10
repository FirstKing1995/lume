// Livros abertos do próprio aparelho ficam no IndexedDB.
const NOME = 'lume', VERSAO = 1

const abrir = () => new Promise((ok, erro) => {
  const r = indexedDB.open(NOME, VERSAO)
  r.onupgradeneeded = () => {
    const db = r.result
    if (!db.objectStoreNames.contains('livros')) db.createObjectStore('livros', { keyPath: 'id' })
  }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => erro(r.error)
})

const tx = async (modo, fn) => {
  const db = await abrir()
  return new Promise((ok, erro) => {
    const t = db.transaction('livros', modo)
    const req = fn(t.objectStore('livros'))
    t.oncomplete = () => ok(req?.result)
    t.onerror = () => erro(t.error)
    t.onabort = () => erro(t.error)
  })
}

export const db = {
  listar: () => tx('readonly', s => s.getAll()),
  pegar: id => tx('readonly', s => s.get(id)),
  salvar: livro => tx('readwrite', s => s.put(livro)),
  remover: id => tx('readwrite', s => s.delete(id)),
}
