/* =========================================================
   VINGADORES: DOOMSDAY — página de vendas + checkout PIX
   Tracking: Meta Pixel (browser) + purchaseEventId compartilhado
   ========================================================= */

const CONFIG = {
  offerMinutes: 15,
  showToasts: true,
  pollInterval: 4000,
  pixelId: "1158749013797767",
  whatsappUrl:
    "https://wa.me/5511950215035?text=Oi%20acabei%20de%20comprar%20o%20acesso%20do%20filme%2C%20me%20passa%20o%20link%20para%20eu%20assistir",
  productId: "doomsday-acesso",
  basePrice: 10.0,
  bumpPrice: 17.9,
  bumpTotal: 27.9,
  watchaUrl: "https://watcha.one/",
  watchaPage: "/watcha.html",
};

(function () {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TRACK_KEY = "doom_tracking_v1";
  const PENDING_KEY = "doom_pending_order_v1";

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* =========================================================
     TRACKING (fbclid, UTMs, fbp/fbc, PageView SPA)
     ========================================================= */
  function readCookie(name) {
    const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }

  function writeCookie(name, value, days) {
    const maxAge = days * 24 * 60 * 60;
    document.cookie =
      name + "=" + encodeURIComponent(value) + "; path=/; max-age=" + maxAge + "; SameSite=Lax";
  }

  function readStoredTracking() {
    try {
      return JSON.parse(sessionStorage.getItem(TRACK_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  }

  function captureTracking() {
    const params = new URLSearchParams(window.location.search);
    const stored = readStoredTracking();
    const utms = Object.assign({}, stored.utms);

    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((key) => {
      const value = params.get(key);
      if (value) utms[key] = value.slice(0, 200);
    });

    const fbclid = (params.get("fbclid") || stored.fbclid || "").slice(0, 512);
    const fbp = readCookie("_fbp") || stored.fbp || "";
    let fbc = readCookie("_fbc") || stored.fbc || "";

    if (!fbc && fbclid) {
      fbc = "fb.1." + Date.now() + "." + fbclid;
      writeCookie("_fbc", fbc, 90);
    }

    const data = { fbclid, utms, fbp, fbc, capturedAt: Date.now() };
    try {
      sessionStorage.setItem(TRACK_KEY, JSON.stringify(data));
    } catch (_) {}
    return data;
  }

  function freshTracking() {
    const stored = readStoredTracking();
    const fbp = readCookie("_fbp") || stored.fbp || "";
    let fbc = readCookie("_fbc") || stored.fbc || "";
    if (!fbc && stored.fbclid) fbc = "fb.1." + Date.now() + "." + stored.fbclid;
    return {
      fbclid: stored.fbclid || "",
      utms: stored.utms || {},
      fbp,
      fbc,
      eventSourceUrl: window.location.href,
    };
  }

  function track(event, params, options) {
    if (typeof window.fbq !== "function") return;
    try {
      if (options) window.fbq("track", event, params, options);
      else window.fbq("track", event, params);
    } catch (_) {}
  }

  function initPixelEvents() {
    track("ViewContent", {
      value: 10.0,
      currency: "BRL",
      content_type: "product",
      content_ids: [CONFIG.productId],
      content_name: "Vingadores: Doomsday",
    });

    let lastUrl = window.location.href;

    const firePageView = () => {
      if (window.location.href === lastUrl) return;
      lastUrl = window.location.href;
      if (typeof window.fbq === "function") {
        try {
          window.fbq("track", "PageView");
        } catch (_) {}
      }
    };

    const wrap = (method) => {
      const original = history[method];
      if (typeof original !== "function") return;
      history[method] = function () {
        const result = original.apply(this, arguments);
        firePageView();
        return result;
      };
    };

    wrap("pushState");
    wrap("replaceState");
    window.addEventListener("popstate", firePageView);
    window.addEventListener("hashchange", firePageView);
  }

  /* =========================================================
     COUNTDOWN (evergreen 15 min)
     ========================================================= */
  function initCountdown() {
    const KEY = "doom_offer_deadline_v1";
    const period = (Number(CONFIG.offerMinutes) || 15) * 60 * 1000;
    let deadline = 0;

    try {
      deadline = Number(localStorage.getItem(KEY)) || 0;
    } catch (_) {
      deadline = 0;
    }

    if (!deadline || deadline <= Date.now()) {
      deadline = Date.now() + period;
      try {
        localStorage.setItem(KEY, String(deadline));
      } catch (_) {}
    }

    const nodes = $$("[data-countdown]");
    const pad = (n) => String(n).padStart(2, "0");

    function render() {
      let left = deadline - Date.now();
      if (left <= 0) {
        deadline = Date.now() + period;
        try {
          localStorage.setItem(KEY, String(deadline));
        } catch (_) {}
        left = deadline - Date.now();
      }
      const total = Math.floor(left / 1000);
      const text = pad(Math.floor(total / 60)) + ":" + pad(total % 60);
      nodes.forEach((el) => {
        if (el.textContent !== text) el.textContent = text;
      });
    }

    render();
    setInterval(render, 1000);
  }

  /* =========================================================
     FAQ
     ========================================================= */
  function initFaq() {
    const items = $$(".faq-item");

    items.forEach((item) => {
      const btn = $(".faq-q", item);
      const panel = $(".faq-a", item);
      if (!btn || !panel) return;

      btn.addEventListener("click", () => {
        const isOpen = item.classList.contains("open");

        items.forEach((other) => {
          if (other === item) return;
          other.classList.remove("open");
          const ob = $(".faq-q", other);
          const op = $(".faq-a", other);
          if (ob) ob.setAttribute("aria-expanded", "false");
          if (op) op.style.maxHeight = "0px";
        });

        item.classList.toggle("open", !isOpen);
        btn.setAttribute("aria-expanded", String(!isOpen));
        panel.style.maxHeight = isOpen ? "0px" : panel.scrollHeight + "px";
      });
    });

    window.addEventListener("resize", () => {
      items.forEach((item) => {
        if (!item.classList.contains("open")) return;
        const panel = $(".faq-a", item);
        if (panel) panel.style.maxHeight = panel.scrollHeight + "px";
      });
    });
  }

  /* =========================================================
     REVEAL ON SCROLL
     ========================================================= */
  function initReveal() {
    const nodes = $$(".reveal");
    if (!nodes.length) return;

    if (reducedMotion || !("IntersectionObserver" in window)) {
      nodes.forEach((el) => el.classList.add("in"));
      return;
    }

    const groups = new Map();
    nodes.forEach((el) => {
      const parent = el.parentElement;
      if (!groups.has(parent)) groups.set(parent, 0);
      const idx = groups.get(parent);
      groups.set(parent, idx + 1);
      el.style.transitionDelay = Math.min(idx * 80, 320) + "ms";
    });

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -36px 0px" }
    );

    nodes.forEach((el) => io.observe(el));
  }

  /* =========================================================
     STICKY MOBILE BAR
     ========================================================= */
  function initStickyBar() {
    const bar = $("#stickybar");
    if (!bar) return;
    let ticking = false;

    function update() {
      ticking = false;
      const isMobile = window.innerWidth <= 820;
      const past = window.scrollY > 620;
      const final = $("#garantir");
      const nearFinal = final ? final.getBoundingClientRect().top < window.innerHeight * 0.75 : false;
      const modalOpen = document.body.classList.contains("modal-open");
      bar.classList.toggle("visible", isMobile && past && !nearFinal && !modalOpen);
    }

    window.addEventListener(
      "scroll",
      () => {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
      },
      { passive: true }
    );
    window.addEventListener("resize", update);
    document.addEventListener("modal:toggle", update);
    update();
  }

  /* =========================================================
     EMBERS (canvas)
     ========================================================= */
  function initEmbers() {
    const canvas = $("#embers");
    if (!canvas || reducedMotion) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let particles = [];
    let rafId = 0;

    function makeParticle(initial) {
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : h + 10 + Math.random() * 40,
        vx: (Math.random() - 0.5) * 0.35,
        vy: -(0.25 + Math.random() * 0.95),
        size: 0.8 + Math.random() * 2.1,
        alpha: 0.12 + Math.random() * 0.5,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.006 + Math.random() * 0.014,
        hue: Math.random() < 0.76 ? "88, 255, 160" : "255, 224, 138",
      };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.max(28, Math.min(90, Math.floor(w / 16)));
      particles = Array.from({ length: count }, () => makeParticle(true));
    }

    function tick() {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";

      for (const p of particles) {
        p.wobble += p.wobbleSpeed * 16;
        p.x += p.vx + Math.sin(p.wobble) * 0.3;
        p.y += p.vy;

        if (p.y < -12 || p.x < -20 || p.x > w + 20) {
          Object.assign(p, makeParticle(false));
          p.x = Math.random() * w;
        }

        ctx.beginPath();
        ctx.fillStyle = "rgba(" + p.hue + ", " + p.alpha + ")";
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = "source-over";
      rafId = window.requestAnimationFrame(tick);
    }

    resize();
    tick();

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 150);
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) window.cancelAnimationFrame(rafId);
      else rafId = window.requestAnimationFrame(tick);
    });
  }

  /* =========================================================
     TOASTS (prova social)
     ========================================================= */
  function initToasts() {
    if (!CONFIG.showToasts) return;

    const wrap = $("#toasts");
    if (!wrap) return;

    const buyers = [
      { name: "Lucas M.", city: "São Paulo – SP" },
      { name: "Bianca S.", city: "Curitiba – PR" },
      { name: "Rafael T.", city: "Rio de Janeiro – RJ" },
      { name: "Camila R.", city: "Fortaleza – CE" },
      { name: "Diego L.", city: "Porto Alegre – RS" },
      { name: "Patrícia N.", city: "Salvador – BA" },
      { name: "Thiago V.", city: "Goiânia – GO" },
      { name: "Amanda C.", city: "Manaus – AM" },
      { name: "Bruno F.", city: "Campinas – SP" },
      { name: "Larissa D.", city: "Florianópolis – SC" },
      { name: "Eduardo G.", city: "Natal – RN" },
      { name: "Vanessa P.", city: "Belo Horizonte – MG" },
    ];

    const times = ["agora mesmo", "há 2 minutos", "há 4 minutos", "há 7 minutos", "há 11 minutos"];

    let lastIndex = -1;
    let current = null;
    let nextTimer = 0;

    function pick() {
      let i = Math.floor(Math.random() * buyers.length);
      if (i === lastIndex) i = (i + 1) % buyers.length;
      lastIndex = i;
      return buyers[i];
    }

    function initials(name) {
      return name
        .split(" ")
        .map((part) => part.charAt(0))
        .join("")
        .slice(0, 2)
        .toUpperCase();
    }

    function scheduleNext(delay) {
      window.clearTimeout(nextTimer);
      nextTimer = window.setTimeout(showToast, delay);
    }

    function showToast() {
      if (current || document.hidden || document.body.classList.contains("modal-open")) {
        scheduleNext(9000);
        return;
      }

      const buyer = pick();
      const when = times[Math.floor(Math.random() * times.length)];

      const toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      toast.innerHTML =
        '<span class="t-avatar">' + initials(buyer.name) + "</span>" +
        "<div><strong>" + buyer.name + "</strong> garantiu o acesso<br>" +
        "<small>" + buyer.city + " • " + when + "</small></div>" +
        '<button class="t-close" type="button" aria-label="Fechar aviso">' +
        '<svg class="ic"><use href="#i-x"/></svg></button>';

      wrap.appendChild(toast);
      current = toast;

      const remove = () => {
        if (!toast.isConnected) return;
        toast.classList.add("out");
        window.setTimeout(() => {
          toast.remove();
          if (current === toast) current = null;
        }, 360);
      };

      $(".t-close", toast).addEventListener("click", remove);
      window.setTimeout(remove, 6500);
      scheduleNext(18000 + Math.random() * 14000);
    }

    scheduleNext(7000);
  }

  /* =========================================================
     CHECKOUT PIX
     ========================================================= */
  const checkout = {
    modal: null,
    panels: {},
    dots: [],
    lastFocus: null,
    order: null,
    pollTimer: 0,
    expiryTimer: 0,
    submitting: false,
    purchaseFired: false,
    redirectTimer: 0,
  };

  const validators = {
    name(value) {
      const v = value.trim().replace(/\s+/g, " ");
      if (v.length < 3 || v.split(" ").length < 2) return "Informe seu nome completo.";
      return "";
    },
    email(value) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim())) return "Informe um e-mail válido.";
      return "";
    },
    phone(value) {
      const d = value.replace(/\D/g, "");
      if (d.length < 10 || d.length > 11 || Number(d.slice(0, 2)) < 11) {
        return "Informe um celular válido com DDD.";
      }
      return "";
    },
  };

  function maskPhone(value) {
    const d = value.replace(/\D/g, "").slice(0, 11);
    if (d.length === 0) return "";
    if (d.length <= 2) return "(" + d;
    if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  function makePurchaseEventId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "evt-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
  }

  function setStep(name) {
    Object.keys(checkout.panels).forEach((key) => {
      checkout.panels[key].hidden = key !== name;
    });

    const stepIndex = { form: 0, pix: 1, success: 2, error: 1 }[name] || 0;
    checkout.dots.forEach((dot, i) => {
      dot.classList.toggle("is-active", i === stepIndex);
      dot.classList.toggle("is-done", i < stepIndex);
    });

    const modalPanel = $(".modal-panel", checkout.modal);
    if (modalPanel) modalPanel.scrollTop = 0;
  }

  function showFormError(message) {
    const box = $("#formError");
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
  }

  function clearFormError() {
    const box = $("#formError");
    if (box) box.hidden = true;
  }

  function setSubmitting(on) {
    checkout.submitting = on;
    const btn = $("#submitBtn");
    const label = $("#submitLabel");
    if (!btn || !label) return;
    btn.disabled = on;
    label.textContent = on
      ? "GERANDO SEU PIX..."
      : "GERAR PIX DE " + (bumpSelected() ? "R$27,90" : "R$10");
  }

  /* ---------- orderbump ---------- */
  function bumpSelected() {
    const box = $("#bumpCheck");
    return Boolean(box && box.checked);
  }

  function currentAmount() {
    return bumpSelected() ? CONFIG.bumpTotal : CONFIG.basePrice;
  }

  function updateOrderUI() {
    const on = bumpSelected();
    const wrap = $("#orderBump");
    if (wrap) wrap.classList.toggle("is-checked", on);

    const total = $("#orderTotal");
    if (total) total.hidden = !on;

    const formSub = $("#formSub");
    if (formSub) {
      formSub.textContent = on
        ? "Preencha seus dados para gerar o Pix de R$27,90 (filme + Watcha 4K). A liberação é automática após o pagamento."
        : "Preencha seus dados para gerar o Pix de R$10. A liberação é automática após o pagamento.";
    }

    const priceTag = $("#modalPrice");
    if (priceTag) priceTag.textContent = on ? "R$27,90" : "R$10";

    if (!checkout.submitting) {
      const label = $("#submitLabel");
      if (label) label.textContent = on ? "GERAR PIX DE R$27,90" : "GERAR PIX DE R$10";
    }
  }

  function updatePixUI(withBump) {
    const title = $("#pixTitle");
    if (title) {
      title.textContent = withBump
        ? "Pague R$27,90 no Pix para liberar"
        : "Pague R$10 no Pix para liberar";
    }
    const summary = $("#pixSummary");
    if (summary) summary.hidden = !withBump;
  }

  function updateSuccessUI(withBump, target) {
    const title = $("#successTitle");
    const sub = $("#successSub");
    const label = $("#successLabel");

    if (withBump) {
      if (title) title.textContent = "Pagamento confirmado — combo liberado!";
      if (sub) {
        sub.textContent =
          "Na próxima tela você copia e salva o link do Watcha 4K e depois recebe o link do filme no WhatsApp. Te levando pra lá…";
      }
      if (label) label.textContent = "ABRIR MINHA PÁGINA DE ACESSO";
    } else {
      if (title) title.textContent = "Pagamento confirmado!";
      if (sub) {
        sub.textContent =
          "Agora é só chamar no WhatsApp para receber o link do filme e começar a assistir. Estamos te redirecionando…";
      }
      if (label) label.textContent = "RECEBER O LINK NO WHATSAPP";
    }

    const link = $("#successLink");
    if (link) link.setAttribute("href", target);
  }

  /* ---------- QR ---------- */
  function renderQr(pix) {
    const box = $("#qrBox");
    const img = $("#qrImage");
    if (!box || !img) return;

    box.innerHTML = "";
    img.hidden = true;
    img.removeAttribute("src");

    if (pix.base64) {
      img.src = pix.base64.startsWith("data:") ? pix.base64 : "data:image/png;base64," + pix.base64;
      img.hidden = false;
      return;
    }

    if (pix.image) {
      img.src = pix.image;
      img.hidden = false;
      return;
    }

    if (pix.code && window.QRCode) {
      try {
        new window.QRCode(box, {
          text: pix.code,
          width: 216,
          height: 216,
          colorDark: "#000000",
          colorLight: "#ffffff",
          correctLevel: window.QRCode.CorrectLevel.M,
        });
      } catch (_) {}
    }
  }

  function savePending() {
    if (!checkout.order) return;
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify(checkout.order));
    } catch (_) {}
  }

  function clearPending() {
    try {
      localStorage.removeItem(PENDING_KEY);
    } catch (_) {}
  }

  function readPending() {
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.identifier || !data.expiresAt) return null;
      if (new Date(data.expiresAt).getTime() <= Date.now()) {
        localStorage.removeItem(PENDING_KEY);
        return null;
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  /* ---------- timers do pix ---------- */
  function stopTimers() {
    window.clearTimeout(checkout.pollTimer);
    window.clearInterval(checkout.expiryTimer);
    window.clearTimeout(checkout.redirectTimer);
    checkout.pollTimer = 0;
    checkout.expiryTimer = 0;
    checkout.redirectTimer = 0;
  }

  function startPixTimers() {
    stopTimers();
    if (!checkout.order) return;

    const timerEl = $("#pixTimer");
    const deadline = new Date(checkout.order.expiresAt).getTime();

    const tick = () => {
      const left = Math.max(0, deadline - Date.now());
      const total = Math.floor(left / 1000);
      const text =
        String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
      if (timerEl) timerEl.textContent = text;

      if (left <= 0) {
        stopTimers();
        clearPending();
        checkout.order = null;
        showFatalError("O Pix expirou. Gere um novo código para continuar — leva menos de um minuto.");
      }
    };

    tick();
    checkout.expiryTimer = window.setInterval(tick, 1000);
    schedulePoll();
  }

  function schedulePoll() {
    window.clearTimeout(checkout.pollTimer);
    checkout.pollTimer = window.setTimeout(pollStatus, CONFIG.pollInterval);
  }

  function firePurchase(eventId, value) {
    if (checkout.purchaseFired) return;
    checkout.purchaseFired = true;

    const guardKey = "doom_purchase_fired_" + eventId;
    try {
      if (sessionStorage.getItem(guardKey)) return;
      sessionStorage.setItem(guardKey, "1");
    } catch (_) {}

    track(
      "Purchase",
      {
        value: Number(value) || CONFIG.basePrice,
        currency: "BRL",
        content_type: "product",
        content_ids: [CONFIG.productId],
        content_name: "Vingadores: Doomsday",
      },
      { eventID: eventId }
    );
  }

  function redirectTo(url) {
    const target = url || CONFIG.whatsappUrl;
    const link = $("#successLink");
    if (link) link.setAttribute("href", target);
    window.clearTimeout(checkout.redirectTimer);
    checkout.redirectTimer = window.setTimeout(() => {
      window.location.href = target;
    }, 900);
  }

  async function pollStatus() {
    if (!checkout.order || !document.body.classList.contains("modal-open")) return;
    const transactionId = checkout.order.transactionId;

    try {
      const res = await fetch("/api/pix/status?id=" + encodeURIComponent(transactionId), {
        headers: { Accept: "application/json" },
      });
      const data = await res.json();

      if (data && data.status === "COMPLETED") {
        stopTimers();
        clearPending();

        const eventId =
          (checkout.order && checkout.order.purchaseEventId) || data.purchaseEventId || transactionId;
        const amount = Number(data.amount || (checkout.order && checkout.order.amount) || CONFIG.basePrice);
        firePurchase(eventId, amount);

        const withBump = Boolean((checkout.order && checkout.order.withBump) || data.withBump);
        const target = withBump ? CONFIG.watchaPage : data.redirectUrl || CONFIG.whatsappUrl;

        updateSuccessUI(withBump, target);
        setStep("success");
        redirectTo(target);
        return;
      }

      if (data && (data.status === "FAILED" || data.status === "REFUNDED" || data.status === "CHARGED_BACK")) {
        stopTimers();
        clearPending();
        checkout.order = null;
        showFatalError("O pagamento não foi confirmado. Gere um novo Pix para tentar novamente.");
        return;
      }
    } catch (_) {
      /* rede oscilou — tenta de novo no próximo ciclo */
    }

    if (checkout.order) schedulePoll();
  }

  function showFatalError(message) {
    const text = $("#errorText");
    if (text) text.textContent = message;
    setStep("error");
  }

  function showPixStep(order, pix) {
    checkout.order = order;
    savePending();

    updatePixUI(Boolean(order.withBump));

    const codeInput = $("#pixCode");
    if (codeInput) codeInput.value = order.code || "";

    renderQr(pix || { code: order.code || "", base64: order.base64 || null, image: order.image || null });

    const copyLabel = $("#copyLabel");
    if (copyLabel) copyLabel.textContent = "Copiar";

    setStep("pix");
    startPixTimers();
  }

  /* ---------- envio do formulário ---------- */
  async function submitForm(event) {
    event.preventDefault();
    if (checkout.submitting) return;

    const nameEl = $("#fName");
    const emailEl = $("#fEmail");
    const phoneEl = $("#fPhone");

    const fields = [
      { el: nameEl, key: "name" },
      { el: emailEl, key: "email" },
      { el: phoneEl, key: "phone" },
    ];

    let firstError = null;
    for (const field of fields) {
      const error = validators[field.key](field.el.value);
      if (error) {
        firstError = field.el;
        showFormError(error);
        break;
      }
    }

    if (firstError) {
      firstError.focus();
      return;
    }

    clearFormError();
    setSubmitting(true);

    const withBump = bumpSelected();
    const tracking = freshTracking();
    const purchaseEventId = makePurchaseEventId();

    try {
      const res = await fetch("/api/pix/create", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name: nameEl.value.trim(),
          email: emailEl.value.trim(),
          phone: phoneEl.value,
          withBump,
          fbp: tracking.fbp,
          fbc: tracking.fbc,
          fbclid: tracking.fbclid,
          eventSourceUrl: tracking.eventSourceUrl,
          utms: tracking.utms,
          purchaseEventId,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data || !data.ok) {
        setSubmitting(false);
        const message =
          (data && (data.message || data.error)) ||
          "Não foi possível gerar o Pix agora. Tente novamente em instantes.";
        showFormError(message);
        return;
      }

      setSubmitting(false);

      const order = {
        identifier: data.identifier,
        transactionId: data.transactionId,
        purchaseEventId: data.purchaseEventId || purchaseEventId,
        code: data.pix && data.pix.code ? data.pix.code : "",
        base64: data.pix && data.pix.base64 ? data.pix.base64 : null,
        image: data.pix && data.pix.image ? data.pix.image : null,
        expiresAt: data.expiresAt,
        amount: Number(data.amount || currentAmount()),
        withBump: Boolean(data.withBump),
      };

      track("AddPaymentInfo", {
        value: order.amount,
        currency: "BRL",
        content_type: "product",
        content_ids: [CONFIG.productId],
      });

      showPixStep(order, data.pix);
    } catch (_) {
      setSubmitting(false);
      showFormError("Falha de conexão. Verifique sua internet e tente novamente.");
    }
  }

  /* ---------- copiar código ---------- */
  async function copyPixCode() {
    const input = $("#pixCode");
    const label = $("#copyLabel");
    if (!input || !input.value) return;

    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(input.value);
        ok = true;
      }
    } catch (_) {}

    if (!ok) {
      try {
        input.focus();
        input.select();
        input.setSelectionRange(0, input.value.length);
        ok = document.execCommand("copy");
      } catch (_) {}
    }

    if (label) {
      label.textContent = ok ? "Copiado!" : "Selecione";
      window.setTimeout(() => {
        if (label) label.textContent = "Copiar";
      }, 2200);
    }
  }

  /* ---------- modal ---------- */
  function openModal(trigger) {
    if (!checkout.modal) return;
    checkout.lastFocus = trigger || document.activeElement;
    checkout.modal.classList.add("is-open");
    checkout.modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    document.dispatchEvent(new Event("modal:toggle"));

    track("InitiateCheckout", {
      value: 10.0,
      currency: "BRL",
      content_type: "product",
      content_ids: [CONFIG.productId],
    });

    const pending = readPending();
    if (pending) {
      showPixStep(pending, { code: pending.code, base64: pending.base64, image: pending.image });
    } else {
      const current = $(".mstep-panel:not([hidden])", checkout.modal);
      if (!current || current.dataset.step === "success") setStep("form");
    }

    window.setTimeout(() => {
      const panel = $(".mstep-panel:not([hidden])", checkout.modal);
      if (panel && panel.dataset.step === "form") {
        const nameEl = $("#fName");
        if (nameEl) nameEl.focus();
      }
    }, 120);
  }

  function closeModal() {
    if (!checkout.modal) return;
    checkout.modal.classList.remove("is-open");
    checkout.modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    stopTimers();
    document.dispatchEvent(new Event("modal:toggle"));
    if (checkout.lastFocus && typeof checkout.lastFocus.focus === "function") {
      try {
        checkout.lastFocus.focus();
      } catch (_) {}
    }
  }

  function initCheckout() {
    checkout.modal = $("#checkoutModal");
    if (!checkout.modal) return;

    checkout.panels = {};
    $$(".mstep-panel", checkout.modal).forEach((panel) => {
      checkout.panels[panel.dataset.step] = panel;
    });
    checkout.dots = $$(".mstep", checkout.modal);

    $$(".js-checkout").forEach((btn) => {
      btn.addEventListener("click", (event) => {
        event.preventDefault();
        openModal(btn);
      });
    });

    $$("[data-close]", checkout.modal).forEach((el) => {
      el.addEventListener("click", closeModal);
    });

    document.addEventListener("keydown", (event) => {
      if (!checkout.modal.classList.contains("is-open")) return;
      if (event.key === "Escape") closeModal();

      if (event.key === "Tab") {
        const focusables = $$(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          checkout.modal
        ).filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    const form = $("#pixForm");
    if (form) form.addEventListener("submit", submitForm);

    const phoneEl = $("#fPhone");
    if (phoneEl) phoneEl.addEventListener("input", () => (phoneEl.value = maskPhone(phoneEl.value)));

    const bumpCheck = $("#bumpCheck");
    if (bumpCheck) bumpCheck.addEventListener("change", updateOrderUI);
    updateOrderUI();

    const copyBtn = $("#copyBtn");
    if (copyBtn) copyBtn.addEventListener("click", copyPixCode);

    const codeInput = $("#pixCode");
    if (codeInput) codeInput.addEventListener("focus", () => codeInput.select());

    const retryBtn = $("#retryBtn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        clearFormError();
        setStep("form");
        window.setTimeout(() => {
          const nameEl = $("#fName");
          if (nameEl) nameEl.focus();
        }, 100);
      });
    }

    const successLink = $("#successLink");
    if (successLink) {
      successLink.addEventListener("click", () => {
        stopTimers();
      });
    }
  }

  /* =========================================================
     LEGAL MODAIS
     ========================================================= */
  const LEGAL = {
    privacy: {
      title: "Política de Privacidade",
      html:
        '<p class="legal-updated">Última atualização: dezembro de 2026</p>' +
        "<p>Esta página coleta apenas os dados necessários para processar o pagamento e liberar o acesso ao produto: <strong>nome, e-mail e celular</strong>. O CPF exigido pelo gateway de pagamento é tratado exclusivamente no servidor, não sendo solicitado no formulário.</p>" +
        "<h3>Dados coletados</h3>" +
        "<ul><li>Nome, e-mail e celular informados no checkout;</li><li>Dados técnicos de navegação (IP, user agent, cookies de rastreio);</li><li>Identificadores de campanha (UTMs, fbclid, _fbp, _fbc) para medir resultados de anúncios.</li></ul>" +
        "<h3>Como usamos</h3>" +
        "<p>Os dados são usados para gerar a cobrança Pix, confirmar o pagamento, entregar o acesso via WhatsApp e mensurar campanhas de marketing. Não vendemos dados pessoais.</p>" +
        "<h3>Compartilhamento</h3>" +
        "<p>Compartilhamos apenas o necessário com o gateway de pagamento (DuckOficial) e com a Meta Platforms para eventos de conversão (Pixel e Conversions API), sempre com dados pessoais criptografados quando exigido pela plataforma.</p>" +
        "<h3>Seus direitos (LGPD)</h3>" +
        "<p>Você pode solicitar acesso, correção ou exclusão dos seus dados entrando em contato pelo WhatsApp de suporte. Responderemos em até 15 dias.</p>" +
        "<h3>Cookies</h3>" +
        "<p>Utilizamos cookies próprios e de terceiros para manter o checkout funcionando e para rastreamento de conversões. Você pode bloquear cookies no navegador, mas partes do checkout podem deixar de funcionar.</p>",
    },
    terms: {
      title: "Termos de Uso",
      html:
        '<p class="legal-updated">Última atualização: dezembro de 2026</p>' +
        "<p>Este site oferece acesso digital ao filme <strong>Vingadores: Doomsday</strong>, dublado em Português, mediante pagamento único de R$ 10,00 via Pix.</p>" +
        "<h3>Entrega</h3>" +
        "<p>Após a confirmação do pagamento, o comprador é redirecionado ao WhatsApp de atendimento para receber o link de acesso. A liberação é feita em horário comercial, o mais rápido possível após a confirmação.</p>" +
        "<h3>Garantia</h3>" +
        "<p>Você tem 7 dias corridos após a compra para solicitar reembolso integral caso não consiga acessar o conteúdo. Basta entrar em contato pelo WhatsApp de suporte.</p>" +
        "<h3>Uso pessoal</h3>" +
        "<p>O acesso é individual e não pode ser revendido, compartilhado publicamente ou redistribuído. O link é pessoal e intransferível.</p>" +
        "<h3>Propriedade intelectual</h3>" +
        "<p>Esta é uma página independente de divulgação. Todos os direitos do filme pertencem aos seus respectivos detentores. A compra refere-se ao serviço de acesso e suporte, não à titularidade da obra.</p>" +
        "<h3>Contato</h3>" +
        "<p>Dúvidas, problemas de acesso ou reembolso: fale com o suporte pelo WhatsApp informado no rodapé.</p>",
    },
    support: {
      title: "Suporte",
      html:
        "<p>Precisa de ajuda com o pagamento ou com o acesso ao filme? Fale com a gente pelo WhatsApp.</p>" +
        '<p><a href="https://wa.me/5511950215035" target="_blank" rel="noopener"><strong>Clique aqui para abrir o WhatsApp de suporte</strong></a></p>' +
        "<h3>Antes de chamar, tenha em mãos</h3>" +
        "<ul><li>O comprovante ou identificador do Pix;</li><li>O e-mail ou celular usado na compra;</li><li>Print da tela, se houver erro.</li></ul>" +
        "<p>Atendimento em horário comercial. Respondemos o mais rápido possível.</p>",
    },
  };

  function initLegal() {
    const modal = $("#legalModal");
    const body = $("#legalBody");
    if (!modal || !body) return;

    let lastFocus = null;

    function open(key) {
      const content = LEGAL[key];
      if (!content) return;
      lastFocus = document.activeElement;
      body.innerHTML =
        '<h2 id="legalTitle">' + content.title + "</h2>" + content.html;
      modal.classList.add("is-open");
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modal-open");
      document.dispatchEvent(new Event("modal:toggle"));
      const closeBtn = $(".modal-close", modal);
      if (closeBtn) closeBtn.focus();
    }

    function close() {
      modal.classList.remove("is-open");
      modal.setAttribute("aria-hidden", "true");
      if (!document.body.classList.contains("modal-open")) return;
      if (!$("#checkoutModal") || !$("#checkoutModal").classList.contains("is-open")) {
        document.body.classList.remove("modal-open");
      }
      document.dispatchEvent(new Event("modal:toggle"));
      if (lastFocus && typeof lastFocus.focus === "function") {
        try {
          lastFocus.focus();
        } catch (_) {}
      }
    }

    $$("[data-legal]").forEach((btn) => {
      btn.addEventListener("click", () => open(btn.dataset.legal));
    });

    $$("[data-legal-close]", modal).forEach((el) => {
      el.addEventListener("click", close);
    });

    document.addEventListener("keydown", (event) => {
      if (!modal.classList.contains("is-open")) return;
      if (event.key === "Escape") close();
    });
  }

  /* =========================================================
     MISC
     ========================================================= */
  function initMisc() {
    const year = $("#year");
    if (year) year.textContent = String(new Date().getFullYear());
  }

  function init() {
    captureTracking();
    initCountdown();
    initFaq();
    initReveal();
    initStickyBar();
    initEmbers();
    initToasts();
    initCheckout();
    initLegal();
    initPixelEvents();
    initMisc();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
