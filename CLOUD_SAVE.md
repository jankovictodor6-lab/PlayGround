# Save na nuvem com Supabase

O jogo pode guardar o progresso no **Supabase** (alternativa open-source ao
Firebase, sem Google Cloud) e sincronizar entre dispositivos com um **código de
sincronização**. Não existe login, tela de consentimento nem backend próprio: o
save fica numa tabela protegida por RLS e só é acessível por quem tem o código.

O save local continua sendo a fonte principal. A nuvem é opcional: se o Supabase
não estiver configurado ou a internet cair, o jogo segue funcionando offline.

- Tabela: `public.cloud_saves`
- Funções expostas: `cloud_get`, `cloud_put`, `cloud_delete`
- Código: 16 caracteres (ex.: `ABCD-EFGH-JKLM-NPQR`), gerado no navegador
- Cada código sincroniza os três arquivos locais de forma independente; o arquivo 1
  mantém a identidade de nuvem antiga para compatibilidade
- Chave pública usada no site: `anon` (segura para ficar no repositório)

## 1. Criar o projeto

1. Acesse [supabase.com](https://supabase.com) e crie uma conta gratuita.
2. Clique em **New project**, escolha nome, senha do banco e região.
3. Espere o projeto terminar de provisionar (leva ~1 minuto).

Não é preciso cartão de crédito para o plano gratuito.

## 2. Criar a tabela e as funções

1. No painel do projeto, abra **SQL Editor → New query**.
2. Cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique
   em **Run**.

O script:

- cria a tabela `public.cloud_saves`;
- ativa **Row Level Security** e não cria nenhuma policy (a tabela fica
  inacessível diretamente pela API);
- cria três funções `security definer` que só aceitam o código exato;
- libera a execução dessas funções para o papel `anon`.

Se aparecer o erro `Could not find the function public.cloud_get`, rode também:

```sql
notify pgrst, 'reload schema';
```

## 3. Copiar as credenciais públicas

No painel do projeto:

1. Abra **Project Settings → API**.
2. Copie **Project URL** (ex.: `https://abcdefghij.supabase.co`).
3. Copie a chave **anon public** (começa com `eyJ...`).

As duas são públicas por design. Nunca use a chave `service_role` no cliente.

## 4. Configurar no jogo

Abra `js/config.js` e preencha:

```js
const SUPABASE_URL = 'https://abcdefghij.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOi...';
```

Alternativa sem editar o arquivo, antes de carregar `js/game.js`:

```html
<script>
  window.SABOR_SUPABASE_URL = 'https://abcdefghij.supabase.co';
  window.SABOR_SUPABASE_ANON_KEY = 'eyJhbGciOi...';
</script>
```

Depois abra o jogo → **Definições (⚙️) → Salvar na nuvem**.

## 5. Como usar

### Ativar neste dispositivo

1. Clique em **Criar código e ativar**.
2. O jogo gera um código e, se já existir um save local, envia esse save para a
   nuvem.
3. **Guarde o código.** Ele é a única chave do save. Use **Copiar** para
   guardá-lo.

### Continuar em outro dispositivo

1. Abra o jogo no outro dispositivo.
2. **Definições → Salvar na nuvem**.
3. Cole o código no campo e clique em **Usar código**.
4. Se a nuvem tiver um save, ele é baixado para este navegador e o botão
   **Continuar** passa a abrir esse progresso.

### Conflito de saves

Ao entrar com um código num dispositivo que já tem progresso local, o jogo
compara `savedAt`:

- **Nuvem mais nova** → aparece a escolha:
  - **Usar o da nuvem** baixa e aplica o save remoto;
  - **Manter o local** envia o progresso deste dispositivo.
- **Local mais novo ou igual** → o local é enviado automaticamente.
- **Sem save na nuvem** → o local é enviado e vira o save daquele código.

O banco também aplica essa regra: um envio com `savedAt` menor que o registro
atual não sobrescreve a nuvem. Assim, um autosave atrasado de outro dispositivo
não apaga um progresso mais novo. Só o botão **Manter o local** força a
substituição depois que você escolhe conscientemente.

### Autosave

Com a sincronização ativa, cada save local também é enviado para a nuvem com um
atraso de ~6 segundos (debounce). Dá para desligar em **Salvar automaticamente**.

Ao abrir o jogo, se houver um código salvo, o jogo compara a cópia local com a
da nuvem e usa a mais recente no botão **Continuar**. Se o envio automático for
recusado porque a nuvem está mais nova, aparece o conflito em vez de sobrescrever
o outro dispositivo.

Os botões **Enviar agora** e **Baixar da nuvem** forçam a sincronização.

### Apagar progresso

**Apagar progresso** remove o save local e o registro da nuvem do arquivo ativo,
sem alterar os outros arquivos. Se estiver offline, a exclusão daquele arquivo é
feita na próxima sincronização.

### Desativar

**Desativar** remove o código apenas deste navegador. O save na nuvem continua
existindo e pode ser acessado de novo com o mesmo código.

## Segurança

- O código tem 80 bits de entropia (16 caracteres de um alfabeto de 32), então
  não é viável adivinhar.
- Quem tiver o código pode ler e substituir o save daquele código. Trate-o como
  uma senha e não publique.
- A chave `anon` é pública, mas a RLS bloqueia acesso direto à tabela; as
  funções só respondem ao código exato.
- O conteúdo não é criptografado no banco. Não use o mesmo código para dados
  sensíveis.

## Limitações

- O plano gratuito do Supabase pausa projetos sem uso por cerca de 7 dias. Abrir
  o jogo e sincronizar reativa o projeto; pode levar alguns segundos na primeira
  vez.
- O Supabase tem limites de requisições e de tamanho no plano gratuito. Um save
  deste jogo tem alguns kilobytes, bem abaixo do limite.
- Sem `SUPABASE_URL`/`SUPABASE_ANON_KEY`, o painel mostra **Nuvem não
  configurada** e o jogo continua 100% local.
- O código é case-insensitive: `abcd-efgh-jklm-npqr` e `ABCD-EFGH-JKLM-NPQR` são
  o mesmo código. Caracteres ambíguos (`0`, `1`, `I`, `O`) não são usados.

## Solução de problemas

| Mensagem | Causa provável | Correção |
| --- | --- | --- |
| `Nuvem não configurada` | `js/config.js` vazio | Preencha URL e chave `anon` |
| `Funções da nuvem não encontradas` | SQL não rodou ou cache antigo | Rode `supabase/schema.sql` e `notify pgrst, 'reload schema';` |
| `Sem conexão com a nuvem` | Offline, bloqueador ou URL errada | Confira a internet e a Project URL |
| `Código inválido` | Menos de 16 caracteres ou caractere ambíguo | Copie o código gerado pelo jogo |
| `new row violates row-level security` | Policy/tabela alterada | Rode o script novamente |

## Onde está o código

- `js/cloud.js`: códigos, chamadas RPC, conflito e autosave.
- `js/game.js`: painel de definições, aplicação do save baixado e gancho no
  `writeSave()`.
- `js/config.js`: `SUPABASE_URL` e `SUPABASE_ANON_KEY`.
- `supabase/schema.sql`: tabela, RLS e funções.
- `index.html`: interface do painel "Salvar na nuvem".
