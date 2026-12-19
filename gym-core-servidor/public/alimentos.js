/* GYM CORE v3 — alimentos.js
   Busca de alimentos com autocompletar na tela Nutrição.
   - Base local (offline): alimentos brasileiros comuns, valores de
     referência por 100 g (aprox. tabela TACO), editáveis na tela.
   - Busca online opcional: produtos do Open Food Facts, consultados
     pelo servidor (rota /api/alimentos/busca, exige login). Só o termo
     digitado é enviado; nenhum dado do usuário sai do computador.
   Ao escolher um alimento, calorias e macros são calculados pela
   quantidade em gramas e recalculados se a quantidade mudar. */
"use strict";

(function () {
  // [nome, kcal, proteínas, carboidratos, gorduras] — por 100 g
  const BASE_LOCAL = [
    ["Arroz branco cozido", 128, 2.5, 28.1, 0.2],
    ["Arroz integral cozido", 124, 2.6, 25.8, 1.0],
    ["Feijão carioca cozido", 76, 4.8, 13.6, 0.5],
    ["Feijão preto cozido", 77, 4.5, 14.0, 0.5],
    ["Lentilha cozida", 93, 6.3, 16.3, 0.5],
    ["Grão-de-bico cozido", 164, 8.9, 27.4, 2.6],
    ["Peito de frango grelhado", 159, 32.0, 0.0, 3.2],
    ["Carne bovina (patinho) grelhada", 219, 35.9, 0.0, 7.3],
    ["Ovo cozido", 146, 13.3, 0.6, 9.5],
    ["Atum em conserva (em água)", 116, 25.5, 0.0, 1.0],
    ["Sardinha em conserva", 208, 24.6, 0.0, 11.5],
    ["Tofu", 64, 6.6, 2.1, 4.0],
    ["Leite integral", 61, 3.2, 4.5, 3.3],
    ["Leite desnatado", 35, 3.4, 4.9, 0.2],
    ["Iogurte natural integral", 51, 4.1, 1.9, 3.0],
    ["Queijo minas frescal", 264, 17.4, 3.2, 20.2],
    ["Queijo muçarela", 330, 22.6, 3.0, 25.2],
    ["Pão francês", 300, 8.0, 58.6, 3.1],
    ["Pão de forma integral", 253, 9.4, 44.0, 3.7],
    ["Tapioca (goma hidratada)", 240, 0.1, 60.0, 0.0],
    ["Cuscuz de milho cozido", 113, 2.2, 25.3, 0.7],
    ["Macarrão cozido", 124, 4.4, 24.5, 0.9],
    ["Aveia em flocos", 394, 13.9, 66.6, 8.5],
    ["Granola", 471, 10.0, 64.0, 20.0],
    ["Batata-doce cozida", 77, 0.6, 18.4, 0.1],
    ["Batata inglesa cozida", 52, 1.2, 11.9, 0.1],
    ["Mandioca cozida", 125, 0.6, 30.1, 0.3],
    ["Milho verde cozido", 98, 3.2, 17.1, 2.4],
    ["Banana prata", 98, 1.3, 26.0, 0.1],
    ["Maçã com casca", 56, 0.3, 15.2, 0.0],
    ["Mamão papaia", 40, 0.5, 10.4, 0.1],
    ["Laranja", 37, 1.0, 8.9, 0.1],
    ["Morango", 30, 0.9, 6.8, 0.3],
    ["Abacate", 96, 1.2, 6.0, 8.4],
    ["Brócolis cozido", 25, 2.1, 4.4, 0.5],
    ["Cenoura cozida", 30, 0.8, 6.7, 0.2],
    ["Tomate", 15, 1.1, 3.1, 0.2],
    ["Alface", 11, 1.3, 1.7, 0.2],
    ["Amendoim torrado", 606, 22.5, 18.7, 49.6],
    ["Pasta de amendoim integral", 588, 25.0, 20.0, 50.0],
    ["Azeite de oliva", 884, 0.0, 0.0, 100.0],
    ["Mel", 309, 0.3, 84.0, 0.0],
    ["Açúcar refinado", 387, 0.0, 99.5, 0.0],
    ["Suco de laranja natural", 45, 0.7, 10.4, 0.2],
    ["Café sem açúcar", 9, 0.1, 1.5, 0.0],
    ["Whey protein (referência genérica)", 400, 80.0, 8.0, 6.0]
  ].map(function (a) {
    return { nome: a[0], kcal100: a[1], proteinas100: a[2],
             carboidratos100: a[3], gorduras100: a[4], fonte: "Base local" };
  });

  const campoNome = document.querySelector("#food-name");
  const campoQtd = document.querySelector("#food-quantity");
  const lista = document.querySelector("#food-suggestions");
  const aviso = document.querySelector("#food-search-note");
  const form = document.querySelector("#nutrition-form");
  if (!campoNome || !campoQtd || !lista || !form) return;

  let selecionado = null;   // alimento escolhido (valores por 100 g)
  let temporizador = null;
  let buscaAtual = 0;

  function normalizar(texto) {
    return String(texto || "").toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  }
  function arredondar(valor) { return Math.round(valor * 10) / 10; }

  function preencher() {
    if (!selecionado) return;
    const gramas = Number(campoQtd.value);
    if (!Number.isFinite(gramas) || gramas <= 0) return;
    const fator = gramas / 100;
    document.querySelector("#food-calories").value = arredondar(selecionado.kcal100 * fator);
    document.querySelector("#food-protein").value = arredondar(selecionado.proteinas100 * fator);
    document.querySelector("#food-carbs").value = arredondar(selecionado.carboidratos100 * fator);
    document.querySelector("#food-fats").value = arredondar(selecionado.gorduras100 * fator);
    if (aviso) aviso.textContent =
      selecionado.nome + " · " + selecionado.fonte + " · " +
      selecionado.kcal100 + " kcal/100 g. Valores editáveis — confira o rótulo.";
  }

  function escolher(alimento) {
    selecionado = alimento;
    campoNome.value = alimento.nome;
    if (!campoQtd.value) campoQtd.value = 100;
    lista.replaceChildren();
    lista.hidden = true;
    preencher();
    campoQtd.focus();
    campoQtd.select();
  }

  function mostrar(alimentos) {
    lista.replaceChildren();
    if (!alimentos.length) { lista.hidden = true; return; }
    alimentos.slice(0, 10).forEach(function (alimento) {
      const item = document.createElement("li");
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = "food-suggestion";
      const titulo = document.createElement("span");
      titulo.textContent = alimento.nome;
      const detalhe = document.createElement("small");
      detalhe.textContent = alimento.kcal100 + " kcal · P " + alimento.proteinas100 +
        " g · C " + alimento.carboidratos100 + " g · G " + alimento.gorduras100 +
        " g (por 100 g) — " + alimento.fonte;
      botao.append(titulo, detalhe);
      botao.addEventListener("click", function () { escolher(alimento); });
      item.appendChild(botao);
      lista.appendChild(item);
    });
    lista.hidden = false;
  }

  function buscarLocal(termo) {
    const t = normalizar(termo);
    if (t.length < 2) return [];
    return BASE_LOCAL.filter(function (a) {
      return normalizar(a.nome).includes(t);
    });
  }

  async function buscarOnline(termo, numero) {
    try {
      const resposta = await fetch("/api/alimentos/busca?q=" + encodeURIComponent(termo));
      if (!resposta.ok) throw new Error("busca indisponível");
      const dados = await resposta.json();
      if (numero !== buscaAtual) return; // chegou tarde; termo já mudou
      const locais = buscarLocal(termo);
      const nomes = new Set(locais.map(function (a) { return normalizar(a.nome); }));
      const online = (dados.alimentos || []).filter(function (a) {
        return !nomes.has(normalizar(a.nome));
      });
      mostrar(locais.concat(online));
      if (aviso && online.length)
        aviso.textContent = "Resultados da base local e do Open Food Facts (por 100 g).";
    } catch (erro) {
      if (numero === buscaAtual && aviso)
        aviso.textContent = "Sem conexão com o Open Food Facts — mostrando só a base local.";
    }
  }

  campoNome.addEventListener("input", function () {
    selecionado = null;
    const termo = campoNome.value;
    mostrar(buscarLocal(termo));
    clearTimeout(temporizador);
    if (normalizar(termo).length >= 3) {
      const numero = ++buscaAtual;
      temporizador = setTimeout(function () { buscarOnline(termo, numero); }, 600);
    } else {
      buscaAtual++;
    }
  });
  campoNome.addEventListener("blur", function () {
    setTimeout(function () { lista.hidden = true; }, 200);
  });
  campoQtd.addEventListener("input", preencher);
  form.addEventListener("reset", function () {
    selecionado = null;
    lista.replaceChildren();
    lista.hidden = true;
    if (aviso) aviso.textContent = "";
  });

  // Exposto só para teste automatizado da lógica de cálculo/busca local.
  window.GymCoreAlimentos = { buscarLocal: buscarLocal, baseLocal: BASE_LOCAL };
})();
