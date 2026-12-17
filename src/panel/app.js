/* Painel do pix-mock — vanilla JS, sem build. A chave vive só em memória (variável de módulo): fechar a aba esquece a chave. Nunca vai para localStorage/sessionStorage. Renderização só com textContent (sem innerHTML). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const msg = $("msg");
  const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

  // Renderização só via DOM + textContent: valor da API nunca vira HTML
  // (sem innerHTML em nenhum caminho — elevação 16/12/2026).
  function el(tag, classe, texto) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texto !== undefined) n.textContent = String(texto);
    return n;
  }

  // A chave vive só em memória: nunca é persistida no navegador.
  let apiKey = "";
  function getKey() { return apiKey; }
  function setMsg(text, isError) {
    msg.textContent = text;
    msg.style.color = isError ? "#ff6b6b" : "#b388ff";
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

  function pill(status) {
    const known = ["pending", "paid", "expired", "refunded", "partially_refunded"];
    return el("span", "pill " + (known.includes(status) ? status : "pending"), status);
  }

  async function loadCharges() {
    try {
      const charges = await api("/v1/charges?limit=50");
      const tbody = $("charges");
      tbody.replaceChildren();
      if (!charges.length) {
        const td = el("td", "muted", "Nenhuma cobrança ainda."); td.colSpan = 5;
        const tr = el("tr"); tr.append(td); tbody.append(tr); return;
      }
      for (const c of charges) {
        const tr = el("tr");
        tr.append(el("td", "mono", c.id), el("td", null, BRL.format(c.amount_cents / 100)));
        const tdStatus = el("td"); tdStatus.append(pill(c.status)); tr.append(tdStatus);
        tr.append(el("td", null, new Date(c.created_at).toLocaleString("pt-BR")));
        const btn = el("button", "ghost", "Ver");
        btn.addEventListener("click", () => showDetail(c.id));
        const tdBtn = el("td"); tdBtn.append(btn); tr.append(tdBtn);
        tbody.append(tr);
      }
    } catch (e) {
      // Sem chave/erro: a tabela não fica presa em "Carregando…" (auditoria 17/12).
      const tbody = $("charges"); tbody.replaceChildren();
      const td = el("td", "muted", "Informe a X-Api-Key para listar as cobranças."); td.colSpan = 5;
      const tr = el("tr"); tr.append(td); tbody.append(tr);
    }
  }

  async function loadEvents() {
    try {
      const events = await api("/v1/events?limit=20");
      const box = $("events"); box.replaceChildren();
      if (!events.length) box.textContent = "Nenhum evento ainda.";
      for (const e of events) {
        const div = el("div");
        div.append(el("span", "mono", e.type), el("span", "muted",
          " " + e.charge_id + " · " + new Date(e.created_at).toLocaleTimeString("pt-BR")));
        box.append(div);
      }
      const dlq = await api("/v1/dlq");
      const dlqBox = $("dlq"); dlqBox.replaceChildren();
      if (!dlq.length) dlqBox.textContent = "Vazia.";
      for (const d of dlq) {
        const div = el("div");
        const btn = el("button", "ghost", "Reenviar");
        btn.addEventListener("click", async () => {
          try {
            await api("/v1/webhooks/retry/" + encodeURIComponent(d.webhook_id), { method: "POST", body: "{}" });
            setMsg("Reenvio solicitado."); await loadEvents();
          } catch (e) { /* já exibido */ }
        });
        div.append(el("span", "mono", d.event_type), document.createTextNode(" " + d.charge_id + " "), btn,
          el("br"), el("span", "muted", d.reason));
        dlqBox.append(div);
      }
    } catch (e) { /* mensagem já exibida */ }
  }

  async function showDetail(id) {
    try {
      const c = await api("/v1/charges/" + encodeURIComponent(id));
      const paid = c.status === "paid" || c.status === "refunded" || c.status === "partially_refunded";
      const box = $("detail"); box.replaceChildren();
      const detail = el("div", "detail");
      const h3 = el("h3", null, c.id + " "); h3.style.marginTop = "0"; h3.append(pill(c.status));
      detail.append(h3);
      const pValor = el("p");
      pValor.append(document.createTextNode("Valor: "), el("strong", null, BRL.format(c.amount_cents / 100)),
        document.createTextNode(" · Pago: " + BRL.format(c.paid_amount_cents / 100) +
          " · Estornado: " + BRL.format(c.refunded_amount_cents / 100)));
      detail.append(pValor, el("p", "muted", "Expira em " + new Date(c.expires_at).toLocaleString("pt-BR")));
      // QR só da própria origem e só caminho /v1/: URL forjada não entra.
      if (typeof c.qr_png_url === "string" && c.qr_png_url.startsWith("/v1/")) {
        const img = el("img"); img.alt = "QR Code Pix"; img.src = c.qr_png_url; detail.append(img);
      }
      detail.append(el("p", null, "BR Code"), el("p", "mono", c.brcode));
      const row = el("div", "rowbtns");
      const action = (label, classe, path, done) => {
        const b = el("button", classe, label);
        b.addEventListener("click", async () => {
          try { await api(path, { method: "POST", body: "{}" }); setMsg(done); await refreshAll(); await showDetail(id); }
          catch (e) { /* já exibido */ }
        });
        row.append(b);
      };
      const base = "/v1/charges/" + encodeURIComponent(c.id);
      if (c.status === "pending") {
        action("Simular pagamento", null, base + "/simulate-pay", "Pagamento simulado.");
        action("Simular vencimento", "warn", base + "/expire", "Cobrança expirada.");
      }
      if (paid) action("Simular estorno total", "warn", base + "/simulate-refund", "Estorno simulado.");
      detail.append(row, el("h4", null, "Eventos"));
      if (!c.events.length) detail.append(el("p", "muted", "Sem eventos."));
      for (const e of c.events) {
        const div = el("div");
        div.append(el("span", "mono", e.type), el("span", "muted",
          " " + new Date(e.created_at).toLocaleTimeString("pt-BR")));
        detail.append(div);
      }
      box.append(detail);
    } catch (e) { /* mensagem já exibida */ }
  }

  async function refreshAll() { await loadCharges(); await loadEvents(); }

  $("keyform").addEventListener("submit", (ev) => {
    ev.preventDefault();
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
  refreshAll().finally(() => document.getElementById("estado-carregando")?.remove());
})();
