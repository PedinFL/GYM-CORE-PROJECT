# GYM CORE v3 — login + busca de alimentos

Novidade da v3: na tela **Nutrição**, ao digitar o nome do alimento,
aparecem sugestões (autocompletar) de duas fontes:

- **Base local (offline)** — 46 alimentos brasileiros comuns, valores
  de referência por 100 g (aprox. tabela TACO).
- **Open Food Facts (online, opcional)** — produtos industrializados,
  consultados pelo servidor na rota `GET /api/alimentos/busca`
  (exige login). Só o termo digitado é enviado; nenhum dado do usuário
  sai do computador. Sem internet, a base local continua funcionando.

Ao escolher uma sugestão, calorias e macros são preenchidos pela
quantidade em gramas e recalculados se a quantidade mudar. Os valores
continuam editáveis — confira sempre o rótulo do produto.

**Para atualizar da v2.1:** pare o servidor, faça cópia do `gymcore.db`,
descompacte esta versão numa pasta nova, copie o `gymcore.db` para
dentro dela (ao lado do `server.js`) e rode `node server.js`.
Nenhuma tabela nova: seus dados e contas continuam iguais.

---

# GYM CORE v2 — login com níveis de acesso

Versão com **cadastro e login (e-mail e senha)** e três papéis:

- **Aluno** — usa o sistema normalmente (perfil, treinos, checkpoint,
  evolução, nutrição, biblioteca) e só enxerga os próprios dados.
- **Personal** — além da própria área, tem a tela **Meus alunos**:
  acompanha (somente leitura) os alunos vinculados, com resumo de
  nutrição do dia, última evolução, treinos e checkpoints.
  No plano gratuito, pode vincular **até 4 alunos** (limite aplicado
  no servidor).
- **Admin** — tela **Usuários** com a lista de contas. Admin não se
  cadastra pela tela; é criado pela linha de comando (ver abaixo).

Continua sem dependências: só Node.js nativo (`node:http`, `node:sqlite`,
`node:crypto`). Requer Node.js 22.5+ (LTS atual).

## Como atualizar a partir da v1 (mantendo seus dados)

1. Pare o servidor da v1 (feche a janela / `Ctrl+C`).
2. Faça uma cópia de segurança do arquivo **`gymcore.db`** da v1.
3. Descompacte `gym-core-v2-login.zip` numa pasta nova.
4. **Copie o `gymcore.db` da v1 para dentro da pasta nova**, ao lado do
   `server.js` da v2.
5. Inicie com `node server.js` (ou `iniciar.bat`) e abra
   http://localhost:3000
6. **Crie a primeira conta** na tela de cadastro. Importante: os dados
   que já existiam no banco da v1 (sem dono) são atribuídos
   automaticamente a essa primeira conta. Então cadastre-se primeiro
   com a sua conta de dono dos dados antigos.
7. Pronto: suas telas e dados continuam lá, agora atrás de login.

A migração das tabelas é automática na primeira execução da v2 e não
apaga nada. Se algo der errado, volte o `gymcore.db` da cópia de
segurança e rode a v1 de novo.

## Como rodar do zero

1. Instale o Node.js LTS: https://nodejs.org/pt-br/download
2. Descompacte o ZIP.
3. `node server.js` na pasta (ou dois cliques em `iniciar.bat`).
   Se o Windows bloquear o `.bat` baixado da internet, rode pelo
   terminal: abra a pasta, clique na barra de endereço, digite `cmd`,
   Enter, e depois `node server.js`.
4. Abra http://localhost:3000 e crie sua conta.

## Fluxos de vínculo personal × aluno

Duas formas, as duas respeitando o limite de 4 alunos grátis:

- **Aluno se cadastra sozinho** e mostra ao personal o **código de
  vínculo** que aparece no menu lateral dele. O personal digita esse
  código em **Meus alunos → Vincular aluno pelo código**.
- **Personal cadastra o aluno** em **Meus alunos → Cadastrar novo
  aluno**, com uma senha temporária que ele passa ao aluno.

## Criar o administrador

Admin não é criado pela tela (de propósito). No terminal, na pasta do
projeto:

```
set GYMCORE_ADMIN_SENHA=sua-senha-forte
node server.js --criar-admin voce@email.com "Seu Nome"
```

(No PowerShell: `$env:GYMCORE_ADMIN_SENHA="sua-senha-forte"` antes do
comando.) Se o e-mail já tiver conta, ela é promovida a admin e a
senha é atualizada. Depois é só entrar normalmente pela tela de login.

