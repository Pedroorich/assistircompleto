# Vingadores: Doomsday — Landing + Checkout PIX (Meta Pixel + CAPI)

Página de vendas low ticket (R$ 10,00 / combo Watcha 4K R$ 27,90) com checkout PIX interno via **Lezty Pay**,
redirecionamento pós-pagamento para WhatsApp (ou página de acesso `/watcha`) e rastreamento completo da Meta
(Pixel no navegador + Conversions API no servidor, com deduplicação por `event_id`).

## Stack

- Site estático: HTML + CSS + JS puro (mobile-first, tema verde)
- Backend: funções serverless na Vercel (`/api/*`) + `server.js` — Node 20+
- Gateway: Lezty Pay (`POST https://api.leztypay.com/v1/transactions` + `GET /v1/transactions/{id}`)
- Meta: Pixel `1158749013797767` + Conversions API `v21.0`

## Estrutura

```
index.html
watcha.html
css/style.css
js/script.js              # checkout, máscaras, polling, Pixel (PageView/ViewContent/InitiateCheckout/AddPaymentInfo/Purchase)
assets/prova-poster.svg
media/prova.mp4           # vídeo vertical de prova (opcional)
api/pix/create.js         # POST — cria cobrança PIX (com header Idempotency-Key próprio)
api/pix/status.js         # GET  — consulta/reconcilia status (server-side, nunca expõe chaves)
api/webhooks/lezty.mjs    # POST — receptor de webhook assinado (corpo cru) + processamento em background
lib/config.js             # variáveis de ambiente
lib/gateway.js            # cliente HTTP Lezty Pay
lib/reconcile.js          # máquina de estados, reconciliação por GET e disparo idempotente de Purchase CAPI
lib/background.js         # execução fora do ciclo HTTP (@vercel/functions waitUntil)
lib/meta.js               # hash SHA-256 + CAPI
lib/store.js              # pedidos, trava de Purchase e deduplicação de eventos (KV opcional)
lib/pix.js                # handlers create/status
lib/webhook.js            # verificação HMAC-SHA256 (X-Signature), dedupe por X-Event-Id e reconciliação
lib/http.js, lib/validate.js
server.js / dev-server.js # servidor HTTP local / entrypoint Node
```

## Variáveis de ambiente

Configure na Vercel (Project → Settings → Environment Variables) e no `.env` local:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `LEZTY_API_KEY` | sim | Chave da Lezty Pay (`sk_test_...` para teste; `sk_live_...` apenas em produção, nunca no front-end/repo/logs) |
| `LEZTY_API_BASE` | opcional | Base URL da API (padrão `https://api.leztypay.com`) |
| `LEZTY_WEBHOOK_SECRET` | sim (para webhooks) | Segredo do endpoint de webhook (`whsec_...`) ou segredo de postback da store |
| `LEZTY_WEBHOOK_SECRET_PREVIOUS` | opcional | Segredo anterior durante a janela de 24h de rotação |
| `LEZTY_DEFAULT_DOCUMENT` | opcional | CPF válido de fallback quando o formulário não coleta documento |
| `META_PIXEL_ID` | sim | `1158749013797767` |
| `META_CAPI_TOKEN` | sim (para CAPI) | Token da Conversions API (Events Manager) |
| `PUBLIC_URL` | produção | ex.: `https://assistircompleto.vercel.app` (usado no `postback_url` e `eventSourceUrl`) |
| `WHATSAPP_REDIRECT_URL` | sim | Link `wa.me` para onde o comprador é redirecionado após aprovação |
| `PIX_EXPIRATION_MINUTES` | opcional | Prazo pedido em minutos (padrão `30`, validado entre 5 min e 30 dias; a tela usa sempre `pix.expires_at` retornado pela Lezty) |
| `BUMP_PRICE` | opcional | Preço do orderbump Watcha 4K (padrão `17.90`) |
| `WATCHA_URL` | opcional | URL de acesso Watcha (`https://watcha.one/`) |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | recomendado | Vercel KV/Upstash para persistência e deduplicação entre cold starts |

> A Lezty Pay exige `customer.document` (CPF/CNPJ válido com dígito verificador) em cobranças PIX.
> Sem CPF no formulário, o servidor usa `LEZTY_DEFAULT_DOCUMENT` se configurado ou deriva um CPF válido a partir do telefone.

## Rodando local

```bash
node dev-server.js
# http://localhost:3000
```

Comece sempre com `LEZTY_API_KEY=sk_test_...` no `.env`. No ambiente de teste da Lezty Pay nenhum dinheiro se move e o resultado de cada cobrança é definido pelos dois últimos dígitos de `amount` em centavos (`1000` / `2790` pagam automaticamente em poucos segundos).

## Deploy na Vercel

1. Suba este repositório no GitHub (garantindo que `.env` continua no `.gitignore`).
2. Na Vercel: **New Project → Import Git Repository**.
3. Configure as variáveis de ambiente acima (comece em Preview/Test com `sk_test_...` e só troque para `sk_live_...` em Production após validar tudo).
4. Cadastre no painel da Lezty Pay o webhook endpoint `https://SEU-DOMINIO/api/webhooks/lezty` e salve o `whsec_...` em `LEZTY_WEBHOOK_SECRET`.
5. Dispare um **ping** no painel da Lezty Pay para validar TLS, corpo cru e assinatura (`200 OK`).

### Webhook Lezty Pay (`/api/webhooks/lezty`)

- Lê os bytes crus da requisição (`request.arrayBuffer()` / `readRawBody`) antes de qualquer `JSON.parse`.
- Verifica `X-Signature` (`t=<unix>,v1=<hex>`) via HMAC-SHA256 com comparação em tempo constante (`crypto.timingSafeEqual`), janela de `±300s` e suporte a múltiplos `v1=` + `LEZTY_WEBHOOK_SECRET_PREVIOUS` para rotação sem downtime.
- Responde `401` para assinatura inválida e `200` rápido (em ms), delegando o processamento em segundo plano com `@vercel/functions` (`waitUntil`).
- Deduplica por `X-Event-Id` (`evt_...`), ignora eventos desconhecidos/não-transacionais (como `ping`, `transaction.split.*`, `withdrawal.*`, `seller.*`) retornando `200`, e reconcilia o estado consultando `GET /v1/transactions/{id}`.
- Respeita a máquina de estados da Lezty Pay (incluindo pagamento tardio `expired -> paid` e eventos fora de ordem).

## Eventos Meta

| Evento | Onde dispara | `event_id` |
|---|---|---|
| `PageView` | Pixel base + mudanças de rota SPA | — |
| `ViewContent` | carregamento da oferta | — |
| `InitiateCheckout` | abertura do checkout | — |
| `AddPaymentInfo` | QR Code gerado | — |
| `Purchase` | status `COMPLETED` (navegador) e reconciliação (CAPI) | `purchaseEventId` (mesmo nos dois) |
