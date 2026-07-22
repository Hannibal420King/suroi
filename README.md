<div align="center">
  <img src="client/public/img/backgrounds/github_background.png" alt="Suroi">
  <hr>
</div>

<div align="center">
  <img src="https://img.shields.io/badge/bun-%23f472b6.svg?style=for-the-badge&logo=bun&logoColor=white">
  <img src="https://img.shields.io/badge/typescript-%233178C6?style=for-the-badge&logo=typescript&logoColor=white">
  <img src="https://img.shields.io/badge/pixijs-%23e22162.svg?style=for-the-badge">
  <img src="https://img.shields.io/badge/vite-%235468FF.svg?style=for-the-badge&logo=vite&logoColor=white">
  <img src="https://img.shields.io/badge/html-%23E34F26?style=for-the-badge&logo=html5&logoColor=white">
  <img src="https://img.shields.io/badge/scss-%23CC6699?style=for-the-badge&logo=sass&logoColor=white">
  <br>
  <img src="https://img.shields.io/github/stars/HasangerGames/suroi?style=for-the-badge&logo=github">
  <img src="https://img.shields.io/github/package-json/v/HasangerGames/suroi?style=for-the-badge">
  <img src="https://img.shields.io/github/actions/workflow/status/HasangerGames/suroi/ci.yml?style=for-the-badge">
</div>

## About

Suroi is an open-source 2D battle royale game inspired by [surviv.io](https://survivio.fandom.com/wiki/Surviv.io_Wiki). It is currently a work in progress.

## Play the game!

[suroi.io](https://suroi.io)

## Donate!

Any amount helps! All donation money goes towards the game directly.

[ko-fi.com/suroi](https://ko-fi.com/suroi)

## Join the Discord!

[discord.suroi.io](https://discord.suroi.io)

## Installation and setup

Start by installing [Git](https://git-scm.com/) and [Bun](https://bun.sh).

Use the following command to clone the repo:

```sh
git clone https://github.com/HasangerGames/suroi.git
```

Enter the newly created `suroi` directory with this command:

```sh
cd suroi
```

Finally, run this command in the `suroi` directory to install dependencies:

```sh
bun install
```

## Development

To start the game locally, run the following command in the project root:

```sh
bun dev
```

Or, to see output from the server and client separately, you can use the `bun dev:server` and `bun dev:client` commands. (Both must be running simultaneously for the game to work.)

To open the game, go to http://127.0.0.1:3000 in your browser.

## Production

To build the client for production, run this command in the project root:

```sh
bun build:client
```

To start the game server, run this command:

```sh
bun start
```

Production builds are served using [NGINX](https://nginx.org). Visit [the wiki](https://github.com/HasangerGames/suroi/wiki/Self%E2%80%90hosting) for details on how to self-host.

## Vortex v2 deployment

The `vortex-v2` branch adds a production multi-service deployment without changing Suroi's gameplay architecture:

- `gateway` exposes the WebSocket-capable HTTP entry point on port 8080.
- `client` serves the production browser bundle internally on port 3000.
- `game-server` runs Bun's main API/team socket on port 8000 and five game sockets on ports 8001 through 8005.
- `server-config` persists `/app/config`; each service gets an isolated ephemeral `/tmp` mount and runs as UID/GID 10001 with a read-only root filesystem.
- In solo mode, one waiting human receives three server-owned practice opponents after eight seconds. They have no socket, Vortex identity, account, or progression record, and are removed if another human joins.

Run the standalone stack with `docker compose up --build`. It is available at `http://127.0.0.1:8080` by default. Set `SUROI_PORT` to change the host port. Managed Vortex deployments inject `VORTEX_PUBLIC_URL` and `VORTEX_SDK_URL` into the gateway only; the public endpoint exposes no other environment values.

The browser uses the Vortex-hosted SDK, app-scoped pairwise identity, automatic SDK heartbeat, recoverable reconnect state, explicit return-to-Vortex action, and two declared client-trust events:

- `match.joined` after the Bun game server sends the Joined packet.
- `match.completed` after the Bun game server sends the game-over result, with only the `won` boolean.

The integration deliberately does not submit kills, damage, placement, high-value scores, or other anti-cheat-sensitive claims as browser events. See `VORTEX_SOURCE_AND_ATTRIBUTION.md` for source, GPL, and promotional-art details.

Practice matches are visibly labelled in the Vortex status panel and do not emit `match.completed`, so bot-backed wins cannot satisfy platform achievements, challenges, or leaderboards. Existing persistent `server-config` volumes do not need to be deleted: managed deployments set `SUROI_PRACTICE_BOTS_ENABLED`, `SUROI_PRACTICE_BOTS_COUNT`, and `SUROI_PRACTICE_BOTS_SPAWN_DELAY_MS` on the game-server service. Set the first value to `false` to disable this Vortex-specific fallback.

For a bounded server smoke test, the existing stress client accepts `STRESS_BOT_COUNT`, `STRESS_JOIN_DELAY_MS`, `STRESS_MAIN_ADDRESS`, `STRESS_GAME_ADDRESS`, `STRESS_GAME_PORT_OFFSET`, and `STRESS_REJOIN_ON_DEATH`. These overrides keep production verification from launching the historical 70-client default.
