// StarYak Chat – Discord-Sprachbrücke
// Ein Bot tritt einem Discord-Sprachkanal bei und überträgt Audio per WebRTC
// an die StarYak-App. Pro Guild und Kanal gibt es einen gemeinsamen Raum:
// Alle App-Teilnehmer werden in Discord gemischt, Discord-Audio wird an alle
// Teilnehmer verteilt.
//
// Benötigte Umgebungsvariablen:
//   DISCORD_BOT_TOKEN       Bot-Token aus dem Discord Developer Portal
//   BRIDGE_SHARED_SECRET    Gemeinsames Secret (auch als Supabase-Secret)
// Optional:
//   PORT                    HTTP/WebSocket-Port (Standard: 8787)
//   ALLOWED_ORIGINS         Kommagetrennte Web-Origins (Standard: https://www.staryak.chat)
//   STUN_URLS               Kommagetrennte STUN-URLs

import crypto from 'node:crypto';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { WebSocketServer } from 'ws';
import { Client, GatewayIntentBits, ChannelType } from 'discord.js';
import {
  joinVoiceChannel,
  entersState,
  createAudioPlayer,
  createAudioResource,
  StreamType,
  VoiceConnectionStatus,
  AudioPlayerStatus,
  EndBehaviorType,
} from '@discordjs/voice';
import opus from '@discordjs/opus';

const { OpusEncoder, OpusDecoder } = opus;
import wrtc from '@roamhq/wrtc';

const { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } = wrtc;
const { RTCAudioSource, RTCAudioSink } = wrtc.nonstandard || {};

const PORT = Number(process.env.PORT || 8787);
const BOT_TOKEN = (process.env.DISCORD_BOT_TOKEN || '').trim().replace(/^bot\s+/i, '');
const SHARED_SECRET = (process.env.BRIDGE_SHARED_SECRET || '').trim();
const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || 'https://www.staryak.chat'
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const STUN_URLS = (process.env.STUN_URLS || 'stun:stun.l.google.com:19302')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const FRAME_SAMPLES = 960; // 20 ms bei 48 kHz (pro Kanal)
const STEREO_FRAME = FRAME_SAMPLES * 2; // Int16-Werte pro 20-ms-Rahmen

if (!BOT_TOKEN || !SHARED_SECRET) {
  console.error('DISCORD_BOT_TOKEN und BRIDGE_SHARED_SECRET müssen gesetzt sein.');
  process.exit(1);
}
if (!RTCAudioSource || !RTCAudioSink) {
  console.error('@roamhq/wrtc stellt RTCAudioSource/RTCAudioSink nicht bereit.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Audio-Hilfsfunktionen
// ---------------------------------------------------------------------------

function int16FromBuffer(buf) {
  const out = new Int16Array(Math.floor(buf.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = buf.readInt16LE(i * 2);
  return out;
}

function toStereo(samples, channelCount) {
  if (channelCount === 2) return samples;
  const stereo = new Int16Array(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    stereo[i * 2] = samples[i];
    stereo[i * 2 + 1] = samples[i];
  }
  return stereo;
}

function resampleTo48k(samples, inputRate, channels) {
  if (inputRate === 48000 || inputRate <= 0) return samples;
  const frames = Math.floor(samples.length / channels);
  const ratio = 48000 / inputRate;
  const outFrames = Math.floor(frames * ratio);
  const out = new Int16Array(outFrames * channels);
  for (let i = 0; i < outFrames; i += 1) {
    const src = Math.min(frames - 1, Math.floor(i / ratio));
    for (let c = 0; c < channels; c += 1) out[i * channels + c] = samples[src * channels + c];
  }
  return out;
}

class PcmQueue {
  constructor(maxFrames = 12) {
    this.frames = [];
    this.pending = new Int16Array(0);
    this.maxFrames = maxFrames;
  }

  push(samples) {
    const merged = new Int16Array(this.pending.length + samples.length);
    merged.set(this.pending, 0);
    merged.set(samples, this.pending.length);
    let offset = 0;
    while (merged.length - offset >= STEREO_FRAME) {
      this.frames.push(merged.slice(offset, offset + STEREO_FRAME));
      offset += STEREO_FRAME;
    }
    this.pending = merged.slice(offset);
    while (this.frames.length > this.maxFrames) this.frames.shift();
  }

  shift() {
    return this.frames.shift() || null;
  }

  clear() {
    this.frames = [];
    this.pending = new Int16Array(0);
  }
}

function mixFrames(frames) {
  let any = false;
  const out = new Int16Array(STEREO_FRAME);
  for (const frame of frames) {
    if (!frame) continue;
    any = true;
    for (let i = 0; i < STEREO_FRAME; i += 1) {
      let value = out[i] + frame[i];
      if (value > 32767) value = 32767;
      else if (value < -32768) value = -32768;
      out[i] = value;
    }
  }
  return any ? out : null;
}

function frameToBuffer(frame) {
  return Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength);
}

// ---------------------------------------------------------------------------
// Token-Prüfung (HMAC-SHA256, ausgestellt von der Edge Function discord-api)
// ---------------------------------------------------------------------------

function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const expected = crypto.createHmac('sha256', SHARED_SECRET).update(body).digest();
  let given;
  try {
    given = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload.exp !== 'number' || Date.now() / 1000 > payload.exp) return null;
  if (!/^\d+$/.test(String(payload.guildId)) || !/^\d+$/.test(String(payload.channelId))) return null;
  return payload;
}

// ---------------------------------------------------------------------------
// Discord-Client
// ---------------------------------------------------------------------------

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});
client.on('error', (err) => console.error('[bridge] Discord-Clientfehler:', err?.message || err));
client.on('shardError', (err) => console.error('[bridge] Discord-Shard-Fehler:', err?.message || err));

