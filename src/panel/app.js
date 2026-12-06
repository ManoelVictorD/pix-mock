/* Painel do pix-mock — vanilla JS, sem build. A chave vive só em memória (variável de módulo): fechar a aba esquece a chave. Nunca vai para localStorage. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const msg = $("msg");
  const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

  // Todo valor vindo da API passa por esc() antes de entrar no innerHTML.
  function esc(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[ch]);
  }

  // A chave vive só em memória: nunca é persistida no navegador.
  let apiKey = "";
  function getKey() { return apiKey; }
  function setMsg(text, isError) {
    msg.textContent = text;
    msg.style.color = isError ? "#ff6b6b" : "#ffb020";
  }
  async function api(path, options) {
    const key = getKey();
    if (!key) { setMsg("Informe a X-Api-Key no topo da página (gerada no boot do servidor; está em data/api-key.txt).", true); throw new Error("sem chave"); }
    const res = await fetch(path, {
      ...options,
      headers: { "X-Api-Key": key, "content-type": "application/json", ...(options && options.headers) },
    });
    if (res.status === 401) { setMsg("Chave de API inválida (401). Confira a chave gerada no boot.", true); throw new Error("401"); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg(body.message || ("Erro " + res.status), true); throw new Error(body.message || res.status); }
    return body;
  }

  function pill(status) { return '<span class="pill ' + esc(status) + '">' + esc(status) + "</span>"; }

  async function loadCharges() {
    try {
      const charges = await api("/v1/charges?limit=50");
      const tbody = $("charges");
      if (!charges.length) { tbody.innerHTML = '<tr><td colspan="5" class="muted">Nenhuma cobrança ainda.</td></tr>'; return; }
      tbody.innerHTML = charges.map((c) => "<tr>" +
        '<td class="mono">' + esc(c.id) + "</td>" +
        "<td>" + BRL.format(c.amount_cents / 100) + "</td>" +
        "<td>" + pill(c.status) + "</td>" +
        "<td>" + esc(new Date(c.created_at).toLocaleString("pt-BR")) + "</td>" +
        '<td><button class="ghost" data-view="' + esc(c.id) + '">Ver</button></td>' +
        "</tr>").join("");
      tbody.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => showDetail(b.getAttribute("data-view"))));
    } catch (e) { /* mensagem já exibida */ }
  }

  async function loadEvents() {
    try {
      const events = await api("/v1/events?limit=20");
      $("events").innerHTML = events.length
        ? events.map((e) => '<div><span class="mono">' + esc(e.type) + '</span> <span class="muted">' + esc(e.charge_id) + " · " + esc(new Date(e.created_at).toLocaleTimeString("pt-BR")) + "</span></div>").join("")
        : "Nenhum evento ainda.";
      const dlq = await api("/v1/dlq");
      $("dlq").innerHTML = dlq.length
        ? dlq.map((d) => '<div><span class="mono">' + esc(d.event_type) + "</span> " + esc(d.charge_id) + ' <button class="ghost" data-retry="' + esc(d.webhook_id) + '">Reenviar</button><br><span class="muted">' + esc(d.reason) + "</span></div>").join("")
        : "Vazia.";
      document.querySelectorAll("[data-retry]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/v1/webhooks/retry/" + b.getAttribute("data-retry"), { method: "POST", body: "{}" }); setMsg("Reenvio solicitado."); await loadEvents(); } catch (e) { /* já exibido */ }
      }));
    } catch (e) { /* já exibido */ }
  }

  async function showDetail(id) {
    try {
      const c = await api("/v1/charges/" + encodeURIComponent(id));
      const paid = c.status === "paid" || c.status === "refunded" || c.status === "partially_refunded";
      $("detail").innerHTML = '<div class="detail">' +
        "<h3 style='margin-top:0'>" + esc(c.id) + " " + pill(c.status) + "</h3>" +
        "<p>Valor: <strong>" + BRL.format(c.amount_cents / 100) + "</strong> · Pago: " + BRL.format(c.paid_amount_cents / 100) + " · Estornado: " + BRL.format(c.refunded_amount_cents / 100) + "</p>" +
        "<p class='muted'>Expira em " + esc(new Date(c.expires_at).toLocaleString("pt-BR")) + "</p>" +
        '<img alt="QR Code Pix" src="' + esc(c.qr_png_url) + '">' +
        '<p>BR Code</p><p class="mono">' + esc(c.brcode) + "</p>" +
        '<div class="rowbtns">' +
        (c.status === "pending" ? '<button data-pay="' + esc(c.id) + '">Simular pagamento</button><button class="warn" data-expire="' + esc(c.id) + '">Simular vencimento</button>' : "") +
        (paid ? '<button class="warn" data-refund="' + esc(c.id) + '">Simular estorno total</button>' : "") +
        "</div>" +
        "<h4>Eventos</h4>" + (c.events.length ? c.events.map((e) => '<div><span class="mono">' + esc(e.type) + '</span> <span class="muted">' + esc(new Date(e.created_at).toLocaleTimeString("pt-BR")) + "</span></div>").join("") : '<p class="muted">Sem eventos.</p>') +
        "</div>";
      document.querySelectorAll("[data-pay]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/v1/charges/" + encodeURIComponent(b.getAttribute("data-pay")) + "/simulate-pay", { method: "POST", body: "{}" }); setMsg("Pagamento simulado."); await refreshAll(); await showDetail(id); } catch (e) { /* já exibido */ }
      }));
      document.querySelectorAll("[data-expire]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/v1/charges/" + encodeURIComponent(b.getAttribute("data-expire")) + "/expire", { method: "POST", body: "{}" }); setMsg("Cobrança expirada."); await refreshAll(); await showDetail(id); } catch (e) { /* já exibido */ }
      }));
      document.querySelectorAll("[data-refund]").forEach((b) => b.addEventListener("click", async () => {
        try { await api("/v1/charges/" + encodeURIComponent(b.getAttribute("data-refund")) + "/simulate-refund", { method: "POST", body: "{}" }); setMsg("Estorno simulado."); await refreshAll(); await showDetail(id); } catch (e) { /* já exibido */ }
      }));
    } catch (e) { /* já exibido */ }
  }

  async function refreshAll() { await loadCharges(); await loadEvents(); }

  $("savekey").addEventListener("click", () => {
    apiKey = $("apikey").value.trim();
    setMsg("Chave guardada só nesta aba (em memória).");
    refreshAll();
  });
  $("refresh").addEventListener("click", refreshAll);
  $("create").addEventListener("click", async () => {
    const amount = Number($("amount").value);
    if (!Number.isInteger(amount) || amount <= 0) { setMsg("Valor deve ser um inteiro positivo (centavos).", true); return; }
    const body = { amount_cents: amount };
    if ($("desc").value.trim()) body.description = $("desc").value.trim();
    if ($("webhook").value.trim()) body.webhook_url = $("webhook").value.trim();
    try {
      const c = await api("/v1/charges", { method: "POST", body: JSON.stringify(body) });
      setMsg("Cobrança criada: " + c.id);
      await refreshAll();
      await showDetail(c.id);
    } catch (e) { /* já exibido */ }
  });

  $("apikey").value = getKey();
  refreshAll();
})();
