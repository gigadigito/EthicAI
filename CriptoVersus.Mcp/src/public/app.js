const state = {
  sessionToken: localStorage.getItem("cv_mcp_session_token") ?? "",
  walletAddress: localStorage.getItem("cv_mcp_wallet_address") ?? "",
  language: resolveInitialLanguage(),
  tokenList: [],
  access: null
};

const elements = {
  connectWalletButton: document.getElementById("connectWalletButton"),
  clearSessionButton: document.getElementById("clearSessionButton"),
  langPtButton: document.getElementById("langPtButton"),
  langEnButton: document.getElementById("langEnButton"),
  walletStatus: document.getElementById("walletStatus"),
  tokenForm: document.getElementById("tokenForm"),
  tokenName: document.getElementById("tokenName"),
  tokenOutput: document.getElementById("tokenOutput"),
  tokenValue: document.getElementById("tokenValue"),
  copyTokenButton: document.getElementById("copyTokenButton"),
  authMessage: document.getElementById("authMessage"),
  tokenList: document.getElementById("tokenList"),
  installExample: document.getElementById("installExample")
};

const translations = {
  en: {
    pilotTitle: "MCP pilot access",
    pilotIntro: "Developer Beta and Pro Pilot use personal read-only tokens, with an invitation and no wallet required.",
    pilotPublic: "Free access to up to six tools when enabled, with no wallet or token.",
    pilotPublicLimits: "See current public limits",
    pilotBeta: "Free evaluation. Proposed: 50 tool calls per UTC day and a 30-day token.",
    pilotProTitle: "Pro Pilot",
    pilotPro: "Proposed: 300 tool calls per UTC day and a 30-day token. External payment and manual renewal are planned, subject to approval.",
    pilotCatalog: "Both invited plans can use up to 12 enabled tools. Explore Futures Multiverse, Whale Ocean, Arena Pressure, Candle Battle and Rankings, plus token-only reads such as Money Flow and Market Dominance. Simulations and game indicators are informational. Availability depends on the server configuration.",
    pilotQuota: "Each personal token has its own tool-call quota, reset at midnight UTC. Request rate limits apply separately. The token stops working at its expiration time or upon revocation.",
    pilotRequest: "If invited, reply through the channel that sent the invitation and share your intended use and expected daily volume. Access is confirmed individually.",
    pilotExamples: "View public and personal-token integration examples",
    liveParameters: "limit: positive integer, default 10 or the access cap if lower.",
    hotParameters: "limit: positive integer, default 5 or the access cap if lower. minHotScore ranges from 0 to 100 and defaults to 50.",
    statsParameters: "matchId: positive integer returned by a match tool.",
    rankingsParameters: "type: teams (the default). limit: integer from 1 to 100, default 20.",
    toolParameters: "Parameters",
    publicOff: "Public access disabled",
    configCopied: "Configuration copied.",
    configCopyFailed: "Could not copy the configuration.",
    analyticsClose: "Close analytics preferences",
    docs: "Docs",
    mainSite: "Main site",
    serviceOnline: "Online",
    readOnly: "Read-only",
    publicLabel: "Public access",
    tokenRequired: "Token required",
    connectClient: "Connect an MCP client",
    manageToken: "Manage a personal token",
    registryTitle: "Official MCP Registry",
    totalTools: "MCP tools",
    publicTools: "Public tools",
    version: "Server version",
    toolsTitle: "Explore the crypto arena",
    whaleActivityDescription: "Market activity and Ocean Control",
    arenaPressureDescription: "Visual pressure and data coverage",
    candleBattleDescription: "Arcade score and data coverage",
    candleRoundsDescription: "Confirmed rounds (personal token required)",
    arenaDominanceDescription: "Visual dominance inputs (personal token required)",
    whaleFlowDescription: "Aggressor volume and flow (personal token required)",
    toolNotes: "Read-only match data. Authenticated live and hot match queries return up to 50 results.",
    liveToolTitle: "Live Matches",
    liveTool: "Ongoing battles, current scores and public match links.",
    liveExample: "Which cryptocurrency battles are currently live?",
    hotToolTitle: "Hot Matches",
    hotTool: "Trending matchups, current scores and hot scores.",
    hotExample: "What are the hottest crypto matchups right now?",
    statsToolTitle: "Match Statistics",
    statsTool: "Match score, statistics and summarized scoring events.",
    statsExample: "What is the current score of a crypto battle?",
    rankingsToolTitle: "Rankings",
    rankingsTool: "Cryptocurrency team standings and performance.",
    rankingsExample: "Which cryptocurrencies are outperforming their opponents?",
    accessLabel: "Access",
    accessTitle: "Choose your access",
    publicDescription: "Use live and hot match tools when public access is enabled. No wallet or token required.",
    developerDescription: "Use all enabled tools with a personal bearer token.",
    connectTitle: "Connect your agent",
    connectInstructions: "Add a remote server using the endpoint above. Initialize the connection and run tools/list to discover your available tools. Use your client’s secure settings for any bearer token.",
    publicExampleTitle: "Public configuration",
    developerExampleTitle: "Bearer token configuration",
    copyConfig: "Copy",
    configNote: "Examples for clients that accept this JSON format. Replace YOUR_TOKEN locally and keep it private.",
    privacyTitle: "Privacy preferences",
    privacySummary: "Analytics is optional. The MCP portal and its tools work regardless of your choice.",
    agentGuide: "Agent guide",
    analyticsTitle: "Analytics preferences",
    analyticsDescription: "Allow Google Analytics to measure visits and interactions on this portal. You can change your choice here at any time.",
    analyticsAllow: "Allow analytics",
    analyticsDecline: "Reject analytics",
    analyticsActive: "Analytics is enabled for this browser.",
    analyticsInactive: "Analytics is off.",
    analyticsBlocked: "Analytics is off because of your browser privacy settings.",
    copyEndpoint: "Copy endpoint",
    endpointCopied: "Endpoint copied.",
    endpointCopyFailed: "Could not copy the endpoint.",
    publicUnavailable: "Access status unavailable.",
    publicDisabled: "Currently disabled.",
    publicEnabled: "No wallet required. get_live_matches and get_hot_matches. Up to {maxResults} results, {dailyLimit} calls per UTC day, {toolRate} tool calls/min and {requestRate} requests/min per origin or shared budget. Global limit of {globalDailyLimit} calls per UTC day.",
    developerPlan: "All enabled tools with a personal token issued via Solana or by an administrator. Default: {limit} calls per UTC day.",
    premiumFuture: "Planned.",
    pageTitle: "CriptoVersus MCP | Live Crypto Market Battles",
    developerAccess: "Developer Access",
    title: "CriptoVersus MCP",
    subtitle: "Real-time crypto market intelligence for AI agents.",
    description:
      "Read live scores, trending matchups, match statistics and team rankings from the CriptoVersus arena.",
    connectWallet: "Connect Phantom Wallet",
    disconnectWallet: "Disconnect Wallet",
    walletNotConnected: "Wallet not connected.",
    tools: "Tools",
    features: "Features",
    authentication: "Authentication",
    generateToken: "Generate MCP Token",
    authDescription:
      "Connect your Solana wallet and generate a Bearer Token for your AI agent. Tokens are hashed server-side and shown only once.",
    tokenName: "Token name",
    tokenPlaceholder: "Claude Desktop",
    newToken: "New token",
    copyToken: "Copy token",
    copyTokenNote: "Copy and store this token now. It will not be shown again.",
    authMessageIdle: "You need an active wallet session before creating or revoking tokens.",
    install: "Install",
    configurationExample: "Configuration Example",
    tokens: "Tokens",
    yourIssuedTokens: "Your Issued Tokens",
    connectWalletToManageTokens: "Connect your wallet to list and revoke tokens.",
    securityNotes: "Security notes",
    mcpEndpoint: "MCP server endpoint",
    endpointDescription: "Streamable HTTP endpoint: <code>/mcp</code><br />Health check: <code>/health</code>",
    securityDescription:
      "This developer access flow stays read-only. No balances, positions, custody, ledger entries or financial actions are exposed here.",
    walletConnecting: "Connecting wallet...",
    walletConnected: "Wallet connected: {wallet}",
    walletVerified: "Wallet verified. You can now generate and revoke MCP tokens.",
    tokenCreated: 'Token "{name}" created. It is visible only once.',
    tokenRevoked: "Token revoked.",
    localSessionCleared: "Local wallet session cleared.",
    noTokensYet: "No tokens issued for this wallet yet.",
    phantomMissing: "Phantom wallet was not detected in this browser.",
    sessionRequired: "Connect and verify your wallet before managing tokens.",
    copyTokenSuccess: "Token copied to clipboard.",
    copyTokenError: "Unable to copy the token automatically.",
    revokeToken: "Revoke",
    revokedToken: "Revoked",
    tokenId: "ID",
    dailyLimit: "Daily limit",
    createdAt: "Created at",
    lastUsedAt: "Last used at",
    revokedAt: "Revoked at"
  },
  pt: {
    pilotTitle: "Acesso ao piloto MCP",
    pilotIntro: "Developer Beta e Pro Piloto usam tokens pessoais de leitura, por convite e sem exigir carteira.",
    pilotPublic: "Acesso gratuito a até seis ferramentas quando habilitado, sem carteira ou token.",
    pilotPublicLimits: "Consulte os limites públicos atuais",
    pilotBeta: "Avaliação gratuita. Proposta de 50 chamadas de ferramenta por dia UTC e token com validade de 30 dias.",
    pilotProTitle: "Pro Piloto",
    pilotPro: "Proposta de 300 chamadas de ferramenta por dia UTC e token com validade de 30 dias. Pagamento externo e renovação manual estão previstos, sujeitos a aprovação.",
    pilotCatalog: "Ambos os planos por convite dão acesso a até 12 ferramentas habilitadas. Explore Futures Multiverse, Whale Ocean, Arena Pressure, Candle Battle e Rankings, além de consultas com token como Money Flow e Market Dominance. Simulações e indicadores de jogo têm finalidade informativa. A disponibilidade depende da configuração do servidor.",
    pilotQuota: "Cada token pessoal tem sua própria quota de chamadas de ferramenta, renovada à meia-noite UTC. Limites por intervalo se aplicam separadamente. O token deixa de funcionar ao vencer ou ser revogado.",
    pilotRequest: "Se você recebeu um convite, responda pelo canal que o enviou e informe o uso pretendido e o volume diário estimado. O acesso é confirmado individualmente.",
    pilotExamples: "Veja exemplos de integração pública e com token pessoal",
    liveParameters: "limit: inteiro positivo, padrão 10 ou o limite de acesso se for menor.",
    hotParameters: "limit: inteiro positivo, padrão 5 ou o limite de acesso se for menor. minHotScore vai de 0 a 100 e o padrão é 50.",
    statsParameters: "matchId: inteiro positivo retornado por uma ferramenta de partidas.",
    rankingsParameters: "type: teams (padrão). limit: inteiro de 1 a 100, padrão 20.",
    toolParameters: "Parâmetros",
    docs: "Docs",
    mainSite: "Site principal",
    serviceOnline: "Online",
    readOnly: "Somente leitura",
    publicLabel: "Acesso público",
    publicOff: "Acesso público desativado",
    tokenRequired: "Requer token",
    connectClient: "Conectar um cliente MCP",
    manageToken: "Gerenciar token pessoal",
    registryTitle: "Registro oficial MCP",
    totalTools: "Ferramentas MCP",
    publicTools: "Ferramentas públicas",
    version: "Versão do servidor",
    toolsTitle: "Explore a arena cripto",
    whaleActivityDescription: "Atividade de mercado e Ocean Control",
    arenaPressureDescription: "Pressão visual e cobertura dos dados",
    candleBattleDescription: "Placar arcade e cobertura dos dados",
    candleRoundsDescription: "Rodadas confirmadas (requer token pessoal)",
    arenaDominanceDescription: "Insumos da dominância visual (requer token pessoal)",
    whaleFlowDescription: "Volume agressor e fluxo financeiro (requer token pessoal)",
    toolNotes: "Dados de partidas somente para consulta. As buscas autenticadas de partidas ao vivo e em destaque retornam até 50 resultados.",
    liveToolTitle: "Partidas ao vivo",
    liveTool: "Partidas em andamento, placares atuais e links públicos.",
    liveExample: "Quais batalhas de criptomoedas estão ao vivo?",
    hotToolTitle: "Partidas em destaque",
    hotTool: "Confrontos em destaque, placares atuais e pontuação de popularidade.",
    hotExample: "Quais confrontos estão em alta agora?",
    statsToolTitle: "Estatísticas da partida",
    statsTool: "Placar, estatísticas e resumo dos eventos de pontuação.",
    statsExample: "Qual é o placar atual de uma batalha cripto?",
    rankingsToolTitle: "Classificações",
    rankingsTool: "Classificação e desempenho dos times de criptomoedas.",
    rankingsExample: "Quais criptomoedas superam seus adversários?",
    accessLabel: "Acesso",
    accessTitle: "Escolha seu acesso",
    publicDescription: "Consulte partidas ao vivo e em destaque quando o acesso público estiver habilitado. Acesso sem carteira ou token.",
    developerDescription: "Use todas as ferramentas habilitadas com um token pessoal.",
    connectTitle: "Conecte seu agente",
    connectInstructions: "Adicione um servidor remoto com o endpoint acima. Inicialize a conexão e execute tools/list para descobrir as ferramentas disponíveis. Guarde seu token nas configurações seguras do cliente.",
    publicExampleTitle: "Configuração pública",
    developerExampleTitle: "Configuração com token",
    copyConfig: "Copiar",
    configNote: "Exemplos para clientes que aceitam esse formato JSON. Substitua YOUR_TOKEN localmente e mantenha o valor em sigilo.",
    configCopied: "Configuração copiada.",
    configCopyFailed: "Não foi possível copiar a configuração.",
    privacyTitle: "Preferências de privacidade",
    privacySummary: "O Analytics é opcional. O portal MCP e suas ferramentas funcionam independentemente da sua escolha.",
    agentGuide: "Guia para agentes",
    analyticsClose: "Fechar preferências de Analytics",
    analyticsTitle: "Preferências de Analytics",
    analyticsDescription: "Permita que o Google Analytics meça visitas e interações neste portal. Você pode mudar sua escolha aqui a qualquer momento.",
    analyticsAllow: "Permitir Analytics",
    analyticsDecline: "Recusar Analytics",
    analyticsActive: "Analytics está ativado neste navegador.",
    analyticsInactive: "Analytics está desativado.",
    analyticsBlocked: "Analytics está desativado pelas preferências de privacidade do navegador.",
    copyEndpoint: "Copiar endereço",
    endpointCopied: "Endereço copiado.",
    endpointCopyFailed: "Não foi possível copiar o endereço.",
    publicUnavailable: "Estado do acesso indisponível.",
    publicDisabled: "Desabilitado no momento.",
    publicEnabled: "Carteira opcional. get_live_matches e get_hot_matches. Até {maxResults} resultados, {dailyLimit} chamadas por dia UTC, {toolRate} chamadas de ferramentas/min e {requestRate} requisições/min por origem ou orçamento compartilhado. Limite global de {globalDailyLimit} chamadas por dia UTC.",
    developerPlan: "Todas as ferramentas habilitadas com token individual emitido via Solana ou por um administrador. Padrão de {limit} chamadas por dia UTC.",
    premiumFuture: "Planejado.",
    pageTitle: "CriptoVersus MCP",
    developerAccess: "Acesso para desenvolvedores",
    title: "CriptoVersus MCP",
    subtitle: "Inteligência do mercado cripto em tempo real para agentes de IA.",
    description:
      "Consulte placares ao vivo, confrontos em destaque, estatísticas de partidas e classificações da arena CriptoVersus.",
    connectWallet: "Conectar Phantom",
    disconnectWallet: "Desconectar carteira",
    walletNotConnected: "Carteira nao conectada.",
    tools: "Ferramentas",
    features: "Recursos",
    authentication: "Autenticacao",
    generateToken: "Gerar token MCP",
    authDescription:
      "Conecte sua carteira Solana e gere um Bearer Token para seu agente de IA. Os tokens sao armazenados com hash no servidor e exibidos apenas uma vez.",
    tokenName: "Nome do token",
    tokenPlaceholder: "Claude Desktop",
    newToken: "Novo token",
    copyToken: "Copiar token",
    copyTokenNote: "Copie e guarde este token agora. Ele nao sera exibido novamente.",
    authMessageIdle: "Voce precisa de uma sessao ativa da carteira antes de criar ou revogar tokens.",
    install: "Instalacao",
    configurationExample: "Exemplo de configuracao",
    tokens: "Tokens",
    yourIssuedTokens: "Seus tokens emitidos",
    connectWalletToManageTokens: "Conecte sua carteira para listar e revogar tokens.",
    securityNotes: "Notas de seguranca",
    mcpEndpoint: "Endpoint do servidor MCP",
    endpointDescription: "Endpoint Streamable HTTP: <code>/mcp</code><br />Health check: <code>/health</code>",
    securityDescription:
      "Este fluxo de acesso para desenvolvedores continua somente leitura. Nenhum saldo, posicao, custody, ledger ou acao financeira e exposta aqui.",
    walletConnecting: "Conectando carteira...",
    walletConnected: "Carteira conectada: {wallet}",
    walletVerified: "Carteira verificada. Agora voce pode gerar e revogar tokens MCP.",
    tokenCreated: 'Token "{name}" criado. Ele e exibido apenas uma vez.',
    tokenRevoked: "Token revogado.",
    localSessionCleared: "Sessao local da carteira removida.",
    noTokensYet: "Nenhum token emitido para esta carteira ainda.",
    phantomMissing: "A carteira Phantom nao foi detectada neste navegador.",
    sessionRequired: "Conecte e verifique sua carteira antes de gerenciar tokens.",
    copyTokenSuccess: "Token copiado para a area de transferencia.",
    copyTokenError: "Nao foi possivel copiar o token automaticamente.",
    revokeToken: "Revogar",
    revokedToken: "Revogado",
    tokenId: "ID",
    dailyLimit: "Limite diario",
    createdAt: "Criado em",
    lastUsedAt: "Ultimo uso em",
    revokedAt: "Revogado em"
  }
};

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  applyTranslations();
  renderInstallExample();
  renderWalletStatus();
  fetch("/health", { cache: "no-store" })
    .then((response) => {
      document.getElementById("serviceBadge").hidden = !response.ok;
    })
    .catch(() => { document.getElementById("serviceBadge").hidden = true; });
  fetch("/access", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : null)
    .then((access) => {
      state.access = access;
      renderAccess();
      renderInstallExample(elements.tokenValue.textContent || "YOUR_TOKEN");
    })
    .catch(() => renderAccess());

  if (state.sessionToken) {
    loadTokens().catch((error) => {
      showAuthMessage(error.message, true);
    });
  }
});

