/* ============================================================
   GYM CORE — script.js
   ------------------------------------------------------------
   O QUE É: toda a lógica do site (JavaScript puro, sem bibliotecas).
   COMO FUNCIONA: o HTML contém todas as telas (<section class="page">);
   este arquivo mostra uma tela por vez, lê e grava os dados no
   localStorage do navegador e desenha listas, indicadores e o gráfico.

   ORGANIZAÇÃO (de cima para baixo):
     1. Armazenamento local (leitura/escrita segura do localStorage)
     2. Backup — lógica (montar, validar e aplicar um backup)
     3. Navegação entre telas
     4. Perfil e Painel
     5. Treinamentos
     6. Checkpoint diário
     7. Evolução física
     8. Biblioteca de exercícios
     9. Nutrição
    10. Resumos do Painel
    11. Gráfico de evolução (canvas)
    12. Backup — interface (botões da tela "Meu perfil")
   ============================================================ */


// ==========================================
// 1. ARMAZENAMENTO LOCAL (localStorage)
// ==========================================

/**
 * STORAGE_KEYS — Nomes das chaves usadas no localStorage.
 * São os mesmos nomes de antes: os dados já salvos continuam valendo.
 */
const STORAGE_KEYS = {
    perfil: "gymCoreProfile",
    treinos: "gymCoreWorkouts",
    checkpoints: "gymCoreCheckpoints",
    evolucao: "gymCoreEvolution",
    exercicios: "gymCoreExercises",
    nutricao: "gymCoreNutrition",
    metasNutricao: "gymCoreNutritionGoals"
};

// Evita mostrar o aviso de falha ao salvar mais de uma vez por visita
let storageWarningShown = false;

/**
 * isPlainObject — Diz se o valor é um objeto comum ({ ... }), e não lista ou null.
 */
function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * isExpectedKind — Confere se o valor lido tem o mesmo "formato" do valor
 * padrão: lista quando o padrão é lista; objeto quando o padrão é objeto ou null.
 */
function isExpectedKind(value, fallback) {
    return Array.isArray(fallback) ? Array.isArray(value) : isPlainObject(value);
}

/**
 * keepCorruptedCopy — Guarda uma cópia do texto ilegível em "<chave>__corrompido",
 * para que nada seja perdido de vez caso o usuário queira recuperá-lo.
 */
function keepCorruptedCopy(key, rawValue) {
    try {
        localStorage.setItem(key + "__corrompido", rawValue);
    } catch (error) {
        // Sem espaço ou sem acesso ao localStorage: não há o que fazer
    }
}

/**
 * readStorage — Lê e converte (JSON) o valor salvo em uma chave.
 * Devolve "fallback" quando a chave não existe, o localStorage está
 * indisponível, o texto está corrompido ou o formato não é o esperado.
 * Assim, um dado ruim nunca derruba o site inteiro.
 */
function readStorage(key, fallback) {

    let rawValue;

    try {
        rawValue = localStorage.getItem(key);
    } catch (error) {
        console.warn("GYM CORE: não foi possível acessar o localStorage.", error);
        return fallback;
    }

    if (rawValue === null) {
        return fallback;
    }

    try {
        const value = JSON.parse(rawValue);

        if (isExpectedKind(value, fallback)) {
            return value;
        }
    } catch (error) {
        // Texto que não é JSON válido: segue para o tratamento abaixo
    }

    console.warn("GYM CORE: dado inválido em '" + key + "'. Usando o valor padrão.");
    keepCorruptedCopy(key, rawValue);

    return fallback;
}

/**
 * writeStorage — Converte o valor em JSON e grava na chave indicada.
 * Devolve true se gravou. Se falhar (ex.: armazenamento cheio ou bloqueado),
 * avisa o usuário uma única vez e devolve false.
 */
function writeStorage(key, value) {

    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (error) {
        console.warn("GYM CORE: não foi possível salvar '" + key + "'.", error);

        if (!storageWarningShown) {
            storageWarningShown = true;
            window.alert(
                "Não foi possível salvar os dados neste navegador. " +
                "Verifique se o armazenamento local está liberado e tem espaço."
            );
        }

        return false;
    }
}


// ==========================================
// 2. BACKUP — LÓGICA
// ==========================================

// Identificação e versão do arquivo de backup
const BACKUP_APP_NAME = "GYM CORE";
const BACKUP_FORMAT_VERSION = 1;

/**
 * BACKUP_DATA_TYPES — Tipo esperado de cada chave dentro de um backup:
 * "lista" (várias entradas) ou "objeto" (uma única ficha).
 */
const BACKUP_DATA_TYPES = {
    [STORAGE_KEYS.perfil]: "objeto",
    [STORAGE_KEYS.treinos]: "lista",
    [STORAGE_KEYS.checkpoints]: "lista",
    [STORAGE_KEYS.evolucao]: "lista",
    [STORAGE_KEYS.exercicios]: "lista",
    [STORAGE_KEYS.nutricao]: "lista",
    [STORAGE_KEYS.metasNutricao]: "objeto"
};

/**
 * BACKUP_REQUIRED_FIELDS — Campos de texto que cada item das listas precisa ter
 * para as telas conseguirem desenhá-lo. Todo item também precisa de "id".
 */
const BACKUP_REQUIRED_FIELDS = {
    [STORAGE_KEYS.treinos]: ["divisao", "grupo", "exercicio"],
    [STORAGE_KEYS.checkpoints]: ["data"],
    [STORAGE_KEYS.evolucao]: ["data"],
    [STORAGE_KEYS.exercicios]: ["nome", "grupo"],
    [STORAGE_KEYS.nutricao]: ["data", "refeicao"]
};

/**
 * buildBackup — Monta o objeto de backup com todos os dados atuais do site.
 * Formato: { app, formato, exportadoEm, dados: { <chave>: <valor> } }.
 */
function buildBackup() {

    const dados = {};

    Object.keys(BACKUP_DATA_TYPES).forEach(function(key) {

        const isList = BACKUP_DATA_TYPES[key] === "lista";

        const value = readStorage(key, isList ? [] : null);

        // Objetos ainda não preenchidos (ex.: perfil) ficam de fora
        if (value !== null) {
            dados[key] = value;
        }

    });

    return {
        app: BACKUP_APP_NAME,
        formato: BACKUP_FORMAT_VERSION,
        exportadoEm: new Date().toISOString(),
        dados: dados
    };
}

/**
 * validateBackup — Confere se um arquivo lido é um backup utilizável.
 * Devolve { valid: true } ou { valid: false, error: "motivo" }.
 * Chaves desconhecidas dentro de "dados" são ignoradas.
 */
function validateBackup(backup) {

    if (!isPlainObject(backup) || backup.app !== BACKUP_APP_NAME) {
        return { valid: false, error: "O arquivo não é um backup do GYM CORE." };
    }

    if (backup.formato !== BACKUP_FORMAT_VERSION) {
        return { valid: false, error: "Versão de backup não suportada." };
    }

    if (!isPlainObject(backup.dados)) {
        return { valid: false, error: "O backup não contém dados válidos." };
    }

    const keys = Object.keys(BACKUP_DATA_TYPES);

    for (let i = 0; i < keys.length; i++) {

        const key = keys[i];

        if (!Object.prototype.hasOwnProperty.call(backup.dados, key)) {
            continue;
        }

        const value = backup.dados[key];

        if (BACKUP_DATA_TYPES[key] === "objeto") {

            if (!isPlainObject(value)) {
                return { valid: false, error: "Dados inválidos em '" + key + "'." };
            }

            continue;
        }

        if (!Array.isArray(value)) {
            return { valid: false, error: "Dados inválidos em '" + key + "'." };
        }

        const requiredFields = BACKUP_REQUIRED_FIELDS[key] || [];

        for (let j = 0; j < value.length; j++) {

            const item = value[j];

            const hasId = isPlainObject(item) &&
                item.id !== undefined && item.id !== null;

            const hasFields = hasId && requiredFields.every(function(field) {
                return typeof item[field] === "string";
            });

            if (!hasFields) {
                return {
                    valid: false,
                    error: "Registro inválido em '" + key + "' (posição " + (j + 1) + ")."
                };
            }
        }
    }

    return { valid: true };
}

/**
 * applyBackup — Grava os dados de um backup (já validado) no localStorage,
 * substituindo os atuais. Chaves ausentes no backup são removidas, para o site
 * ficar exatamente como no arquivo. Se algo falhar no meio, restaura o que
 * havia antes e devolve false.
 */