## Estrutura e banco

```
gym-core-v2-login/
├── server.js        Servidor + API + login + migração automática
├── iniciar.bat      Atalho Windows (opcional)
├── gymcore.db       Banco SQLite (criado na 1ª execução; não vem no ZIP)
├── README.md
├── .gitignore       Não versionar banco/backups/segredos
└── public/
    ├── index.html   Telas + tela de acesso + Meus alunos + Usuários
    ├── style.css
    ├── script.js    Lógica original das telas
    ├── api.js       Camada de dados (só carrega após login)
    ├── auth.js      Login/cadastro, sessão, Meus alunos, Usuários
    └── assets/
```

Tabelas: `usuarios` (papel, `senha_hash`, `codigo_vinculo`), `sessoes`
(hash do token, expiração), `vinculos_personal_aluno`, e as de dados
(`perfil`, `metas_nutricao`, `treinos`, `checkpoints`, `evolucao`,
`exercicios_biblioteca`, `nutricao_registros`) — todas com `usuario_id`
do dono; a autorização é conferida no servidor em toda rota.

## API (resumo)

| Rota | Quem pode |
|---|---|
| `POST /api/auth/cadastro` · `POST /api/auth/login` | Público (aluno/personal) |
| `GET /api/auth/eu` · `POST /api/auth/logout` | Logado |
| `GET /api/estado`, `/api/colecoes/*`, CRUDs, `/api/backup` | Logado, só os próprios dados |
| `GET/POST /api/personal/alunos`, `POST /api/personal/vincular`, `GET /api/personal/alunos/<id>/estado` | Personal (alunos vinculados) |
| `GET /api/admin/usuarios` | Admin |

## Segurança — o que já está protegido

- **Senhas** com hash forte `scrypt` e salt único por usuário
  (comparação em tempo constante). Senha nunca é guardada nem
  registrada em texto puro.
- **Sessão** com token aleatório de 32 bytes; no banco fica só o
  **hash** do token. Cookie `HttpOnly` + `SameSite=Lax` (e `Secure`
  quando atrás de HTTPS), expiração de 7 dias e logout que invalida
  a sessão no servidor.
- **Autorização no servidor**: o dono dos dados vem sempre da sessão,
  nunca de um `usuario_id` mandado pelo navegador. Aluno não acessa
  dados de outro aluno; personal só lê alunos vinculados.
- **Limite de 4 alunos** aplicado no servidor, não só na tela.
- **Rate limit de login**: 5 falhas bloqueiam novas tentativas por
  15 minutos (por IP + e-mail). Erro de login é genérico e não revela
  se o e-mail existe.
- **CSRF**: escritas da API exigem um header customizado
  (`X-GymCore-Cliente`), combinado ao cookie `SameSite=Lax`.
- Proteções herdadas da v1: servidor só em `127.0.0.1`, prepared
  statements em todo SQL, validação e limite de tamanho dos dados,
  headers de segurança, bloqueio de path traversal, banco e código do
  servidor nunca servidos pelo navegador, erros sem detalhe interno.
- Sem segredos no código; `.gitignore` exclui `*.db`, backups e `.env`.

## O que ainda falta antes de publicar na internet

Esta versão é para **uso local/desenvolvimento**. Antes de colocar
personal e alunos reais num servidor público:

1. **HTTPS** em tudo (proxy reverso com certificado, ex.: Caddy/Nginx)
   e `COOKIE_SECURE=1`.
2. **Recuperação de senha** por e-mail e confirmação de e-mail no
   cadastro; troca de senha pelo próprio usuário.
3. **LGPD**: consentimento, finalidade, exportação e exclusão dos
   dados do aluno; dados de saúde/alimentação são sensíveis.
4. **Backup automático** do banco fora do servidor e teste de
   restauração.
5. Trocar o SQLite por um banco de servidor (ex.: PostgreSQL) quando
   houver muitos usuários simultâneos, e revisar limites/planos pagos
   (o limite de 4 alunos hoje é fixo no código).
6. Manter Node.js e sistema operacional atualizados.

## Limitações honestas desta versão

- Sem recuperação/troca de senha pela tela (admin redefine pela linha
  de comando).
- Personal acompanha em **somente leitura**; ainda não edita treino ou
  metas do aluno.
- Sem planos pagos/propagandas ainda — só o limite gratuito de 4 alunos.
- Sessões e rate limit são locais ao servidor (adequado ao uso atual).
