/* ============================================================
   GYM CORE — server.js
   Servidor local sem dependências externas (só Node.js nativo).
   - Serve o frontend (pasta public/) em http://localhost:3000
   - API REST em /api/... gravando no banco SQLite gymcore.db
   Requer Node.js 22.5+ (usa o módulo nativo node:sqlite).
   Rodar:  node server.js
   ============================================================ */

"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "public");
const DB_PATH = process.env.GYMCORE_DB || path.join(__dirname, "gymcore.db");

// ------------------------------------------------------------
// Banco de dados (criado automaticamente na primeira execução)
// ------------------------------------------------------------
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    nome       TEXT NOT NULL,
    email      TEXT UNIQUE,
    senha_hash TEXT,
    papel      TEXT NOT NULL DEFAULT 'aluno'
               CHECK (papel IN ('aluno', 'personal', 'admin')),
    criado_em  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vinculos_personal_aluno (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    personal_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    aluno_id    INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ativo       INTEGER NOT NULL DEFAULT 1,
    criado_em   TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (personal_id, aluno_id)
);

CREATE TABLE IF NOT EXISTS perfil (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    nome         TEXT,
    idade        TEXT,
    sexo         TEXT,
    altura       TEXT,
    peso         TEXT,
    tempo_treino TEXT,
    objetivo     TEXT,
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS treinos (
    id         INTEGER PRIMARY KEY,
    usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    divisao    TEXT NOT NULL,
    grupo      TEXT NOT NULL,
    exercicio  TEXT NOT NULL,
    series     REAL NOT NULL DEFAULT 0,
    repeticoes REAL NOT NULL DEFAULT 0,
    carga      REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS checkpoints (
    id          INTEGER PRIMARY KEY,
    usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    data        TEXT NOT NULL,
    sono        REAL NOT NULL DEFAULT 0,
    agua        REAL NOT NULL DEFAULT 0,
    energia     TEXT,
    treinamento TEXT,
    observacoes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS evolucao (
    id          INTEGER PRIMARY KEY,
    usuario_id  INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    data        TEXT NOT NULL,
    peso        REAL NOT NULL DEFAULT 0,
    peitoral    REAL,
    cintura     REAL,
    braco       REAL,
    coxa        REAL,
    observacoes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS exercicios_biblioteca (
    id         INTEGER PRIMARY KEY,
    usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    nome       TEXT NOT NULL,
    grupo      TEXT NOT NULL,
    descricao  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS metas_nutricao (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    calorias     REAL NOT NULL DEFAULT 0,
    proteinas    REAL NOT NULL DEFAULT 0,
    carboidratos REAL NOT NULL DEFAULT 0,
    gorduras     REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS nutricao_registros (
    id           INTEGER PRIMARY KEY,
    usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    data         TEXT NOT NULL,
    refeicao     TEXT NOT NULL,
    alimento     TEXT NOT NULL DEFAULT '',
    quantidade   REAL NOT NULL DEFAULT 0,
    calorias     REAL NOT NULL DEFAULT 0,
    proteinas    REAL NOT NULL DEFAULT 0,
    carboidratos REAL NOT NULL DEFAULT 0,
    gorduras     REAL NOT NULL DEFAULT 0
);
`);

// ------------------------------------------------------------
// Mapeamento entre as chaves antigas do localStorage e as tabelas.
// O frontend continua usando os mesmos nomes de chave; aqui cada
// chave vira linhas normalizadas na tabela correspondente.
// ------------------------------------------------------------
const COLECOES = {
    gymCoreWorkouts: {
        tabela: "treinos",
        campos: ["divisao", "grupo", "exercicio", "series", "repeticoes", "carga"],
        obrigatorios: ["divisao", "grupo", "exercicio"]
    },
    gymCoreCheckpoints: {
        tabela: "checkpoints",
        campos: ["data", "sono", "agua", "energia", "treinamento", "observacoes"],
        obrigatorios: ["data"]
    },
    gymCoreEvolution: {
        tabela: "evolucao",
        campos: ["data", "peso", "peitoral", "cintura", "braco", "coxa", "observacoes"],
        obrigatorios: ["data"]
    },
    gymCoreExercises: {
        tabela: "exercicios_biblioteca",
        campos: ["nome", "grupo", "descricao"],
        obrigatorios: ["nome", "grupo"]
    },
    gymCoreNutrition: {
        tabela: "nutricao_registros",
        campos: ["data", "refeicao", "alimento", "quantidade", "calorias",
                 "proteinas", "carboidratos", "gorduras"],
        obrigatorios: ["data", "refeicao"]
    }
};

// Recursos da API REST individual (CRUD item a item)
const RECURSOS = {
    treinos: COLECOES.gymCoreWorkouts,
    checkpoints: COLECOES.gymCoreCheckpoints,
    evolucao: COLECOES.gymCoreEvolution,
    exercicios: COLECOES.gymCoreExercises,
    nutricao: COLECOES.gymCoreNutrition
};

function lerColecao(chave) {
    const def = COLECOES[chave];
    return db.prepare(`SELECT id, ${def.campos.join(", ")} FROM ${def.tabela} ORDER BY id`).all();
}

const CAMPOS_NUMERICOS = new Set([
    "series", "repeticoes", "carga", "sono", "agua", "peso", "peitoral",
    "cintura", "braco", "coxa", "quantidade", "calorias", "proteinas",
    "carboidratos", "gorduras"
]);

function validarItem(def, item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
        return "Registro inválido: esperado um objeto.";
    }
    // Rejeita campos inesperados (nada além de id + campos conhecidos)
    for (const campo of Object.keys(item)) {
        if (campo !== "id" && !def.campos.includes(campo)) {
            return `Campo inesperado: ${campo}.`;
        }
    }
    if (item.id !== undefined && item.id !== null &&
        (!Number.isInteger(item.id) || item.id < 0)) {
        return "Id inválido.";
    }
    // Tipos: numéricos precisam ser número; textos precisam ser texto
    for (const campo of def.campos) {
        const valor = item[campo];
        if (valor === undefined || valor === null) continue;
        if (CAMPOS_NUMERICOS.has(campo)) {
            if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0) {
                return `Campo numérico inválido: ${campo}.`;
            }
        } else if (typeof valor !== "string" || valor.length > 2000) {
            return `Campo de texto inválido: ${campo}.`;
        }
    }
    for (const campo of def.obrigatorios) {
        if (typeof item[campo] !== "string" || item[campo].trim() === "") {
            return `Campo obrigatório ausente ou vazio: ${campo}.`;
        }
    }
    if (def.campos.includes("data") && item.data &&
        !/^\d{4}-\d{2}-\d{2}$/.test(item.data)) {
        return "Campo data deve estar no formato AAAA-MM-DD.";
    }
    return null;
}

function gravarItem(def, item) {
    const colunas = ["id", ...def.campos];
    const valores = colunas.map((c) => {
        const v = item[c];
        return v === undefined ? null : v;
    });
    const sql = `INSERT OR REPLACE INTO ${def.tabela} (${colunas.join(", ")})
                 VALUES (${colunas.map(() => "?").join(", ")})`;
    db.prepare(sql).run(...valores);
}

function substituirColecao(chave, itens) {
    const def = COLECOES[chave];
    db.exec("BEGIN");
    try {
        db.exec(`DELETE FROM ${def.tabela}`);
        for (const item of itens) gravarItem(def, item);
        db.exec("COMMIT");
    } catch (erro) {
        db.exec("ROLLBACK");
        throw erro;
    }
}

function lerPerfil() {
    const linha = db.prepare(
        "SELECT nome, idade, sexo, altura, peso, tempo_treino AS tempoTreino, objetivo FROM perfil WHERE id = 1"
    ).get();
    return linha || null;
}

function validarPerfil(perfil) {
    if (perfil === null) return null;
    if (typeof perfil !== "object" || Array.isArray(perfil)) return "Perfil inválido.";
    const permitidos = ["nome", "idade", "sexo", "altura", "peso", "tempoTreino", "objetivo"];
    for (const campo of Object.keys(perfil)) {
        if (!permitidos.includes(campo)) return `Campo inesperado: ${campo}.`;
        const valor = perfil[campo];
        if (valor !== null && valor !== undefined &&
            (typeof valor !== "string" || valor.length > 500)) {
            return `Campo inválido: ${campo}.`;
        }
    }
    return null;
}

function validarMetas(metas) {
    if (metas === null) return null;
    if (typeof metas !== "object" || Array.isArray(metas)) return "Metas inválidas.";
    const permitidos = ["calorias", "proteinas", "carboidratos", "gorduras"];
    for (const campo of Object.keys(metas)) {
        if (!permitidos.includes(campo)) return `Campo inesperado: ${campo}.`;
        const valor = metas[campo];
        if (typeof valor !== "number" || !Number.isFinite(valor) || valor < 0) {
            return `Campo numérico inválido: ${campo}.`;
        }
    }
    return null;
}

function gravarPerfil(perfil) {
    if (perfil === null) {
        db.exec("DELETE FROM perfil WHERE id = 1");
        return;
    }
    db.prepare(`
        INSERT INTO perfil (id, nome, idade, sexo, altura, peso, tempo_treino, objetivo, atualizado_em)
        VALUES (1, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(id) DO UPDATE SET
            nome = excluded.nome, idade = excluded.idade, sexo = excluded.sexo,
            altura = excluded.altura, peso = excluded.peso,
            tempo_treino = excluded.tempo_treino, objetivo = excluded.objetivo,
            atualizado_em = datetime('now')
    `).run(
        perfil.nome ?? null, perfil.idade ?? null, perfil.sexo ?? null,
        perfil.altura ?? null, perfil.peso ?? null,
        perfil.tempoTreino ?? null, perfil.objetivo ?? null
    );
}

function lerMetas() {
    const linha = db.prepare(
        "SELECT calorias, proteinas, carboidratos, gorduras FROM metas_nutricao WHERE id = 1"
    ).get();
    return linha || null;
}

function gravarMetas(metas) {
    if (metas === null) {
        db.exec("DELETE FROM metas_nutricao WHERE id = 1");
        return;
    }
    db.prepare(`
        INSERT INTO metas_nutricao (id, calorias, proteinas, carboidratos, gorduras)
        VALUES (1, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            calorias = excluded.calorias, proteinas = excluded.proteinas,
            carboidratos = excluded.carboidratos, gorduras = excluded.gorduras
    `).run(
        Number(metas.calorias) || 0, Number(metas.proteinas) || 0,
        Number(metas.carboidratos) || 0, Number(metas.gorduras) || 0
    );
}

// Estado completo no formato que o frontend já conhece (chaves do localStorage)
function lerEstado() {
    const estado = {};
    const perfil = lerPerfil();
    if (perfil) estado.gymCoreProfile = perfil;
    for (const chave of Object.keys(COLECOES)) {
        estado[chave] = lerColecao(chave);
    }
    const metas = lerMetas();
    if (metas) estado.gymCoreNutritionGoals = metas;
    return estado;
}

function aplicarDados(dados) {
    db.exec("BEGIN");
    try {
        if ("gymCoreProfile" in dados) gravarPerfil(dados.gymCoreProfile);
        else gravarPerfil(null);
        for (const chave of Object.keys(COLECOES)) {
            const def = COLECOES[chave];
            db.exec(`DELETE FROM ${def.tabela}`);
            for (const item of dados[chave] || []) gravarItem(def, item);
        }
        if ("gymCoreNutritionGoals" in dados) gravarMetas(dados.gymCoreNutritionGoals);
        else gravarMetas(null);
        db.exec("COMMIT");
    } catch (erro) {
        db.exec("ROLLBACK");
        throw erro;
    }
}

// ------------------------------------------------------------
// Utilidades HTTP
// ------------------------------------------------------------
const HEADERS_SEGURANCA = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

function enviarJson(res, status, objeto) {
    const corpo = JSON.stringify(objeto);
    res.writeHead(status, {
        ...HEADERS_SEGURANCA,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(corpo)
    });
    res.end(corpo);
}

function lerCorpo(req) {
    return new Promise((resolve, reject) => {
        const partes = [];
        let tamanho = 0;
        req.on("data", (parte) => {
            tamanho += parte.length;
            if (tamanho > 5 * 1024 * 1024) {
                const e = new Error("Corpo da requisição muito grande (máx. 5 MB)."); e.status = 413; reject(e);
                req.destroy();
                return;
            }
            partes.push(parte);
        });
        req.on("end", () => {
            const texto = Buffer.concat(partes).toString("utf-8");
            if (!texto) return resolve(null);
            try { resolve(JSON.parse(texto)); }
            catch { const e = new Error("JSON inválido no corpo da requisição."); e.status = 400; reject(e); }
        });
        req.on("error", reject);
    });
}

const TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8"
};

function servirEstatico(req, res, pathname) {
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, HEADERS_SEGURANCA); return res.end("Método não permitido");
    }
    let relativo;
    try {
        relativo = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
    } catch {
        res.writeHead(400, HEADERS_SEGURANCA); return res.end("Caminho inválido");
    }
    // Resolve o caminho final e garante que ele continua dentro de public/
    // (bloqueia path traversal, ex.: /../gymcore.db ou /%2e%2e/server.js).
    const caminho = path.resolve(PUBLIC_DIR, relativo);
    if (caminho !== PUBLIC_DIR && !caminho.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(403, HEADERS_SEGURANCA); return res.end("Proibido");
    }
    // Nunca servir banco de dados, código do servidor ou arquivos ocultos,
    // mesmo que alguém os coloque dentro de public/ por engano.
    const extensao = path.extname(caminho).toLowerCase();
    if ([".db", ".sqlite", ".sqlite3", ".env"].includes(extensao) ||
        path.basename(caminho).startsWith(".")) {
        res.writeHead(403, HEADERS_SEGURANCA); return res.end("Proibido");
    }
    fs.readFile(caminho, (erro, conteudo) => {
        if (erro) { res.writeHead(404, HEADERS_SEGURANCA); return res.end("Não encontrado"); }
        res.writeHead(200, {
            ...HEADERS_SEGURANCA,
            "Content-Type": TIPOS[extensao] || "application/octet-stream"
        });
        res.end(req.method === "HEAD" ? undefined : conteudo);
    });
}

// ------------------------------------------------------------
// Rotas da API
// ------------------------------------------------------------
async function tratarApi(req, res, pathname) {
    if (["POST", "PUT", "PATCH"].includes(req.method)) {
        const tipo = req.headers["content-type"] || "";
        if (!tipo.toLowerCase().startsWith("application/json")) {
            return enviarJson(res, 415, { erro: "Envie o corpo como application/json." });
        }
    }
    const metodo = req.method;
    const partes = pathname.split("/").filter(Boolean); // ["api", ...]

    if (pathname === "/api/saude" && metodo === "GET") {
        return enviarJson(res, 200, { ok: true, servico: "GYM CORE", banco: path.basename(DB_PATH) });
    }

    if (pathname === "/api/estado" && metodo === "GET") {
        return enviarJson(res, 200, lerEstado());
    }

    // Backup no mesmo formato do sistema original (exportar/importar)
    if (pathname === "/api/backup" && metodo === "GET") {
        return enviarJson(res, 200, {
            app: "GYM CORE", formato: 1,
            exportadoEm: new Date().toISOString(),
            dados: lerEstado()
        });
    }
    if (pathname === "/api/backup" && metodo === "POST") {
        const corpo = await lerCorpo(req);
        if (!corpo || corpo.app !== "GYM CORE" || corpo.formato !== 1 ||
            !corpo.dados || typeof corpo.dados !== "object") {
            return enviarJson(res, 400, { erro: "Arquivo não é um backup válido do GYM CORE." });
        }
        for (const chave of Object.keys(COLECOES)) {
            const itens = corpo.dados[chave] || [];
            if (!Array.isArray(itens)) {
                return enviarJson(res, 400, { erro: `Dados inválidos em ${chave}.` });
            }
            for (const item of itens) {
                const problema = validarItem(COLECOES[chave], item);
                if (problema) return enviarJson(res, 400, { erro: problema });
            }
        }
        const chavesConhecidas = ["gymCoreProfile", "gymCoreNutritionGoals", ...Object.keys(COLECOES)];
        for (const chave of Object.keys(corpo.dados)) {
            if (!chavesConhecidas.includes(chave)) {
                return enviarJson(res, 400, { erro: `Chave inesperada no backup: ${chave}.` });
            }
        }
        const erroPerfil = validarPerfil(corpo.dados.gymCoreProfile ?? null);
        if (erroPerfil) return enviarJson(res, 400, { erro: erroPerfil });
        const erroMetas = validarMetas(corpo.dados.gymCoreNutritionGoals ?? null);
        if (erroMetas) return enviarJson(res, 400, { erro: erroMetas });
        aplicarDados(corpo.dados);
        return enviarJson(res, 200, { ok: true });
    }

    // Substituição de uma coleção inteira (usada pelo frontend ao salvar)
    if (partes[1] === "colecoes" && metodo === "PUT") {
        const chave = partes[2];
        const corpo = await lerCorpo(req);
        if (chave === "gymCoreProfile") { const e = validarPerfil(corpo); if (e) return enviarJson(res, 400, { erro: e }); gravarPerfil(corpo); return enviarJson(res, 200, { ok: true }); }
        if (chave === "gymCoreNutritionGoals") { const e = validarMetas(corpo); if (e) return enviarJson(res, 400, { erro: e }); gravarMetas(corpo); return enviarJson(res, 200, { ok: true }); }
        if (!COLECOES[chave]) return enviarJson(res, 404, { erro: "Coleção desconhecida." });
        if (!Array.isArray(corpo)) return enviarJson(res, 400, { erro: "Esperada uma lista de registros." });
        for (const item of corpo) {
            const problema = validarItem(COLECOES[chave], item);
            if (problema) return enviarJson(res, 400, { erro: problema });
        }
        substituirColecao(chave, corpo);
        return enviarJson(res, 200, { ok: true, total: corpo.length });
    }

    // Perfil e metas (registro único)
    if (pathname === "/api/perfil") {
        if (metodo === "GET") return enviarJson(res, 200, lerPerfil());
        if (metodo === "PUT") { const corpo = await lerCorpo(req); const e = validarPerfil(corpo); if (e) return enviarJson(res, 400, { erro: e }); gravarPerfil(corpo); return enviarJson(res, 200, lerPerfil()); }
    }
    if (pathname === "/api/nutricao/metas") {
        if (metodo === "GET") return enviarJson(res, 200, lerMetas());
        if (metodo === "PUT") { const corpo = await lerCorpo(req); const e = validarMetas(corpo); if (e) return enviarJson(res, 400, { erro: e }); gravarMetas(corpo); return enviarJson(res, 200, lerMetas()); }
    }

    // CRUD item a item: /api/<recurso> e /api/<recurso>/<id>
    const recurso = RECURSOS[partes[1]];
    if (recurso) {
        const id = partes[2] !== undefined ? Number(partes[2]) : null;
        if (partes[2] !== undefined && !Number.isInteger(id)) {
            return enviarJson(res, 400, { erro: "Id inválido." });
        }
        if (metodo === "GET" && id === null) {
            const chave = Object.keys(COLECOES).find((k) => COLECOES[k] === recurso);
            return enviarJson(res, 200, lerColecao(chave));
        }
        if (metodo === "POST" && id === null) {
            const item = await lerCorpo(req);
            const problema = validarItem(recurso, item);
            if (problema) return enviarJson(res, 400, { erro: problema });
            if (!item.id) item.id = Date.now();
            gravarItem(recurso, item);
            return enviarJson(res, 201, item);
        }
        if (metodo === "PUT" && id !== null) {
            const item = await lerCorpo(req);
            const problema = validarItem(recurso, item);
            if (problema) return enviarJson(res, 400, { erro: problema });
            item.id = id;
            gravarItem(recurso, item);
            return enviarJson(res, 200, item);
        }
        if (metodo === "DELETE" && id !== null) {
            const resultado = db.prepare(`DELETE FROM ${recurso.tabela} WHERE id = ?`).run(id);
            if (resultado.changes === 0) return enviarJson(res, 404, { erro: "Registro não encontrado." });
            return enviarJson(res, 200, { ok: true });
        }
    }

    return enviarJson(res, 404, { erro: "Rota não encontrada." });
}

const servidor = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
        if (url.pathname.startsWith("/api/")) {
            await tratarApi(req, res, url.pathname);
        } else {
            servirEstatico(req, res, url.pathname);
        }
    } catch (erro) {
        // Detalhe só no console do servidor; cliente recebe mensagem genérica
        if (erro.status) {
            // Erro do cliente (JSON inválido, corpo grande): mensagem segura
            if (!res.headersSent) enviarJson(res, erro.status, { erro: erro.message });
            return;
        }
        console.error("Erro ao tratar requisição:", erro);
        if (!res.headersSent) enviarJson(res, 500, { erro: "Erro interno do servidor." });
    }
});

if (HOST !== "127.0.0.1" && HOST !== "localhost") {
    console.warn("AVISO DE SEGURANÇA: HOST=" + HOST + " expõe o GYM CORE na rede.");
    console.warn("Esta versão ainda não tem login. Não exponha publicamente na internet.");
}

servidor.listen(PORT, HOST, () => {
    console.log("==============================================");
    console.log("  GYM CORE rodando!");
    console.log(`  Abra no navegador: http://localhost:${PORT}`);
    console.log(`  Banco de dados:    ${DB_PATH}`);
    console.log("  Para parar: Ctrl+C nesta janela.");
    console.log("==============================================");
});
