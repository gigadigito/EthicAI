import { sanitizeText, sanitizeUserAgent } from "../utils/logger.js";

export type TrafficCategory =
  | "moonglade"
  | "agent_evidence_scanner"
  | "mcp_ad_measurement"
  | "mcp_discovery_measurement"
  | "oai_searchbot"
  | "googlebot"
  | "vulnerability_scanner"
  | "generic_mcp_client"
  | "known_mcp_client"
  | "authenticated_client"
  | "unknown";

export type IdentitySource = "user_agent" | "client_info" | "token" | "none";

const roles = {
  glimind_probe: "discovery_probe",
  mcpbeat: "health_monitor",
  alalanet_prober: "discovery_probe",
  glama: "registry",
  glama_mcp_inspector: "discovery_probe",
  ainet_probe: "discovery_probe",
  talaria_catalog: "registry",
  posthog_mcp_registry_probe: "discovery_probe",
  coda_agent_runtime: "ai_client",
  ranksharkbot: "unknown",
  lastseen_migration_watch: "reliability_monitor",
  toolquorum: "unknown",
  sealkeeperbot: "unknown",
  mcpwatch: "reliability_monitor",
  mcptry: "unknown",
  legion_tlog: "unknown",
  addrbook_probe: "discovery_probe",
  toolvetprobe: "discovery_probe",
  everymcp_probe: "discovery_probe",
  kitscout: "health_monitor",
  brickblue: "unknown",
  faceabot: "discovery_probe",
  stackduke_mcp_scanner: "unknown",
  mcp_index: "registry",
  mcp2_research: "unknown",
  moonglade: "discovery_probe",
  agent_evidence_scanner: "unknown",
  mcp_ad_measurement: "unknown",
  mcp_discovery_measurement: "discovery_probe",
  oai_searchbot: "search_crawler",
  googlebot: "search_crawler",
  vulnerability_scanner: "vulnerability_scanner",
  chatgpt: "ai_client",
  claude: "ai_client",
  gemini: "ai_client",
  cursor: "ai_client",
  openai: "ai_client",
  opencode: "ai_client",
  cline: "ai_client",
  windsurf: "ai_client",
  continue: "ai_client",
  goose: "ai_client",
  zed: "ai_client",
  cherry: "ai_client",
  librechat: "ai_client",
  "5ire": "ai_client",
  generic_mcp_client: "generic_client",
  unknown: "unknown"
} as const;

export type ClientFamily = keyof typeof roles;
export type ClientRole = (typeof roles)[ClientFamily];

export function clientDimensions(value: unknown) {
  const clientFamily = typeof value === "string" && Object.hasOwn(roles, value)
    ? value as ClientFamily
    : "unknown";
  return { clientFamily, clientRole: roles[clientFamily] };
}

export type ClientClassification = {
  category: TrafficCategory;
  clientFamily: ClientFamily;
  clientRole: ClientRole;
  declaredIdentity: string;
  identitySource: IdentitySource;
  /** True when a valid credential was presented. The declared name is self-reported. */
  identityVerified: boolean;
  verificationNote: string;
};

const aliases = new Map<string, ClientFamily>(
  Object.keys(roles).map((family) => [family.replaceAll("_", "-"), family as ClientFamily])
);
aliases.delete("unknown");
aliases.delete("generic-mcp-client");
aliases.delete("vulnerability-scanner");
for (const [alias, family] of [
  ["mcpspectrum", "agent_evidence_scanner"],
  ["kitscout-livecheck", "kitscout"],
  ["brickbluebot", "brickblue"],
  ["faceabotprobe", "faceabot"],
  ["claude desktop", "claude"],
  ["claude-desktop", "claude"],
  ["claude code", "claude"],
  ["claude-code", "claude"],
  ["gemini cli", "gemini"],
  ["gemini-cli", "gemini"],
  ["cherry studio", "cherry"],
  ["cherry-studio", "cherry"]
] as const) aliases.set(alias, family);

