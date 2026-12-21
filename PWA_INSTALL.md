# Instalar no Android

1. Publique o jogo em um endereço **HTTPS** (por exemplo, GitHub Pages ou outro host estático com HTTPS). O navegador não permite instalar um PWA servido por `file://` ou por HTTP comum.
2. Abra esse endereço no Chrome do Android e carregue o jogo uma vez com internet.
3. No menu `⋮` do Chrome, toque em **Instalar app** (em algumas versões aparece como **Adicionar à tela inicial**) e confirme.
4. Abra o Mini Restaurante pelo novo ícone. Ele será exibido em uma janela própria, sem a barra normal do navegador.

O app guarda os arquivos do jogo e os módulos do Three.js em cache para abrir offline depois da primeira visita. Recursos de nuvem/Supabase continuam precisando de internet; o progresso local permanece no dispositivo.
