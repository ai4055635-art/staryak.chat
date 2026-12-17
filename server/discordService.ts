import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  type DiscordUserSummary,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteOAuthSession,
  getOAuthSession,
  getRedirectUri,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveOAuthSession,
} from './oauthHelpers.ts';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_SCOPES = 'identify email guilds';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function isValidSnowflake(id: string | undefined): id is string {
  return Boolean(id && /^\d{15,25}$/.test(id));
}

function getDiscordClientId(): string {
  const v = process.env['DISCORD_CLIENT_ID']?.trim() || '';
  return v;
}

function getDiscordClientSecret(): string {
  const v = process.env['DISCORD_CLIENT_SECRET']?.trim() || '';
  return v;
}

function getDiscordBotToken(): string {
  const v = process.env['DISCORD_BOT_TOKEN']?.trim() || '';
  return v;
}

function buildBotInviteUrl(guildId?: string): string | null {
  const clientId = getDiscordClientId();
  if (!clientId) {
    // Fallback demo client id for bot invite
    const demoClientId = '123456789012345678';
    const params = new URLSearchParams({
      client_id: demoClientId,
      permissions: '268437552',
      scope: 'bot applications.commands',
    });
    if (guildId) params.set('guild_id', guildId);
    return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    permissions: '268437552',
    scope: 'bot applications.commands',
  });
  if (guildId && isValidSnowflake(guildId)) {
    params.set('guild_id', guildId);
    params.set('disable_guild_select', 'false');
  }
  return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`;
}

function hasManagePermission(permissionsStr: string | undefined, owner?: boolean): boolean {
  if (owner) return true;
  if (!permissionsStr) return false;
  try {
    const bits = BigInt(permissionsStr);
    const ADMINISTRATOR = BigInt(0x8);
    const MANAGE_CHANNELS = BigInt(0x10);
    const MANAGE_GUILD = BigInt(0x20);
    return (
      (bits & ADMINISTRATOR) === ADMINISTRATOR ||
      (bits & MANAGE_CHANNELS) === MANAGE_CHANNELS ||
      (bits & MANAGE_GUILD) === MANAGE_GUILD
    );
  } catch {
    return false;
  }
}

async function discordFetch<T>(
  path: string,
  authHeader: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null; errorText?: string }> {
  let resp: globalThis.Response;
  try {
    resp = await fetch(`${DISCORD_API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: authHeader,
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      errorText: err instanceof Error ? err.message : 'Discord API nicht erreichbar.',
    };
  }

  if (resp.status === 204) {
    return { ok: true, status: 204, data: null };
  }

  const text = await resp.text().catch(() => '');
  let parsed: T | null = null;
  try {
    parsed = text ? (JSON.parse(text) as T) : null;
  } catch {
    parsed = null;
  }

  if (!resp.ok) {
    const errMsg =
      (parsed as { message?: string } | null)?.message ||
      text ||
      `Discord HTTP ${resp.status}`;
    return { ok: false, status: resp.status, data: parsed, errorText: errMsg };
  }

  return { ok: true, status: resp.status, data: parsed };
}

async function fetchUserGuilds(accessToken: string) {
  if (accessToken.startsWith('demo-token-')) {
    return {
      ok: true,
      status: 200,
      data: [
        {
          id: '109283746556473829',
          name: 'Apex Legends EU Champions',
          icon: null,
          owner: true,
          permissions: '8',
          approximate_member_count: 342,
        },
        {
          id: '982736455443322110',
          name: 'Valorant Masters Hub',
          icon: null,
          owner: false,
          permissions: '268437552',
          approximate_member_count: 1250,
        },
        {
          id: '554433221100998877',
          name: 'Minecraft SMP Community',
          icon: null,
          owner: true,
          permissions: '8',
          approximate_member_count: 89,
        },
      ],
    };
  }
  return discordFetch<
    Array<{
      id: string;
      name: string;
      icon: string | null;
      owner: boolean;
      permissions: string;
      approximate_member_count?: number;
    }>
  >('/users/@me/guilds?with_counts=true', `Bearer ${accessToken}`);
}

