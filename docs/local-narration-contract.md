# Contrato do clonador local (pendente de implementação do modelo)
O servidor OpenChatCut acessa exclusivamente http://127.0.0.1:8765.
- GET /health: HTTP 200 quando pronto.
- POST /synthesize: JSON {text, voiceId, speed, pauseMs, language:"pt-BR"}.
- Resposta: WAV válido (audio/wav), incluindo pausa solicitada; máximo 64 MiB.
- voiceId identifica uma voz previamente cadastrada no serviço local, com consentimento do titular.
- Não publicar o serviço diretamente na internet. A API não treina nem clona vozes por conta própria.
- A interface permite importar narrações mesmo sem o serviço.
