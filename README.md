# Vingadores: Doomsday — Landing + Checkout PIX (Meta Pixel + CAPI)

Página de vendas low ticket (R$ 10) com checkout PIX interno via DuckOficial,
redirecionamento pós-pagamento para WhatsApp e rastreamento completo da Meta
(Pixel no navegador + Conversions API no servidor, com deduplicação por `event_id`).

## Stack

- Site estático: HTML + CSS + JS puro (mobile-first, tema verde)
- Backend: funções serverless na Vercel (`/api/*`) — Node 20+
- Gateway: DuckOficial (`POST /api/v1/gateway/pix/receive`)
- Meta: Pixel `1158749013797767` + Conversions API `v21.0`

## Estrutura

```
index.html
css/style.css
js/script.js            # checkout, máscaras, polling, Pixel (PageView/ViewContent/InitiateCheckout/AddPaymentInfo/Purchase)
assets/prova-poster.svg
media/prova.mp4         # vídeo vertical de prova (opcional)
api/pix/create.js       # POST — cria Pix
api/pix/status.js       # GET  — consulta status (server-side, nunca expõe chaves)
api/webhooks/duck.js    # POST — webhook DuckOficial + CAPI Purchase
lib/config.js           # env
lib/gateway.js          # cliente Duck
lib/meta.js             # hash SHA-256 + CAPI
lib/store.js            # pedidos + trava de idempotência (KV opcional)
lib/pix.js              # handlers create/status
lib/webhook.js          # handler webhook
lib/http.js, lib/validate.js
dev-server.js           # servidor local de desenvolvimento (não vai pra Vercel)
```

## Variáveis de ambiente

Configure na Vercel (Project → Settings → Environment Variables) e no `.env` local:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DUCK_PUBLIC_KEY` | sim | chave pública DuckOficial |
| `DUCK_SECRET_KEY` | sim | chave secreta DuckOficial (nunca no front-end) |
| `META_PIXEL_ID` | sim | `1158749013797767` |
| `META_CAPI_TOKEN` | sim (para CAPI) | token da Conversions API (Events Manager) |
| `DUCK_WEBHOOK_TOKEN` | recomendado | token fixo do webhook; se vazio usa o token devolvido na criação |
| `PUBLIC_URL` | produção | ex.: `https://assistircompleto.vercel.app` (usado no `callbackUrl`/`originUrl`) |
| `WHATSAPP_REDIRECT_URL` | sim | link `wa.me` para onde o comprador é redirecionado após aprovação |
| `DUCK_DEFAULT_DOCUMENT` | opcional | CPF válido de fallback (o gateway exige `document`) |
| `SPLIT_WORKSPACE_ID` / `SPLIT_PERCENTAGE` | opcional | split de pagamento |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | recomendado | Vercel KV/Upstash para persistência e idempotência entre cold starts |

> O gateway Duck exige `client.document` (CPF) mesmo que o formulário não peça.
> Sem CPF no formulário, o servidor usa `DUCK_DEFAULT_DOCUMENT` se configurado ou
> deriva um documento válido a partir do telefone. Para produção séria, prefira
> configurar um documento de fallback válido ou recolher o CPF no checkout.

## Rodando local

```bash
node dev-server.js
# http://localhost:3000
```

Sem `META_CAPI_TOKEN`, o Purchase da CAPI é ignorado (log de aviso); o Pixel do
navegador continua funcionando.

## Deploy na Vercel

1. Suba este repositório no GitHub.
2. Na Vercel: **New Project → Import Git Repository**.
3. Framework preset: **Other**. Build command: vazio. Output: `.` (raiz).
4. Configure as variáveis de ambiente acima (Production e Preview).
5. Deploy.

As funções em `api/` são detectadas automaticamente. `vercel.json` já define
`maxDuration` e `no-store` para as rotas de API.

### Webhook DuckOficial

Com `PUBLIC_URL` configurado, cada Pix criado envia
`callbackUrl = https://SEU-DOMINIO/api/webhooks/duck`. A rota:

- só processa `event === "TRANSACTION_PAID"` e `transaction.status === "COMPLETED"`;
- valida o `token` (env ou token da transação);
- confirma a transação via `GET /api/v1/transactions`;
- usa trava idempotente (`metaPurchaseSent`) para nunca duplicar `Purchase`;
- responde sempre HTTP 200.

## Eventos Meta

| Evento | Onde dispara | `event_id` |
|---|---|---|
| `PageView` | Pixel base + mudanças de rota SPA | — |
| `ViewContent` | carregamento da oferta | — |
| `InitiateCheckout` | abertura do checkout | — |
| `AddPaymentInfo` | QR Code gerado | — |
| `Purchase` | status `COMPLETED` (navegador) e webhook (CAPI) | `purchaseEventId` (mesmo nos dois) |

Dados de `user_data` enviados à CAPI: `em`, `ph` (com prefixo 55), `fn`, `ln`,
`external_id` em SHA-256; `fbp`, `fbc`, `client_ip_address`, `client_user_agent`
em texto puro; `country: "br"`.

## Vídeo de prova

Coloque o arquivo vertical em `media/prova.mp4` (MP4 H.264/AAC, 9:16). Enquanto
não existir, a seção mostra o pôster em `assets/prova-poster.svg`.
