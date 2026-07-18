# Suroi for Vortex: source and attribution

This repository is a fork of [HasangerGames/suroi](https://github.com/HasangerGames/suroi). The Vortex integration branch is maintained at [Hannibal420King/suroi, branch `vortex-v2`](https://github.com/Hannibal420King/suroi/tree/vortex-v2).

## License and corresponding source

Suroi and the Vortex integration code in this repository are distributed under the GNU General Public License version 3. The complete license text remains in `LICENSE`. The fork retains the upstream history, notices, package metadata, and links.

The corresponding source for a distributed Vortex build is the exact `vortex-v2` revision used to build that image, including its Docker and gateway configuration. The runtime image includes this notice and the GPL text under `/usr/share/licenses/suroi/`.

No Vortex server credential, event-signing secret, launch ticket, central account identifier, or central session cookie is included in the browser bundle or public runtime configuration. The gateway publishes only `VORTEX_PUBLIC_URL` and `VORTEX_SDK_URL` through `/api/vortex/config`.

## Promotional artwork

The promotional files under `vortex/assets/catalog/` are project-owned originals created for the Vortex catalog. They use no upstream Suroi or third-party game artwork and are recorded as `LicenseRef-Vortex-Generated-Original`, held by Hannibal420King. Their prompts, dimensions, checksums, provenance, and review status are recorded in `vortex/assets/catalog/asset-manifest.json`.

The three gameplay screenshots under `vortex/assets/catalog/screenshots/` are truthful 1920x1080 Playwright captures of the running GPL-licensed game. Their capture provenance, dimensions, hashes, and GPL attribution are documented separately in the asset manifest.
