/* GYM CORE v3 — servidor local sem dependências (Node nativo).
   Login e-mail/senha; papéis aluno, personal, admin.
   Rodar: node server.js
   Admin: GYMCORE_ADMIN_SENHA="..." node server.js --criar-admin email "Nome" */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "public");
const DB_PATH = process.env.GYMCORE_DB || path.join(__dirname, "gymcore.db");
const LIMITE_ALUNOS_GRATIS = 4;
const SESSAO_DIAS = 7;
const COOKIE_SESSAO = "gymcore_sessao";
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
 id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, email TEXT UNIQUE,
 senha_hash TEXT, papel TEXT NOT NULL DEFAULT 'aluno'
 CHECK (papel IN ('aluno','personal','admin')), codigo_vinculo TEXT UNIQUE,
 criado_em TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessoes (
 token_hash TEXT PRIMARY KEY,
 usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
 expira_em TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS vinculos_personal_aluno (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 personal_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
 aluno_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
 ativo INTEGER NOT NULL DEFAULT 1,
 criado_em TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE (personal_id, aluno_id));`);
function garantirColuna(tabela, coluna, definicao) {
  const cols = db.prepare(`PRAGMA table_info(${tabela})`).all();
  if (!cols.some(c => c.name === coluna))
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
}
garantirColuna("usuarios", "codigo_vinculo", "TEXT");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_codigo ON usuarios(codigo_vinculo) WHERE codigo_vinculo IS NOT NULL");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email) WHERE email IS NOT NULL");
const ESQUEMAS_V2 = {
 perfil: `CREATE TABLE perfil (usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  nome TEXT, idade TEXT, sexo TEXT, altura TEXT, peso TEXT, tempo_treino TEXT, objetivo TEXT,
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')))`,
 metas_nutricao: `CREATE TABLE metas_nutricao (usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  calorias REAL NOT NULL DEFAULT 0, proteinas REAL NOT NULL DEFAULT 0,
  carboidratos REAL NOT NULL DEFAULT 0, gorduras REAL NOT NULL DEFAULT 0)`,
 treinos: `CREATE TABLE treinos (usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  id INTEGER NOT NULL, divisao TEXT NOT NULL, grupo TEXT NOT NULL, exercicio TEXT NOT NULL,
  series REAL NOT NULL DEFAULT 0, repeticoes REAL NOT NULL DEFAULT 0, carga REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (usuario_id, id))`,
 checkpoints: `CREATE TABLE checkpoints (usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  id INTEGER NOT NULL, data TEXT NOT NULL, sono REAL NOT NULL DEFAULT 0, agua REAL NOT NULL DEFAULT 0,
  energia TEXT, treinamento TEXT, observacoes TEXT NOT NULL DEFAULT '', PRIMARY KEY (usuario_id, id))`,
 evolucao: `CREATE TABLE evolucao (usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  id INTEGER NOT NULL, data TEXT NOT NULL, peso REAL NOT NULL DEFAULT 0, peitoral REAL, cintura REAL,
  braco REAL, coxa REAL, observacoes TEXT NOT NULL DEFAULT '', PRIMARY KEY (usuario_id, id))`,
 exercicios_biblioteca: `CREATE TABLE exercicios_biblioteca (usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  id INTEGER NOT NULL, nome TEXT NOT NULL, grupo TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (usuario_id, id))`,
 nutricao_registros: `CREATE TABLE nutricao_registros (usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  id INTEGER NOT NULL, data TEXT NOT NULL, refeicao TEXT NOT NULL, alimento TEXT NOT NULL DEFAULT '',
  quantidade REAL NOT NULL DEFAULT 0, calorias REAL NOT NULL DEFAULT 0, proteinas REAL NOT NULL DEFAULT 0,
  carboidratos REAL NOT NULL DEFAULT 0, gorduras REAL NOT NULL DEFAULT 0, PRIMARY KEY (usuario_id, id))`
};
function sqlDaTabela(t) {
  const l = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t);
  return l ? l.sql : null;
}
function migrarTabela(tabela, colunasComuns) {
  const sqlAtual = sqlDaTabela(tabela);
  if (!sqlAtual) { db.exec(ESQUEMAS_V2[tabela]); return; }
  const jaV2 = (tabela === "perfil" || tabela === "metas_nutricao")
    ? /usuario_id\s+INTEGER\s+PRIMARY\s+KEY/i.test(sqlAtual)
    : /PRIMARY\s+KEY\s*\(\s*usuario_id\s*,\s*id\s*\)/i.test(sqlAtual);
  if (jaV2) return;
  const antiga = tabela + "_v1_migracao";
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    db.exec("BEGIN");
    db.exec(`ALTER TABLE ${tabela} RENAME TO ${antiga}`);
    db.exec(ESQUEMAS_V2[tabela]);
    const colsAntigas = db.prepare(`PRAGMA table_info(${antiga})`).all().map(c => c.name);
    const comuns = colunasComuns.filter(c => colsAntigas.includes(c));
    const destino = ["usuario_id", ...comuns];
    const origem = [colsAntigas.includes("usuario_id") ? "usuario_id" : "NULL", ...comuns];
    db.exec(`INSERT OR IGNORE INTO ${tabela} (${destino.join(",")}) SELECT ${origem.join(",")} FROM ${antiga}`);
    db.exec(`DROP TABLE ${antiga}`);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  finally { db.exec("PRAGMA foreign_keys = ON"); }
}
migrarTabela("perfil", ["nome","idade","sexo","altura","peso","tempo_treino","objetivo"]);
migrarTabela("metas_nutricao", ["calorias","proteinas","carboidratos","gorduras"]);
migrarTabela("treinos", ["id","divisao","grupo","exercicio","series","repeticoes","carga"]);
migrarTabela("checkpoints", ["id","data","sono","agua","energia","treinamento","observacoes"]);
migrarTabela("evolucao", ["id","data","peso","peitoral","cintura","braco","coxa","observacoes"]);
migrarTabela("exercicios_biblioteca", ["id","nome","grupo","descricao"]);
migrarTabela("nutricao_registros", ["id","data","refeicao","alimento","quantidade","calorias","proteinas","carboidratos","gorduras"]);
function gerarHashSenha(senha) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(senha, salt, 64, { N: 16384, r: 8, p: 1 }, (erro, chave) => {
      if (erro) return reject(erro);
      resolve(["scrypt",16384,8,1,salt.toString("base64"),chave.toString("base64")].join("$"));
    });
  });
}
function conferirSenha(senha, armazenado) {
  return new Promise(resolve => {
    if (!armazenado || typeof armazenado !== "string") return resolve(false);
    const p = armazenado.split("$");
    if (p.length !== 6 || p[0] !== "scrypt") return resolve(false);
    const esperado = Buffer.from(p[5], "base64");
    crypto.scrypt(senha, Buffer.from(p[4], "base64"), esperado.length,
      { N: Number(p[1]), r: Number(p[2]), p: Number(p[3]) }, (erro, chave) => {
        if (erro || chave.length !== esperado.length) return resolve(false);
        resolve(crypto.timingSafeEqual(chave, esperado));
      });
  });
}
const hashToken = t => crypto.createHash("sha256").update(t).digest("hex");
function criarSessao(usuarioId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expira = new Date(Date.now() + SESSAO_DIAS * 86400000);
  db.prepare("INSERT INTO sessoes (token_hash, usuario_id, expira_em) VALUES (?,?,?)")
    .run(hashToken(token), usuarioId, expira.toISOString());
  return token;
}
function lerCookie(req, nome) {
  for (const parte of (req.headers.cookie || "").split(";")) {
    const [chave, ...resto] = parte.trim().split("=");
    if (chave === nome) return decodeURIComponent(resto.join("="));
  }
  return null;
}
function usuarioDaSessao(req) {
  const token = lerCookie(req, COOKIE_SESSAO);
  if (!token) return null;
  const linha = db.prepare(`SELECT u.id,u.nome,u.email,u.papel,u.codigo_vinculo,s.expira_em
    FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=?`).get(hashToken(token));
  if (!linha) return null;
  if (new Date(linha.expira_em) <= new Date()) {
    db.prepare("DELETE FROM sessoes WHERE token_hash=?").run(hashToken(token));
    return null;
  }
  return linha;
}
function cookieSessao(req, token) {
  const seguro = process.env.COOKIE_SECURE === "1" || req.headers["x-forwarded-proto"] === "https";
  return `${COOKIE_SESSAO}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSAO_DIAS*86400}` + (seguro ? "; Secure" : "");
}
function gerarCodigoVinculo() {
  const alfabeto = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let codigo = "";
  for (const b of crypto.randomBytes(10)) codigo += alfabeto[b % alfabeto.length];
  return codigo;
}
function adotarDadosOrfaos(usuarioId) {
  for (const tabela of Object.keys(ESQUEMAS_V2)) {
    db.prepare(`UPDATE OR IGNORE ${tabela} SET usuario_id=? WHERE usuario_id IS NULL`).run(usuarioId);
    db.prepare(`DELETE FROM ${tabela} WHERE usuario_id IS NULL`).run();
  }
}
const COLECOES = {
 gymCoreWorkouts: { tabela:"treinos", campos:["divisao","grupo","exercicio","series","repeticoes","carga"], obrigatorios:["divisao","grupo","exercicio"] },
 gymCoreCheckpoints: { tabela:"checkpoints", campos:["data","sono","agua","energia","treinamento","observacoes"], obrigatorios:["data"] },
 gymCoreEvolution: { tabela:"evolucao", campos:["data","peso","peitoral","cintura","braco","coxa","observacoes"], obrigatorios:["data"] },
 gymCoreExercises: { tabela:"exercicios_biblioteca", campos:["nome","grupo","descricao"], obrigatorios:["nome","grupo"] },
 gymCoreNutrition: { tabela:"nutricao_registros", campos:["data","refeicao","alimento","quantidade","calorias","proteinas","carboidratos","gorduras"], obrigatorios:["data","refeicao"] }
};
const RECURSOS = { treinos:COLECOES.gymCoreWorkouts, checkpoints:COLECOES.gymCoreCheckpoints,
 evolucao:COLECOES.gymCoreEvolution, exercicios:COLECOES.gymCoreExercises, nutricao:COLECOES.gymCoreNutrition };