function bindEvents() {
  elements.connectWalletButton.addEventListener("click", connectWallet);
  elements.clearSessionButton.addEventListener("click", clearSession);
  elements.langPtButton.addEventListener("click", () => setLanguage("pt"));
  elements.langEnButton.addEventListener("click", () => setLanguage("en"));
  elements.tokenForm.addEventListener("submit", handleCreateToken);
  elements.copyTokenButton.addEventListener("click", copyTokenToClipboard);
  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const status = document.getElementById("configurationCopyStatus");
      try {
        const example = document.getElementById(button.dataset.copyTarget);
        await navigator.clipboard.writeText(example.textContent);
        status.textContent = t("configCopied");
      } catch {
        status.textContent = t("configCopyFailed");
      }
    });
  });
  document.getElementById("copyEndpointButton").addEventListener("click", async (event) => {
    const status = document.getElementById("endpointCopyStatus");
    try {
      await navigator.clipboard.writeText(document.getElementById("endpointUrl").textContent);
      status.textContent = t("endpointCopied");
      if (event?.isTrusted) document.dispatchEvent(new Event("mcp:portal-endpoint-copied"));
    } catch {
      status.textContent = t("endpointCopyFailed");
    }
  });
}

async function connectWallet() {
  try {
    ensurePhantom();
    showWalletStatus(t("walletConnecting"));

    const response = await window.solana.connect();
    const walletAddress = response.publicKey.toString();
    state.walletAddress = walletAddress;
    localStorage.setItem("cv_mcp_wallet_address", walletAddress);
    showWalletStatus(t("walletConnected", { wallet: walletAddress }));

    const challenge = await request("/auth/challenge", {
      method: "POST",
      body: { walletAddress }
    });

    const messageBytes = new TextEncoder().encode(challenge.message);
    const signed = await window.solana.signMessage(messageBytes, "utf8");
    const signatureBase58 = base58Encode(signed.signature);

    const verified = await request("/auth/verify", {
      method: "POST",
      body: {
        walletAddress,
        message: challenge.message,
        signature: signatureBase58
      }
    });

    state.sessionToken = verified.sessionToken;
    localStorage.setItem("cv_mcp_session_token", state.sessionToken);
    showAuthMessage(t("walletVerified"));
    await loadTokens();
  } catch (error) {
    showWalletStatus(error.message, true);
  }
}

