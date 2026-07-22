import { describe, expect, mock, test } from "bun:test";
import {
	createVortexConnector,
	fetchVortexPublicConfig,
	normalizeVortexPlayerName,
	parseVortexPublicConfig,
	type VortexContext,
} from "./vortex";

const context: VortexContext = {
	user: {
		id: "pairwise-player",
		handle: "islander",
		displayName: "Island Player",
		avatarUrl: null,
	},
	app: { clientId: "suroi-client" },
	playSession: { id: "play-session" },
};

const enabledConfig = {
	enabled: true,
	vortexOrigin: "https://vortex.example.com",
	sdkUrl: "https://vortex.example.com/sdk/v1/vortex-game-sdk.js",
} as const;

const response = (body: unknown, status = 200): Response =>
	Response.json(body, { status });

describe("Vortex hosted SDK adapter", () => {
	test("supports standalone mode and rejects unsafe or secret-bearing config", async () => {
		expect(
			await fetchVortexPublicConfig(async () => response({}, 404)),
		).toEqual({ enabled: false });
		expect(parseVortexPublicConfig(enabledConfig)).toEqual(enabledConfig);
		expect(
			parseVortexPublicConfig({
				enabled: true,
				vortexOrigin: "http://vortex.localhost:8180",
				sdkUrl: "http://vortex.localhost:8180/sdk/v1/vortex-game-sdk.js",
			}),
		).toEqual({
			enabled: true,
			vortexOrigin: "http://vortex.localhost:8180",
			sdkUrl: "http://vortex.localhost:8180/sdk/v1/vortex-game-sdk.js",
		});
		expect(() =>
			parseVortexPublicConfig({
				...enabledConfig,
				sdkUrl: "https://evil.example/sdk/v1/vortex-game-sdk.js",
			}),
		).toThrow("unsafe SDK URL");
		expect(() =>
			parseVortexPublicConfig({
				...enabledConfig,
				VORTEX_SERVER_CREDENTIAL: "secret",
			}),
		).toThrow("unexpected fields");
	});

	test("initializes one client/context and preserves SDK auto-heartbeat defaults", async () => {
		const options: Record<string, unknown>[] = [];
		const contextCall = mock(async () => context);
		const createClient = mock((received: Record<string, unknown>) => {
			options.push(received);
			return {
				auth: { context: contextCall },
				events: { track: () => "event", flush: async () => undefined },
				play: { end: async () => undefined },
				navigation: { returnToVortex: () => undefined },
			};
		});
		const connector = createVortexConnector({
			fetcher: async () => response(enabledConfig),
			loadModule: async () => ({ createVortexGameClient: createClient }),
		});

		const [first, second] = await Promise.all([
			connector.connect(),
			connector.connect(),
		]);
		expect(first?.context.user.id).toBe("pairwise-player");
		expect(second).toBe(first);
		expect(createClient).toHaveBeenCalledTimes(1);
		expect(contextCall).toHaveBeenCalledTimes(1);
		expect(options[0]?.autoStart).toBeUndefined();
	});

	test("retries a required-session startup failure", async () => {
		let attempts = 0;
		const connector = createVortexConnector({
			fetcher: () => {
				attempts++;
				if (attempts === 1)
					return Promise.resolve(response({ error: "unavailable" }, 503));
				return Promise.resolve(response(enabledConfig));
			},
			loadModule: async () => ({
				createVortexGameClient: () => ({
					auth: { context: async () => context },
					events: { track: () => "event", flush: async () => undefined },
					play: { end: async () => undefined },
					navigation: { returnToVortex: () => undefined },
				}),
			}),
		});

		await expect(connector.connect()).rejects.toThrow("unavailable");
		expect((await connector.retry())?.context.user.handle).toBe("islander");
	});

	test("emits exact truthful match events once", async () => {
		const tracked: Array<{
			key: string;
			attributes: Readonly<Record<string, boolean>>;
			options: Readonly<Record<string, unknown>>;
		}> = [];
		const storage = new Map<string, string>();
		let uuid = 0;
		const connector = createVortexConnector({
			fetcher: async () => response(enabledConfig),
			loadModule: async () => ({
				createVortexGameClient: () => ({
					auth: { context: async () => context },
					events: {
						track: (
							key: string,
							attributes: Readonly<Record<string, boolean>>,
							options: Readonly<Record<string, unknown>>,
						) => {
							tracked.push({ key, attributes, options });
							return String(options.eventId);
						},
						flush: async () => undefined,
					},
					play: { end: async () => undefined },
					navigation: { returnToVortex: () => undefined },
				}),
			}),
			storage: () => ({
				getItem: (key) => storage.get(key) ?? null,
				setItem: (key, value) => void storage.set(key, value),
			}),
			uuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}`,
		});

		connector.prepareMatch(0);
		expect(await connector.trackMatchJoined()).toBe(true);
		expect(await connector.trackMatchJoined()).toBe(false);
		expect(await connector.trackMatchCompleted(true)).toBe(true);
		expect(await connector.trackMatchCompleted(true)).toBe(false);
		expect(tracked.map((event) => [event.key, event.attributes])).toEqual([
			["match.joined", {}],
			["match.completed", { won: true }],
		]);
		expect(
			tracked.every(
				(event) => event.options.version === 1 && event.options.value === 1,
			),
		).toBe(true);
	});

	test("suppresses completion telemetry for server-owned practice matches", async () => {
		const tracked: string[] = [];
		const connector = createVortexConnector({
			fetcher: async () => response(enabledConfig),
			loadModule: async () => ({
				createVortexGameClient: () => ({
					auth: { context: async () => context },
					events: {
						track: (key: string) => void tracked.push(key),
						flush: async () => undefined,
					},
					play: { end: async () => undefined },
					navigation: { returnToVortex: () => undefined },
				}),
			}),
		});

		connector.prepareMatch(0);
		expect(await connector.trackMatchJoined()).toBe(true);
		expect(connector.markPracticeMatch()).toBe(true);
		expect(connector.isPracticeMatch()).toBe(true);
		expect(await connector.trackMatchCompleted(true)).toBe(false);
		expect(tracked).toEqual(["match.joined"]);
	});

	test("flushes, explicitly ends, then returns to Vortex", async () => {
		const order: string[] = [];
		const connector = createVortexConnector({
			fetcher: async () => response(enabledConfig),
			loadModule: async () => ({
				createVortexGameClient: () => ({
					auth: { context: async () => context },
					events: {
						track: () => "event",
						flush: async () => void order.push("flush"),
					},
					play: {
						end: async (reason: string) => void order.push(`end:${reason}`),
					},
					navigation: {
						returnToVortex: (path: string) => void order.push(`return:${path}`),
					},
				}),
			}),
		});

		await connector.quit();
		expect(order).toEqual(["flush", "end:quit", "return:/"]);
	});

	test("normalizes the managed display name for Suroi's 16-character ASCII field", () => {
		expect(normalizeVortexPlayerName("  Storm  Rider  ")).toBe("Storm Rider");
		expect(normalizeVortexPlayerName("🌊", "islander-handle-long")).toBe(
			"islander-handle-",
		);
	});
});
