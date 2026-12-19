/* GYM CORE v2 — auth.js: login, cadastro, sessão, Meus alunos, Usuários */
"use strict";
window.GymCoreAuth = (function () {
  const HEADERS = { "Content-Type": "application/json", "X-GymCore-Cliente": "web" };
  let usuarioAtual = null;

  function escapar(texto) {
    return String(texto ?? "").replace(/[&<>"']/g, c =>
      ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  }
  async function api(caminho, opcoes) {
    const resposta = await fetch(caminho, opcoes || {});
    let dados = null;
    try { dados = await resposta.json(); } catch (e) { /* sem corpo */ }
    if (!resposta.ok) throw new Error((dados && dados.erro) || ("Erro " + resposta.status));
    return dados;
  }
  function mostrarAuth(mostrar) {
    document.body.classList.toggle("sem-login", mostrar);
    const tela = document.querySelector("#auth-screen");
    if (tela) tela.hidden = !mostrar;
  }
  function aplicarUsuario(usuario) {
    usuarioAtual = usuario;
    mostrarAuth(!usuario);
    const nomeEl = document.querySelector("#usuario-nome");
    const papelEl = document.querySelector("#usuario-papel");
    const codigoEl = document.querySelector("#usuario-codigo");
    if (nomeEl) nomeEl.textContent = usuario ? usuario.nome : "";
    if (papelEl) papelEl.textContent = usuario
      ? ({ aluno:"Aluno", personal:"Personal", admin:"Administrador" }[usuario.papel] || usuario.papel) : "";
    if (codigoEl) codigoEl.textContent = usuario && usuario.codigoVinculo
      ? "Código de vínculo: " + usuario.codigoVinculo : "";
    const menuAlunos = document.querySelector("#menu-alunos");
    if (menuAlunos) menuAlunos.hidden = !(usuario && (usuario.papel === "personal" || usuario.papel === "admin"));
    const menuUsuarios = document.querySelector("#menu-usuarios");
    if (menuUsuarios) menuUsuarios.hidden = !(usuario && usuario.papel === "admin");
    if (usuario && (usuario.papel === "personal" || usuario.papel === "admin")) carregarAlunos();
    if (usuario && usuario.papel === "admin") carregarUsuarios();
  }
  async function verificarSessao() {
    try {
      const dados = await api("/api/auth/eu");
      aplicarUsuario(dados.usuario);
      return dados.usuario;
    } catch (e) {
      aplicarUsuario(null);
      return null;
    }
  }
  function ligarFormularios() {
    const formLogin = document.querySelector("#form-login");
    const formCadastro = document.querySelector("#form-cadastro");
    const erro = document.querySelector("#auth-erro");
    const mostrarErro = msg => { if (erro) { erro.textContent = msg; erro.hidden = !msg; } };
    document.querySelector("#auth-ir-cadastro").addEventListener("click", () => {
      formLogin.hidden = true; formCadastro.hidden = false; mostrarErro("");
    });
    document.querySelector("#auth-ir-login").addEventListener("click", () => {
      formCadastro.hidden = true; formLogin.hidden = false; mostrarErro("");
    });
    formLogin.addEventListener("submit", async ev => {
      ev.preventDefault(); mostrarErro("");
      try {
        await api("/api/auth/login", { method:"POST", headers:HEADERS, body:JSON.stringify({
          email: document.querySelector("#login-email").value,
          senha: document.querySelector("#login-senha").value }) });
        window.location.reload();
      } catch (e) { mostrarErro(e.message); }
    });
    formCadastro.addEventListener("submit", async ev => {
      ev.preventDefault(); mostrarErro("");
      try {
        await api("/api/auth/cadastro", { method:"POST", headers:HEADERS, body:JSON.stringify({
          nome: document.querySelector("#cadastro-nome").value,
          email: document.querySelector("#cadastro-email").value,
          senha: document.querySelector("#cadastro-senha").value,
          papel: document.querySelector("#cadastro-papel").value }) });
        window.location.reload();
      } catch (e) { mostrarErro(e.message); }
    });
    document.querySelector("#btn-sair").addEventListener("click", async () => {
      try { await api("/api/auth/logout", { method:"POST", headers:HEADERS, body:"{}" }); } catch (e) {}
      window.location.reload();
    });
    const formVincular = document.querySelector("#form-vincular");
    if (formVincular) formVincular.addEventListener("submit", async ev => {
      ev.preventDefault();
      const msg = document.querySelector("#alunos-mensagem");
      try {
        const dados = await api("/api/personal/vincular", { method:"POST", headers:HEADERS,
          body:JSON.stringify({ codigo: document.querySelector("#vincular-codigo").value }) });
        msg.textContent = "Aluno vinculado: " + dados.aluno.nome;
        ev.target.reset(); carregarAlunos();
      } catch (e) { msg.textContent = e.message; }
    });
    const formNovoAluno = document.querySelector("#form-novo-aluno");
    if (formNovoAluno) formNovoAluno.addEventListener("submit", async ev => {
      ev.preventDefault();
      const msg = document.querySelector("#alunos-mensagem");
      try {
        const dados = await api("/api/personal/alunos", { method:"POST", headers:HEADERS,
          body:JSON.stringify({
            nome: document.querySelector("#novo-aluno-nome").value,
            email: document.querySelector("#novo-aluno-email").value,
            senha: document.querySelector("#novo-aluno-senha").value }) });
        msg.textContent = "Aluno cadastrado e vinculado: " + dados.aluno.nome +
          ". Passe a senha temporária para ele entrar e trocar depois.";
        ev.target.reset(); carregarAlunos();
      } catch (e) { msg.textContent = e.message; }
    });
  }
  async function carregarAlunos() {
    const lista = document.querySelector("#lista-alunos");
    if (!lista) return;
    try {
      const dados = await api("/api/personal/alunos");
      const contador = document.querySelector("#alunos-contador");
      if (contador) contador.textContent =
        dados.totalVinculados + " de " + dados.limiteAlunosGratis + " alunos no plano gratuito";
      if (!dados.alunos.length) {
        lista.innerHTML = "<p>Nenhum aluno vinculado ainda. Vincule pelo código do aluno ou cadastre um novo aluno.</p>";
        return;
      }
      lista.innerHTML = dados.alunos.map(a => {
        const r = a.resumo || {};
        const nut = r.nutricaoHoje || {};
        const evo = r.ultimaEvolucao;
        return `<article class="aluno-card">
          <h3>${escapar(a.nome)}</h3>
          <p>${escapar(a.email)}</p>
          <p>Hoje: ${Math.round(nut.calorias||0)} kcal · ${Math.round(nut.proteinas||0)} g de proteína (${nut.registros||0} registros)</p>
          <p>${evo ? "Última evolução: " + escapar(evo.data) + " · " + escapar(evo.peso) + " kg" : "Sem evolução registrada"}</p>
          <p>${r.totalTreinos||0} exercícios na rotina · ${r.totalCheckpoints||0} checkpoints</p>
        </article>`;
      }).join("");
    } catch (e) {
      lista.innerHTML = "<p>" + escapar(e.message) + "</p>";
    }
  }
  async function carregarUsuarios() {
    const lista = document.querySelector("#lista-usuarios");
    if (!lista) return;
    try {
      const dados = await api("/api/admin/usuarios");
      lista.innerHTML = "<table class=\"usuarios-tabela\"><thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Alunos</th><th>Desde</th></tr></thead><tbody>" +
        dados.usuarios.map(u => `<tr><td>${escapar(u.nome)}</td><td>${escapar(u.email)}</td><td>${escapar(u.papel)}</td><td>${u.alunosVinculados}</td><td>${escapar(String(u.criadoEm).slice(0,10))}</td></tr>`).join("") +
        "</tbody></table>";
    } catch (e) {
      lista.innerHTML = "<p>" + escapar(e.message) + "</p>";
    }
  }
  document.addEventListener("DOMContentLoaded", () => { ligarFormularios(); verificarSessao(); });
  return { verificarSessao, usuario: () => usuarioAtual, HEADERS };
})();