async function handleCreateToken(event) {
  event.preventDefault();

  try {
    ensureSession();
    const payload = await request("/tokens", {
      method: "POST",
      token: state.sessionToken,
      body: {
        name: elements.tokenName.value
      }
    });

    elements.tokenValue.textContent = payload.token;
    elements.tokenOutput.classList.remove("hidden");
    renderInstallExample(payload.token);
    showAuthMessage(t("tokenCreated", { name: payload.name }));
    elements.tokenForm.reset();
    await loadTokens();
  } catch (error) {
    showAuthMessage(error.message, true);
  }
}

async function loadTokens() {
  ensureSession();

  const payload = await request("/tokens", {
    method: "GET",
    token: state.sessionToken
  });

  if (payload.walletAddress) {
    state.walletAddress = payload.walletAddress;
    localStorage.setItem("cv_mcp_wallet_address", payload.walletAddress);
    renderWalletStatus();
  }

  state.tokenList = payload.tokens ?? [];
  renderTokenList(state.tokenList);
}

async function revokeToken(id) {
  try {
    ensureSession();
    await request(`/tokens/${id}`, {
      method: "DELETE",
      token: state.sessionToken
    });
    showAuthMessage(t("tokenRevoked"));
    await loadTokens();
  } catch (error) {
    showAuthMessage(error.message, true);
  }
}