let loginPromise = null;
async function ensureDiscordReady() {
  if (client.isReady()) return;
  if (!loginPromise) {
    loginPromise = client
      .login(BOT_TOKEN)
      .catch((err) => {
        console.error('[bridge] Discord-Anmeldung fehlgeschlagen:', err?.message || err);
        throw new Error('Der Discord-Bot konnte sich nicht anmelden. Prüfe den Bot-Token.');
      })
      .finally(() => {
        loginPromise = null;
      });
  }
  await loginPromise;
  if (!client.isReady()) throw new Error('Discord ist noch nicht bereit. Bitte versuche es erneut.');
}

// ---------------------------------------------------------------------------
// Räume (eine Sprachverbindung pro Guild + Kanal) und Peers
// ---------------------------------------------------------------------------

const rooms = new Map(); // key -> room

function createRoom(key, guildId, channelId, connection) {
  const room = {
    key,
    guildId,
    channelId,
    connection,
    peers: new Set(),
    speakers: new Map(), // userId -> { queue, decoder, stream }
    closed: false,
    interval: null,
    player: null,
    stream: null,
    encoder: null,
    onSpeakingStart: null,
  };

  const encoder = new OpusEncoder(48000, 2);
  const stream = new PassThrough();
  const silence = encoder.encode(Buffer.alloc(STEREO_FRAME * 2));
  const player = createAudioPlayer();
  room.encoder = encoder;
  room.stream = stream;
  room.player = player;

  player.on('error', (err) => console.error('[bridge] Audio-Player-Fehler:', err?.message || err));
  player.on('stateChange', (_oldState, newState) => {
    if (newState === AudioPlayerStatus.Idle && !room.closed) {
      // Stream weiter bedienen, damit der Player nicht stehen bleibt.
      try {
        player.play(createAudioResource(stream, { inputType: StreamType.Opus }));
      } catch {
        // Raum wird ohnehin beim Verlassen geschlossen.
      }
    }
  });

  connection.subscribe(player);
  player.play(createAudioResource(stream, { inputType: StreamType.Opus }));

  const attachSpeaker = (userId) => {
    if (room.closed || room.speakers.has(userId)) return;
    const decoder = new OpusDecoder(48000, 2);
    const entry = { queue: new PcmQueue(8), decoder, stream: null };
    room.speakers.set(userId, entry);
    let sub;
    try {
      sub = connection.receiver.subscribe(userId, {
        end: { behavior: EndBehaviorType.AfterSilence, duration: 1000 },
      });
    } catch {
      room.speakers.delete(userId);
      return;
    }
    entry.stream = sub;
    sub.on('data', (chunk) => {
      if (room.closed) return;
      try {
        const pcm = decoder.decode(chunk);
        entry.queue.push(toStereo(int16FromBuffer(pcm), 2));
      } catch {
        // Einzelne beschädigte Pakete ignorieren.
      }
    });
    const done = () => {
      if (room.speakers.get(userId) === entry) room.speakers.delete(userId);
    };
    sub.on('end', done);
    sub.on('close', done);
    sub.on('error', done);
  };

  room.onSpeakingStart = attachSpeaker;
  connection.receiver.speaking.on('start', attachSpeaker);

  room.interval = setInterval(() => {
    if (room.closed) return;

    // Discord -> App: alle sprechenden Discord-Nutzer mischen.
    const discordFrames = [];
    for (const entry of room.speakers.values()) discordFrames.push(entry.queue.shift());
    const discordMix = mixFrames(discordFrames) || new Int16Array(STEREO_FRAME);
    for (const peer of room.peers) {
      try {
        peer.audioSource.onData({
          samples: discordMix,
          sampleRate: 48000,
          bitsPerSample: 16,
          channelCount: 2,
          numberOfFrames: FRAME_SAMPLES,
        });
      } catch {
        // Peer wird beim Schließen aufgeräumt.
      }
    }

    // App -> Discord: alle App-Teilnehmer mischen und als Opus senden.
    const micFrames = [];
    for (const peer of room.peers) micFrames.push(peer.micQueue.shift());
    const micMix = mixFrames(micFrames);
    let packet = silence;
    if (micMix) {
      try {
        packet = encoder.encode(frameToBuffer(micMix));
      } catch {
        packet = silence;
      }
    }
    try {
      if (!stream.destroyed) stream.write(packet);
    } catch {
      // Raum wird beim Verlassen geschlossen.
    }
  }, 20);

  return room;
}

