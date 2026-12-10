# Lume

Leitor de livros para celular (app web). Abre EPUB, PDF, MOBI, AZW3, FB2, CBZ e TXT.

- `index.html`: estante e leitor.
- `admin.html`: envio de livros. Usa um token do GitHub (Contents: read and write só neste repositório) e grava os arquivos em `livros/`, as capas em `capas/` e a lista em `catalogo.json`.
- `foliate/`: motor de leitura [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT).

Progresso, destaques, notas e marcadores ficam no próprio aparelho.