function renderTokenList(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) {
    elements.tokenList.innerHTML = t("noTokensYet");
    elements.tokenList.classList.add("empty-state");
    return;
  }

  elements.tokenList.classList.remove("empty-state");
  elements.tokenList.innerHTML = "";

  for (const token of tokens) {
    const row = document.createElement("article");
    row.className = "token-row";
    row.innerHTML = `
      <div class="token-row__head">
        <strong>${escapeHtml(token.name)}</strong>
        <button class="button button--danger" type="button" data-revoke-id="${token.id}">
          ${t("revokeToken")}
        </button>
      </div>
      <dl>
        <div>
          <dt>${t("tokenId")}</dt>
          <dd>${token.id}</dd>
        </div>
        <div>
          <dt>${t("dailyLimit")}</dt>
          <dd>${token.dailyLimit}</dd>
        </div>
        <div>
          <dt>${t("createdAt")}</dt>
          <dd>${formatDate(token.createdAt)}</dd>
        </div>
        <div>
          <dt>${t("lastUsedAt")}</dt>
          <dd>${formatDate(token.lastUsedAt)}</dd>
        </div>
        <div>
          <dt>${t("revokedAt")}</dt>
          <dd>${formatDate(token.revokedAt)}</dd>
        </div>
      </dl>
    `;

    const revokeButton = row.querySelector("[data-revoke-id]");
    if (token.revokedAt) {
      revokeButton.disabled = true;
      revokeButton.textContent = t("revokedToken");
    } else {
      revokeButton.addEventListener("click", () => revokeToken(token.id));
    }

    elements.tokenList.appendChild(row);
  }
}

