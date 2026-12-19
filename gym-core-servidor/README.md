# GYM CORE — versão com banco de dados e servidor local

Esta é a versão do GYM CORE que grava os dados num **banco de dados SQLite**
(arquivo `gymcore.db`) em vez do `localStorage` do navegador. As telas são as
mesmas; por baixo, um servidor local em Node.js serve o site e uma API que
lê/grava no banco.

Não precisa instalar nenhuma biblioteca: o servidor usa só módulos nativos
do Node.js (`node:http` e `node:sqlite`).

## Como rodar no Windows (passo a passo)

1. **Instale o Node.js** (versão 22 ou mais nova, a "LTS"):
   https://nodejs.org/pt-br/download — baixe o instalador para Windows e
   avance com as opções padrão.
   Para conferir se instalou, abra o Prompt de Comando e digite:
   ```
   node --version
   ```
   Deve aparecer algo como `v22.x.x` ou `v24.x.x`.
2. **Descompacte** o arquivo `gym-core-com-banco.zip` numa pasta sua,
   por exemplo `Documentos\GYM CORE`.
3. **Inicie o servidor**: dê dois cliques em **`iniciar.bat`**
   (ou abra o Prompt de Comando dentro da pasta e rode `node server.js`).
   Uma janela preta vai abrir mostrando que o GYM CORE está rodando.
   **Deixe essa janela aberta** enquanto usa o sistema.
4. **Abra o navegador** em: http://localhost:3000
5. Para **parar**, feche a janela preta ou aperte `Ctrl+C` nela.

Na primeira execução o arquivo `gymcore.db` é criado automaticamente na
mesma pasta do `server.js`. É nele que ficam todos os dados.

> **Vindo da versão antiga?** Se você já usava o GYM CORE no mesmo navegador
> (dados no `localStorage`) e o banco novo estiver vazio, o sistema migra
> seus dados antigos automaticamente na primeira abertura. Também continua
> valendo o backup em JSON: em **Meu perfil → Exportar/Importar backup**,
> o arquivo gerado na versão antiga pode ser importado nesta, e vice-versa.

## Backup dos dados

- **Jeito mais simples:** com o servidor parado, copie o arquivo
  `gymcore.db` para outro lugar (pendrive, nuvem etc.). Para restaurar,
  coloque a cópia de volta na pasta com o mesmo nome.
- **Pelo sistema:** em Meu perfil, "Exportar backup" baixa um JSON com
  todos os dados; "Importar backup" restaura a partir dele.

## Estrutura do projeto

```
gym-core-com-banco/
├── server.js        Servidor + API + criação do banco (Node nativo)
├── iniciar.bat      Atalho para iniciar no Windows (dois cliques)
├── gymcore.db       Banco SQLite (criado na 1ª execução; não vem no ZIP)
├── README.md        Este arquivo
├── .gitignore       Impede versionar o banco e backups
└── public/          Frontend (suas telas, sem mudança visual)
    ├── index.html
    ├── style.css
    ├── script.js    Sua lógica, com a camada de dados trocada no final
    ├── api.js       Nova camada: cache + sincronização com a API
    └── assets/
```

## Banco de dados (tabelas)

| Tabela | O que guarda |
|---|---|
| `perfil` | Ficha única do Meu perfil |
| `treinos` | Exercícios da rotina (divisão, grupo, séries, repetições, carga) |
| `checkpoints` | Rotina diária (sono, água, energia, treino do dia) |
| `evolucao` | Medidas corporais (peso, peitoral, cintura, braço, coxa) |
| `exercicios_biblioteca` | Exercícios cadastrados na Biblioteca |
| `metas_nutricao` | Metas diárias de calorias e macros |
| `nutricao_registros` | Alimentos registrados por data/refeição |
| `usuarios` | **Preparação** para a nova fase: papel `aluno`/`personal`/`admin`, campo `senha_hash` |
| `vinculos_personal_aluno` | **Preparação**: qual personal acompanha qual aluno |

