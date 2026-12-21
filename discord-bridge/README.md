# StarYak Discord-Sprachbrücke

Ein Discord-Bot tritt einem Sprachkanal Ihres Servers bei und verbindet ihn per
WebRTC mit StarYak Chat. In der App erscheint bei jedem Sprachkanal der Button
„In der App sprechen“.

## Was der Dienst braucht

- Einen Server mit Node.js 22.12 oder neuer (oder Docker) und einer öffentlichen
  HTTPS-Adresse, z. B. `https://bridge.example.com`.
- Einen Reverse-Proxy (Caddy, nginx), der HTTPS und WebSocket (`/ws`) an den
  Dienst weiterleitet. Die App läuft über HTTPS und braucht `wss://`.
- Den Discord-Bot-Token des StarYak-Bots.
- Denselben Wert für `BRIDGE_SHARED_SECRET` hier und als Supabase-Secret.

Der Bot braucht im Discord-Server die Rechte **Kanal ansehen**, **Verbinden**,
**Sprechen**, **Nachrichten senden** und **Nachrichtenverlauf lesen**. Laden Sie
den Bot mit dem neuen Einladungslink aus dem Gaming Hub erneut ein (oder passen
Sie die Rollenrechte in Discord an).

## Start mit Docker

```bash
cd discord-bridge
cp .env.example .env
# .env ausfüllen: DISCORD_BOT_TOKEN und BRIDGE_SHARED_SECRET
docker build -t staryak-discord-bridge .
docker run -d --name staryak-discord-bridge --env-file .env -p 8787:8787 --restart unless-stopped staryak-discord-bridge
```

## Start ohne Docker

```bash
cd discord-bridge
cp .env.example .env
# .env ausfüllen
npm install
node --env-file=.env server.js
```

Der Dienst ist dann unter `http://localhost:8787/health` erreichbar.

## In Supabase eintragen

Im Supabase-Dashboard unter **Edge Functions → Secrets**:

| Secret | Wert |
| --- | --- |
| `BRIDGE_URL` | Öffentliche HTTPS-Adresse des Dienstes, z. B. `https://bridge.example.com` |
| `BRIDGE_SHARED_SECRET` | Dasselbe Secret wie in `.env` der Bridge |

Danach in StarYak Chat den Gaming Hub öffnen und bei einem Sprachkanal
**In der App sprechen** wählen. Der Browser fragt nach dem Mikrofon.

## Wie es funktioniert

1. Die Edge Function `discord-api` prüft Anmeldung, Server und Sprachkanal und
   stellt eine 5 Minuten gültige Freigabe (HMAC-SHA256) aus.
2. Die App verbindet sich per WebSocket mit der Bridge und baut eine
   WebRTC-Audioverbindung auf.
3. Die Bridge tritt per `@discordjs/voice` (mit DAVE-Verschlüsselung) dem
   Sprachkanal bei, mischt alle App-Teilnehmer und sendet sie als Opus an
   Discord. Discord-Audio wird dekodiert und an alle App-Teilnehmer verteilt.
4. Verlässt der letzte Teilnehmer den Anruf, verlässt der Bot den Kanal.

Ein Bot kann pro Discord-Server nur in einem Sprachkanal gleichzeitig sein.
Teilnehmer im selben Kanal teilen sich eine Verbindung; ein anderer Kanal
desselben Servers übernimmt die Verbindung, sobald der vorige Raum leer ist.
