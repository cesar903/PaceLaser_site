# PaceLaser

> **Publicado no Netlify:** os corredores abrem a URL pública com qualquer conexão à internet, inclusive 4G ou 5G. O notebook usa sua própria conexão para consultar a fila. O acesso pela mesma rede Wi-Fi vale apenas para o modo local sem publicação.


Formulário para corredores e fila de gravação no notebook que roda o EZCAD. Uma instalação atende a uma corrida por vez.

## Iniciar no Windows em modo local

1. Instale o Node.js 22 ou superior e extraia o ZIP.
2. No PowerShell, abra a pasta extraída e rode `Copy-Item .env.example .env`.
3. Abra o `.env` e troque a senha de operador por uma senha de pelo menos 12 caracteres, sem espaços.
4. Rode `npm start` (ou `npm.cmd start` no PowerShell se a execução de scripts estiver bloqueada).
5. Abra `http://localhost:3000/operador` no notebook. Para os corredores, use o endereço com o IP do notebook que aparece no terminal. No modo local, os celulares e o notebook precisam compartilhar uma rede que permita a comunicação entre os dispositivos. Para acesso pela internet, siga a seção Publicar no Netlify com Supabase. Se o Windows solicitar acesso de rede para o Node, permita na rede privada do evento. A aplicação foi configurada para uso em rede local.

## Operação no evento

O corredor preenche nome, número de peito e tempo. Ele pode digitar apenas os números do tempo. A máscara interpreta os últimos dois dígitos como segundos, os dois anteriores como minutos e os demais como horas. Digitar 4218 mostra 42:18 e digitar 12530 mostra 1:25:30. No painel, use **Novo pedido** para cadastrar por ele ou a busca para localizar nome ou número de peito.

1. Clique em **Laser** ao lado do pedido. Ele passa para **Na bancada** e seus dados são gravados em `data/medalha-atual.txt`.
2. Confira os dados no EZCAD. O botão **Editar** na bancada corrige o pedido e atualiza o mesmo arquivo. **Copiar texto** está disponível caso o modelo precise receber o texto pelo campo de edição.
3. Após a gravação, clique em **Concluir medalha** para liberar o próximo pedido. **Voltar à fila** mantém o pedido pendente.

## Leitura por arquivo no EZCAD2

Cada preparação atualiza `data/medalha-atual.txt` (UTF-16 LE com BOM). Em versões do EZCAD2 compatíveis, configure um objeto com **Variable Text → File → TXT → Read all lines** e selecione o caminho completo desse arquivo depois de preparar o primeiro pedido.

A versão instalada pode ler o texto apenas durante o processamento. Antes de usar esse modo no evento, valide no seu EZCAD com dois pedidos fictícios consecutivos, incluindo nomes acentuados, conforme o procedimento de teste da máquina. Use o fluxo de copiar e colar para conferir o conteúdo no EZCAD antes de marcar.

## Dados de cada corrida

A pasta `data` mantém a fila após reiniciar. O mesmo número de peito é aceito uma vez por corrida. Para iniciar outro evento, encerre o servidor e arquive a pasta `data` com o nome da corrida. O próximo início cria uma fila vazia. O Git ignora os dados da corrida e a senha local.

## Pagamento via Pix

Após enviar o pedido, o corredor vê a chave Pix e pode copiá-la para o aplicativo do banco. A chave inicial é fictícia. Para receber pagamentos, defina `PIX_KEY` no `.env` com uma chave cadastrada no seu banco e reinicie o servidor. O sistema não confirma a transferência.

## Acesso pelo 4G ou 5G

Para que os corredores usem os dados móveis, publique somente o formulário pela porta local 3001. O painel e as rotas de operador ficam na porta 3000. O notebook que roda o PaceLaser e o túnel precisa de internet durante o evento.

Para um teste, inicie o PaceLaser normalmente e rode em outro terminal, com o cloudflared instalado:

```powershell
cloudflared tunnel --url http://127.0.0.1:3001
```

Abra o endereço HTTPS exibido no terminal em um celular com o Wi-Fi desligado. Faça um pedido de teste e confirme que ele aparece no painel. O endereço temporário muda ao iniciar outro túnel. Para imprimir um QR Code reutilizável, configure um Cloudflare Tunnel com hostname fixo apontando para http://127.0.0.1:3001. Evite encaminhar a porta do painel.