function applyBackup(dados) {

    const knownKeys = Object.keys(BACKUP_DATA_TYPES);
    const previousValues = {};

    try {

        // Guarda o estado atual para poder desfazer em caso de erro
        knownKeys.forEach(function(key) {
            previousValues[key] = localStorage.getItem(key);
        });

        knownKeys.forEach(function(key) {

            if (Object.prototype.hasOwnProperty.call(dados, key)) {
                localStorage.setItem(key, JSON.stringify(dados[key]));
            } else {
                localStorage.removeItem(key);
            }

        });

        return true;

    } catch (error) {

        console.warn("GYM CORE: falha ao aplicar o backup. Restaurando dados anteriores.", error);

        knownKeys.forEach(function(key) {

            try {

                // undefined = a chave nem chegou a ser lida; não há o que restaurar
                if (previousValues[key] === undefined) {
                    return;
                }

                if (previousValues[key] === null) {
                    localStorage.removeItem(key);
                } else {
                    localStorage.setItem(key, previousValues[key]);
                }

            } catch (restoreError) {
                // Melhor esforço: segue para a próxima chave
            }

        });

        return false;
    }
}


// ==========================================
// 3. NAVEGAÇÃO ENTRE TELAS
// ==========================================

// Botões do menu lateral (classe .menu-item com o atributo data-view)
const menuItems = document.querySelectorAll(".menu-item");

// Todo elemento com data-view (menu lateral e atalhos da Home) abre uma tela
const navigationButtons = document.querySelectorAll("[data-view]");

// Todas as telas do site
const pages = document.querySelectorAll(".page");

// Título exibido no cabeçalho
const pageTitle = document.querySelector("#page-title");

/**
 * showView — Mostra a tela cujo id é "viewId" e esconde as demais.
 * Destaca o item correspondente do menu lateral, atualiza o título do
 * cabeçalho com o nome desse item e recalcula o que a tela precisa
 * (indicadores do Painel e gráfico da Evolução).
 */
function showView(viewId) {

    const targetPage = document.getElementById(viewId);

    // Ignora destinos que não existem
    if (!targetPage) {
        return;
    }

    // Esconde todas as telas e mostra a selecionada
    pages.forEach(function(page) {
        page.hidden = true;
    });

    targetPage.hidden = false;

    // Destaca no menu o item da tela aberta (mesmo se o clique veio de um atalho da Home)
    menuItems.forEach(function(button) {

        const isCurrent = button.dataset.view === viewId;

        button.classList.toggle("active", isCurrent);

        if (isCurrent) {
            pageTitle.textContent = button.textContent.trim();
        }

    });

    if (viewId === "painel") {

        updateDashboard();
        updateCheckpointDashboard();
        updateDashboardSummaries();

    }

    if (viewId === "evolucao") {
        renderWeightChart();
    }

}

/**
 * EVENTO: clique em qualquer elemento com data-view — abre a tela indicada.
 */
navigationButtons.forEach(function(item) {

    item.addEventListener("click", function() {
        showView(item.dataset.view);
    });

});


// ==========================================
// 4. PERFIL E PAINEL
// ==========================================

// FORMULÁRIO DE PERFIL

/**
 * Elementos da tela "Meu perfil": o formulário e a mensagem de confirmação.
 */
const profileForm = document.querySelector("#profile-form");

const profileMessage = document.querySelector("#profile-message");


/**
 * EVENTO: envio do formulário "Meu perfil" — salva o perfil e atualiza o Painel.
 */
profileForm.addEventListener("submit", function(event) {

    // Impede o recarregamento da página
    event.preventDefault();

    // Captura os valores dos campos
    const profile = {

        nome: document.querySelector("#nome").value,
        idade: document.querySelector("#idade").value,
        sexo: document.querySelector("#sexo").value,

        altura: document.querySelector("#altura").value,
        peso: document.querySelector("#peso").value,

        tempoTreino: document.querySelector("#tempo-treino").value,
        objetivo: document.querySelector("#objetivo").value

    };

    // Armazena os dados no navegador (com tratamento de erro)
    writeStorage(STORAGE_KEYS.perfil, profile);
    updateDashboard();

    // Exibe confirmação
    profileMessage.textContent = "Perfil salvo com sucesso!";

});


/**
 * loadProfile — Preenche o formulário "Meu perfil" com o perfil salvo.
 * Chamada uma vez ao abrir o site. Se não houver perfil salvo
 * (ou se ele estiver ilegível), os campos ficam vazios.
 */
function loadProfile() {

    const profile = readStorage(STORAGE_KEYS.perfil, null);

    if (profile === null) {
        return;
    }

    // "?? ''" evita escrever "undefined" num campo se o perfil salvo estiver incompleto
    document.querySelector("#nome").value = profile.nome ?? "";
    document.querySelector("#idade").value = profile.idade ?? "";
    document.querySelector("#sexo").value = profile.sexo ?? "";

    document.querySelector("#altura").value = profile.altura ?? "";
    document.querySelector("#peso").value = profile.peso ?? "";

    document.querySelector("#tempo-treino").value = profile.tempoTreino ?? "";
    document.querySelector("#objetivo").value = profile.objetivo ?? "";

}


// Executa ao abrir o sistema
loadProfile();

/**
 * OBJECTIVE_LABELS — Nome de exibição de cada objetivo do perfil.
 * Os valores gravados (ex.: "forca") continuam iguais; só o texto na tela muda.
 */
const OBJECTIVE_LABELS = {
    hipertrofia: "Hipertrofia",
    emagrecimento: "Emagrecimento",
    manutencao: "Manutenção",
    forca: "Ganho de força"
};

/**
 * updateDashboard — Atualiza a saudação do Painel (nome, objetivo) e o
 * card "Peso atual" com os dados do perfil. Sem perfil salvo, mostra
 * a mensagem padrão pedindo o cadastro.
 */
function updateDashboard() {

    // Recupera o perfil armazenado
    const profile = readStorage(STORAGE_KEYS.perfil, null);

    // Verifica se existe um cadastro
    if (profile === null) {

        document.querySelector("#welcome-name").textContent =
            "Bem-vindo ao GYM CORE!";

        document.querySelector("#welcome-goal").textContent =
            "Cadastre seu perfil para começar.";

        document.querySelector("#dashboard-weight").textContent =
            "-- kg";

        return;
    }

    // Atualiza a saudação
    document.querySelector("#welcome-name").textContent =
        `Olá, ${profile.nome ?? ""}!`;

    // Atualiza o objetivo (usa o nome de exibição; se for desconhecido, mostra como veio)
    const objectiveLabel = OBJECTIVE_LABELS[profile.objetivo] || profile.objetivo || "--";

    document.querySelector("#welcome-goal").textContent =
        `Seu objetivo atual: ${objectiveLabel}.`;

    // Atualiza o peso
    document.querySelector("#dashboard-weight").textContent =
        `${profile.peso ?? "--"} kg`;

}


// Atualiza o painel ao abrir o sistema
updateDashboard();

// MÓDULO DE TREINAMENTOS

/**
 * Elementos da tela Treinamentos: formulário, lista "Minha rotina" e mensagem de status.
 */
const workoutForm = document.querySelector("#workout-form");

// Id do registro em edição no formulário (null = modo cadastro, não está editando)
let editingWorkoutId = null;

const workoutList = document.querySelector("#workout-list");

const workoutMessage = document.querySelector("#workout-message");




/**
 * getWorkouts — Devolve a lista de exercícios da rotina (lista vazia se não houver).
 */
function getWorkouts() {
    return readStorage(STORAGE_KEYS.treinos, []);
}


/**
 * saveWorkouts — Grava a lista completa de exercícios da rotina.
 */
function saveWorkouts(workouts) {
    return writeStorage(STORAGE_KEYS.treinos, workouts);
}


/**
 * normalizeMuscleGroup — Padroniza o nome do grupo muscular.
 * "Posteriores" (nome antigo) e "Posterior" são o mesmo grupo; o padrão é "Posterior".
 */
function normalizeMuscleGroup(group) {
    return group === "Posteriores" ? "Posterior" : group;
}


/**
 * EVENTO: envio do formulário de Treinamentos — cadastra um exercício novo
 * ou, se houver um em edição, atualiza o existente.
 */
workoutForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const workout = {

        divisao: document.querySelector("#divisao").value,
        grupo: document.querySelector("#grupo-muscular").value,
        exercicio: document.querySelector("#exercicio").value.trim(),
        series: Number(document.querySelector("#series").value),
        repeticoes: Number(document.querySelector("#repeticoes").value),
        carga: Number(document.querySelector("#carga").value)

    };

    const workouts = getWorkouts();

    if (editingWorkoutId !== null) {

        // Atualiza o exercício existente
        const updatedWorkouts = workouts.map(function(item) {

            if (item.id === editingWorkoutId) {

                return {
                    ...workout,
                    id: item.id
                };

            }

            return item;

        });

        saveWorkouts(updatedWorkouts);

        workoutMessage.textContent = "Exercício atualizado!";

    } else {

        // Cadastra um novo exercício
        workout.id = Date.now();

        workouts.push(workout);

        saveWorkouts(workouts);

        workoutMessage.textContent = "Exercício adicionado!";

    }

    // Finaliza o processo de edição
    editingWorkoutId = null;

    workoutForm.reset();

    document.querySelector("#carga").value = "0";

    document.querySelector("#workout-submit").textContent =
        "Adicionar exercício";

    renderWorkouts();

});


/**
 * renderWorkouts — Desenha a lista "Minha rotina" da tela Treinamentos.
 * Agrupa os exercícios por divisão (Treino A, B...) e cria os botões Editar e Excluir.
 * Chamada ao abrir o site e após cadastrar, editar ou excluir.
 */
function renderWorkouts() {

    const workouts = getWorkouts();

    workoutList.replaceChildren();

    if (workouts.length === 0) {

        const message = document.createElement("p");

        message.className = "empty-message";

        message.textContent = "Nenhum exercício cadastrado.";

        workoutList.appendChild(message);

        return;

    }

    // Agrupa os exercícios por divisão
    const divisions = {};

    workouts.forEach(function(workout) {

        if (!divisions[workout.divisao]) {

            divisions[workout.divisao] = [];

        }

        divisions[workout.divisao].push(workout);

    });


    // Percorre as divisões
    Object.keys(divisions).forEach(function(division) {

        const group = document.createElement("div");

        group.className = "workout-group";

        const title = document.createElement("h3");

        title.textContent = division;

        group.appendChild(title);


        // Percorre os exercícios da divisão
        divisions[division].forEach(function(workout) {

            const exercise = document.createElement("div");

            exercise.className = "workout-exercise";


            const information = document.createElement("div");

            const name = document.createElement("strong");

            name.textContent = workout.exercicio;

            const details = document.createElement("p");

            details.textContent =
                `${normalizeMuscleGroup(workout.grupo)} | ${workout.series} séries × ` +
                `${workout.repeticoes} repetições | ${workout.carga} kg`;


            information.appendChild(name);

            information.appendChild(details);


            // Botão de edição
const editButton = document.createElement("button");

editButton.type = "button";
editButton.className = "btn-edit";
editButton.textContent = "Editar";

editButton.addEventListener("click", function() {
    editWorkout(workout.id);
});


// Botão de exclusão
const deleteButton = document.createElement("button");

deleteButton.type = "button";
deleteButton.className = "btn-delete";
deleteButton.textContent = "Excluir";

deleteButton.addEventListener("click", function() {
    deleteWorkout(workout.id);
});


// Agrupamento dos botões
const actions = document.createElement("div");

actions.className = "workout-actions";

actions.appendChild(editButton);
actions.appendChild(deleteButton);


// Montagem do exercício
exercise.appendChild(information);
exercise.appendChild(actions);

group.appendChild(exercise);

});


        workoutList.appendChild(group);

    });

}


/**
 * deleteWorkout — Exclui o exercício de id informado e redesenha a lista.
 * Se esse exercício estava aberto para edição, cancela a edição e limpa o
 * formulário (antes, salvar depois disso mostrava "atualizado" sem salvar nada).
 */
function deleteWorkout(id) {

    const workouts = getWorkouts();

    const updatedWorkouts = workouts.filter(function(workout) {

        return workout.id !== id;

    });

    saveWorkouts(updatedWorkouts);

    if (editingWorkoutId === id) {

        editingWorkoutId = null;

        workoutForm.reset();

        document.querySelector("#carga").value = "0";

        document.querySelector("#workout-submit").textContent =
            "Adicionar exercício";

    }

    renderWorkouts();

}


// Carrega os exercícios ao abrir o sistema
renderWorkouts();

    // EDITAR EXERCÍCIO

/**
 * editWorkout — Coloca o exercício de id informado no formulário para edição.
 * Guarda o id em editingWorkoutId e troca o texto do botão para "Salvar alterações".
 */
function editWorkout(id) {

    const workouts = getWorkouts();

    const workout = workouts.find(function(item) {

        return item.id === id;

    });

    if (!workout) {
        return;
    }

    // Preenche o formulário
    document.querySelector("#divisao").value = workout.divisao;

    document.querySelector("#grupo-muscular").value =
        normalizeMuscleGroup(workout.grupo);

    document.querySelector("#exercicio").value = workout.exercicio;

    document.querySelector("#series").value = workout.series;

    document.querySelector("#repeticoes").value = workout.repeticoes;

    document.querySelector("#carga").value = workout.carga;

    // Guarda o identificador do exercício
    editingWorkoutId = id;

    // Altera o texto do botão
    document.querySelector("#workout-submit").textContent =
        "Salvar alterações";

    // Posiciona a tela no formulário
    workoutForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}
// ======================================
// MÓDULO CHECKPOINT DIÁRIO
// ======================================

/**
 * Elementos da tela Checkpoint: formulário, histórico, mensagem de status e botão de envio.
 */
const checkpointForm = document.querySelector("#checkpoint-form");
const checkpointList = document.querySelector("#checkpoint-list");
const checkpointMessage = document.querySelector("#checkpoint-message");
const checkpointSubmit = document.querySelector("#checkpoint-submit");

// Id do registro em edição no formulário (null = modo cadastro, não está editando)
let editingCheckpointId = null;


/**
 * setCurrentDate — Preenche o campo de data do Checkpoint com o dia de hoje (data local).
 */
function setCurrentDate() {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    document.querySelector("#checkpoint-date").value =
        `${year}-${month}-${day}`;
}

setCurrentDate();


/**
 * getCheckpoints — Devolve a lista de checkpoints diários (lista vazia se não houver).
 */
function getCheckpoints() {
    return readStorage(STORAGE_KEYS.checkpoints, []);
}


/**
 * saveCheckpoints — Grava a lista completa de checkpoints diários.
 */
function saveCheckpoints(checkpoints) {
    return writeStorage(STORAGE_KEYS.checkpoints, checkpoints);
}


/**
 * EVENTO: envio do formulário de Checkpoint — cadastra um registro diário
 * ou atualiza o que está em edição.
 */
checkpointForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const checkpoint = {
        data: document.querySelector("#checkpoint-date").value,
        sono: Number(document.querySelector("#checkpoint-sleep").value),
        agua: Number(document.querySelector("#checkpoint-water").value),
        energia: document.querySelector("#checkpoint-energy").value,
        treinamento: document.querySelector("#checkpoint-training").value,
        observacoes: document.querySelector("#checkpoint-notes").value.trim()
    };

    const checkpoints = getCheckpoints();

    if (editingCheckpointId !== null) {

        const updatedCheckpoints = checkpoints.map(function(item) {

            if (item.id === editingCheckpointId) {
                return {
                    ...checkpoint,
                    id: item.id
                };
            }

            return item;

        });

        saveCheckpoints(updatedCheckpoints);

        checkpointMessage.textContent = "Registro atualizado!";

    } else {

        checkpoint.id = Date.now();

        checkpoints.push(checkpoint);

        saveCheckpoints(checkpoints);

        checkpointMessage.textContent = "Registro salvo com sucesso!";

    }

    editingCheckpointId = null;

    checkpointForm.reset();

    checkpointSubmit.textContent = "Salvar registro";

    setCurrentDate();

    renderCheckpoints();

    updateCheckpointDashboard();

});


/**
 * renderCheckpoints — Desenha o "Histórico diário" do Checkpoint, do mais recente
 * ao mais antigo, com botões Editar e Excluir em cada registro.
 */
