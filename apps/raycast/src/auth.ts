import { getPreferenceValues, LocalStorage, OAuth } from "@raycast/api";
import { get, trim } from "lodash";
import { DEFAULT_MCP_URL } from "./mcpClient";

const OAUTH_CLIENT_STORAGE_KEY = "karine.clerkOAuthClientId";
const OAUTH_SCOPE = "openid profile email";

type Preferences = {
  mcpUrl?: string;
  clerkOAuthClientId?: string;
};

export const oauthClient = new OAuth.PKCEClient({
  redirectMethod: OAuth.RedirectMethod.Web,
  providerName: "Karine",
  providerIcon: "extension-icon.png",
  description: "Sign in to Karine to capture tasks",
});

export const getMcpUrl = (): string => {
  const prefs = getPreferenceValues<Preferences>();
  return trim(prefs.mcpUrl ?? "") || DEFAULT_MCP_URL;
};

const getBundledClientId = (): string => {
  const prefs = getPreferenceValues<Preferences>();
  return trim(prefs.clerkOAuthClientId ?? "");
};

type AuthorizationServer = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
};

const discoverAuthorizationServer = async (
  mcpUrl: string,
): Promise<AuthorizationServer> => {
  const origin = new URL(mcpUrl).origin;
  const asRes = await fetch(`${origin}/.well-known/oauth-authorization-server`);
  if (!asRes.ok) {
    throw new Error("Could not discover Karine sign-in");
  }
  const body = (await asRes.json()) as Record<string, unknown>;
  const issuer = trim(String(get(body, "issuer") ?? ""));
  const authorizationEndpoint = trim(
    String(get(body, "authorization_endpoint") ?? ""),
  );
  const tokenEndpoint = trim(String(get(body, "token_endpoint") ?? ""));
  const registrationEndpoint = trim(
    String(get(body, "registration_endpoint") ?? ""),
  );
  if (!issuer || !authorizationEndpoint || !tokenEndpoint) {
    throw new Error("Could not discover Karine sign-in");
  }
  return {
    issuer,
    authorizationEndpoint,
    tokenEndpoint,
    ...(registrationEndpoint ? { registrationEndpoint } : {}),
  };
};

const registerPublicClient = async (
  registrationEndpoint: string,
  redirectURI: string,
): Promise<string> => {
  const res = await fetch(registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Karine Raycast",
      redirect_uris: [redirectURI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  if (!res.ok) {
    throw new Error("Could not register with Karine sign-in");
  }
  const body = (await res.json()) as { client_id?: string };
  const clientId = trim(body.client_id ?? "");
  if (!clientId) {
    throw new Error("Could not register with Karine sign-in");
  }
  await LocalStorage.setItem(OAUTH_CLIENT_STORAGE_KEY, clientId);
  return clientId;
};

const resolveClientId = async (
  as: AuthorizationServer,
  redirectURI: string,
): Promise<string> => {
  const bundled = getBundledClientId();
  if (bundled) return bundled;
  const stored = trim(
    (await LocalStorage.getItem<string>(OAUTH_CLIENT_STORAGE_KEY)) ?? "",
  );
  if (stored) return stored;
  if (!as.registrationEndpoint) {
    throw new Error("Sign in is not configured");
  }
  return registerPublicClient(as.registrationEndpoint, redirectURI);
};

const fetchTokenResponse = async (
  tokenEndpoint: string,
  params: URLSearchParams,
): Promise<OAuth.TokenResponse> => {
  const res = await fetch(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  if (!res.ok) {
    throw new Error("Sign in failed");
  }
  return (await res.json()) as OAuth.TokenResponse;
};

const authorizeWithClerk = async (): Promise<string> => {
  const mcpUrl = getMcpUrl();
  const as = await discoverAuthorizationServer(mcpUrl);
  const bundled = getBundledClientId();
  const probe = await oauthClient.authorizationRequest({
    endpoint: as.authorizationEndpoint,
    clientId: bundled || "dcr",
    scope: OAUTH_SCOPE,
  });
  const clientId = await resolveClientId(as, probe.redirectURI);
  const authRequest =
    clientId === (bundled || "dcr")
      ? probe
      : await oauthClient.authorizationRequest({
          endpoint: as.authorizationEndpoint,
          clientId,
          scope: OAUTH_SCOPE,
        });
  const { authorizationCode } = await oauthClient.authorize(authRequest);
  const tokens = await fetchTokenResponse(
    as.tokenEndpoint,
    new URLSearchParams({
      client_id: clientId,
      code: authorizationCode,
      code_verifier: authRequest.codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: authRequest.redirectURI,
    }),
  );
  await oauthClient.setTokens(tokens);
  const accessToken = trim(tokens.access_token ?? "");
  if (!accessToken) {
    throw new Error("Sign in required");
  }
  return accessToken;
};

const refreshAccessToken = async (
  refreshToken: string,
): Promise<string | null> => {
  try {
    const mcpUrl = getMcpUrl();
    const as = await discoverAuthorizationServer(mcpUrl);
    const clientId =
      getBundledClientId() ||
      trim(
        (await LocalStorage.getItem<string>(OAUTH_CLIENT_STORAGE_KEY)) ?? "",
      );
    if (!clientId) return null;
    const tokens = await fetchTokenResponse(
      as.tokenEndpoint,
      new URLSearchParams({
        client_id: clientId,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    );
    await oauthClient.setTokens(tokens);
    const accessToken = trim(tokens.access_token ?? "");
    return accessToken || null;
  } catch {
    return null;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  const tokenSet = await oauthClient.getTokens();
  if (tokenSet?.accessToken) {
    if (tokenSet.refreshToken && tokenSet.isExpired()) {
      const refreshed = await refreshAccessToken(tokenSet.refreshToken);
      if (refreshed) return refreshed;
      await oauthClient.removeTokens();
      return authorizeWithClerk();
    }
    return tokenSet.accessToken;
  }
  return authorizeWithClerk();
};

export const clearAccessTokens = async (): Promise<void> => {
  await oauthClient.removeTokens();
};
