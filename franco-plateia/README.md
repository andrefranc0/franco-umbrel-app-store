# Plateia 🎬

Um front-end único, moderno e em português para **Sonarr**, **Radarr** e **Bazarr**, feito para rodar no **umbrelOS**.
Faz parte da loja [Franco´s Umbrel](https://github.com/andrefranc0/franco-umbrel-app-store).

- 🔎 Busca unificada de séries e filmes, com adição em um clique
- 📺 Controle por temporada e por episódio do que deve ser monitorado
- 🎯 Busca interativa para escolher a fonte (indexador, qualidade, tamanho, seeders, motivos de rejeição)
- ⚡ Busca automática por série, temporada, episódio ou filme
- 📥 Fila de downloads com progresso ao vivo e histórico
- 💬 Legendas pelo Bazarr: o que já tem, o que falta, busca automática ou manual por provedor
- 👥 Vários usuários: cada pessoa vê só o que adicionou, e o administrador vê tudo
- 🔐 Login próprio. As chaves de API ficam só no servidor e nunca vão para o navegador
- 📱 Responsivo, funciona bem no celular (e pode ser instalado como app)

## Onde fica cada coisa no repositório

```
franco-plateia/                       → a "ficha" do app, lida pelo Umbrel
  ├─ umbrel-app.yml                     (nome, ícone, porta 8790)
  ├─ docker-compose.yml                 (qual imagem rodar e onde guardar os dados)
  ├─ data/.gitkeep
  └─ README.md                          (este arquivo)
plateia-src/                          → código-fonte (backend Node.js + front-end), lido pelo GitHub Actions
  ├─ Dockerfile
  ├─ server/                            (backend)
  └─ public/                            (front-end)
.github/workflows/plateia-docker.yml  → monta a imagem e publica em ghcr.io/andrefranc0/plateia
```

O Umbrel não compila código: ele só lê `franco-plateia/` e baixa a imagem pronta. A imagem é montada pelo GitHub Actions a partir de `plateia-src/`, e o mesmo container roda o backend e entrega o front-end. Pastas sem `umbrel-app.yml` (como `plateia-src/`) são ignoradas pela loja.

## Nenhum dado sensível no repositório

Não existe senha, chave de API nem endereço pessoal em nenhum arquivo. Na **primeira abertura**, o app mostra um assistente onde você:

1. cria o usuário administrador (a senha é guardada com hash *scrypt*);
2. informa endereço e chave de API do Sonarr, do Radarr e do Bazarr (todos opcionais).

Tudo isso fica em `~/umbrel/app-data/franco-plateia/data/config.json` no servidor, com permissão `600`. O workflow usa o `GITHUB_TOKEN` automático do GitHub: não há nenhum segredo para configurar.

## Publicando uma versão

1. Envie as mudanças para a branch `master`.
2. No GitHub: **Releases → Draft a new release → Choose a tag**, digite `plateia-v1.1.0` → **Create new tag** → **Publish release**.
3. Na aba **Actions**, acompanhe "Plateia - publicar imagem Docker" (5 a 10 minutos). Ela gera `ghcr.io/andrefranc0/plateia:1.1.0` para amd64 e arm64.
4. **Só na primeira vez:** no seu perfil do GitHub → **Packages → plateia → Package settings → Change visibility → Public**. Sem isso o Umbrel não consegue baixar a imagem.

As tags começam com `plateia-` para não se misturar com outros apps da loja.

### Versões seguintes

1. Altere o código em `plateia-src/` e aumente `version` em `plateia-src/package.json`.
2. Crie o release `plateia-v1.1.1`.
3. Atualize `image: ghcr.io/andrefranc0/plateia:1.1.1` em `franco-plateia/docker-compose.yml` e `version: "1.1.1"` (e `releaseNotes`) em `franco-plateia/umbrel-app.yml`.
4. Envie para a `master`. O Umbrel vai oferecer a atualização.

## Primeiro acesso

Instale pela loja e abra o app (porta **8790**). Os endereços internos já vêm preenchidos:

| Serviço | Endereço                       | Onde achar a chave de API              |
|---------|--------------------------------|----------------------------------------|
| Sonarr  | `http://sonarr_server_1:8989`  | Sonarr → Settings → General → API Key  |
| Radarr  | `http://radarr_server_1:7878`  | Radarr → Settings → General → API Key  |
| Bazarr  | `http://bazarr_server_1:6767`  | Bazarr → Settings → General → API Key  |

Use **Testar conexão** antes de concluir. Dá para mudar tudo depois em **Ajustes**.

## Usuários e permissões

O primeiro usuário, criado no assistente, é o **administrador**. Em **Ajustes → Usuários** ele cria as outras contas.

Como o Sonarr e o Radarr não têm usuários, o Plateia usa **tags**: cada conta ganha uma tag própria (ex.: `plateia-joao`), aplicada a tudo que essa pessoa adiciona. A tag aparece também no Sonarr/Radarr.

| | Administrador | Usuário |
|---|---|---|
| Biblioteca, calendário, fila e histórico | tudo | só os itens com a tag dele |
| Adicionar série/filme | ✅ | ✅ (se já existir no servidor, só entra na lista dele) |
| Monitorar, buscar, escolher fonte, legendas | ✅ | ✅ nos itens dele |
| Remover | apaga do Sonarr/Radarr (com opção de apagar arquivos) | só tira da lista dele, nunca apaga arquivos |
| Conexões, usuários e acesso por item | ✅ | ❌ |

As regras são aplicadas **no servidor**: chamar a API diretamente também não mostra nem altera o que é de outra pessoa.

Para dar a alguém algo que **já estava** na biblioteca, abra a série ou o filme como administrador e use **Acesso → Gerenciar**. Outra opção é colocar a tag do usuário direto no Sonarr/Radarr.

> Um item compartilhado (na lista de duas pessoas) é o mesmo item no Sonarr/Radarr. Se uma delas desmarcar o monitoramento ou trocar o perfil de qualidade, isso vale para as duas.

## Perguntas comuns

**Por que não pede o login do Umbrel?** O Plateia tem login próprio, então o `docker-compose.yml` usa `PROXY_AUTH_ADD: "false"`. Se quiser as duas camadas, troque para `"true"`.

**Um usuário esqueceu a senha.** O administrador redefine em Ajustes → Usuários → editar.

**O administrador esqueceu a senha.** Pelo SSH, apague `~/umbrel/app-data/franco-plateia/data/config.json` e reinicie o app. O assistente volta (você vai precisar recolocar as chaves).

**"O endereço redirecionou para uma página de login".** Você usou o endereço externo (`umbrel.local:8989`). Use o endereço interno do container, como na tabela acima.

**O Bazarr diz que não conhece o item.** O Bazarr sincroniza com o Sonarr/Radarr de tempos em tempos. Espere alguns minutos depois do download terminar.

**Como confirmar que o backend está de pé?** Abra `http://umbrel.local:8790/api/state`. Ele responde algo como `{"setupDone":false,...}`.

## Desenvolvimento local

```bash
cd plateia-src
npm install
DATA_DIR=./data npm start   # http://localhost:3000
```

Também é possível configurar tudo por variáveis de ambiente, que ficam fora do repositório (`SONARR_URL`, `SONARR_API_KEY`, `RADARR_URL`, `RADARR_API_KEY`, `BAZARR_URL`, `BAZARR_API_KEY`, `ADMIN_USER`, `ADMIN_PASSWORD`).

## Licença

MIT