function renderInstallExample(token = "YOUR_TOKEN") {
  const config = {
    mcpServers: {
      criptoversus: {
        type: "http",
        url: state.access?.endpoint ?? document.getElementById("endpointUrl").textContent,
        headers: { Authorization: `Bearer ${token}` }
      }
    }
  };

  elements.installExample.textContent = JSON.stringify(config, null, 2);
}

function renderWalletStatus() {
  if (state.walletAddress) {
    showWalletStatus(t("walletConnected", { wallet: state.walletAddress }));
  } else {
    showWalletStatus(t("walletNotConnected"));
  }
}

function showWalletStatus(message, isError = false) {
  elements.walletStatus.textContent = message;
  elements.walletStatus.style.color = isError ? "var(--danger)" : "var(--accent)";
}

function showAuthMessage(message, isError = false) {
  elements.authMessage.textContent = message;
  elements.authMessage.style.color = isError ? "var(--danger)" : "var(--muted)";
}

function clearSession() {
  localStorage.removeItem("cv_mcp_session_token");
  localStorage.removeItem("cv_mcp_wallet_address");
  state.sessionToken = "";
  state.walletAddress = "";
  state.tokenList = [];
  elements.tokenOutput.classList.add("hidden");
  renderInstallExample();
  renderWalletStatus();
  elements.tokenList.innerHTML = t("connectWalletToManageTokens");
  elements.tokenList.classList.add("empty-state");
  showAuthMessage(t("localSessionCleared"));
}