function renderCheckpoints() {

    const checkpoints = getCheckpoints();

    checkpointList.replaceChildren();

    if (checkpoints.length === 0) {

        const message = document.createElement("p");

        message.className = "empty-message";
        message.textContent = "Nenhum registro diário encontrado.";

        checkpointList.appendChild(message);

        return;
    }

    // Organiza os registros do mais recente para o mais antigo
    checkpoints.sort(function(a, b) {
        return b.data.localeCompare(a.data);
    });

    checkpoints.forEach(function(checkpoint) {

        const card = document.createElement("div");
        card.className = "workout-group";

        const title = document.createElement("h3");

        title.textContent = checkpoint.data.split("-").reverse().join("/");

        const details = document.createElement("p");

        details.textContent =
            `Sono: ${checkpoint.sono}h | ` +
            `Água: ${checkpoint.agua}L | ` +
            `Energia: ${checkpoint.energia} | ` +
            `Treinamento: ${checkpoint.treinamento}`;

        const notes = document.createElement("p");

        notes.textContent = checkpoint.observacoes || "Sem observações.";

        const actions = document.createElement("div");
        actions.className = "workout-actions";

        // Botão editar
        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn-edit";
        editButton.textContent = "Editar";

        editButton.addEventListener("click", function() {
            editCheckpoint(checkpoint.id);
        });

        // Botão excluir
        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "btn-delete";
        deleteButton.textContent = "Excluir";

        deleteButton.addEventListener("click", function() {
            deleteCheckpoint(checkpoint.id);
        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

        card.appendChild(title);
        card.appendChild(details);
        card.appendChild(notes);
        card.appendChild(actions);

        checkpointList.appendChild(card);

    });

}


/**
 * editCheckpoint — Coloca o checkpoint de id informado no formulário para edição.
 */
function editCheckpoint(id) {

    const checkpoints = getCheckpoints();

    const checkpoint = checkpoints.find(function(item) {
        return item.id === id;
    });

    if (!checkpoint) return;

    document.querySelector("#checkpoint-date").value = checkpoint.data;
    document.querySelector("#checkpoint-sleep").value = checkpoint.sono;
    document.querySelector("#checkpoint-water").value = checkpoint.agua;
    document.querySelector("#checkpoint-energy").value = checkpoint.energia;
    document.querySelector("#checkpoint-training").value = checkpoint.treinamento;
    document.querySelector("#checkpoint-notes").value = checkpoint.observacoes;

    editingCheckpointId = id;

    checkpointSubmit.textContent = "Salvar alterações";

    checkpointForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

}


/**
 * deleteCheckpoint — Exclui o checkpoint de id informado, limpa o formulário se ele
 * estava em edição e atualiza o histórico e os indicadores do Painel.
 */
function deleteCheckpoint(id) {

    const checkpoints = getCheckpoints();

    const updatedCheckpoints = checkpoints.filter(function(item) {
        return item.id !== id;
    });

    saveCheckpoints(updatedCheckpoints);

    if (editingCheckpointId === id) {
        editingCheckpointId = null;
        checkpointForm.reset();
        checkpointSubmit.textContent = "Salvar registro";
        setCurrentDate();
    }

    renderCheckpoints();

    updateCheckpointDashboard();

}


// Carrega o histórico ao abrir o sistema
renderCheckpoints();

// ======================================
// ATUALIZAÇÃO DOS INDICADORES DO DASHBOARD
// ======================================

/**
 * updateCheckpointDashboard — Calcula, só com os registros do MÊS ATUAL, os cards do Painel:
 * registros no mês, treinos realizados, média de sono e média de água.
 */
function updateCheckpointDashboard() {

    const checkpoints = getCheckpoints();

    // Identifica o mês e ano atuais
    const today = new Date();

    const currentMonth =
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;

    // Filtra os registros do mês atual
    const monthlyCheckpoints = checkpoints.filter(function(item) {
        return item.data.startsWith(currentMonth);
    });

    // Conta os treinamentos realizados
    const trainingDays = monthlyCheckpoints.filter(function(item) {
        return item.treinamento === "Realizado";
    });

    // Calcula as médias
    let averageSleep = 0;
    let averageWater = 0;

    if (monthlyCheckpoints.length > 0) {

        const totalSleep = monthlyCheckpoints.reduce(function(total, item) {
            return total + item.sono;
        }, 0);

        const totalWater = monthlyCheckpoints.reduce(function(total, item) {
            return total + item.agua;
        }, 0);

        averageSleep = totalSleep / monthlyCheckpoints.length;
        averageWater = totalWater / monthlyCheckpoints.length;
    }

    // Atualiza os indicadores na tela
    document.querySelector("#dashboard-checkpoints").textContent =
        monthlyCheckpoints.length;

    document.querySelector("#dashboard-training-days").textContent =
        trainingDays.length;

    document.querySelector("#dashboard-sleep").textContent =
        `${averageSleep.toFixed(1)}h`;

    document.querySelector("#dashboard-water").textContent =
        `${averageWater.toFixed(1)} L`;

}


// Atualiza os indicadores ao abrir o sistema
updateCheckpointDashboard();

// ==========================================
// MÓDULO: EVOLUÇÃO FÍSICA
// ==========================================

/**
 * Elementos da tela Evolução: formulário, histórico, mensagem de status e botão de envio.
 */
const evolutionForm = document.querySelector("#evolution-form");
const evolutionHistory = document.querySelector("#evolution-history");
const evolutionMessage = document.querySelector("#evolution-message");
const evolutionSubmit = document.querySelector("#evolution-submit");

// Id do registro em edição no formulário (null = modo cadastro, não está editando)
let editingEvolutionId = null;


/**
 * setEvolutionDate — Preenche o campo de data da Evolução com o dia de hoje (data local).
 */
function setEvolutionDate() {
    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    document.querySelector("#evolution-date").value =
        `${year}-${month}-${day}`;
}

setEvolutionDate();


/**
 * getEvolutions — Devolve a lista de registros de evolução física (lista vazia se não houver).
 */
function getEvolutions() {
    return readStorage(STORAGE_KEYS.evolucao, []);
}


/**
 * saveEvolutions — Grava a lista completa de registros de evolução física.
 */
function saveEvolutions(evolutions) {
    return writeStorage(STORAGE_KEYS.evolucao, evolutions);
}


/**
 * EVENTO: envio do formulário de Evolução — cadastra um registro de peso e medidas
 * ou atualiza o que está em edição, e redesenha histórico, cards e gráfico.
 */
evolutionForm.addEventListener("submit", function(event) {
    event.preventDefault();

    const evolution = {
        data: document.querySelector("#evolution-date").value,
        peso: Number(document.querySelector("#evolution-weight").value),

        peitoral: document.querySelector("#evolution-chest").value
            ? Number(document.querySelector("#evolution-chest").value)
            : null,

        cintura: document.querySelector("#evolution-waist").value
            ? Number(document.querySelector("#evolution-waist").value)
            : null,

        braco: document.querySelector("#evolution-arm").value
            ? Number(document.querySelector("#evolution-arm").value)
            : null,

        coxa: document.querySelector("#evolution-thigh").value
            ? Number(document.querySelector("#evolution-thigh").value)
            : null,

        observacoes: document.querySelector("#evolution-notes").value.trim()
    };

    const evolutions = getEvolutions();

    // Verifica se está editando um registro
    if (editingEvolutionId !== null) {

        const updatedEvolutions = evolutions.map(function(item) {
            if (item.id === editingEvolutionId) {
                return { ...evolution, id: item.id };
            }

            return item;
        });

        saveEvolutions(updatedEvolutions);

        evolutionMessage.textContent = "Registro atualizado com sucesso!";

    } else {

        evolution.id = Date.now();

        evolutions.push(evolution);

        saveEvolutions(evolutions);

        evolutionMessage.textContent = "Registro salvo com sucesso!";
    }

    editingEvolutionId = null;

    evolutionForm.reset();

    evolutionSubmit.textContent = "Salvar registro";

    setEvolutionDate();

    renderEvolutions();
    updateEvolutionIndicators();
    renderWeightChart();

});


/**
 * renderEvolutions — Desenha o "Histórico de evolução" (peso e medidas), do mais
 * recente ao mais antigo, com botões Editar e Excluir.
 */
function renderEvolutions() {

    const evolutions = getEvolutions();

    evolutionHistory.replaceChildren();

    if (evolutions.length === 0) {

        const message = document.createElement("p");

        message.className = "empty-message";
        message.textContent = "Nenhum registro de evolução encontrado.";

        evolutionHistory.appendChild(message);

        return;
    }

    // Ordena do registro mais recente para o mais antigo
    evolutions.sort(function(a, b) {
        return b.data.localeCompare(a.data);
    });

    evolutions.forEach(function(item) {

        const card = document.createElement("div");
        card.className = "workout-group";

        const title = document.createElement("h3");

        title.textContent = item.data.split("-").reverse().join("/");

        const details = document.createElement("p");

        details.textContent =
            `Peso: ${item.peso} kg | ` +
            `Peitoral: ${item.peitoral ?? "--"} cm | ` +
            `Cintura: ${item.cintura ?? "--"} cm | ` +
            `Braço: ${item.braco ?? "--"} cm | ` +
            `Coxa: ${item.coxa ?? "--"} cm`;

        const notes = document.createElement("p");

        notes.textContent = item.observacoes || "Sem observações.";

        const actions = document.createElement("div");
        actions.className = "workout-actions";

        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn-edit";
        editButton.textContent = "Editar";

        editButton.addEventListener("click", function() {
            editEvolution(item.id);
        });

        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "btn-delete";
        deleteButton.textContent = "Excluir";

        deleteButton.addEventListener("click", function() {
            deleteEvolution(item.id);
        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

        card.appendChild(title);
        card.appendChild(details);
        card.appendChild(notes);
        card.appendChild(actions);

        evolutionHistory.appendChild(card);
    });
}


/**
 * editEvolution — Coloca o registro de evolução de id informado no formulário para edição.
 */
function editEvolution(id) {

    const evolutions = getEvolutions();

    const evolution = evolutions.find(function(item) {
        return item.id === id;
    });

    if (!evolution) return;

    document.querySelector("#evolution-date").value = evolution.data;
    document.querySelector("#evolution-weight").value = evolution.peso;
    document.querySelector("#evolution-chest").value = evolution.peitoral ?? "";
    document.querySelector("#evolution-waist").value = evolution.cintura ?? "";
    document.querySelector("#evolution-arm").value = evolution.braco ?? "";
    document.querySelector("#evolution-thigh").value = evolution.coxa ?? "";
    document.querySelector("#evolution-notes").value = evolution.observacoes;

    editingEvolutionId = id;

    evolutionSubmit.textContent = "Salvar alterações";

    evolutionForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


/**
 * deleteEvolution — Exclui o registro de evolução de id informado e atualiza
 * histórico, cards e gráfico.
 */
function deleteEvolution(id) {

    const evolutions = getEvolutions();

    const updatedEvolutions = evolutions.filter(function(item) {
        return item.id !== id;
    });

    saveEvolutions(updatedEvolutions);

    if (editingEvolutionId === id) {

        editingEvolutionId = null;

        evolutionForm.reset();

        evolutionSubmit.textContent = "Salvar registro";

        setEvolutionDate();
    }

    renderEvolutions();

    updateEvolutionIndicators();
    
    renderWeightChart();

    
}


/**
 * updateEvolutionIndicators — Atualiza os cards da Evolução (valor inicial, atual e variação)
 * para o indicador escolhido no seletor (peso, peitoral, cintura, braço ou coxa).
 */
function updateEvolutionIndicators() {

    const metricSelector = document.querySelector("#evolution-metric");
    const selectedMetric = metricSelector.value;

    const metricNames = {
        peso: "Peso",
        peitoral: "Peitoral",
        cintura: "Cintura",
        braco: "Braço",
        coxa: "Coxa"
    };

    const unit = selectedMetric === "peso" ? "kg" : "cm";

    // Atualiza os títulos dos cartões
    document.querySelector("#initial-weight-title").textContent =
        `${metricNames[selectedMetric]} inicial`;

    document.querySelector("#current-weight-title").textContent =
        `${metricNames[selectedMetric]} atual`;

    document.querySelector("#weight-variation-title").textContent =
        `Variação de ${metricNames[selectedMetric].toLowerCase()}`;

    const initialWeight = document.querySelector("#initial-weight");
    const currentWeight = document.querySelector("#current-weight");
    const weightVariation = document.querySelector("#weight-variation");

    // Recupera apenas registros com a métrica selecionada
    const evolutions = getEvolutions()
        .filter(function(item) {
            return item[selectedMetric] !== null &&
                item[selectedMetric] !== undefined &&
                item[selectedMetric] !== "";
        })
        .sort(function(a, b) {
            return a.data.localeCompare(b.data);
        });

    // Verifica se existem registros
    if (evolutions.length === 0) {

        initialWeight.textContent = `-- ${unit}`;
        currentWeight.textContent = `-- ${unit}`;
        weightVariation.textContent = `-- ${unit}`;

        return;
    }

    // Primeiro e último registro da métrica
    const firstRecord = Number(evolutions[0][selectedMetric]);

    const lastRecord = Number(
        evolutions[evolutions.length - 1][selectedMetric]
    );

    // Calcula a variação
    const variation = lastRecord - firstRecord;

    initialWeight.textContent = `${firstRecord.toFixed(1)} ${unit}`;

    currentWeight.textContent = `${lastRecord.toFixed(1)} ${unit}`;

    const signal = variation > 0 ? "+" : "";

    weightVariation.textContent =
        `${signal}${variation.toFixed(1)} ${unit}`;

}


// Inicialização do módulo
renderEvolutions();
updateEvolutionIndicators();

// ==========================================
// MÓDULO: BIBLIOTECA DE EXERCÍCIOS
// ==========================================

/**
 * Elementos da tela Biblioteca: formulário, lista, mensagem, botão de envio e filtro de grupo.
 */
const exerciseForm = document.querySelector("#exercise-form");
const exerciseList = document.querySelector("#exercise-list");
const exerciseMessage = document.querySelector("#exercise-message");
const exerciseSubmit = document.querySelector("#exercise-submit");
const exerciseFilter = document.querySelector("#exercise-filter");

// Id do registro em edição no formulário (null = modo cadastro, não está editando)
let editingExerciseId = null;


/**
 * getExercises — Devolve a lista de exercícios da Biblioteca (lista vazia se não houver).
 */
function getExercises() {
    return readStorage(STORAGE_KEYS.exercicios, []);
}


/**
 * saveExercises — Grava a lista completa de exercícios da Biblioteca.
 */
function saveExercises(exercises) {
    return writeStorage(STORAGE_KEYS.exercicios, exercises);
}


/**
 * EVENTO: envio do formulário da Biblioteca — cadastra um exercício
 * ou atualiza o que está em edição.
 */
exerciseForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const exercise = {
        nome: document.querySelector("#exercise-name").value.trim(),
        grupo: document.querySelector("#exercise-group").value,
        descricao: document.querySelector("#exercise-description").value.trim()
    };

    const exercises = getExercises();

    if (editingExerciseId !== null) {

        const updatedExercises = exercises.map(function(item) {

            if (item.id === editingExerciseId) {
                return { ...exercise, id: item.id };
            }

            return item;
        });

        saveExercises(updatedExercises);

        exerciseMessage.textContent = "Exercício atualizado com sucesso!";

    } else {

        exercise.id = Date.now();

        exercises.push(exercise);

        saveExercises(exercises);

        exerciseMessage.textContent = "Exercício cadastrado com sucesso!";
    }

    editingExerciseId = null;

    exerciseForm.reset();

    exerciseSubmit.textContent = "Cadastrar exercício";

    renderExercises();
});


/**
 * renderExercises — Desenha "Exercícios cadastrados" da Biblioteca, em ordem alfabética,
 * aplicando o filtro de grupo muscular escolhido.
 */
function renderExercises() {

    const exercises = getExercises();

    const selectedGroup = exerciseFilter.value;

    exerciseList.replaceChildren();

    // Aplica o filtro selecionado
    const filteredExercises = exercises.filter(function(item) {

        return selectedGroup === "" || item.grupo === selectedGroup;

    });

    if (filteredExercises.length === 0) {

        const message = document.createElement("p");

        message.className = "empty-message";

        message.textContent = exercises.length === 0
            ? "Nenhum exercício cadastrado."
            : "Nenhum exercício encontrado neste grupo muscular.";

        exerciseList.appendChild(message);

        return;
    }

    // Organiza alfabeticamente
    filteredExercises.sort(function(a, b) {
        return a.nome.localeCompare(b.nome);
    });

    filteredExercises.forEach(function(item) {

        const card = document.createElement("div");

        card.className = "workout-group";

        const title = document.createElement("h3");
        title.textContent = item.nome;

        const group = document.createElement("p");
        group.textContent = `Grupo muscular: ${item.grupo}`;

        const description = document.createElement("p");
        description.textContent = item.descricao || "Sem descrição.";

        const actions = document.createElement("div");
        actions.className = "workout-actions";

        // Botão editar
        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn-edit";
        editButton.textContent = "Editar";

        editButton.addEventListener("click", function() {
            editExercise(item.id);
        });

        // Botão excluir
        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "btn-delete";
        deleteButton.textContent = "Excluir";

        deleteButton.addEventListener("click", function() {
            deleteExercise(item.id);
        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

        card.appendChild(title);
        card.appendChild(group);
        card.appendChild(description);
        card.appendChild(actions);

        exerciseList.appendChild(card);
    });
}


/**
 * editExercise — Coloca o exercício da Biblioteca de id informado no formulário para edição.
 */
function editExercise(id) {

    const exercises = getExercises();

    const exercise = exercises.find(function(item) {
        return item.id === id;
    });

    if (!exercise) return;

    document.querySelector("#exercise-name").value = exercise.nome;

    document.querySelector("#exercise-group").value = exercise.grupo;

    document.querySelector("#exercise-description").value =
        exercise.descricao;

    editingExerciseId = id;

    exerciseSubmit.textContent = "Salvar alterações";

    exerciseForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


/**
 * deleteExercise — Exclui o exercício da Biblioteca de id informado e limpa o formulário
 * se ele estava em edição.
 */
function deleteExercise(id) {

    const exercises = getExercises();

    const updatedExercises = exercises.filter(function(item) {
        return item.id !== id;
    });

    saveExercises(updatedExercises);

    if (editingExerciseId === id) {

        editingExerciseId = null;

        exerciseForm.reset();

        exerciseSubmit.textContent = "Cadastrar exercício";
    }

    renderExercises();
}


/**
 * EVENTO: mudança do filtro de grupo muscular da Biblioteca — redesenha a lista.
 */
exerciseFilter.addEventListener("change", function() {
    renderExercises();
});


// Inicializa a biblioteca
renderExercises();

// ==========================================
// MÓDULO: NUTRIÇÃO
// ==========================================

/**
 * Elementos da tela Nutrição: formulário de alimentos, histórico, mensagem, botão de envio
 * e seletor da data consultada.
 */
const nutritionForm = document.querySelector("#nutrition-form");
const nutritionHistory = document.querySelector("#nutrition-history");
const nutritionMessage = document.querySelector("#nutrition-message");
const nutritionSubmit = document.querySelector("#nutrition-submit");
const nutritionFilterDate = document.querySelector("#nutrition-filter-date");

/**
 * Elementos do formulário "Metas diárias" da Nutrição e sua mensagem de confirmação.
 */
const nutritionGoalForm = document.querySelector("#nutrition-goal-form");
const nutritionGoalMessage = document.querySelector("#nutrition-goal-message");

// Id do registro em edição no formulário (null = modo cadastro, não está editando)
let editingNutritionId = null;


// ==========================================
// DATAS
// ==========================================

/**
 * setNutritionDates — Preenche a data do registro e a data de consulta da Nutrição com hoje (data local).
 */
function setNutritionDates() {

    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    const currentDate = `${year}-${month}-${day}`;

    document.querySelector("#nutrition-date").value = currentDate;
    nutritionFilterDate.value = currentDate;
}

setNutritionDates();


// ==========================================
// ARMAZENAMENTO DOS ALIMENTOS
// ==========================================

/**
 * getNutritionRecords — Devolve a lista de alimentos registrados (lista vazia se não houver).
 */
function getNutritionRecords() {
    return readStorage(STORAGE_KEYS.nutricao, []);
}


/**
 * saveNutritionRecords — Grava a lista completa de alimentos registrados.
 */
function saveNutritionRecords(records) {
    return writeStorage(STORAGE_KEYS.nutricao, records);
}


// ==========================================
// ARMAZENAMENTO DAS METAS
// ==========================================

/**
 * getNutritionGoals — Devolve as metas diárias (calorias, proteínas, carboidratos
 * e gorduras). Campos ausentes assumem 0, que a tela mostra como "--".
 */
function getNutritionGoals() {

    const defaultGoals = {
        calorias: 0,
        proteinas: 0,
        carboidratos: 0,
        gorduras: 0
    };

    return { ...defaultGoals, ...readStorage(STORAGE_KEYS.metasNutricao, defaultGoals) };
}


/**
 * saveNutritionGoals — Grava as metas diárias de nutrição.
 */
function saveNutritionGoals(goals) {
    return writeStorage(STORAGE_KEYS.metasNutricao, goals);
}


/**
 * loadNutritionGoals — Preenche o formulário "Metas diárias" com as metas salvas.
 */
function loadNutritionGoals() {

    const goals = getNutritionGoals();

    document.querySelector("#goal-calories").value =
        goals.calorias || "";

    document.querySelector("#goal-protein").value =
        goals.proteinas || "";

    document.querySelector("#goal-carbs").value =
        goals.carboidratos || "";

    document.querySelector("#goal-fats").value =
        goals.gorduras || "";
}

loadNutritionGoals();


// ==========================================
// CADASTRO E EDIÇÃO DE ALIMENTOS
// ==========================================

/**
 * EVENTO: envio do formulário "Registrar alimentação" — cadastra um alimento
 * ou atualiza o que está em edição.
 */
nutritionForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const nutrition = {

        data: document.querySelector("#nutrition-date").value,

        refeicao: document.querySelector("#meal-type").value,

        alimento: document.querySelector("#food-name").value.trim(),

        quantidade: Number(document.querySelector("#food-quantity").value),

        calorias: Number(document.querySelector("#food-calories").value),

        proteinas: Number(document.querySelector("#food-protein").value),

        carboidratos: Number(document.querySelector("#food-carbs").value),

        gorduras: Number(document.querySelector("#food-fats").value)
    };

    const records = getNutritionRecords();

    if (editingNutritionId !== null) {

        const updatedRecords = records.map(function(item) {

            if (item.id === editingNutritionId) {
                return { ...nutrition, id: item.id };
            }

            return item;
        });

        saveNutritionRecords(updatedRecords);

        nutritionMessage.textContent = "Alimento atualizado com sucesso!";

    } else {

        nutrition.id = Date.now();

        records.push(nutrition);

        saveNutritionRecords(records);

        nutritionMessage.textContent = "Alimento registrado com sucesso!";
    }

    editingNutritionId = null;

    nutritionForm.reset();

    nutritionSubmit.textContent = "Registrar alimento";

    document.querySelector("#nutrition-date").value = nutrition.data;

    // Atualiza a consulta para a data do registro
    nutritionFilterDate.value = nutrition.data;

    renderNutrition();
    updateNutritionIndicators();
});


// ==========================================
// HISTÓRICO ALIMENTAR
// ==========================================

/**
 * renderNutrition — Desenha o "Histórico alimentar" da data consultada,
 * com botões Editar e Excluir em cada alimento.
 */
function renderNutrition() {

    const records = getNutritionRecords();

    const selectedDate = nutritionFilterDate.value;

    nutritionHistory.replaceChildren();

    const filteredRecords = records.filter(function(item) {

        return item.data === selectedDate;

    });

    if (filteredRecords.length === 0) {

        const message = document.createElement("p");

        message.className = "empty-message";
        message.textContent = "Nenhum alimento registrado nesta data.";

        nutritionHistory.appendChild(message);

        return;
    }

    // Ordena por tipo de refeição
    filteredRecords.sort(function(a, b) {

        return a.refeicao.localeCompare(b.refeicao);

    });

    filteredRecords.forEach(function(item) {

        const card = document.createElement("div");

        card.className = "workout-group";

        const title = document.createElement("h3");

        title.textContent = item.alimento;

        const meal = document.createElement("p");

        meal.textContent = item.refeicao;

        const details = document.createElement("p");

        details.textContent =
            `Quantidade: ${item.quantidade} g | ` +
            `Calorias: ${item.calorias} kcal`;

        const macros = document.createElement("p");

        macros.textContent =
            `Proteínas: ${item.proteinas} g | ` +
            `Carboidratos: ${item.carboidratos} g | ` +
            `Gorduras: ${item.gorduras} g`;

        const actions = document.createElement("div");

        actions.className = "workout-actions";

        // Botão editar
        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn-edit";
        editButton.textContent = "Editar";

        editButton.addEventListener("click", function() {

            editNutrition(item.id);

        });

        // Botão excluir
        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "btn-delete";
        deleteButton.textContent = "Excluir";

        deleteButton.addEventListener("click", function() {

            deleteNutrition(item.id);

        });

        actions.appendChild(editButton);
        actions.appendChild(deleteButton);

        card.appendChild(title);
        card.appendChild(meal);
        card.appendChild(details);
        card.appendChild(macros);
        card.appendChild(actions);

        nutritionHistory.appendChild(card);
    });
}


// ==========================================
// EDIÇÃO DE ALIMENTOS
// ==========================================

/**
 * editNutrition — Coloca o alimento de id informado no formulário para edição.
 */
function editNutrition(id) {

    const records = getNutritionRecords();

    const nutrition = records.find(function(item) {

        return item.id === id;

    });

    if (!nutrition) return;

    document.querySelector("#nutrition-date").value = nutrition.data;

    document.querySelector("#meal-type").value = nutrition.refeicao;

    document.querySelector("#food-name").value = nutrition.alimento;

    document.querySelector("#food-quantity").value = nutrition.quantidade;

    document.querySelector("#food-calories").value = nutrition.calorias;

    document.querySelector("#food-protein").value = nutrition.proteinas;

    document.querySelector("#food-carbs").value = nutrition.carboidratos;

    document.querySelector("#food-fats").value = nutrition.gorduras;

    editingNutritionId = id;

    nutritionSubmit.textContent = "Salvar alterações";

    nutritionForm.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


// ==========================================
// EXCLUSÃO DE ALIMENTOS
// ==========================================

/**
 * deleteNutrition — Exclui o alimento de id informado, limpa o formulário se ele
 * estava em edição e atualiza histórico e totais.
 */
function deleteNutrition(id) {

    const records = getNutritionRecords();

    const updatedRecords = records.filter(function(item) {

        return item.id !== id;

    });

    saveNutritionRecords(updatedRecords);

    if (editingNutritionId === id) {

        editingNutritionId = null;

        nutritionForm.reset();

        nutritionSubmit.textContent = "Registrar alimento";

        document.querySelector("#nutrition-date").value =
            nutritionFilterDate.value;
    }

    renderNutrition();

    updateNutritionIndicators();
}


// ==========================================
// CADASTRO DAS METAS NUTRICIONAIS
// ==========================================

/**
 * EVENTO: envio do formulário "Metas diárias" — salva as metas de nutrição.
 */
nutritionGoalForm.addEventListener("submit", function(event) {

    event.preventDefault();

    const goals = {

        calorias: Number(document.querySelector("#goal-calories").value),

        proteinas: Number(document.querySelector("#goal-protein").value),

        carboidratos: Number(document.querySelector("#goal-carbs").value),

        gorduras: Number(document.querySelector("#goal-fats").value)
    };

    saveNutritionGoals(goals);

    nutritionGoalMessage.textContent = "Metas atualizadas com sucesso!";

    updateNutritionIndicators();
});


// ==========================================
// INDICADORES NUTRICIONAIS
// ==========================================

/**
 * updateNutritionIndicators — Soma calorias e macros dos alimentos da data consultada
 * e mostra "consumido / meta" nos cards da tela Nutrição.
 */
function updateNutritionIndicators() {

    const records = getNutritionRecords();

    const selectedDate = nutritionFilterDate.value;

    const goals = getNutritionGoals();

    // Seleciona apenas os alimentos da data consultada
    const dailyRecords = records.filter(function(item) {

        return item.data === selectedDate;

    });

    // Soma os valores nutricionais
    const totals = dailyRecords.reduce(function(total, item) {

        total.calorias += item.calorias;

        total.proteinas += item.proteinas;

        total.carboidratos += item.carboidratos;

        total.gorduras += item.gorduras;

        return total;

    }, {
        calorias: 0,
        proteinas: 0,
        carboidratos: 0,
        gorduras: 0
    });

    // Atualiza os indicadores na tela
    document.querySelector("#nutrition-calories").textContent =
        `${totals.calorias.toFixed(0)} / ${goals.calorias || "--"} kcal`;

    document.querySelector("#nutrition-protein").textContent =
        `${totals.proteinas.toFixed(1)} / ${goals.proteinas || "--"} g`;

    document.querySelector("#nutrition-carbs").textContent =
        `${totals.carboidratos.toFixed(1)} / ${goals.carboidratos || "--"} g`;

    document.querySelector("#nutrition-fats").textContent =
        `${totals.gorduras.toFixed(1)} / ${goals.gorduras || "--"} g`;
}


// ==========================================
// FILTRO POR DATA
// ==========================================

/**
 * EVENTO: mudança da data consultada na Nutrição — atualiza histórico e totais.
 */
nutritionFilterDate.addEventListener("change", function() {

    renderNutrition();

    updateNutritionIndicators();

});


// ==========================================
// INICIALIZAÇÃO DO MÓDULO
// ==========================================

renderNutrition();

updateNutritionIndicators();

// ==========================================
// ATUALIZAÇÃO DOS RESUMOS DO PAINEL
// ==========================================

/**
 * updateDashboardSummaries — Atualiza os 3 resumos do Painel: rotina de treino,
 * nutrição de HOJE e última evolução física.
 */
function updateDashboardSummaries() {

    // 1. RESUMO DA ROTINA DE TREINO

    const workouts = getWorkouts();

    const workoutCount = document.querySelector("#dashboard-workout-count");
    const workoutDivisions = document.querySelector("#dashboard-workout-divisions");

    const divisions = [...new Set(
        workouts.map(function(item) {
            return item.divisao;
        })
    )];

    if (workouts.length === 0) {

        workoutCount.textContent = "Nenhum exercício cadastrado.";
        workoutDivisions.textContent = "Cadastre seus treinamentos.";

    } else {

        workoutCount.textContent =
            `${workouts.length} exercício(s) cadastrado(s).`;

        workoutDivisions.textContent =
            `Divisões: ${divisions.join(", ")}`;

    }


    // 2. RESUMO NUTRICIONAL DE HOJE

    const today = new Date();

    const currentDate =
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    const nutritionRecords = getNutritionRecords();

    const goals = getNutritionGoals();

    const todayRecords = nutritionRecords.filter(function(item) {
        return item.data === currentDate;
    });

    const nutritionTotals = todayRecords.reduce(function(total, item) {

        total.calorias += Number(item.calorias);
        total.proteinas += Number(item.proteinas);

        return total;

    }, {
        calorias: 0,
        proteinas: 0
    });

    document.querySelector("#dashboard-nutrition-calories").textContent =
        `${nutritionTotals.calorias.toFixed(0)} / ${goals.calorias || "--"} kcal`;

    document.querySelector("#dashboard-nutrition-protein").textContent =
        `${nutritionTotals.proteinas.toFixed(1)} / ${goals.proteinas || "--"} g de proteína`;


    // 3. ÚLTIMA EVOLUÇÃO FÍSICA

    const evolutions = getEvolutions();

    const evolutionWeight = document.querySelector("#dashboard-evolution-weight");
    const evolutionDate = document.querySelector("#dashboard-evolution-date");

    if (evolutions.length === 0) {

        evolutionWeight.textContent = "Nenhuma medição registrada.";
        evolutionDate.textContent = "Registre sua evolução física.";

    } else {

        // Cria uma cópia e organiza da mais recente para a mais antiga
        const latestEvolution = [...evolutions].sort(function(a, b) {
            return b.data.localeCompare(a.data);
        })[0];

        const formattedDate =
            latestEvolution.data.split("-").reverse().join("/");

        evolutionWeight.textContent =
            `Peso registrado: ${latestEvolution.peso} kg`;

        evolutionDate.textContent =
            `Última atualização: ${formattedDate}`;

    }

}


// Atualiza os resumos quando o sistema é aberto
updateDashboardSummaries();

// ==========================================
// GRÁFICO DE EVOLUÇÃO DO PESO
// ==========================================

/**
 * renderWeightChart — Desenha no canvas o gráfico de linha do indicador escolhido
 * (peso ou medidas). Não desenha enquanto a tela Evolução está oculta.
 */
function renderWeightChart() {

    const canvas = document.querySelector("#weight-chart");

    if (!canvas) return;

    const ctx = canvas.getContext("2d");

    // Recupera os registros e ordena por data
        // Indicador selecionado
    const metricSelector = document.querySelector("#evolution-metric");

    const selectedMetric = metricSelector.value;

    // Nome e unidade do indicador
    const metricNames = {
        peso: "Peso corporal",
        peitoral: "Peitoral",
        cintura: "Cintura",
        braco: "Braço",
        coxa: "Coxa"
    };

    // Mudança
    document.querySelector("#evolution-chart-title").textContent = 
     `Evolução de ${metricNames[selectedMetric].toLowerCase()}`;

    const unit = selectedMetric === "peso" ? "kg" : "cm";

    // Recupera apenas registros que possuem a medida selecionada
    const evolutions = getEvolutions()
        .filter(function(item) {
            return item[selectedMetric] !== null &&
                item[selectedMetric] !== undefined &&
                item[selectedMetric] !== "";
        })
        .sort(function(a, b) {
            return a.data.localeCompare(b.data);
        });

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    // Evita desenhar quando a seção está oculta
    if (width === 0 || height === 0) return;

    // Ajusta a resolução para telas de alta densidade
    const pixelRatio = window.devicePixelRatio || 1;

    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;

    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    // Limpa o gráfico anterior
    ctx.clearRect(0, 0, width, height);

    // Configurações visuais
    const margin = {
        top: 20,
        right: 20,
        bottom: 45,
        left: 45
    };

    const chartWidth = width - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;

    // Mensagem quando não existem registros
    if (evolutions.length === 0) {

        ctx.fillStyle = "#9CA3AF";
        ctx.font = "14px Arial";
        ctx.textAlign = "center";

        ctx.fillText(
            "Registre seu peso para visualizar a evolução.",
            width / 2,
            height / 2
        );

        return;
    }

    // Identifica os valores mínimo e máximo
    const weights = evolutions.map(function(item) {
        return Number(item[selectedMetric]);
    });

    let minWeight = Math.floor(Math.min(...weights) - 1);
    let maxWeight = Math.ceil(Math.max(...weights) + 1);

    if (minWeight === maxWeight) {
        minWeight -= 1;
        maxWeight += 1;
    }

    /**
     * getY — Converte um valor do indicador na posição vertical (pixels) do gráfico.
     */
    function getY(weight) {

        return margin.top +
            chartHeight -
            ((weight - minWeight) / (maxWeight - minWeight)) *
            chartHeight;
    }

    /**
     * getX — Converte a posição do registro na lista (0, 1, 2...) na posição horizontal do gráfico.
     */
    function getX(index) {

        if (evolutions.length === 1) {
            return margin.left + chartWidth / 2;
        }

        return margin.left +
            (index / (evolutions.length - 1)) * chartWidth;
    }

    // Desenha as linhas horizontais e os valores
    ctx.font = "11px Arial";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= 4; i++) {

        const value = minWeight +
            ((maxWeight - minWeight) / 4) * i;

        const y = getY(value);

        ctx.beginPath();
        ctx.strokeStyle = "#374151";
        ctx.lineWidth = 1;

        ctx.moveTo(margin.left, y);
        ctx.lineTo(width - margin.right, y);

        ctx.stroke();

        ctx.fillStyle = "#9CA3AF";

        ctx.fillText(
            value.toFixed(1),
            margin.left - 8,
            y
        );
    }

    // Desenha a linha de evolução
    ctx.beginPath();
    ctx.strokeStyle = "#A3E635";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    evolutions.forEach(function(item, index) {

        const x = getX(index);
        const y = getY(Number(item[selectedMetric]));

        if (index === 0) {
            ctx.moveTo(x, y);
        } else {
            ctx.lineTo(x, y);
        }

    });

    ctx.stroke();

    // Desenha os pontos e seus valores
    evolutions.forEach(function(item, index) {

        const x = getX(index);
        const y = getY(Number(item[selectedMetric]));

        // Ponto
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);

        ctx.fillStyle = "#A3E635";
        ctx.fill();

        ctx.strokeStyle = "#1F2937";
        ctx.lineWidth = 2;
        ctx.stroke();

        // Valor do peso
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 11px Arial";
        ctx.textAlign = "center";

        ctx.fillText(
            `${Number(item[selectedMetric]).toFixed(1)} ${unit}`,
            x,
            y - 14
        );

        // Data
        const formattedDate =
            item.data.split("-").reverse().slice(0, 2).join("/");

        ctx.fillStyle = "#9CA3AF";
        ctx.font = "10px Arial";

        ctx.fillText(
            formattedDate,
            x,
            height - 18
        );

    });

}

/**
 * EVENTO: redimensionamento da janela — redesenha o gráfico para caber na nova largura.
 */
window.addEventListener("resize", renderWeightChart);

/**
 * EVENTO: mudança do indicador do gráfico (peso, peitoral, cintura, braço ou coxa) —
 * redesenha o gráfico e atualiza os cards de valor inicial, atual e variação.
 */
document.querySelector("#evolution-metric")
    .addEventListener("change", function() {

        renderWeightChart();

        updateEvolutionIndicators();
});



// ==========================================
// 12. BACKUP — INTERFACE (tela "Meu perfil")
// ==========================================

// Botão "Exportar backup", campo de arquivo "Importar backup" e mensagem de status
const backupExportButton = document.querySelector("#backup-export-button");
const backupImportFile = document.querySelector("#backup-import-file");
const backupMessage = document.querySelector("#backup-message");

// Tamanho máximo aceito para o arquivo de backup (o localStorage costuma limitar em ~5 MB)
const BACKUP_MAX_FILE_SIZE = 5 * 1024 * 1024;

/**
 * getTodayString — Devolve a data de hoje (local) no formato AAAA-MM-DD,
 * usada no nome do arquivo de backup.
 */
function getTodayString() {

    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

/**
 * exportBackup — Baixa um arquivo "gymcore-backup-AAAA-MM-DD.json" com todos os
 * dados atuais do site.
 */
function exportBackup() {

    const content = JSON.stringify(buildBackup(), null, 2);

    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    // Link temporário só para disparar o download
    const link = document.createElement("a");

    link.href = url;
    link.download = `gymcore-backup-${getTodayString()}.json`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Libera a memória depois que o navegador iniciou o download
    setTimeout(function() {
        URL.revokeObjectURL(url);
    }, 1000);

    backupMessage.textContent = "Backup exportado com sucesso!";
}

/**
 * importBackup — Lê o arquivo escolhido, valida e, depois da confirmação do
 * usuário, substitui os dados atuais pelos do backup e recarrega a página.
 * Qualquer problema é mostrado em "backup-message" e nada é alterado.
 */
function importBackup(file) {

    if (file.size > BACKUP_MAX_FILE_SIZE) {
        backupMessage.textContent = "Arquivo muito grande para ser um backup do GYM CORE.";
        return;
    }

    const reader = new FileReader();

    reader.addEventListener("load", function() {

        let backup;

        try {
            backup = JSON.parse(reader.result);
        } catch (error) {
            backupMessage.textContent = "Não foi possível ler o arquivo: ele não é um JSON válido.";
            return;
        }

        const validation = validateBackup(backup);

        if (!validation.valid) {
            backupMessage.textContent = validation.error;
            return;
        }

        const confirmed = window.confirm(
            "Importar este backup vai SUBSTITUIR todos os dados atuais deste navegador. " +
            "Deseja continuar?"
        );

        if (!confirmed) {
            backupMessage.textContent = "Importação cancelada. Nada foi alterado.";
            return;
        }

        if (!applyBackup(backup.dados)) {
            backupMessage.textContent = "Não foi possível importar o backup. Seus dados anteriores foram mantidos.";
            return;
        }

        backupMessage.textContent = "Backup importado com sucesso! Recarregando...";

        // Recarrega para todas as telas lerem os dados importados
        setTimeout(function() {
            window.location.reload();
        }, 800);

    });

    reader.addEventListener("error", function() {
        backupMessage.textContent = "Não foi possível ler o arquivo.";
    });

    reader.readAsText(file);
}

/**
 * EVENTO: clique em "Exportar backup" — baixa o arquivo de backup.
 */
backupExportButton.addEventListener("click", exportBackup);

/**
 * EVENTO: escolha de um arquivo em "Importar backup" — inicia a importação.
 * O campo é limpo em seguida para permitir escolher o mesmo arquivo de novo.
 */
backupImportFile.addEventListener("change", function() {

    const file = backupImportFile.files[0];

    if (!file) {
        return;
    }

    importBackup(file);

    backupImportFile.value = "";

});

// ==========================================
// 13. BANCO DE DADOS (servidor local)
// ==========================================
// As funções readStorage/writeStorage/applyBackup acima liam e gravavam
// no localStorage. Nesta versão elas são substituídas (mesma interface,
// mesmos nomes de chave) pela camada api.js, que mantém um cache em
// memória e sincroniza cada escrita com o servidor (banco SQLite).
// Nenhuma tela precisou mudar.

function readStorage(key, fallback) {
    return window.GymCoreApi.ler(key, fallback);
}

function writeStorage(key, value) {
    return window.GymCoreApi.gravar(key, value);
}

function applyBackup(dados) {
    return window.GymCoreApi.aplicarBackup(dados);
}

// Ao abrir: busca o estado no servidor e redesenha todas as telas
// (a primeira pintura acontece com o cache ainda vazio).
window.GymCoreApi.carregar().then(function () {
    loadProfile();
    loadNutritionGoals();
    updateDashboard();
    renderWorkouts();
    renderCheckpoints();
    updateCheckpointDashboard();
    renderEvolutions();
    updateEvolutionIndicators();
    renderWeightChart();
    renderExercises();
    renderNutrition();
    updateNutritionIndicators();
    updateDashboardSummaries();
});