for (const scanner of [
  "sqlmap", "nikto", "nmap", "zgrab", "masscan", "dirbuster", "gobuster", "wpscan",
  "acunetix", "nessus", "openvas", "havij", "netsparker", "burp"
]) aliases.set(scanner, "vulnerability_scanner");

const legacyCategories = new Map<ClientFamily, readonly [TrafficCategory, string?]>([
  ["moonglade", ["moonglade", "Moonglade"]],
  ["agent_evidence_scanner", ["agent_evidence_scanner", "Agent Evidence Scanner"]],
  ["mcp_ad_measurement", ["mcp_ad_measurement", "MCP Ad Measurement"]],
  ["mcp_discovery_measurement", ["mcp_discovery_measurement", "MCP Discovery Measurement"]],
  ["oai_searchbot", ["oai_searchbot", "OAI-SearchBot"]],
  ["googlebot", ["googlebot", "Googlebot"]],
  ["vulnerability_scanner", ["vulnerability_scanner"]]
]);

const legacyKnownClients = new Set<ClientFamily>([
  "claude", "cursor", "openai", "opencode", "cline", "windsurf", "continue", "goose", "zed", "cherry", "librechat", "5ire"
]);

function exactProduct(value: string): ClientFamily | undefined {
  return aliases.get(value.replace(/\/[a-z0-9][a-z0-9._+-]*$/i, ""));
}

function userAgentFamily(value: string): ClientFamily | undefined {
  const ua = value.toLowerCase();
  const primary = ua.match(/^([a-z0-9-]+(?:\/[a-z0-9][a-z0-9._+-]*)?)(?=$|[ (])/)?.[1];
  // They may appear in the conventional crawler compatibility comment.
  const compatible = ua.match(/^mozilla\/[\d.]+ \(compatible; ((?:googlebot|oai-searchbot)(?:\/[\d.]+)?)(?=[;)])/)?.[1];
  if (compatible) return exactProduct(compatible);
  const sdk = ua.match(/^mcp\/[a-z0-9][a-z0-9._+-]*(?: (.+))?$/)?.[1];
  if (sdk) return exactProduct(sdk);
  return exactProduct(ua) ?? (primary ? exactProduct(primary) : undefined);
}

export function classifyClient(input: {
  userAgent?: string | undefined;
  clientName?: string | undefined;
  clientVersion?: string | undefined;
  authKind?: string | undefined;
}): ClientClassification {
  const ua = sanitizeUserAgent(input.userAgent);
  const name = sanitizeText(input.clientName, 80);
  const uaFamily = userAgentFamily(ua);
  const nameFamily = exactProduct(name.toLowerCase());
  const genericSdk = /^mcp\//i.test(ua);
  const legacyUa = uaFamily && legacyCategories.get(uaFamily);
  const identityVerified = input.authKind === "mcp-wallet" || input.authKind === "mcp-developer" || input.authKind === "mcp-admin";
  // Keep the existing broad categories. Recognizing a new family does not add a category.
  const category = legacyUa ? legacyUa[0] : genericSdk ? "generic_mcp_client"
    : name ? (nameFamily && legacyKnownClients.has(nameFamily) ? "known_mcp_client" : "generic_mcp_client")
    : identityVerified ? "authenticated_client" : "unknown";

  const family = uaFamily ?? nameFamily ?? (genericSdk || name ? "generic_mcp_client" : "unknown");
  const identitySource = uaFamily || (genericSdk && !nameFamily) ? "user_agent"
    : name ? "client_info" : ua ? "user_agent" : identityVerified ? "token" : "none";
  const declaredIdentity = identitySource === "client_info" ? name : legacyUa ? legacyUa[1] ?? ua
    : ua || (identityVerified ? "authenticated" : "");

  return {
    category,
    ...clientDimensions(family),
    declaredIdentity,
    identitySource,
    identityVerified,
    verificationNote: identityVerified
      ? "Valid credential presented; any declared client identity is self-reported."
      : "Client identity is self-reported."
  };
}