## Publicar no Netlify com Supabase

O formulário público e a API ficam no Netlify. A fila online é armazenada no Supabase. O painel continua rodando no notebook do laser e grava o TXT local quando você clica em **Laser**. O notebook consulta o Netlify por HTTPS e pode usar a internet do evento ou os dados móveis. O formulário público continua recebendo pedidos quando o notebook está desligado.

### 1. Criar o banco

No Supabase, crie um projeto e abra **SQL Editor**. Execute o conteúdo de `supabase/schema.sql`. Anote a URL do projeto e crie uma chave **Secret** (prefixo `sb_secret_`) em **Settings → API Keys**. A tabela começa com a fila vazia. Pedidos do modo local ficam no arquivo do notebook.

### 2. Conectar o GitHub ao Netlify

Suba o conteúdo da pasta `PaceLaser` ao GitHub, com `netlify.toml` na raiz do repositório. Se o repositório tiver uma pasta externa, indique `PaceLaser` como base directory no Netlify.

No Netlify, importe o repositório do GitHub. O arquivo `netlify.toml` configura `npm run build`, publicação de `dist` e a função que atende a API. Na configuração de variáveis de ambiente, inclua:

| Nome | Valor |
| --- | --- |
| `SUPABASE_URL` | URL do projeto Supabase, por exemplo `https://projeto.supabase.co` |
| `SUPABASE_SECRET_KEY` | Chave Secret do Supabase |
| `CLOUD_API_TOKEN` | Segredo exclusivo com no mínimo 32 caracteres, compartilhado com o notebook |
| `PIX_KEY` | Chave Pix cadastrada para a confirmação do pedido |

Deixe as variáveis disponíveis para **Functions** e faça o deploy após salvá-las. Para gerar um token no seu terminal: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Guarde o valor fora do Git. A chave do Supabase fica apenas no Netlify.

### 3. Conectar o notebook do EZCAD

No `.env` local, mantenha sua senha de operador e preencha:

```dotenv
CLOUD_SITE_URL=https://seu-site.netlify.app
CLOUD_API_TOKEN=mesmo-token-configurado-no-netlify
```

Reinicie com `npm start` e abra `http://localhost:3000/operador`. Faça um pedido pelo link do Netlify e confira se aparece no painel. Clique em **Laser** e confira o arquivo `data/medalha-atual.txt` no notebook. Se precisar repetir a gravação do arquivo, use **Reenviar ao EZCAD** na bancada. O QR Code deve apontar para a página inicial do Netlify.

A fila online atende a uma corrida por vez. O número de peito é único na fila. Para usar outra corrida com numeração repetida, arquive os dados do evento anterior e reinicie a fila no Supabase antes de abrir novos pedidos. Para usar novamente a fila local, deixe `CLOUD_SITE_URL` vazia e reinicie o servidor.

## Abrir no Windows com dois cliques

Execute `PaceLaser.exe` na pasta do projeto. O aplicativo inicia o servidor em segundo plano e abre o painel no navegador. Se o servidor do PaceLaser já estiver em execução na porta configurada, o aplicativo usa essa instância. O Node.js 22 ou superior precisa estar instalado no notebook, e o executável usa o `.env` que fica ao lado dele.

Mantenha a janela do PaceLaser Desktop aberta enquanto estiver operando. Fechar a janela encerra o servidor iniciado por ela. O launcher usa o mesmo painel e os mesmos caminhos de arquivo do modo `npm start`.

### Atualizar uma instalação existente para incluir a distância

Antes de publicar a versão com a distância, execute novamente `supabase/schema.sql` no SQL Editor. O script adiciona a coluna `distance` sem apagar os pedidos anteriores. Depois, envie a atualização ao GitHub, publique no Netlify e reinicie o PaceLaser Desktop. Pedidos anteriores continuam na fila e recebem uma distância quando você os edita.

### Modelo da medalha e nome opcional

O corredor pode desmarcar **Gravar o nome na medalha**. Com nome, a primeira linha é o nome e a segunda traz a distância e o tempo, como `10k 22:20`. Sem nome, a gravação fica em uma única linha. O número de peito identifica o pedido na fila.

Em uma instalação existente, execute novamente `supabase/schema.sql` antes de publicar esta versão para permitir pedidos sem nome. Para preparar pedidos antigos sem distância, preencha esse dado em **Editar**.