const CAMPOS_NUMERICOS = new Set(["series","repeticoes","carga","sono","agua","peso","peitoral","cintura","braco","coxa","quantidade","calorias","proteinas","carboidratos","gorduras"]);
function validarItem(def, item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return "Registro inválido: esperado um objeto.";
  for (const campo of Object.keys(item))
    if (campo !== "id" && !def.campos.includes(campo)) return `Campo inesperado: ${campo}.`;
  if (item.id !== undefined && item.id !== null && (!Number.isInteger(item.id) || item.id < 0)) return "Id inválido.";
  for (const campo of def.campos) {
    const valor = item[campo];
    if (valor === undefined || valor === null) continue;
    if (CAMPOS_NUMERICOS.has(campo)) {
      if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0) return `Campo numérico inválido: ${campo}.`;
    } else if (typeof valor !== "string" || valor.length > 2000) return `Campo de texto inválido: ${campo}.`;
  }
  for (const campo of def.obrigatorios)
    if (typeof item[campo] !== "string" || item[campo].trim() === "") return `Campo obrigatório ausente ou vazio: ${campo}.`;
  if (def.campos.includes("data") && item.data && !/^\d{4}-\d{2}-\d{2}$/.test(item.data))
    return "Campo data deve estar no formato AAAA-MM-DD.";
  return null;
}
function lerColecao(chave, usuarioId) {
  const def = COLECOES[chave];
  return db.prepare(`SELECT id, ${def.campos.join(",")} FROM ${def.tabela} WHERE usuario_id=? ORDER BY id`).all(usuarioId);
}
function gravarItem(def, item, usuarioId) {
  const colunas = ["usuario_id","id",...def.campos];
  const valores = [usuarioId, item.id, ...def.campos.map(c => item[c] === undefined ? null : item[c])];
  db.prepare(`INSERT OR REPLACE INTO ${def.tabela} (${colunas.join(",")}) VALUES (${colunas.map(()=>"?").join(",")})`).run(...valores);
}
function substituirColecao(chave, itens, usuarioId) {
  const def = COLECOES[chave];
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM ${def.tabela} WHERE usuario_id=?`).run(usuarioId);
    for (const item of itens) gravarItem(def, item, usuarioId);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}
const lerPerfil = uid => db.prepare(`SELECT nome,idade,sexo,altura,peso,tempo_treino AS tempoTreino,objetivo FROM perfil WHERE usuario_id=?`).get(uid) || null;
function validarPerfil(perfil) {
  if (perfil === null) return null;
  if (typeof perfil !== "object" || Array.isArray(perfil)) return "Perfil inválido.";
  const permitidos = ["nome","idade","sexo","altura","peso","tempoTreino","objetivo"];
  for (const campo of Object.keys(perfil)) {
    if (!permitidos.includes(campo)) return `Campo inesperado: ${campo}.`;
    const v = perfil[campo];
    if (v !== null && v !== undefined && (typeof v !== "string" || v.length > 500)) return `Campo inválido: ${campo}.`;
  }
  return null;
}
function validarMetas(metas) {
  if (metas === null) return null;
  if (typeof metas !== "object" || Array.isArray(metas)) return "Metas inválidas.";
  const permitidos = ["calorias","proteinas","carboidratos","gorduras"];
  for (const campo of Object.keys(metas)) {
    if (!permitidos.includes(campo)) return `Campo inesperado: ${campo}.`;
    const v = metas[campo];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return `Campo numérico inválido: ${campo}.`;
  }
  return null;
}
function gravarPerfil(perfil, uid) {
  if (perfil === null) { db.prepare("DELETE FROM perfil WHERE usuario_id=?").run(uid); return; }
  db.prepare(`INSERT INTO perfil (usuario_id,nome,idade,sexo,altura,peso,tempo_treino,objetivo,atualizado_em)
   VALUES (?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(usuario_id) DO UPDATE SET
   nome=excluded.nome,idade=excluded.idade,sexo=excluded.sexo,altura=excluded.altura,peso=excluded.peso,
   tempo_treino=excluded.tempo_treino,objetivo=excluded.objetivo,atualizado_em=datetime('now')`)
   .run(uid, perfil.nome ?? null, perfil.idade ?? null, perfil.sexo ?? null, perfil.altura ?? null,
        perfil.peso ?? null, perfil.tempoTreino ?? null, perfil.objetivo ?? null);
}
const lerMetas = uid => db.prepare("SELECT calorias,proteinas,carboidratos,gorduras FROM metas_nutricao WHERE usuario_id=?").get(uid) || null;
function gravarMetas(metas, uid) {
  if (metas === null) { db.prepare("DELETE FROM metas_nutricao WHERE usuario_id=?").run(uid); return; }
  db.prepare(`INSERT INTO metas_nutricao (usuario_id,calorias,proteinas,carboidratos,gorduras) VALUES (?,?,?,?,?)
   ON CONFLICT(usuario_id) DO UPDATE SET calorias=excluded.calorias,proteinas=excluded.proteinas,
   carboidratos=excluded.carboidratos,gorduras=excluded.gorduras`)
   .run(uid, Number(metas.calorias)||0, Number(metas.proteinas)||0, Number(metas.carboidratos)||0, Number(metas.gorduras)||0);
}
function lerEstado(uid) {
  const estado = {};
  const perfil = lerPerfil(uid);
  if (perfil) estado.gymCoreProfile = perfil;
  for (const chave of Object.keys(COLECOES)) estado[chave] = lerColecao(chave, uid);
  const metas = lerMetas(uid);
  if (metas) estado.gymCoreNutritionGoals = metas;
  return estado;
}
function aplicarDados(dados, uid) {
  db.exec("BEGIN");
  try {
    gravarPerfil("gymCoreProfile" in dados ? dados.gymCoreProfile : null, uid);
    for (const chave of Object.keys(COLECOES)) {
      db.prepare(`DELETE FROM ${COLECOES[chave].tabela} WHERE usuario_id=?`).run(uid);
      for (const item of dados[chave] || []) gravarItem(COLECOES[chave], item, uid);
    }
    gravarMetas("gymCoreNutritionGoals" in dados ? dados.gymCoreNutritionGoals : null, uid);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}
const HEADERS_SEGURANCA = {
 "X-Content-Type-Options":"nosniff", "X-Frame-Options":"DENY", "Referrer-Policy":"no-referrer",
 "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};
function enviarJson(res, status, objeto, extras) {
  const corpo = JSON.stringify(objeto);
  res.writeHead(status, { ...HEADERS_SEGURANCA, "Content-Type":"application/json; charset=utf-8",
    "Content-Length":Buffer.byteLength(corpo), ...(extras||{}) });
  res.end(corpo);
}
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = []; let tamanho = 0;
    req.on("data", parte => {
      tamanho += parte.length;
      if (tamanho > 5*1024*1024) { const e=new Error("Corpo da requisição muito grande (máx. 5 MB)."); e.status=413; reject(e); req.destroy(); return; }
      partes.push(parte);
    });
    req.on("end", () => {
      const texto = Buffer.concat(partes).toString("utf-8");
      if (!texto) return resolve(null);
      try { resolve(JSON.parse(texto)); }
      catch { const e=new Error("JSON inválido no corpo da requisição."); e.status=400; reject(e); }
    });
    req.on("error", reject);
  });
}
const TIPOS = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
 ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml", ".jpg":"image/jpeg",
 ".jpeg":"image/jpeg", ".png":"image/png", ".ico":"image/x-icon", ".json":"application/json; charset=utf-8" };
function servirEstatico(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405, HEADERS_SEGURANCA); return res.end("Método não permitido"); }
  let relativo;
  try { relativo = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1)); }
  catch { res.writeHead(400, HEADERS_SEGURANCA); return res.end("Caminho inválido"); }
  const caminho = path.resolve(PUBLIC_DIR, relativo);
  if (caminho !== PUBLIC_DIR && !caminho.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403, HEADERS_SEGURANCA); return res.end("Proibido"); }
  const extensao = path.extname(caminho).toLowerCase();
  if ([".db",".sqlite",".sqlite3",".env"].includes(extensao) || path.basename(caminho).startsWith(".")) { res.writeHead(403, HEADERS_SEGURANCA); return res.end("Proibido"); }
  fs.readFile(caminho, (erro, conteudo) => {
    if (erro) { res.writeHead(404, HEADERS_SEGURANCA); return res.end("Não encontrado"); }
    res.writeHead(200, { ...HEADERS_SEGURANCA, "Content-Type": TIPOS[extensao] || "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : conteudo);
  });
}
const tentativasLogin = new Map();
const MAX_FALHAS_LOGIN = 5, BLOQUEIO_MS = 15*60*1000;
function validarCadastro(corpo, papeisPermitidos) {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return "Dados inválidos.";
  for (const campo of Object.keys(corpo))
    if (!["nome","email","senha","papel"].includes(campo)) return `Campo inesperado: ${campo}.`;
  if (typeof corpo.nome !== "string" || corpo.nome.trim().length < 2 || corpo.nome.length > 120) return "Informe seu nome.";
  if (typeof corpo.email !== "string" || corpo.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(corpo.email.trim())) return "Informe um e-mail válido.";
  if (typeof corpo.senha !== "string" || corpo.senha.length < 8 || corpo.senha.length > 200) return "A senha precisa ter pelo menos 8 caracteres.";
  if (!papeisPermitidos.includes(corpo.papel)) return "Tipo de conta inválido.";
  return null;
}
async function criarUsuario(nome, email, senha, papel) {
  const emailNorm = email.trim().toLowerCase();
  if (db.prepare("SELECT id FROM usuarios WHERE email=?").get(emailNorm)) {
    const e = new Error("Não foi possível concluir o cadastro com esses dados."); e.status = 409; throw e;
  }
  const primeiro = db.prepare("SELECT COUNT(*) AS total FROM usuarios").get().total === 0;
  const senhaHash = await gerarHashSenha(senha);
  let codigo = papel === "aluno" ? gerarCodigoVinculo() : null, resultado;
  for (let t = 0; t < 5; t++) {
    try {
      resultado = db.prepare("INSERT INTO usuarios (nome,email,senha_hash,papel,codigo_vinculo) VALUES (?,?,?,?,?)")
        .run(nome.trim(), emailNorm, senhaHash, papel, codigo);
      break;
    } catch (erro) {
      if (codigo && String(erro.message).includes("codigo_vinculo")) { codigo = gerarCodigoVinculo(); continue; }
      throw erro;
    }
  }
  const id = Number(resultado.lastInsertRowid);
  if (primeiro) adotarDadosOrfaos(id);
  return db.prepare("SELECT id,nome,email,papel,codigo_vinculo FROM usuarios WHERE id=?").get(id);
}
const resumoUsuario = u => ({ id:u.id, nome:u.nome, email:u.email, papel:u.papel, codigoVinculo:u.codigo_vinculo || null });
const contarAlunos = pid => db.prepare("SELECT COUNT(*) AS total FROM vinculos_personal_aluno WHERE personal_id=? AND ativo=1").get(pid).total;
function erroLimite() {
  const e = new Error(`Limite do plano gratuito atingido: até ${LIMITE_ALUNOS_GRATIS} alunos vinculados. Para vincular mais alunos, será necessário um plano pago.`);
  e.status = 403; return e;
}
function vincularAluno(personalId, alunoId) {
  const existente = db.prepare("SELECT id,ativo FROM vinculos_personal_aluno WHERE personal_id=? AND aluno_id=?").get(personalId, alunoId);
  if (existente && existente.ativo === 1) { const e=new Error("Este aluno já está vinculado a você."); e.status=409; throw e; }
  if (contarAlunos(personalId) >= LIMITE_ALUNOS_GRATIS) throw erroLimite();
  if (existente) db.prepare("UPDATE vinculos_personal_aluno SET ativo=1 WHERE id=?").run(existente.id);
  else db.prepare("INSERT INTO vinculos_personal_aluno (personal_id,aluno_id) VALUES (?,?)").run(personalId, alunoId);
}
function resumoAluno(alunoId) {
  const estado = lerEstado(alunoId);
  const hoje = new Date().toISOString().slice(0,10);
  const nutHoje = (estado.gymCoreNutrition||[]).filter(i => i.data === hoje);
  const soma = campo => nutHoje.reduce((t,i) => t + (Number(i[campo])||0), 0);
  const evolucao = [...(estado.gymCoreEvolution||[])].sort((a,b)=>a.data.localeCompare(b.data));
  const checkpoints = [...(estado.gymCoreCheckpoints||[])].sort((a,b)=>b.data.localeCompare(a.data));
  return { perfil: estado.gymCoreProfile || null, metas: estado.gymCoreNutritionGoals || null,
    nutricaoHoje: { data:hoje, registros:nutHoje.length, calorias:soma("calorias"), proteinas:soma("proteinas"),
      carboidratos:soma("carboidratos"), gorduras:soma("gorduras") },
    ultimaEvolucao: evolucao.length ? evolucao[evolucao.length-1] : null,
    ultimoCheckpoint: checkpoints.length ? checkpoints[0] : null,
    totalTreinos:(estado.gymCoreWorkouts||[]).length, totalCheckpoints:(estado.gymCoreCheckpoints||[]).length };
}
/* Busca de produtos no Open Food Facts (v3).
   Só o termo digitado sai do computador; nenhum dado do usuário é enviado.
   Resultado filtrado/validado no servidor e guardado em cache por 1 hora. */
const cacheAlimentos = new Map();
function numeroValido(valor, maximo) {
  const n = Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= maximo ? Math.round(n * 10) / 10 : null;
}
async function buscarOpenFoodFacts(termo) {
  const chave = termo.toLowerCase();
  const emCache = cacheAlimentos.get(chave);
  if (emCache && Date.now() - emCache.quando < 60 * 60 * 1000) return emCache.alimentos;
  const url = "https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&action=process&json=1"
    + "&page_size=12&lc=pt&fields=product_name,brands,nutriments"
    + "&search_terms=" + encodeURIComponent(termo);
  const resposta = await fetch(url, {
    signal: AbortSignal.timeout(6000),
    headers: { "User-Agent": "GYM-CORE/3.0 (uso local; busca de alimentos)" }
  });
  if (!resposta.ok) throw new Error("Open Food Facts respondeu " + resposta.status);
  const dados = await resposta.json();
  const alimentos = [];
  for (const produto of (Array.isArray(dados.products) ? dados.products : [])) {
    const nomeBruto = typeof produto.product_name === "string" ? produto.product_name.trim() : "";
    const nutr = produto.nutriments || {};
    const kcal = numeroValido(nutr["energy-kcal_100g"], 1000);
    const proteinas = numeroValido(nutr["proteins_100g"], 100);
    const carboidratos = numeroValido(nutr["carbohydrates_100g"], 100);
    const gorduras = numeroValido(nutr["fat_100g"], 100);
    if (!nomeBruto || kcal === null || proteinas === null ||
        carboidratos === null || gorduras === null) continue;
    const marca = typeof produto.brands === "string" ? produto.brands.split(",")[0].trim() : "";
    alimentos.push({
      nome: (marca ? nomeBruto + " (" + marca + ")" : nomeBruto).slice(0, 120),
      kcal100: kcal, proteinas100: proteinas,
      carboidratos100: carboidratos, gorduras100: gorduras,
      fonte: "Open Food Facts"
    });
    if (alimentos.length >= 8) break;
  }
  if (cacheAlimentos.size > 200) cacheAlimentos.clear();
  cacheAlimentos.set(chave, { quando: Date.now(), alimentos });
  return alimentos;
}
async function tratarApi(req, res, pathname, searchParams) {
  const metodo = req.method;
  const partes = pathname.split("/").filter(Boolean);
  if (["POST","PUT","PATCH","DELETE"].includes(metodo)) {
    if (req.headers["x-gymcore-cliente"] !== "web")
      return enviarJson(res, 403, { erro:"Requisição não autorizada." });
    if (["POST","PUT","PATCH"].includes(metodo)) {
      const tipo = req.headers["content-type"] || "";
      if (!tipo.toLowerCase().startsWith("application/json"))
        return enviarJson(res, 415, { erro:"Envie o corpo como application/json." });
    }
  }
  if (pathname === "/api/saude" && metodo === "GET")
    return enviarJson(res, 200, { ok:true, servico:"GYM CORE", versao:3 });
  if (pathname === "/api/auth/cadastro" && metodo === "POST") {
    const corpo = await lerCorpo(req);
    const problema = validarCadastro(corpo, ["aluno","personal"]);
    if (problema) return enviarJson(res, 400, { erro:problema });
    try {
      const usuario = await criarUsuario(corpo.nome, corpo.email, corpo.senha, corpo.papel);
      return enviarJson(res, 201, { usuario:resumoUsuario(usuario) }, { "Set-Cookie":cookieSessao(req, criarSessao(usuario.id)) });
    } catch (erro) { if (erro.status) return enviarJson(res, erro.status, { erro:erro.message }); throw erro; }
  }
  if (pathname === "/api/auth/login" && metodo === "POST") {
    const corpo = await lerCorpo(req);
    if (!corpo || typeof corpo.email !== "string" || typeof corpo.senha !== "string" || corpo.email.length > 254 || corpo.senha.length > 200)
      return enviarJson(res, 400, { erro:"E-mail ou senha inválidos." });
    const emailNorm = corpo.email.trim().toLowerCase();
    const chave = `${req.socket.remoteAddress}|${emailNorm}`;
    const registro = tentativasLogin.get(chave);
    if (registro && registro.bloqueadoAte > Date.now())
      return enviarJson(res, 429, { erro:"Muitas tentativas de login. Aguarde alguns minutos e tente de novo." });
    const usuario = db.prepare("SELECT id,nome,email,papel,codigo_vinculo,senha_hash FROM usuarios WHERE email=?").get(emailNorm);
    const senhaOk = usuario ? await conferirSenha(corpo.senha, usuario.senha_hash) : false;
    if (!usuario || !senhaOk) {
      const falhas = (registro ? registro.falhas : 0) + 1;
      tentativasLogin.set(chave, { falhas, bloqueadoAte: falhas >= MAX_FALHAS_LOGIN ? Date.now()+BLOQUEIO_MS : 0 });
      return enviarJson(res, 401, { erro:"E-mail ou senha inválidos." });
    }
    tentativasLogin.delete(chave);
    return enviarJson(res, 200, { usuario:resumoUsuario(usuario) }, { "Set-Cookie":cookieSessao(req, criarSessao(usuario.id)) });
  }
  const usuario = usuarioDaSessao(req);
  if (!usuario) return enviarJson(res, 401, { erro:"Faça login para continuar." });
  const usuarioId = usuario.id;
  if (pathname === "/api/auth/eu" && metodo === "GET")
    return enviarJson(res, 200, { usuario:resumoUsuario(usuario) });
if (pathname === "/api/alimentos/busca" && metodo === "GET") {
    const termo = String((searchParams && searchParams.get("q")) || "").trim();
    if (termo.length < 3 || termo.length > 60)
      return enviarJson(res, 400, { erro:"Digite de 3 a 60 caracteres para buscar." });
    try {
      const alimentos = await buscarOpenFoodFacts(termo);
      return enviarJson(res, 200, { alimentos });
    } catch (erro) {
      return enviarJson(res, 502, { erro:"Busca online indisponível agora. A base local continua funcionando." });
    }
  }
  if (pathname === "/api/auth/logout" && metodo === "POST") {
    const token = lerCookie(req, COOKIE_SESSAO);
    if (token) db.prepare("DELETE FROM sessoes WHERE token_hash=?").run(hashToken(token));
    return enviarJson(res, 200, { ok:true }, { "Set-Cookie":`${COOKIE_SESSAO}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
  }
  if (partes[1] === "personal") {
    if (usuario.papel !== "personal" && usuario.papel !== "admin")
      return enviarJson(res, 403, { erro:"Área exclusiva do personal." });
    if (pathname === "/api/personal/alunos" && metodo === "GET") {
      const alunos = db.prepare(`SELECT u.id,u.nome,u.email,v.criado_em AS vinculadoEm
        FROM vinculos_personal_aluno v JOIN usuarios u ON u.id=v.aluno_id
        WHERE v.personal_id=? AND v.ativo=1 ORDER BY u.nome`).all(usuarioId);
      return enviarJson(res, 200, { limiteAlunosGratis:LIMITE_ALUNOS_GRATIS, totalVinculados:alunos.length,
        alunos: alunos.map(a => ({ ...a, resumo:resumoAluno(a.id) })) });
    }
    if (pathname === "/api/personal/alunos" && metodo === "POST") {
      const corpo = await lerCorpo(req);
      const problema = validarCadastro({ ...corpo, papel:"aluno" }, ["aluno"]);
      if (problema) return enviarJson(res, 400, { erro:problema });
      if (contarAlunos(usuarioId) >= LIMITE_ALUNOS_GRATIS) { const e=erroLimite(); return enviarJson(res, e.status, { erro:e.message }); }
      try {
        const aluno = await criarUsuario(corpo.nome, corpo.email, corpo.senha, "aluno");
        vincularAluno(usuarioId, aluno.id);
        return enviarJson(res, 201, { aluno:resumoUsuario(aluno) });
      } catch (erro) { if (erro.status) return enviarJson(res, erro.status, { erro:erro.message }); throw erro; }
    }
    if (pathname === "/api/personal/vincular" && metodo === "POST") {
      const corpo = await lerCorpo(req);
      if (!corpo || typeof corpo.codigo !== "string" || corpo.codigo.length > 20)
        return enviarJson(res, 400, { erro:"Informe o código de vínculo do aluno." });
      const aluno = db.prepare("SELECT id,nome,email,papel,codigo_vinculo FROM usuarios WHERE codigo_vinculo=? AND papel='aluno'")
        .get(corpo.codigo.trim().toUpperCase());
      if (!aluno) return enviarJson(res, 404, { erro:"Código não encontrado. Confira com o aluno." });
      try { vincularAluno(usuarioId, aluno.id); return enviarJson(res, 200, { aluno:resumoUsuario(aluno) }); }
      catch (erro) { if (erro.status) return enviarJson(res, erro.status, { erro:erro.message }); throw erro; }
    }
    const casamento = pathname.match(/^\/api\/personal\/alunos\/(\d+)\/estado$/);
    if (casamento && metodo === "GET") {
      const alunoId = Number(casamento[1]);
      const vinculado = db.prepare("SELECT id FROM vinculos_personal_aluno WHERE personal_id=? AND aluno_id=? AND ativo=1").get(usuarioId, alunoId);
      if (!vinculado && usuario.papel !== "admin")
        return enviarJson(res, 403, { erro:"Este aluno não está vinculado a você." });
      const aluno = db.prepare("SELECT id,nome,email,papel FROM usuarios WHERE id=?").get(alunoId);
      if (!aluno) return enviarJson(res, 404, { erro:"Aluno não encontrado." });
      return enviarJson(res, 200, { aluno, resumo:resumoAluno(alunoId), estado:lerEstado(alunoId) });
    }
    return enviarJson(res, 404, { erro:"Rota não encontrada." });
  }
  if (pathname === "/api/admin/usuarios" && metodo === "GET") {
    if (usuario.papel !== "admin") return enviarJson(res, 403, { erro:"Área exclusiva do administrador." });
    const usuarios = db.prepare(`SELECT u.id,u.nome,u.email,u.papel,u.criado_em AS criadoEm,
      (SELECT COUNT(*) FROM vinculos_personal_aluno v WHERE v.personal_id=u.id AND v.ativo=1) AS alunosVinculados
      FROM usuarios u ORDER BY u.id`).all();
    return enviarJson(res, 200, { usuarios });
  }
  if (pathname === "/api/estado" && metodo === "GET") return enviarJson(res, 200, lerEstado(usuarioId));
  if (pathname === "/api/backup" && metodo === "GET")
    return enviarJson(res, 200, { app:"GYM CORE", formato:1, exportadoEm:new Date().toISOString(), dados:lerEstado(usuarioId) });
  if (pathname === "/api/backup" && metodo === "POST") {
    const corpo = await lerCorpo(req);
    if (!corpo || corpo.app !== "GYM CORE" || corpo.formato !== 1 || !corpo.dados || typeof corpo.dados !== "object")
      return enviarJson(res, 400, { erro:"Arquivo não é um backup válido do GYM CORE." });
    for (const chave of Object.keys(COLECOES)) {
      const itens = corpo.dados[chave] || [];
      if (!Array.isArray(itens)) return enviarJson(res, 400, { erro:`Dados inválidos em ${chave}.` });
      for (const item of itens) { const p = validarItem(COLECOES[chave], item); if (p) return enviarJson(res, 400, { erro:p }); }
    }
    const conhecidas = ["gymCoreProfile","gymCoreNutritionGoals",...Object.keys(COLECOES)];
    for (const chave of Object.keys(corpo.dados))
      if (!conhecidas.includes(chave)) return enviarJson(res, 400, { erro:`Chave inesperada no backup: ${chave}.` });
    const erroPerfil = validarPerfil(corpo.dados.gymCoreProfile ?? null);
    if (erroPerfil) return enviarJson(res, 400, { erro:erroPerfil });
    const erroMetas = validarMetas(corpo.dados.gymCoreNutritionGoals ?? null);
    if (erroMetas) return enviarJson(res, 400, { erro:erroMetas });
    aplicarDados(corpo.dados, usuarioId);
    return enviarJson(res, 200, { ok:true });
  }
  if (partes[1] === "colecoes" && metodo === "PUT") {
    const chave = partes[2]; const corpo = await lerCorpo(req);
    if (chave === "gymCoreProfile") { const e=validarPerfil(corpo); if(e) return enviarJson(res,400,{erro:e}); gravarPerfil(corpo,usuarioId); return enviarJson(res,200,{ok:true}); }
    if (chave === "gymCoreNutritionGoals") { const e=validarMetas(corpo); if(e) return enviarJson(res,400,{erro:e}); gravarMetas(corpo,usuarioId); return enviarJson(res,200,{ok:true}); }
    if (!COLECOES[chave]) return enviarJson(res, 404, { erro:"Coleção desconhecida." });
    if (!Array.isArray(corpo)) return enviarJson(res, 400, { erro:"Esperada uma lista de registros." });
    for (const item of corpo) { const p=validarItem(COLECOES[chave],item); if(p) return enviarJson(res,400,{erro:p}); }
    substituirColecao(chave, corpo, usuarioId);
    return enviarJson(res, 200, { ok:true, total:corpo.length });
  }
  if (pathname === "/api/perfil") {
    if (metodo === "GET") return enviarJson(res, 200, lerPerfil(usuarioId));
    if (metodo === "PUT") { const c=await lerCorpo(req); const e=validarPerfil(c); if(e) return enviarJson(res,400,{erro:e}); gravarPerfil(c,usuarioId); return enviarJson(res,200,lerPerfil(usuarioId)); }
  }
  if (pathname === "/api/nutricao/metas") {
    if (metodo === "GET") return enviarJson(res, 200, lerMetas(usuarioId));
    if (metodo === "PUT") { const c=await lerCorpo(req); const e=validarMetas(c); if(e) return enviarJson(res,400,{erro:e}); gravarMetas(c,usuarioId); return enviarJson(res,200,lerMetas(usuarioId)); }
  }
  const recurso = RECURSOS[partes[1]];
  if (recurso) {
    const id = partes[2] !== undefined ? Number(partes[2]) : null;
    if (partes[2] !== undefined && !Number.isInteger(id)) return enviarJson(res, 400, { erro:"Id inválido." });
    if (metodo === "GET" && id === null) {
      const chave = Object.keys(COLECOES).find(k => COLECOES[k] === recurso);
      return enviarJson(res, 200, lerColecao(chave, usuarioId));
    }
    if (metodo === "POST" && id === null) {
      const item = await lerCorpo(req); const p = validarItem(recurso, item);
      if (p) return enviarJson(res, 400, { erro:p });
      if (!item.id) item.id = Date.now();
      gravarItem(recurso, item, usuarioId);
      return enviarJson(res, 201, item);
    }
    if (metodo === "PUT" && id !== null) {
      const item = await lerCorpo(req); const p = validarItem(recurso, item);
      if (p) return enviarJson(res, 400, { erro:p });
      item.id = id; gravarItem(recurso, item, usuarioId);
      return enviarJson(res, 200, item);
    }
    if (metodo === "DELETE" && id !== null) {
      const r = db.prepare(`DELETE FROM ${recurso.tabela} WHERE usuario_id=? AND id=?`).run(usuarioId, id);
      if (r.changes === 0) return enviarJson(res, 404, { erro:"Registro não encontrado." });
      return enviarJson(res, 200, { ok:true });
    }
  }
  return enviarJson(res, 404, { erro:"Rota não encontrada." });
}
const servidor = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) await tratarApi(req, res, url.pathname, url.searchParams);
    else servirEstatico(req, res, url.pathname);
  } catch (erro) {
    if (erro.status) { if (!res.headersSent) enviarJson(res, erro.status, { erro:erro.message }); return; }
    console.error("Erro ao tratar requisição:", erro);
    if (!res.headersSent) enviarJson(res, 500, { erro:"Erro interno do servidor." });
  }
});
async function criarAdminCli() {
  const indice = process.argv.indexOf("--criar-admin");
  if (indice === -1) return false;
  const email = process.argv[indice+1];
  const nome = process.argv[indice+2] || "Administrador";
  const senha = process.env.GYMCORE_ADMIN_SENHA;
  if (!email || !senha || senha.length < 8) {
    console.error('Uso: GYMCORE_ADMIN_SENHA="senha-com-8+-caracteres" node server.js --criar-admin email@exemplo.com "Nome"');
    process.exit(1);
  }
  const emailNorm = email.trim().toLowerCase();
  const existente = db.prepare("SELECT id FROM usuarios WHERE email=?").get(emailNorm);
  if (existente) {
    db.prepare("UPDATE usuarios SET papel='admin', senha_hash=? WHERE id=?").run(await gerarHashSenha(senha), existente.id);
    console.log(`Usuário ${emailNorm} promovido a admin e senha atualizada.`);
  } else {
    const usuario = await criarUsuario(nome, emailNorm, senha, "admin");
    console.log(`Admin criado: ${usuario.email} (id ${usuario.id}).`);
  }
  process.exit(0);
}
criarAdminCli().then(tratado => {
  if (tratado) return;
  if (HOST !== "127.0.0.1" && HOST !== "localhost") {
    console.warn("AVISO DE SEGURANÇA: HOST=" + HOST + " expõe o GYM CORE na rede.");
    console.warn("Antes de publicar na internet, coloque HTTPS na frente (ver README).");
  }
  servidor.listen(PORT, HOST, () => {
    console.log("==============================================");
    console.log("  GYM CORE v3 rodando (login + busca de alimentos)!");
    console.log(`  Abra no navegador: http://localhost:${PORT}`);
    console.log(`  Banco de dados:    ${DB_PATH}`);
    console.log("  Para parar: Ctrl+C nesta janela.");
    console.log("==============================================");
  });
});
