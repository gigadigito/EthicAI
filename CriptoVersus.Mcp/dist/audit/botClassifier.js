import { sanitizeText, sanitizeUserAgent } from "../utils/logger.js";
const KNOWN_MCP_CLIENT_NAMES = [
    "claude",
    "cursor",
    "openai",
    "opencode",
    "cline",
    "windsurf",
    "continue",
    "goose",
    "zed",
    "cherry",
    "librechat",
    "5ire"
];
const VULNERABILITY_SCANNER_PATTERN = /(sqlmap|nikto|nmap|zgrab|masscan|dirbuster|gobuster|wpscan|acunetix|nessus|openvas|havij|netsparker|burp)/i;
const GENERIC_MCP_UA_PATTERN = /^mcp\//i;
function classifyByUserAgent(userAgent) {
    const ua = userAgent.toLowerCase();
    if (ua.includes("moonglade")) {
        return { category: "moonglade", declaredIdentity: "Moonglade" };
    }
    if (ua.includes("agent-evidence-scanner") || ua.includes("mcpspectrum")) {
        return { category: "agent_evidence_scanner", declaredIdentity: "Agent Evidence Scanner" };
    }
    if (ua.includes("mcp-ad-measurement")) {
        return { category: "mcp_ad_measurement", declaredIdentity: "MCP Ad Measurement" };
    }
    if (ua.includes("mcp-discovery-measurement")) {
        return { category: "mcp_discovery_measurement", declaredIdentity: "MCP Discovery Measurement" };
    }
    if (ua.includes("oai-searchbot")) {
        return { category: "oai_searchbot", declaredIdentity: "OAI-SearchBot" };
    }
    if (ua.includes("googlebot")) {
        return { category: "googlebot", declaredIdentity: "Googlebot" };
    }
    if (VULNERABILITY_SCANNER_PATTERN.test(ua)) {
        return { category: "vulnerability_scanner", declaredIdentity: sanitizeUserAgent(userAgent) };
    }
    if (GENERIC_MCP_UA_PATTERN.test(userAgent.trim())) {
        return { category: "generic_mcp_client", declaredIdentity: sanitizeUserAgent(userAgent) };
    }
    return undefined;
}
export function classifyClient(input) {
    const userAgent = sanitizeUserAgent(input.userAgent);
    const clientName = sanitizeText(input.clientName, 80);
    const identityVerified = input.authKind === "mcp-wallet" || input.authKind === "mcp-admin";
    const byUserAgent = classifyByUserAgent(userAgent);
    if (byUserAgent) {
        return {
            category: byUserAgent.category,
            declaredIdentity: byUserAgent.declaredIdentity,
            identitySource: "user_agent",
            identityVerified,
            verificationNote: identityVerified
                ? "Declared via user agent; request also carried a valid credential."
                : "Declared by the caller via user agent; not verified."
        };
    }
    if (clientName) {
        const lowerName = clientName.toLowerCase();
        const known = KNOWN_MCP_CLIENT_NAMES.some((candidate) => lowerName.includes(candidate));
        return {
            category: known ? "known_mcp_client" : "generic_mcp_client",
            declaredIdentity: clientName,
            identitySource: "client_info",
            identityVerified,
            verificationNote: identityVerified
                ? "Declared via MCP clientInfo; request also carried a valid credential."
                : "Declared by the caller via MCP clientInfo; not verified."
        };
    }
    if (identityVerified) {
        return {
            category: "authenticated_client",
            // Preserve the sanitized user agent for auditing even when no known
            // pattern matches; the credential, not the UA, proves identity.
            declaredIdentity: userAgent || "authenticated",
            identitySource: userAgent ? "user_agent" : "token",
            identityVerified: true,
            verificationNote: "Valid credential presented; client type not declared and not inferred."
        };
    }
    return {
        category: "unknown",
        declaredIdentity: userAgent,
        identitySource: userAgent ? "user_agent" : "none",
        identityVerified: false,
        verificationNote: "No recognizable identity declared; not verified."
    };
}
