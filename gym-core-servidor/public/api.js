/* ============================================================
   GYM CORE — api.js
   Camada de dados: substitui o localStorage pelo servidor local.
   O script.js continua chamando readStorage/writeStorage com as
   mesmas chaves; aqui os dados ficam num cache em memória e cada
   escrita é sincronizada com a API (PUT /api/colecoes/<chave>),
   que grava nas tabelas do banco SQLite.
   ============================================================ */

"use strict";

window.GymCoreApi = (function () {

    // Cache local com o estado vindo do servidor (mesmas chaves de antes)
    const cache = {};
    let avisoMostrado = false;

    function avisarFalha() {
        if (avisoMostrado) return;
        avisoMostrado = true;
        window.alert(
            "Não foi possível salvar no servidor do GYM CORE.\n" +
            "Confira se o servidor está rodando (janela do comando \"node server.js\") " +
            "e recarregue a página."
        );
    }

    function sincronizar(chave, valor) {
        fetch("/api/colecoes/" + encodeURIComponent(chave), {
            method: "PUT",
            headers: { "Content-Type": "application/json", "X-GymCore-Cliente": "web" },
            body: JSON.stringify(valor)
        }).then(function (resposta) {
            if (!resposta.ok) avisarFalha();
        }).catch(avisarFalha);
    }

    function ler(chave, fallback) {
        if (Object.prototype.hasOwnProperty.call(cache, chave)) {
            const valor = cache[chave];
            const formatoOk = Array.isArray(fallback)
                ? Array.isArray(valor)
                : (valor !== null && typeof valor === "object" && !Array.isArray(valor));
            if (formatoOk) return valor;
        }
        return fallback;
    }

    function gravar(chave, valor) {
        cache[chave] = valor;
        sincronizar(chave, valor);
        return true;
    }

    // Importação de backup: substitui tudo no servidor de uma vez
    function aplicarBackup(dados) {
        Object.keys(cache).forEach(function (chave) { delete cache[chave]; });
        Object.assign(cache, dados);
        fetch("/api/backup", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-GymCore-Cliente": "web" },
            body: JSON.stringify({ app: "GYM CORE", formato: 1, dados: dados })
        }).then(function (resposta) {
            if (!resposta.ok) avisarFalha();
        }).catch(avisarFalha);
        return true;
    }

    // Se o banco estiver vazio mas houver dados antigos no localStorage
    // (versão anterior do sistema), migra automaticamente para o banco.
    function migrarLocalStorageSeNecessario(estadoServidor) {
        const chaves = [
            "gymCoreProfile", "gymCoreWorkouts", "gymCoreCheckpoints",
            "gymCoreEvolution", "gymCoreExercises", "gymCoreNutrition",
            "gymCoreNutritionGoals"
        ];
        const servidorVazio = chaves.every(function (chave) {
            const valor = estadoServidor[chave];
            return valor === undefined || (Array.isArray(valor) && valor.length === 0);
        });
        if (!servidorVazio) return Promise.resolve(estadoServidor);

        const dadosAntigos = {};
        chaves.forEach(function (chave) {
            try {
                const bruto = window.localStorage.getItem(chave);
                if (bruto !== null) dadosAntigos[chave] = JSON.parse(bruto);
            } catch (erro) { /* ignora dado ilegível */ }
        });
        if (Object.keys(dadosAntigos).length === 0) {
            return Promise.resolve(estadoServidor);
        }

        console.info("GYM CORE: migrando dados antigos do localStorage para o banco.");
        return fetch("/api/backup", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-GymCore-Cliente": "web" },
            body: JSON.stringify({ app: "GYM CORE", formato: 1, dados: dadosAntigos })
        }).then(function () {
            return fetch("/api/estado").then(function (r) { return r.json(); });
        }).catch(function () { return estadoServidor; });
    }

    function carregar() {
        return fetch("/api/auth/eu")
            .then(function (resposta) {
                if (!resposta.ok) return null; // sem login: tela de acesso aparece
                return fetch("/api/estado").then(function (r) {
                    if (!r.ok) throw new Error("Servidor respondeu " + r.status);
                    return r.json();
                });
            })
            .then(function (estado) {
                if (estado === null) return {};
                return migrarLocalStorageSeNecessario(estado);
            })
            .then(function (estado) {
                Object.assign(cache, estado);
                return estado;
            })
            .catch(function (erro) {
                console.warn("GYM CORE: não foi possível carregar os dados do servidor.", erro);
                return {};
            });
    }

    return { ler: ler, gravar: gravar, aplicarBackup: aplicarBackup, carregar: carregar };
})();
