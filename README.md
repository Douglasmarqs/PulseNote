# PulseNote

Planner pessoal para a web, com agenda, notas, finanças, notificações e painel de administração.

**Aplicativo:** [PulseNote na Vercel](https://pulse-note-5erj.vercel.app)

## Desenvolvimento

Use Node.js 24 e npm:

```bash
npm ci
npm run dev
npm run build  # executa a suíte de testes automatizados
```

Abra `http://localhost:5173/src/index.html` para ver a interface. As rotas curtas
da produção e as funções HTTP dependem da configuração da Vercel; o Vite local
não reproduz esse ambiente. Não use dados reais de usuários durante testes.

## Organização

| Caminho | Responsabilidade |
| --- | --- |
| `src/` | Interface, PWA e integração do navegador |
| `api/` | Funções da Vercel e integrações de servidor |
| `functions/` | Código legado do BookVerse; não faz parte da configuração de deploy atual do PulseNote |
| `firestore.rules` e `storage.rules` | Regras de acesso aos dados |
| `test/` | Testes automatizados |
| `vercel.json` | Rotas, cabeçalhos e configuração de deploy |

Abra um pull request e aguarde os testes antes de integrar mudanças. Valide
login, sincronização e fluxos críticos em preview com uma conta de teste.
