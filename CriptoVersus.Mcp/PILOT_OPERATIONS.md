# CriptoVersus MCP — Operação do piloto por convite

## Planos propostos

| Plano | Acesso | Quota e vigência | Condição |
| --- | --- | --- | --- |
| Public | Até 6 ferramentas com os opcionais habilitados, sem carteira ou token | Limites efetivos em `/access` | Gratuito |
| Developer Beta | Até 12 ferramentas habilitadas, token individual sem carteira | 50 chamadas por dia UTC, 30 dias | Avaliação gratuita por convite |
| Pro Piloto | Mesmo catálogo autenticado, token individual sem carteira | 300 chamadas por dia UTC, 30 dias | Hipótese interna de US$ 9,90 por período, pagamento externo e renovação manual após aprovação |

O catálogo efetivo vem de `tools/list`. O reset ocorre à meia-noite UTC. Chamadas admitidas consomem quota mesmo com cache ou falha posterior. Limites por intervalo são independentes. Consulte os [guias de integração em PT](INTEGRATION.pt-BR.md) e [EN](INTEGRATION.md) para conectar um cliente Streamable HTTP.

## Publicação técnica e ativação

1. Publique somente o MCP mediante autorização, conforme o [checklist existente](DEPLOY_CHECKLIST.md), com `MCP_COMMERCIAL_PILOT_PORTAL_ENABLED` ausente ou em `false`. Confirme a ausência da seção em `/`, a saúde do MCP e a configuração efetiva de Public.
2. Em homologação isolada, com GA4 de produção desabilitado, valide a seção ligada em PT e EN e confira o catálogo em Public e com token pessoal descartável. Confirme o acesso às fontes opcionais e a saúde do upstream sem gerar carga.
3. Antes de convidar a primeira coorte de 3 a 5 desenvolvedores, obtenha autorização expressa e confirme o canal oficial de convites, entrega protegida e atendimento. O portal atual não tem canal dedicado de solicitação identificado. Convide pelo canal oficial aprovado e receba o retorno por ele. Peça uso pretendido e volume estimado, confirme elegibilidade e cadastre a vigência usando o [modelo privado](PILOT_REGISTER.md).
4. Se também houver autorização para exibir a seção, defina `MCP_COMMERCIAL_PILOT_PORTAL_ENABLED=true` na configuração privada do MCP e recrie somente o serviço pelo procedimento habitual. A flag controla a apresentação. Emissão e revogação continuam na CLI. Para retirar a seção, restaure `false` e recrie o serviço.
5. Antes do primeiro pagamento, confirme formalmente os direitos de uso comercial dos dados e derivados, preço e termos aprovados, meio externo de cobrança, processo de confirmação e reembolso, atendimento, privacidade e responsabilidade por incidentes. Trate simulações e representações gamificadas como informativas. A coorte inicial opera sem compromisso de SLA.

## CLI

`token:create` já aceita nome administrativo, quota e vigência. `token:list` já lista IDs, nomes, datas, quotas e revogações. Em versões anteriores o estado era inferido comparando `expires_at` com o relógio UTC e verificando `revoked_at`. `token:revoke` usa o ID interno. A emissão sem opções conserva os defaults existentes de quota e validade. Use nomes pseudônimos como nos exemplos.

Ubuntu, no diretório do stack MCP, em sessão administrativa protegida:

```bash
docker compose exec criptoversus-mcp npm run token:create -- --name pilot-001-beta --quota 50 --expires-in-days 30
docker compose exec criptoversus-mcp npm run token:create -- --name pilot-002-pro --quota 300 --expires-in-days 30
docker compose exec -T criptoversus-mcp npm run token:list
docker compose exec -T criptoversus-mcp npm run token:usage -- 42
docker compose exec -T criptoversus-mcp npm run token:expiring -- --within-days 7
docker compose exec -T criptoversus-mcp npm run token:revoke -- 42
```

PowerShell, no diretório `CriptoVersus.Mcp`, com Node, build e ambiente local de homologação. O SQLite indicado deve ser exclusivo desse ambiente.

