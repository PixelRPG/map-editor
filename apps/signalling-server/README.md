# @pixelrpg/signalling-server

Stateless WebSocket relay that brokers WebRTC SDP / ICE-candidate
exchange between two `PixelRPG` peers connecting across networks
(when LAN auto-discovery via Avahi mDNS is not viable).

Runs as a single GJS bundle built by `gjsify build --app gjs` —
no Node runtime needed at production. The same TypeScript source
is unit-tested with `@gjsify/unit` (`gjsify test`; suites are
`*.spec.ts` registered in `src/test.mts`) because the routing
logic is pure data shuffling with mockable peer interfaces.

This package doubles as a real-world dogfooding test of gjsify's
Soup-backed `@gjsify/ws` + `@gjsify/http` server APIs.

## Protocol

```
WS upgrade @ /room/<roomid>?role=host|joiner

  → the host opens the room, one guest fits in
  → client → server messages, each passed on to the OTHER one as it is:
        { type: 'sdp';            payload: RTCSessionDescriptionInit; session?: 'play' }
        { type: 'ice-candidate';  payload: RTCIceCandidateInit | null }
        { type: 'bye';            payload?: { reason?: string } }
        { type: 'knock' }         from the guest, until the host answers
    Any other type is dropped, and so is what is said while nobody else is there.
  → when one of the two goes, the room is over
```

The relay hangs up with a code that says why (`@pixelrpg/engine/relay`):

| Code | When |
| --- | --- |
| 1000 | nothing happened in the room for 5 minutes |
| 1008 | another host has the room |
| 1009 | a message of more than 64 KiB |
| 4004 | a guest, and there is no such room |
| 4010 | the other one is gone |
| 4013 | the room has its guest, or the relay has its 1000 rooms |
| 4029 | too much: 64 connections at once, 120 new ones or 30 wrong codes in a minute from one address, 20 messages or 64 KiB a second, 1 MiB in all on one connection |

A /64 of IPv6 counts as one address. The numbers leave room for a school
behind one address.

No persistence, no accounts: the code of a room is what lets people in, so it
is in no log; a room appears there under a name that is new with every start.
The two devices encrypt what they say to each other afterwards (DTLS), but
whoever runs the relay could sit down between them.

## Before it can stand on the internet

Nothing of ours runs in public, and the address in the code
(`DEFAULT_RELAY_URL`) is a placeholder. Missing:

- TLS in front of it (`wss://`), with `PIXELRPG_SIGNALLING_PROXY=1`, and the
  port itself closed to everybody but that proxy.
- STUN, and TURN for networks that let no direct line through. Without them two
  devices find each other only within one network.
- A host who proves that a room is theirs. When its connection drops, whoever
  knows the code can open the room before it is back.
- A look at `Origin`, once it is known which pages may use it.
- Limits that hold across restarts and across more than one process.
- Somebody who watches it, and a word about what is stored of whom (addresses,
  in memory, for a minute after the last connection).

## Run locally

```
gjsify workspace @pixelrpg/signalling-server build
gjsify workspace @pixelrpg/signalling-server start

# default: 127.0.0.1:8089
# env vars:
#   PIXELRPG_SIGNALLING_HOST  (default 127.0.0.1)
#   PIXELRPG_SIGNALLING_PORT  (default 8089)
#   PIXELRPG_SIGNALLING_LOG   (default info; quiet | info | debug)
#   PIXELRPG_SIGNALLING_PROXY (1: count addresses by the last one in X-Forwarded-For)
```

## Test

```
gjsify workspace @pixelrpg/signalling-server test
```

Specs cover the rules without a network; `server.e2e.spec.ts` starts the built
bundle and talks to it over real sockets. `scripts/line-in-browser.mjs` lets
browser pages find each other through it.
