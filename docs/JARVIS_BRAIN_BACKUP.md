# Backup manual da memória Jarvis

A memória principal permanece no D1 do Lastro. O Google Drive é apenas uma cópia complementar e a leitura/escrita no D1 não depende dele.

## Exportar

Com sessão autenticada no Lastro, abra `GET /api/jarvis/brain/backup`. O navegador baixa `jarvis-brain-backup.json` com registros, estado e versão. A resposta não inclui tokens OAuth nem vínculos/IDs do Drive; é privada e `no-store`.

Guarde o arquivo em local privado e protegido. Ele contém texto das memórias do proprietário.

## Importar

Envie o arquivo exportado como JSON em `POST /api/jarvis/brain/backup`, com sessão autenticada e `Content-Type: application/json`. O formato aceito é `jarvis-brain-backup/v1`, até 256 memórias e 2 MiB. O sistema valida cada ID, estado, versão, data e corpo antes de escrever.

A importação é somente aditiva. IDs existentes com conteúdo e estado iguais são ignorados. Um ID com conteúdo diferente, arquivo inválido ou limite excedido bloqueia a importação antes de qualquer escrita. Memórias importadas ficam locais no D1 (`sync=local`, sem vínculo ao Drive); elas podem ser sincronizadas manualmente depois, se a integração estiver habilitada.

O endpoint conta bytes e uma solicitação no orçamento diário já existente da memória. Se o orçamento diário estiver esgotado, aguarde a renovação antes de importar. Nenhum dado existente é apagado ou sobrescrito.