As tabelas de dados já têm coluna `usuario_id` (ainda vazia) para, na nova
fase, cada registro pertencer a um aluno. **Atenção:** login/autenticação
ainda **não** está implementado — as tabelas `usuarios` e
`vinculos_personal_aluno` são só a preparação da estrutura. Quando o login
for feito, a senha deve ser guardada **apenas como hash** (ex.: bcrypt ou
argon2) no campo `senha_hash`, nunca em texto puro.

## API (resumo)

| Método e rota | O que faz |
|---|---|
| `GET /api/saude` | Diz se o servidor está no ar |
| `GET /api/estado` | Todos os dados no formato que o frontend usa |
| `PUT /api/colecoes/<chave>` | Substitui uma coleção (usado pelo frontend ao salvar) |
| `GET/PUT /api/perfil` | Lê/grava o perfil |
| `GET/PUT /api/nutricao/metas` | Lê/grava as metas de nutrição |
| `GET/POST /api/treinos` · `PUT/DELETE /api/treinos/<id>` | CRUD de treinos |
| `GET/POST /api/checkpoints` · `PUT/DELETE /api/checkpoints/<id>` | CRUD de checkpoints |
| `GET/POST /api/evolucao` · `PUT/DELETE /api/evolucao/<id>` | CRUD de evolução |
| `GET/POST /api/exercicios` · `PUT/DELETE /api/exercicios/<id>` | CRUD da biblioteca |
| `GET/POST /api/nutricao` · `PUT/DELETE /api/nutricao/<id>` | CRUD de alimentos |
| `GET /api/backup` · `POST /api/backup` | Exporta/importa o backup JSON do sistema |

## Segurança

Esta versão foi feita para **uso local, no seu próprio computador**:

- O servidor escuta **somente em `127.0.0.1`** (o próprio computador).
  Ele não fica visível para outros aparelhos da sua rede Wi-Fi, a menos
  que você mude a variável `HOST` de propósito — o servidor avisa no
  console se isso acontecer.
- **Não exponha esta versão na internet** (não abra a porta 3000 no
  roteador, não coloque num servidor público como está). Ainda não há
  login: quem alcança a página alcança os dados.
- Todas as consultas SQL usam **prepared statements** (valores sempre
  como parâmetros, nunca concatenados no texto da consulta).
- A API valida os dados recebidos: limite de tamanho (5 MB), só aceita
  JSON nas escritas, rejeita campos inesperados e tipos errados.
- Arquivos estáticos só são servidos de dentro da pasta `public/`, com
  proteção contra path traversal; o banco `gymcore.db`, o `server.js` e
  arquivos ocultos **nunca** são entregues pelo navegador.
- Respostas levam headers de segurança (`Content-Security-Policy`,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) e
  erros internos não vazam detalhes para o cliente.
- Não há senhas nem segredos no código. O `.gitignore` já exclui o
  banco (`*.db`) e backups para você não subir dados pessoais ao GitHub.

### Antes de publicar na internet (nova fase)

Quando o sistema for para a nuvem, com personal e alunos, é preciso,
no mínimo:

1. **HTTPS** em tudo (certificado TLS), nunca HTTP puro.
2. **Autenticação** de verdade: senhas com hash forte (bcrypt/argon2),
   sessões ou tokens seguros, recuperação de senha.
3. **Autorização por papel**: aluno só vê os próprios dados; personal só
   vê os alunos vinculados a ele — conferido no servidor em toda rota,
   nunca confiando no que o navegador manda.
4. **LGPD**: dados de saúde e alimentação são sensíveis — consentimento
   claro, finalidade definida, exportação e exclusão dos dados do aluno.
5. **Backup automático** do banco fora do servidor, e atualizações de
   segurança do Node.js e do sistema operacional em dia.

## Próximos passos sugeridos

1. Subir esta mesma estrutura para a nuvem (ex.: um servidor com Node.js
   e o banco migrado para PostgreSQL) quando começar a fase multiusuário.
2. Implementar login e papéis (aluno/personal) usando as tabelas já
   preparadas.
3. Automatizar a nutrição: busca de alimentos (tabela TACO), código de
   barras (Open Food Facts) e, depois, registro por foto.