function closeRoom(room) {
  if (room.closed) return;
  room.closed = true;
  if (room.interval) clearInterval(room.interval);
  if (room.onSpeakingStart) {
    try {
      room.connection.receiver.speaking.off('start', room.onSpeakingStart);
    } catch {
      // ignorieren
    }
  }
  for (const entry of room.speakers.values()) {
    try {
      entry.stream?.destroy();
    } catch {
      // ignorieren
    }
  }
  room.speakers.clear();
  try {
    room.player?.stop(true);
  } catch {
    // ignorieren
  }
  try {
    room.stream?.end();
  } catch {
    // ignorieren
  }
  try {
    room.connection?.destroy();
  } catch {
    // ignorieren
  }
  if (rooms.get(room.key) === room) rooms.delete(room.key);
}

async function joinRoom(guildId, channelId) {
  const key = `${guildId}:${channelId}`;
  const existing = rooms.get(key);
  if (existing && !existing.closed) return existing;

  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) throw new Error('Der Discord-Server wurde nicht gefunden. Verbinde Discord erneut.');
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel) throw new Error('Der Discord-Sprachkanal wurde nicht gefunden.');
  if (channel.type !== ChannelType.GuildVoice && channel.type !== ChannelType.GuildStageVoice) {
    throw new Error('Dieser Discord-Kanal ist kein Sprachkanal.');
  }

  const connection = joinVoiceChannel({
    channelId,
    guildId,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false,
    daveEncryption: true,
  });

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 30000);
  } catch {
    try {
      connection.destroy();
    } catch {
      // ignorieren
    }
    throw new Error(
      'Der Discord-Bot konnte dem Sprachkanal nicht beitreten. Prüfe, ob der Bot im Server ist und die Rechte „Verbinden“ und „Sprechen“ hat.'
    );
  }

  const room = createRoom(key, guildId, channelId, connection);
  rooms.set(key, room);
  connection.on('error', (err) => {
    console.error('[bridge] Sprachverbindungsfehler:', err?.message || err);
    closeRoom(room);
  });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    // Kurz warten: Discord unterbricht Verbindungen manchmal nur kurz.
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000),
      ]);
    } catch {
      closeRoom(room);
    }
  });
  return room;
}

// ---------------------------------------------------------------------------
// WebRTC-Peer pro App-Teilnehmer
// ---------------------------------------------------------------------------

function send(ws, message) {
  if (ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Verbindung wird geschlossen.
    }
  }
}