async function request(url, options) {
  const headers = {
    Accept: "application/json"
  };

  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(url, {
    method: options.method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  if (response.status === 204) {
    return null;
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error ?? "Request failed.");
  }

  return payload;
}

function ensurePhantom() {
  if (!window.solana?.isPhantom) {
    throw new Error(t("phantomMissing"));
  }
}

function ensureSession() {
  if (!state.sessionToken) {
    throw new Error(t("sessionRequired"));
  }
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function base58Encode(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (input.length === 0) {
    return "";
  }

  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = [0];

  for (let i = 0; i < input.length; i += 1) {
    let carry = input[i];

    for (let j = 0; j < digits.length; j += 1) {
      const value = digits[j] * 256 + carry;
      digits[j] = value % 58;
      carry = Math.floor(value / 58);
    }

    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }

  let output = "";
  for (let i = 0; i < input.length && input[i] === 0; i += 1) {
    output += alphabet[0];
  }

  for (let i = digits.length - 1; i >= 0; i -= 1) {
    output += alphabet[digits[i]];
  }

  return output;
}

async function copyTokenToClipboard() {
  try {
    if (!elements.tokenValue.textContent) {
      return;
    }

    await navigator.clipboard.writeText(elements.tokenValue.textContent);
    showAuthMessage(t("copyTokenSuccess"));
  } catch {
    showAuthMessage(t("copyTokenError"), true);
  }
}

function setLanguage(language) {
  state.language = language === "pt" ? "pt" : "en";
  localStorage.setItem("cv_mcp_language", state.language);
  applyTranslations();
  renderInstallExample(elements.tokenValue.textContent || "YOUR_TOKEN");
  renderWalletStatus();
  renderTokenList(state.tokenList);
}

const defaultPublicAccess = document.getElementById("publicAccessStatus").textContent;
const defaultDeveloperAccess = document.getElementById("developerAccessStatus").textContent;

function renderAccess() {
  const access = state.access;
  const example = document.getElementById("publicInstallExample");
  const endpoint = document.getElementById("endpointUrl");
  if (!access) return;
  endpoint.textContent = access.endpoint;
  if (state.language === "pt") {
    document.getElementById("publicAccessStatus").textContent =
      t(access.public.enabled ? "publicEnabled" : "publicDisabled", access.public);
    document.getElementById("developerAccessStatus").textContent =
      t("developerPlan", { limit: access.developerDailyLimit });
  } else {
    document.getElementById("publicAccessStatus").textContent = defaultPublicAccess;
    document.getElementById("developerAccessStatus").textContent = defaultDeveloperAccess;
  }
  example.textContent = JSON.stringify({
    mcpServers: { criptoversus: { type: "http", url: access.endpoint } }
  }, null, 2);
}

function applyTranslations() {
  renderAccess();
  const locale = translations[state.language] ?? translations.en;
  document.documentElement.lang = state.language;
  document.getElementById("publicAccessStatus").lang = state.access ? state.language : "en";
  document.getElementById("developerAccessStatus").lang = state.access ? state.language : "en";
  document.title = locale.pageTitle;

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const key = element.getAttribute("data-i18n");
    if (!key || !(key in locale)) {
      return;
    }

    element.innerHTML = locale[key];
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    const key = element.getAttribute("data-i18n-placeholder");
    if (!key || !(key in locale)) {
      return;
    }

    element.setAttribute("placeholder", locale[key]);
  });

  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAria));
  });

  elements.langPtButton.classList.toggle("is-active", state.language === "pt");
  elements.langEnButton.classList.toggle("is-active", state.language === "en");
  elements.langPtButton.setAttribute("aria-pressed", state.language === "pt" ? "true" : "false");
  elements.langEnButton.setAttribute("aria-pressed", state.language === "en" ? "true" : "false");
}

function resolveInitialLanguage() {
  const saved = localStorage.getItem("cv_mcp_language");
  if (saved === "pt" || saved === "en") {
    return saved;
  }

  return navigator.language?.toLowerCase().startsWith("pt") ? "pt" : "en";
}

function t(key, replacements = {}) {
  const locale = translations[state.language] ?? translations.en;
  const template = locale[key] ?? translations.en[key] ?? key;

  return Object.entries(replacements).reduce(
    (result, [replacementKey, replacementValue]) =>
      result.replaceAll(`{${replacementKey}}`, String(replacementValue)),
    template
  );
}
