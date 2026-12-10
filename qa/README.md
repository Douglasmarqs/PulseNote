# Testes de ponta a ponta (navegador)

Rodam o app em modo `?designPreview=1` (dados de exemplo, sem login) e clicam/tocam
em cada botão de Notas, Início, Pulsinho, Planner e Finanças — no celular (toque) e
no computador (mouse) — e conferem a virada do dia com o app aberto.

```bash
pip install playwright && python -m playwright install chromium
(cd qa && npm i --no-save firebase@10.12.2)        # Firebase servido localmente
python -m http.server 8077 &                        # na raiz do projeto
python qa/e2e_notes.py all && python qa/e2e_notes_extra.py && python qa/e2e_flows.py && python qa/e2e_donut.py && python qa/e2e_notes_ios.py
```

## Auditoria de 07/12 (Node)

Varre 320, 375, 390, 430, 768, 1024, 1366, 1440 e 1920 px em Início, Planner, Notas,
Finanças e Configurações (sem rolagem lateral, todo botão com nome acessível, "Nova nota"
sem cobrir os chips) e roda os fluxos: exclusão com confirmação, comprovante
(carregando/sucesso/erro com a leitura simulada), validação de formulários,
Configurações e o parser com frases naturais.

```bash
npm i -g playwright   # ou use o Playwright já instalado
node qa/e2e_audit.js  # FIREBASE_DIR=<pasta com node_modules/firebase> se não estiver em qa/
```