```powershell
$env:NODE_ENV = 'production'
$env:CRIPTO_VERSUS_API_BASE_URL = 'http://127.0.0.1:1'
$env:MCP_TOKEN_DB_PATH = Join-Path $env:TEMP 'mcp-pilot-homologacao.sqlite'
npm run build
npm run token:create -- --name pilot-001-beta --quota 50 --expires-in-days 30
npm run token:create -- --name pilot-002-pro --quota 300 --expires-in-days 30
npm run token:list
npm run token:usage -- 42
npm run token:expiring -- --within-days 7
npm run token:revoke -- 42
```

Substitua 42 pelo ID emitido na instância correta. Execute revogação somente para a credencial selecionada. A emissão imprime o Bearer uma vez. Entregue-o individualmente por meio protegido, como um cofre com compartilhamento de uso único. Evite gravação do terminal, pipes para logs e colagem em tickets, e oriente o cliente a guardar a credencial em seu gerenciador de segredos. Confirme a integração com `tools/list` e uma consulta normal. Para atendimento, solicite apenas ID interno, horário UTC, operação e mensagem de erro sanitizada.

### Leitura dos relatórios

- `token:usage` consulta uma credencial provisionada. Exibe emissão, expiração, revogação, último uso, estado e quota. ID ausente ou de outro tipo de credencial retorna erro.
- `used_today` vem de `tool_usage_daily.tool_calls` para o dia UTC atual. `remaining_today` é o saldo contábil, limitado a zero na subtração. Uma credencial expirada ou revogada continua exibindo o saldo histórico do dia e não pode usá-lo. `last_used_at` indica a última autenticação aceita, inclusive de protocolo.
- `retained_usage` agrega sucessos, falhas e dias com ao menos uma chamada debitada nas linhas diárias ainda retidas. `first_usage_date` e `last_usage_date` delimitam as linhas presentes, que podem incluir dias apenas com requisições de protocolo.
- `retained_top_tools` mostra até 10 ferramentas por desfechos registrados em `audit_events`, inclusive falhas de protocolo após admissão. A retenção por idade se aplica às duas fontes. O teto de linhas se aplica também à auditoria, que pode perder cobertura antes da retenção nominal. Diferenças entre fontes também podem ocorrer durante execuções ou por falha de persistência.
- `token:expiring` lista credenciais provisionadas ativas que vencem após a consulta e até o fim da janela inclusiva, em ordem de vencimento. A janela padrão é de sete períodos de 24 horas.

As consultas abrem o SQLite existente em modo somente leitura. Use o volume correto e mantenha os resultados em área administrativa protegida. O proprietário técnico das credenciais provisionadas é compartilhado (`server:provisioned`). Auth, quota e atribuição de consumo usam cada ID de credencial. O vínculo comercial com o cliente pertence ao registro privado. Emita um token por cliente e vigência e mantenha o token Admin reservado à operação.

## Renovação, incidentes e suspensão

1. Consulte vencimentos diariamente e confronte os IDs com o registro privado.
2. Confirme continuidade, quota e, se aplicável, pagamento externo aprovado.
3. Combine uma janela curta de troca. Emita um substituto, registre seu novo ID e entregue-o por canal protegido. Cada token recebe orçamento próprio, inclusive durante a sobreposição.
4. Confirme a troca no cliente e revogue imediatamente o token anterior. Registre a revogação. Se a janela combinada expirar sem troca, contenha a duplicação revogando a credencial substituta e reagende com o cliente. Em caso de comprometimento, revogue a credencial afetada imediatamente.
5. Em incidentes de quota, compare os contadores por ID e dia UTC. Para 429, verifique rate limiting, quota e `Retry-After` quando presente. Para falhas de API, correlacione horário e evento, confira o upstream e interrompa novas emissões se os critérios abaixo forem atingidos.
6. Para suspender o piloto, pause convites, emissões e renovações, oculte a seção e avise os convidados pelo canal aprovado. Se precisar encerrar acesso, revogue apenas os IDs da coorte registrados. Confira o estado via CLI.

## Acompanhamento e contenção

Revise diariamente na primeira semana e a cada convite ou incidente. Use o registro para contagem de clientes em avaliação e comerciais. Cruce com IDs da CLI para credenciais ativas, vencimentos e consumo. Marque homologação com IDs próprios. Use famílias e papéis dos logs para agrupamentos de indexadores, monitores e clientes autodeclarados. Use GA4 para tendências agregadas, sem tratar usuários únicos como clientes comerciais.