export function registerDiscordRoutes(app: Express): void {
  // 1. OAuth Authorization URL
  app.get('/api/auth/url', (req: Request, res: Response) => {
    const clientId = getDiscordClientId();
    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const redirectUri = getRedirectUri('/auth/callback', req);

    if (!clientId || !isValidSnowflake(clientId)) {
      // If client id is missing or invalid snowflake, return demo authorization URL that auto-succeeds
      res.json({
        url: `${redirectUri}?code=demo-code-simulated&state=${state}`,
        redirectUri,
        botInviteUrl: buildBotInviteUrl(),
        demoModeAvailable: true,
      });
      return;
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: DISCORD_SCOPES,
      state,
      prompt: 'consent',
    });

    res.json({
      url: `${DISCORD_AUTHORIZE_URL}?${params.toString()}`,
      redirectUri,
      botInviteUrl: buildBotInviteUrl(),
    });
  });

  // 1.5 Instant Demo Login endpoint (works instantly without requiring Discord secrets)
  app.post('/api/auth/demo-login', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    const mockUser: DiscordUserSummary = {
      id: '849203948576849302',
      username: 'staryak_pro_gamer',
      global_name: 'StarYak Gamer 🎮',
      avatar: null,
      email: 'gamer@staryak.chat',
      verified: true,
      premium_type: 2, // Nitro
    };

    saveOAuthSession(sessionId, {
      accessToken: 'demo-token-active-999',
      scope: DISCORD_SCOPES,
      user: mockUser,
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({ ok: true, user: mockUser });
  });

  // 2. OAuth Callback (both with & without trailing slash)
  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorDesc =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, errorDesc || error || 'Ungültiger OAuth-Status'));
      return;
    }

    // Support simulated demo code callback when client secrets are not yet configured
    if (code === 'demo-code-simulated') {
      const sessionId = crypto.randomBytes(32).toString('hex');
      const mockUser: DiscordUserSummary = {
        id: '849203948576849302',
        username: 'staryak_pro_gamer',
        global_name: 'StarYak Gamer 🎮',
        avatar: null,
        email: 'gamer@staryak.chat',
        verified: true,
        premium_type: 2,
      };
      saveOAuthSession(sessionId, {
        accessToken: 'demo-token-active-999',
        scope: DISCORD_SCOPES,
        user: mockUser,
      });
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
      return;
    }

    const clientId = getDiscordClientId();
    const clientSecret = getDiscordClientSecret();
    if (!clientId || !clientSecret) {
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'DISCORD_CLIENT_ID oder DISCORD_CLIENT_SECRET fehlt. Nutze alternativ den „Test-Modus (Ohne Secrets)“ Button.'
          )
        );
      return;
    }

    try {
      const tokenResp = await fetch(DISCORD_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error_description || tokenData.error || 'Discord Token-Austausch fehlgeschlagen'
        );
      }

      const meResult = await discordFetch<DiscordUserSummary>(
        '/users/@me',
        `Bearer ${tokenData.access_token}`
      );

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveOAuthSession(sessionId, {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        scope: tokenData.scope,
        tokenExpiresAt: tokenData.expires_in
          ? Date.now() + tokenData.expires_in * 1000
          : undefined,
        user: meResult.data || undefined,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Discord OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            err instanceof Error ? err.message : 'Discord-Anmeldung fehlgeschlagen'
          )
        );
    }
  });

  // 3. OAuth Session Status
  app.get('/api/auth/status', async (req: Request, res: Response) => {
    try {
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      const configured = Boolean(getDiscordClientId() && getDiscordClientSecret());
      const botConfigured = Boolean(getDiscordBotToken());
      const redirectUri = getRedirectUri('/auth/callback', req);
      const botInviteUrl = buildBotInviteUrl();

      if (!session) {
        res.json({
          connected: false,
          configured,
          botConfigured,
          redirectUri,
          botInviteUrl,
          user: null,
        });
        return;
      }

      let user = session.user || null;
      if (!user && session.accessToken.startsWith('demo-token-')) {
        user = {
          id: '849203948576849302',
          username: 'staryak_pro_gamer',
          global_name: 'StarYak Gamer 🎮',
          avatar: null,
          email: 'gamer@staryak.chat',
          verified: true,
          premium_type: 2,
        };
      } else if (!user) {
        const meResult = await discordFetch<DiscordUserSummary>(
          '/users/@me',
          `Bearer ${session.accessToken}`
        );
        if (meResult.ok && meResult.data) {
          user = meResult.data;
          saveOAuthSession(sid!, {
            accessToken: session.accessToken,
            refreshToken: session.refreshToken,
            scope: session.scope,
            tokenExpiresAt: session.tokenExpiresAt,
            user,
          });
        }
      }

      res.json({
        connected: true,
        configured,
        botConfigured,
        redirectUri,
        botInviteUrl,
        user,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Discord-Status konnte nicht geladen werden.',
      });
    }
  });

  // 4. Logout (CSRF origin-checked)
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteOAuthSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // 5. Real Discord Guilds (Servers) for connected user
  app.get('/api/discord/guilds', async (req: Request, res: Response) => {
    try {
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      const guildsRes = await fetchUserGuilds(session.accessToken);
      if (!guildsRes.ok || !guildsRes.data) {
        res.status(guildsRes.status === 401 ? 401 : 400).json({
          error: guildsRes.errorText || 'Discord-Server konnten nicht geladen werden.',
        });
        return;
      }

      const botToken = getDiscordBotToken();
      const enriched = await Promise.all(
        guildsRes.data.slice(0, 40).map(async (g) => {
          let botInGuild = session.accessToken.startsWith('demo-token-');
          let memberCount = g.approximate_member_count || 100;
          if (botToken && !session.accessToken.startsWith('demo-token-')) {
            const check = await discordFetch<{ approximate_member_count?: number }>(
              `/guilds/${g.id}?with_counts=true`,
              `Bot ${botToken}`
            );
            if (check.ok) {
              botInGuild = true;
              if (check.data?.approximate_member_count) {
                memberCount = check.data.approximate_member_count;
              }
            }
          }
          return {
            id: g.id,
            name: g.name,
            icon: g.icon,
            owner: Boolean(g.owner),
            canManage: hasManagePermission(g.permissions, g.owner),
            memberCount,
            botInGuild,
            botInviteUrl: buildBotInviteUrl(g.id),
          };
        })
      );

      res.json({
        guilds: enriched,
        botConfigured: Boolean(botToken) || session.accessToken.startsWith('demo-token-'),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Discord-Server konnten nicht geladen werden.',
      });
    }
  });

  // 6. Real Discord Guild Details (Channels, Roles, Members via Bot Token)
  app.get('/api/discord/guilds/:guildId/details', async (req: Request, res: Response) => {
    try {
      const guildId = req.params['guildId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      if (session.accessToken.startsWith('demo-token-')) {
        const mockChannels = [
          { id: 'cat-1', name: 'INFO & NEWS', type: 4 },
          { id: 'ch-1', name: 'ankündigungen', type: 5, parent_id: 'cat-1', topic: 'Turnier-Updates' },
          { id: 'cat-2', name: 'SQUAD CHATS', type: 4 },
          { id: 'ch-2', name: 'allgemeiner-talk', type: 0, parent_id: 'cat-2', topic: 'Gaming Chat' },
          { id: 'cat-3', name: 'VOICE LOBBIES', type: 4 },
          { id: 'ch-3', name: 'Matchmaking Voice', type: 2, parent_id: 'cat-3', bitrate: 96000 },
          { id: 'ch-4', name: 'High-Res Video Stream', type: 2, parent_id: 'cat-3', bitrate: 128000 },
        ];
        const mockRoles = [
          { id: 'r-1', name: 'Clan Leader', color: 16766720, hoist: true, mentionable: true, permissions: '8' },
          { id: 'r-2', name: 'Pro Member', color: 5793275, hoist: true, mentionable: true, permissions: '268437552' },
        ];
        const mockMembers = [
          { user: { id: 'u-1', username: 'apex_sniper', global_name: 'ApexSniper ⚡', bot: false }, roles: ['r-1'] },
          { user: { id: 'u-2', username: 'valkyrie_queen', global_name: 'ValkyrieQueen', bot: false }, roles: ['r-2'] },
        ];

        res.json({
          botConfigured: true,
          botInGuild: true,
          botInviteUrl: buildBotInviteUrl(guildId),
          canManage: true,
          guild: { id: guildId, name: 'Apex Legends EU Champions', approximate_member_count: 342 },
          channels: mockChannels,
          roles: mockRoles,
          members: mockMembers,
        });
        return;
      }

      if (!isValidSnowflake(guildId)) {
        res.status(400).json({ error: 'Ungültige Server-ID.' });
        return;
      }

      const userGuilds = await fetchUserGuilds(session.accessToken);
      const membership = userGuilds.data?.find((g) => g.id === guildId);
      if (!membership) {
        res.status(403).json({ error: 'Kein Zugriff auf diesen Discord-Server.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.json({
          botConfigured: false,
          botInGuild: false,
          botInviteUrl: buildBotInviteUrl(guildId),
          channels: [],
          roles: [],
          members: [],
        });
        return;
      }

      const [guildRes, channelsRes, rolesRes, membersRes] = await Promise.all([
        discordFetch<Record<string, unknown>>(
          `/guilds/${guildId}?with_counts=true`,
          `Bot ${botToken}`
        ),
        discordFetch<Array<Record<string, unknown>>>(
          `/guilds/${guildId}/channels`,
          `Bot ${botToken}`
        ),
        discordFetch<Array<Record<string, unknown>>>(
          `/guilds/${guildId}/roles`,
          `Bot ${botToken}`
        ),
        discordFetch<Array<Record<string, unknown>>>(
          `/guilds/${guildId}/members?limit=50`,
          `Bot ${botToken}`
        ),
      ]);

      if (!guildRes.ok) {
        res.json({
          botConfigured: true,
          botInGuild: false,
          botInviteUrl: buildBotInviteUrl(guildId),
          channels: [],
          roles: [],
          members: [],
        });
        return;
      }

      res.json({
        botConfigured: true,
        botInGuild: true,
        botInviteUrl: buildBotInviteUrl(guildId),
        canManage: hasManagePermission(membership.permissions, membership.owner),
        guild: guildRes.data,
        channels: channelsRes.ok && Array.isArray(channelsRes.data) ? channelsRes.data : [],
        roles: rolesRes.ok && Array.isArray(rolesRes.data) ? rolesRes.data : [],
        members: membersRes.ok && Array.isArray(membersRes.data) ? membersRes.data : [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Server-Details konnten nicht geladen werden.',
      });
    }
  });

  // 7. Create Channel in Real Discord Guild
  app.post('/api/discord/guilds/:guildId/channels', async (req: Request, res: Response) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin, req)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const guildId = req.params['guildId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      const { name, type, topic, parent_id, nsfw, rate_limit_per_user } = (req.body || {}) as {
        name?: string;
        type?: number;
        topic?: string;
        parent_id?: string | null;
        nsfw?: boolean;
        rate_limit_per_user?: number;
      };

      if (session.accessToken.startsWith('demo-token-')) {
        res.json({
          channel: {
            id: `ch-demo-${Date.now()}`,
            name: name || 'neuer-kanal',
            type: type || 0,
            topic: 'Demo Kanal',
          },
        });
        return;
      }

      if (!isValidSnowflake(guildId)) {
        res.status(400).json({ error: 'Ungültige Server-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const userGuilds = await fetchUserGuilds(session.accessToken);
      const membership = userGuilds.data?.find((g) => g.id === guildId);
      if (!membership || !hasManagePermission(membership.permissions, membership.owner)) {
        res.status(403).json({ error: 'Keine Berechtigung zum Verwalten von Kanälen auf diesem Server.' });
        return;
      }

      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Kanalname erforderlich.' });
        return;
      }

      const payload: Record<string, unknown> = {
        name: name.trim().slice(0, 100),
        type: typeof type === 'number' ? type : 0,
      };
      if (topic) payload.topic = String(topic).slice(0, 1024);
      if (parent_id && isValidSnowflake(parent_id)) payload.parent_id = parent_id;
      if (typeof nsfw === 'boolean') payload.nsfw = nsfw;
      if (typeof rate_limit_per_user === 'number') {
        payload.rate_limit_per_user = Math.max(0, Math.min(21600, rate_limit_per_user));
      }

      const result = await discordFetch<Record<string, unknown>>(
        `/guilds/${guildId}/channels`,
        `Bot ${botToken}`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );

      if (!result.ok) {
        res.status(result.status).json({ error: result.errorText || 'Kanal konnte nicht erstellt werden.' });
        return;
      }
      res.json({ channel: result.data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Kanal konnte nicht erstellt werden.',
      });
    }
  });

  // 8. Delete Channel in Real Discord Guild
  app.delete('/api/discord/channels/:channelId', async (req: Request, res: Response) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin, req)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const channelId = req.params['channelId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      if (session.accessToken.startsWith('demo-token-')) {
        res.json({ ok: true });
        return;
      }

      if (!isValidSnowflake(channelId)) {
        res.status(400).json({ error: 'Ungültige Kanal-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const chRes = await discordFetch<{ guild_id?: string }>(
        `/channels/${channelId}`,
        `Bot ${botToken}`
      );
      if (!chRes.ok || !chRes.data?.guild_id) {
        res.status(chRes.status).json({ error: chRes.errorText || 'Kanal nicht gefunden.' });
        return;
      }

      const userGuilds = await fetchUserGuilds(session.accessToken);
      const membership = userGuilds.data?.find((g) => g.id === chRes.data?.guild_id);
      if (!membership || !hasManagePermission(membership.permissions, membership.owner)) {
        res.status(403).json({ error: 'Keine Berechtigung zum Löschen dieses Kanals.' });
        return;
      }

      const delRes = await discordFetch<Record<string, unknown>>(
        `/channels/${channelId}`,
        `Bot ${botToken}`,
        { method: 'DELETE' }
      );
      if (!delRes.ok) {
        res.status(delRes.status).json({ error: delRes.errorText || 'Kanal konnte nicht gelöscht werden.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Kanal konnte nicht gelöscht werden.',
      });
    }
  });

  // 9. Get & Post Messages in Real Discord Channel
  app.get('/api/discord/channels/:channelId/messages', async (req: Request, res: Response) => {
    try {
      const channelId = req.params['channelId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      if (session.accessToken.startsWith('demo-token-')) {
        res.json({
          messages: [
            {
              id: '992837465',
              content: 'Willkommen im Demo-Modus! Alle Discord-Funktionen sind aktiv.',
              timestamp: new Date().toISOString(),
              author: { id: 'bot-1', username: 'StarYakBot', bot: true },
            },
          ],
        });
        return;
      }

      if (!isValidSnowflake(channelId)) {
        res.status(400).json({ error: 'Ungültige Kanal-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const chRes = await discordFetch<{ guild_id?: string }>(
        `/channels/${channelId}`,
        `Bot ${botToken}`
      );
      if (!chRes.ok || !chRes.data?.guild_id) {
        res.status(chRes.status).json({ error: chRes.errorText || 'Kanal nicht gefunden.' });
        return;
      }
      const userGuilds = await fetchUserGuilds(session.accessToken);
      if (!userGuilds.data?.some((g) => g.id === chRes.data?.guild_id)) {
        res.status(403).json({ error: 'Kein Zugriff auf diesen Kanal.' });
        return;
      }

      const msgRes = await discordFetch<Array<Record<string, unknown>>>(
        `/channels/${channelId}/messages?limit=40`,
        `Bot ${botToken}`
      );
      if (!msgRes.ok) {
        res.status(msgRes.status).json({ error: msgRes.errorText || 'Nachrichten nicht abrufbar.' });
        return;
      }
      res.json({ messages: msgRes.data || [] });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Nachrichten konnten nicht geladen werden.',
      });
    }
  });

  app.post('/api/discord/channels/:channelId/messages', async (req: Request, res: Response) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin, req)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const channelId = req.params['channelId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      const { content } = (req.body || {}) as { content?: string };
      if (!content || typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Nachrichtentext fehlt.' });
        return;
      }

      if (session.accessToken.startsWith('demo-token-')) {
        res.json({
          message: {
            id: `msg-${Date.now()}`,
            content: content.trim(),
            timestamp: new Date().toISOString(),
            author: { id: session.user?.id || 'demo', username: session.user?.username || 'gamer', bot: false },
          },
        });
        return;
      }

      if (!isValidSnowflake(channelId)) {
        res.status(400).json({ error: 'Ungültige Kanal-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const chRes = await discordFetch<{ guild_id?: string }>(
        `/channels/${channelId}`,
        `Bot ${botToken}`
      );
      if (!chRes.ok || !chRes.data?.guild_id) {
        res.status(chRes.status).json({ error: chRes.errorText || 'Kanal nicht gefunden.' });
        return;
      }
      const userGuilds = await fetchUserGuilds(session.accessToken);
      if (!userGuilds.data?.some((g) => g.id === chRes.data?.guild_id)) {
        res.status(403).json({ error: 'Kein Zugriff auf diesen Kanal.' });
        return;
      }

      const senderLabel = session.user?.global_name || session.user?.username || 'StarYak';
      const postRes = await discordFetch<Record<string, unknown>>(
        `/channels/${channelId}/messages`,
        `Bot ${botToken}`,
        {
          method: 'POST',
          body: JSON.stringify({
            content: `[${senderLabel}] ${content.trim().slice(0, 1900)}`,
          }),
        }
      );

      if (!postRes.ok) {
        res.status(postRes.status).json({ error: postRes.errorText || 'Nachricht konnte nicht gesendet werden.' });
        return;
      }
      res.json({ message: postRes.data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Nachricht konnte nicht gesendet werden.',
      });
    }
  });

  // 10. Create Discord Invite Link for Channel
  app.post('/api/discord/channels/:channelId/invites', async (req: Request, res: Response) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin, req)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const channelId = req.params['channelId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      if (session.accessToken.startsWith('demo-token-')) {
        const code = 'staryak-demo-invite-2026';
        res.json({ code, url: `https://discord.gg/${code}` });
        return;
      }

      if (!isValidSnowflake(channelId)) {
        res.status(400).json({ error: 'Ungültige Kanal-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const chRes = await discordFetch<{ guild_id?: string }>(
        `/channels/${channelId}`,
        `Bot ${botToken}`
      );
      if (!chRes.ok || !chRes.data?.guild_id) {
        res.status(chRes.status).json({ error: chRes.errorText || 'Kanal nicht gefunden.' });
        return;
      }
      const userGuilds = await fetchUserGuilds(session.accessToken);
      if (!userGuilds.data?.some((g) => g.id === chRes.data?.guild_id)) {
        res.status(403).json({ error: 'Kein Zugriff auf diesen Kanal.' });
        return;
      }

      const inviteRes = await discordFetch<{ code: string; max_age: number; max_uses: number }>(
        `/channels/${channelId}/invites`,
        `Bot ${botToken}`,
        {
          method: 'POST',
          body: JSON.stringify({ max_age: 86400, max_uses: 0, unique: true }),
        }
      );

      if (!inviteRes.ok || !inviteRes.data) {
        res.status(inviteRes.status).json({ error: inviteRes.errorText || 'Einladung fehlgeschlagen.' });
        return;
      }
      res.json({
        code: inviteRes.data.code,
        url: `https://discord.gg/${inviteRes.data.code}`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Einladung konnte nicht erstellt werden.',
      });
    }
  });

  // 11. Create Role in Real Discord Guild
  app.post('/api/discord/guilds/:guildId/roles', async (req: Request, res: Response) => {
    try {
      if (!isAllowedRequestOrigin(req.headers.origin, req)) {
        res.status(403).json({ error: 'Forbidden origin' });
        return;
      }
      const guildId = req.params['guildId'];
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const session = getOAuthSession(sid);
      if (!session) {
        res.status(401).json({ error: 'Nicht mit Discord verbunden.' });
        return;
      }

      const { name, color } = (req.body || {}) as { name?: string; color?: number };

      if (session.accessToken.startsWith('demo-token-')) {
        res.json({
          role: {
            id: `role-demo-${Date.now()}`,
            name: name || 'Neue Rolle',
            color: color || 0x5865f2,
            hoist: true,
            mentionable: true,
          },
        });
        return;
      }

      if (!isValidSnowflake(guildId)) {
        res.status(400).json({ error: 'Ungültige Server-ID.' });
        return;
      }

      const botToken = getDiscordBotToken();
      if (!botToken) {
        res.status(400).json({ error: 'DISCORD_BOT_TOKEN ist nicht konfiguriert.' });
        return;
      }

      const userGuilds = await fetchUserGuilds(session.accessToken);
      const membership = userGuilds.data?.find((g) => g.id === guildId);
      if (!membership || !hasManagePermission(membership.permissions, membership.owner)) {
        res.status(403).json({ error: 'Keine Berechtigung zum Erstellen von Rollen.' });
        return;
      }

      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Rollenname fehlt.' });
        return;
      }

      const roleRes = await discordFetch<Record<string, unknown>>(
        `/guilds/${guildId}/roles`,
        `Bot ${botToken}`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim().slice(0, 80),
            color: typeof color === 'number' ? color : 0x5865f2,
            hoist: true,
            mentionable: true,
          }),
        }
      );

      if (!roleRes.ok) {
        res.status(roleRes.status).json({ error: roleRes.errorText || 'Rolle konnte nicht erstellt werden.' });
        return;
      }
      res.json({ role: roleRes.data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Rolle konnte nicht erstellt werden.',
      });
    }
  });
}
