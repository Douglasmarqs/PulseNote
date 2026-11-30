# PulseNote

Aplicativo web para notas, organização pessoal e finanças, com autenticação Firebase e funções de servidor na Vercel. O código inclui integrações opcionais de cobrança, WhatsApp, lembretes e assistência por IA.

## Desenvolvimento

Requer Node.js 24 e npm.

```bash
npm ci
npm run dev
npm run build
```

`npm run build` executa a suíte de testes. As funções Firebase em `functions/` têm dependências próprias; execute `npm ci` nessa pasta quando trabalhar nelas.

## Estrutura

- `src/`: interface web e PWA.
- `api/`: endpoints da Vercel.
- `functions/`: Cloud Functions do Firebase.
- `firestore.rules` e `storage.rules`: regras de acesso aos dados.
- `test/`: testes automatizados.
- `vercel.json`: rotas, cabeçalhos e configuração de deploy.

## Hospedagem

Produção: [PulseNote na Vercel](https://pulse-note-5erj.vercel.app). O deploy está conectado à branch `main`.

As credenciais de Stripe, WhatsApp, Firebase Admin, QStash e provedores de IA devem ser configuradas como variáveis do projeto na Vercel, conforme o ambiente necessário. Não adicione chaves ou arquivos `.env` ao repositório. Para prévias, use credenciais separadas de produção sempre que possível.

## Segurança

A interface usa Firebase Authentication. As regras em `firestore.rules` e `storage.rules` devem ser revisadas e publicadas junto com mudanças nos dados. Endpoints administrativos e webhooks precisam validar a identidade ou a assinatura de cada solicitação. Mudanças devem passar pelos testes e por revisão antes de chegar à `main`.