| Indicador | Fonte e verificação |
| --- | --- |
| Consumo e quota restante | `token:usage`, agregados de `tool_usage_daily` por ID e UTC |
| Ferramentas, taxa de sucesso e latência | Agrupe desfechos da auditoria por ferramenta. Calcule sucessos/(sucessos + falhas) e p95 de `duration_ms` para a janela, com volume e cobertura |
| Quota e rate limiting | Conte `quota_exceeded`, variantes públicas e `rate_limited` em auditoria e logs |
| Cache e falhas de API | Conte `tool_cache_hit` e `tool_cache_miss` em auditoria. Correlacione `tool_upstream_failed`, `api_error` e `api_timeout` nos logs |
| Memória MCP e VPS, OOM | `docker stats --no-stream criptoversus-mcp`, `free -m`, `docker inspect --format '{{.State.OOMKilled}}' criptoversus-mcp` e logs do kernel para eventos OOM, inclusive de outros serviços |
| Crescimento da auditoria | Contagem de linhas e evento `audit_purged`. Observe o tamanho do SQLite e WAL e o espaço livre do volume. Retenção recicla páginas sem necessariamente reduzir o arquivo |

Por exemplo, para observar volume, cobertura e erros operacionais sem consultar conteúdo de requisições, rode no Ubuntu contra o caminho autorizado:

```bash
sqlite3 -readonly /CAMINHO/criptoversus-mcp.sqlite 'SELECT COUNT(*), MIN(ts), MAX(ts) FROM audit_events;'
sqlite3 -readonly /CAMINHO/criptoversus-mcp.sqlite "SELECT event, COUNT(*) FROM audit_events WHERE ts >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes') GROUP BY event;"
```

A VPS tem 4 GB compartilhados. Como critérios iniciais de contenção, pause novas emissões se ocorrer qualquer OOM, se a memória disponível ficar abaixo de 512 MiB durante 10 minutos, se houver três verificações consecutivas de indisponibilidade do upstream com um minuto de intervalo, se 10% ou mais dos desfechos de ferramentas em 15 minutos forem falhas atribuídas à API (amostra mínima de 20), ou se restar menos de 15% de espaço no volume SQLite. Investigue também crescimento sustentado de RSS, p95 acima de duas vezes a linha de base por 15 minutos com amostra mínima de 20 e recorrência de rate limiting global. Os valores são critérios operacionais propostos para observação passiva. Retome após corrigir a causa e observar ao menos 24 horas sem recorrência. Avalie ampliar a coorte só após sete dias estáveis com a coorte inicial, considerando o pico de memória, API, latência, volume de suporte e margem de disco. Preserve os limites globais.

## Backup, recuperação e pendências de segurança

- Faça backup consistente com `.backup` do SQLite, incluindo o estado transacionado no WAL, conforme o [checklist VPS](DEPLOY_CHECKLIST.md). Proteja o arquivo e uma cópia externa cifrada com acesso restrito. Faça backup separado do registro privado. Valide `PRAGMA integrity_check` e a restauração em cópia isolada de homologação. Arquivos SQLite e relatórios contêm dados administrativos e devem receber controle de acesso e retenção.
- Em recuperação autorizada, suspenda emissões, pare o MCP para substituir a base conforme o checklist e confronte o snapshot com as emissões e revogações posteriores. Reaplique revogações perdidas antes de reabrir o acesso. Identifique credenciais emitidas após o snapshot, confirme os saldos potencialmente revertidos e trate com os titulares. Valide saúde, autenticação, revogação e quotas antes da retomada.
- Confirme que logs omitem Bearer, assinaturas e dados de entrada sensíveis. Use somente contagens ou verificações que não imprimam linhas suspeitas. Restrinja acesso a SQLite, backups, terminal e logs. Revogue em caso de exposição e revise os acessos ao host.
- Permanecem pendentes as verificações no destino já previstas em [Fase 1](PHASE_1.md) e no [checklist de publicação](DEPLOY_CHECKLIST.md). Valide a cadeia Cloudflare → Nginx Proxy Manager → MCP e o isolamento direto da origem antes de confiar em cabeçalhos encaminhados. Confirme o bloqueio externo das rotas internas e os peers autorizados, a recuperação do SQLite e a operação com clientes externos. OAuth segue como evolução separada.