function createPeer(ws, room) {
  const pc = new RTCPeerConnection({ iceServers: STUN_URLS.map((urls) => ({ urls })) });
  const audioSource = new RTCAudioSource();
  const track = audioSource.createTrack();
  const peer = {
    ws,
    room,
    pc,
    audioSource,
    track,
    micQueue: new PcmQueue(12),
    sinks: [],
    addedTrack: false,
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      send(ws, {
        type: 'ice',
        candidate:
          typeof event.candidate.toJSON === 'function' ? event.candidate.toJSON() : event.candidate,
      });
    }
  };

  pc.ontrack = (event) => {
    if (!event.track || event.track.kind !== 'audio') return;
    const sink = new RTCAudioSink(event.track);
    sink.ondata = (data) => {
      if (room.closed) return;
      try {
        const channels = data.channelCount === 2 ? 2 : 1;
        let samples = data.samples;
        if (channels === 1) samples = toStereo(samples, 1);
        if (data.sampleRate !== 48000) samples = resampleTo48k(samples, data.sampleRate, 2);
        peer.micQueue.push(samples);
      } catch {
        // Einzelne Audioblockfehler ignorieren.
      }
    };
    peer.sinks.push(sink);
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') {
      send(ws, { type: 'error', message: 'Die Sprachverbindung ist fehlgeschlagen.' });
      try {
        ws.close();
      } catch {
        // ignorieren
      }
    }
  };

  return peer;
}

function cleanupPeer(peer) {
  const { room, pc, sinks, track } = peer;
  room.peers.delete(peer);
  for (const sink of sinks) {
    try {
      sink.stop();
    } catch {
      // ignorieren
    }
  }
  try {
    track.stop();
  } catch {
    // ignorieren
  }
  try {
    pc.close();
  } catch {
    // ignorieren
  }
  peer.micQueue.clear();
  if (room.peers.size === 0) closeRoom(room);
}

// ---------------------------------------------------------------------------
// HTTP + WebSocket-Server
// ---------------------------------------------------------------------------

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
    const body = JSON.stringify({ ok: true, discordReady: client.isReady() });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(body);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Nicht gefunden.' }));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  const origin = req.headers.origin || '';
  if (ALLOWED_ORIGINS.length > 0 && origin && !ALLOWED_ORIGINS.includes(origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  let peer = null;
  let joined = false;
  let closed = false;

  const joinTimer = setTimeout(() => {
    if (!joined) {
      send(ws, { type: 'error', message: 'Zeitüberschreitung beim Verbinden.' });
      ws.close();
    }
  }, 15000);

  const handleClose = () => {
    if (closed) return;
    closed = true;
    clearTimeout(joinTimer);
    if (peer) cleanupPeer(peer);
  };
  ws.on('close', handleClose);
  ws.on('error', handleClose);

  ws.on('message', async (raw) => {
    if (closed) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    try {
      if (!joined) {
        if (msg.type !== 'join') return;
        const payload = verifyToken(msg.token);
        if (!payload) {
          send(ws, {
            type: 'error',
            message: 'Die Sprachfreigabe ist ungültig oder abgelaufen. Bitte versuche es erneut.',
          });
          ws.close();
          return;
        }
        await ensureDiscordReady();
        if (closed) return;
        const room = await joinRoom(String(payload.guildId), String(payload.channelId));
        if (closed) return;
        peer = createPeer(ws, room);
        room.peers.add(peer);
        joined = true;
        clearTimeout(joinTimer);
        send(ws, { type: 'joined', guildId: room.guildId, channelId: room.channelId });
        return;
      }

      if (!peer) return;
      if (msg.type === 'offer') {
        if (typeof msg.sdp !== 'string' || !msg.sdp) return;
        await peer.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: msg.sdp }));
        if (!peer.addedTrack) {
          peer.pc.addTrack(peer.track);
          peer.addedTrack = true;
        }
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        send(ws, { type: 'answer', sdp: peer.pc.localDescription?.sdp || '' });
        return;
      }
      if (msg.type === 'ice') {
        if (!msg.candidate) return;
        try {
          await peer.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // Ungültige Kandidaten ignorieren.
        }
        return;
      }
      if (msg.type === 'leave') {
        ws.close();
      }
    } catch (err) {
      console.error('[bridge] Fehler:', err?.message || err);
      send(ws, {
        type: 'error',
        message: err?.message || 'Die Sprachverbindung konnte nicht aufgebaut werden.',
      });
      try {
        ws.close();
      } catch {
        // ignorieren
      }
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[bridge] StarYak-Discord-Bridge läuft auf Port ${PORT}`);
  ensureDiscordReady()
    .then(() => console.log('[bridge] Discord-Bot ist angemeldet.'))
    .catch((err) => console.error('[bridge] Start-Anmeldung fehlgeschlagen:', err?.message || err));
});

function shutdown() {
  for (const room of [...rooms.values()]) closeRoom(room);
  try {
    client.destroy();
  } catch {
    // ignorieren
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
