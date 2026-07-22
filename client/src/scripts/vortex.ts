const VORTEX_CONFIG_PATH = "/api/vortex/config";
const VORTEX_SDK_PATH = /^\/sdk\/(?:v1\/)?vortex-game-sdk\.js$/;
const BASE_EVENT_OPTIONS = { version: 1, value: 1 } as const;

interface VortexPublicConfigDisabled {
	readonly enabled: false;
}

interface VortexPublicConfigEnabled {
	readonly enabled: true;
	readonly vortexOrigin: string;
	readonly sdkUrl: string;
}

export type VortexPublicConfig =
	| VortexPublicConfigDisabled
	| VortexPublicConfigEnabled;

export interface VortexContext {
	readonly user: {
		readonly id: string;
		readonly handle: string;
		readonly displayName: string;
		readonly avatarUrl: string | null;
	};
	readonly app: {
		readonly clientId: string;
	};
	readonly playSession: {
		readonly id: string;
	};
}

interface VortexTrackOptions {
	readonly eventId: string;
	readonly version: number;
	readonly value: number;
}

interface VortexClient {
	readonly auth: {
		context(): Promise<VortexContext>;
	};
	readonly events: {
		track(
			key: string,
			attributes: Readonly<Record<string, boolean>>,
			options: VortexTrackOptions,
		): string;
		flush(): Promise<unknown>;
	};
	readonly play: {
		end(reason: "quit"): Promise<unknown>;
	};
	readonly navigation: {
		returnToVortex(path: string): void;
	};
}

interface VortexSdkModule {
	readonly createVortexGameClient: (options: {
		readonly vortexOrigin: string;
		readonly onSessionExpired: () => void;
		readonly onError: (error: unknown) => void;
	}) => Promise<VortexClient> | VortexClient;
}

interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

interface VortexConnectorDependencies {
	readonly fetcher: (
		input: RequestInfo | URL,
		init?: RequestInit,
	) => Promise<Response>;
	readonly loadModule: (url: string) => Promise<unknown>;
	readonly storage: () => StorageLike | undefined;
	readonly uuid: () => string;
	readonly navigate: (url: string) => void;
	readonly reportError: (error: unknown) => void;
}

export interface VortexSession {
	readonly client: VortexClient;
	readonly context: VortexContext;
	readonly vortexOrigin: string;
}

interface MatchCheckpoint {
	readonly token: string;
	joined: boolean;
	completed: boolean;
	practice: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const hasExactKeys = (
	value: Record<string, unknown>,
	expected: readonly string[],
): boolean => {
	const actual = Object.keys(value).sort();
	return (
		actual.length === expected.length &&
		actual.every((key, index) => key === [...expected].sort()[index])
	);
};

export function parseVortexPublicConfig(value: unknown): VortexPublicConfig {
	if (!isRecord(value) || typeof value.enabled !== "boolean") {
		throw new Error("Vortex runtime config is invalid");
	}

	if (!value.enabled) {
		if (!hasExactKeys(value, ["enabled"])) {
			throw new Error("Vortex runtime config contains unexpected fields");
		}
		return { enabled: false };
	}

	if (!hasExactKeys(value, ["enabled", "sdkUrl", "vortexOrigin"])) {
		throw new Error("Vortex runtime config contains unexpected fields");
	}
	if (
		typeof value.vortexOrigin !== "string" ||
		typeof value.sdkUrl !== "string"
	) {
		throw new Error("Vortex runtime config is invalid");
	}

	const vortexOrigin = new URL(value.vortexOrigin);
	const sdkUrl = new URL(value.sdkUrl);
	const localHosts = new Set([
		"localhost",
		"vortex.localhost",
		"127.0.0.1",
		"[::1]",
	]);
	const localHttp =
		vortexOrigin.protocol === "http:" && localHosts.has(vortexOrigin.hostname);
	const safeOrigin =
		(vortexOrigin.protocol === "https:" || localHttp) &&
		!vortexOrigin.username &&
		!vortexOrigin.password &&
		vortexOrigin.pathname === "/" &&
		!vortexOrigin.search &&
		!vortexOrigin.hash;
	const safeSdk =
		sdkUrl.origin === vortexOrigin.origin &&
		!sdkUrl.username &&
		!sdkUrl.password &&
		VORTEX_SDK_PATH.test(sdkUrl.pathname) &&
		!sdkUrl.search &&
		!sdkUrl.hash;

	if (!safeOrigin || !safeSdk) {
		throw new Error("Vortex supplied an unsafe SDK URL");
	}

	return {
		enabled: true,
		vortexOrigin: vortexOrigin.origin,
		sdkUrl: sdkUrl.href,
	};
}

export async function fetchVortexPublicConfig(
	fetcher: VortexConnectorDependencies["fetcher"],
): Promise<VortexPublicConfig> {
	const response = await fetcher(VORTEX_CONFIG_PATH, {
		credentials: "same-origin",
		cache: "no-store",
		headers: { Accept: "application/json" },
	});

	// Direct access to the static-client service is the supported standalone mode.
	if (response.status === 404) return { enabled: false };
	if (!response.ok) throw new Error("Vortex runtime config is unavailable");

	return parseVortexPublicConfig(await response.json());
}

export function normalizeVortexPlayerName(
	displayName: string,
	handle = "",
): string {
	const normalize = (value: string): string =>
		value
			.normalize("NFKD")
			.replace(/[^\x20-\x7E]/g, "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 16);

	return normalize(displayName) || normalize(handle) || "Vortex Player";
}

const defaultDependencies = (): VortexConnectorDependencies => ({
	fetcher: (input, init) => fetch(input, init),
	loadModule: (url) => import(/* @vite-ignore */ url) as Promise<unknown>,
	storage: () => {
		try {
			return typeof window === "undefined" ? undefined : window.sessionStorage;
		} catch {
			return undefined;
		}
	},
	uuid: () => crypto.randomUUID(),
	navigate: (url) => window.location.assign(url),
	reportError: (error) => console.warn("Vortex integration error", error),
});

export function createVortexConnector(
	dependencyOverrides: Partial<VortexConnectorDependencies> = {},
) {
	const dependencies = { ...defaultDependencies(), ...dependencyOverrides };
	const memoryCheckpoints = new Set<string>();
	let connectionPromise: Promise<VortexSession | null> | undefined;
	let currentMatch: MatchCheckpoint | undefined;

	const connectInternal = async (): Promise<VortexSession | null> => {
		const config = await fetchVortexPublicConfig(dependencies.fetcher);
		if (!config.enabled) return null;

		const loadedModule = await dependencies.loadModule(config.sdkUrl);
		if (
			!isRecord(loadedModule) ||
			typeof loadedModule.createVortexGameClient !== "function"
		) {
			throw new Error("Vortex SDK module is invalid");
		}

		const sdk = loadedModule as unknown as VortexSdkModule;
		const client = await sdk.createVortexGameClient({
			vortexOrigin: config.vortexOrigin,
			onSessionExpired: () =>
				dependencies.navigate(`${config.vortexOrigin}/login`),
			onError: dependencies.reportError,
		});
		const context = await client.auth.context();

		return { client, context, vortexOrigin: config.vortexOrigin };
	};

	const connect = (): Promise<VortexSession | null> =>
		(connectionPromise ??= connectInternal());

	const retry = (): Promise<VortexSession | null> => {
		connectionPromise = undefined;
		return connect();
	};

	const prepareMatch = (gameId: number): void => {
		currentMatch = {
			token: `${gameId}:${dependencies.uuid()}`,
			joined: false,
			completed: false,
			practice: false,
		};
	};

	const markPracticeMatch = (): boolean => {
		if (!currentMatch || currentMatch.practice) return false;
		currentMatch.practice = true;
		return true;
	};

	const isPracticeMatch = (): boolean => currentMatch?.practice === true;

	const trackOnce = (
		session: VortexSession,
		checkpoint: string,
		key: string,
		attributes: Readonly<Record<string, boolean>>,
	): boolean => {
		if (!currentMatch) return false;

		const storageKey = [
			"vortex",
			"suroi",
			session.context.app.clientId,
			session.context.user.id,
			session.context.playSession.id,
			currentMatch.token,
			checkpoint,
		].join(":");
		let storedEventId: string | null = null;
		try {
			storedEventId = dependencies.storage()?.getItem(storageKey) ?? null;
		} catch {
			// In-memory deduplication still protects this page when storage is unavailable.
		}
		if (storedEventId || memoryCheckpoints.has(storageKey)) return false;

		const eventId = dependencies.uuid();
		session.client.events.track(key, attributes, {
			...BASE_EVENT_OPTIONS,
			eventId,
		});
		memoryCheckpoints.add(storageKey);
		try {
			dependencies.storage()?.setItem(storageKey, eventId);
		} catch {
			// Event delivery must not fail merely because storage is unavailable.
		}
		return true;
	};

	const trackMatchJoined = async (): Promise<boolean> => {
		const session = await connect();
		if (!session || !currentMatch || currentMatch.joined) return false;

		const tracked = trackOnce(session, "joined", "match.joined", {});
		currentMatch.joined ||= tracked;
		return tracked;
	};

	const trackMatchCompleted = async (won: boolean): Promise<boolean> => {
		if (currentMatch?.practice) return false;
		const session = await connect();
		if (!session || !currentMatch?.joined || currentMatch.completed)
			return false;

		const tracked = trackOnce(session, "completed", "match.completed", { won });
		currentMatch.completed ||= tracked;
		if (tracked) {
			void session.client.events.flush().catch(dependencies.reportError);
		}
		return tracked;
	};

	const quit = async (): Promise<void> => {
		const session = await connect();
		if (!session) return;

		try {
			await session.client.events.flush();
		} catch (error) {
			dependencies.reportError(error);
		}
		try {
			await session.client.play.end("quit");
		} catch (error) {
			dependencies.reportError(error);
		}
		session.client.navigation.returnToVortex("/");
	};

	return {
		connect,
		retry,
		prepareMatch,
		markPracticeMatch,
		isPracticeMatch,
		trackMatchJoined,
		trackMatchCompleted,
		quit,
	};
}

export const vortexConnector = createVortexConnector();

let panel: HTMLDivElement | undefined;

const mountPanel = (): HTMLDivElement => {
	if (panel) return panel;

	panel = document.createElement("div");
	panel.id = "vortex-status";
	panel.setAttribute("role", "status");
	panel.setAttribute("aria-live", "polite");

	const brand = document.createElement("span");
	brand.className = "vortex-status__brand";
	brand.textContent = "VORTEX";

	const player = document.createElement("span");
	player.className = "vortex-status__player";
	player.dataset.vortexPlayer = "";

	const mode = document.createElement("span");
	mode.className = "vortex-status__mode";
	mode.dataset.vortexMode = "";
	mode.hidden = true;

	const retry = document.createElement("button");
	retry.className = "vortex-status__action";
	retry.dataset.vortexRetry = "";
	retry.type = "button";
	retry.textContent = "Reconnect";
	retry.hidden = true;

	const exit = document.createElement("button");
	exit.className = "vortex-status__action vortex-status__action--exit";
	exit.dataset.vortexExit = "";
	exit.type = "button";
	exit.textContent = "Return to Vortex";
	exit.hidden = true;

	panel.append(brand, player, mode, retry, exit);
	document.body.append(panel);
	return panel;
};

const applyPlayerIdentity = (session: VortexSession): void => {
	const name = normalizeVortexPlayerName(
		session.context.user.displayName,
		session.context.user.handle,
	);
	const input = document.querySelector<HTMLInputElement>("#username-input");
	if (input) {
		input.value = name;
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
};

const renderConnected = (session: VortexSession): void => {
	const root = mountPanel();
	root.dataset.state = "connected";
	const player = root.querySelector<HTMLElement>("[data-vortex-player]");
	const retry = root.querySelector<HTMLButtonElement>("[data-vortex-retry]");
	const exit = root.querySelector<HTMLButtonElement>("[data-vortex-exit]");
	if (player) {
		player.textContent =
			session.context.user.displayName || session.context.user.handle;
		player.title = `Pairwise player ${session.context.user.id}`;
	}
	if (retry) retry.hidden = true;
	if (exit) exit.hidden = false;
	applyPlayerIdentity(session);
	if (vortexConnector.isPracticeMatch()) renderPracticeMode();
};

const renderPracticeMode = (): void => {
	if (!panel) return;
	panel.dataset.mode = "practice";
	const mode = panel.querySelector<HTMLElement>("[data-vortex-mode]");
	if (mode) {
		mode.hidden = false;
		mode.textContent = "Practice · progression paused";
	}
};

const renderConnectionError = (): void => {
	const root = mountPanel();
	root.dataset.state = "error";
	const player = root.querySelector<HTMLElement>("[data-vortex-player]");
	const retry = root.querySelector<HTMLButtonElement>("[data-vortex-retry]");
	const exit = root.querySelector<HTMLButtonElement>("[data-vortex-exit]");
	if (player) player.textContent = "Vortex connection unavailable";
	if (retry) retry.hidden = false;
	if (exit) exit.hidden = true;
};

let uiInitialization: Promise<void> | undefined;

export function initializeVortexIntegration(): Promise<void> {
	return (uiInitialization ??= (async () => {
		try {
			const session = await vortexConnector.connect();
			if (!session) return;
			renderConnected(session);
		} catch {
			renderConnectionError();
		}

		const root = mountPanel();
		root
			.querySelector<HTMLButtonElement>("[data-vortex-retry]")
			?.addEventListener("click", async (event) => {
				const button = event.currentTarget as HTMLButtonElement;
				button.disabled = true;
				try {
					const session = await vortexConnector.retry();
					if (session) renderConnected(session);
					else panel?.remove();
				} catch {
					renderConnectionError();
				} finally {
					button.disabled = false;
				}
			});
		root
			.querySelector<HTMLButtonElement>("[data-vortex-exit]")
			?.addEventListener("click", async (event) => {
				const button = event.currentTarget as HTMLButtonElement;
				button.disabled = true;
				button.textContent = "Returning…";
				await vortexConnector.quit();
				button.disabled = false;
				button.textContent = "Return to Vortex";
			});
	})());
}

export const prepareVortexMatch = (gameId: number): void =>
	vortexConnector.prepareMatch(gameId);
export const markVortexPracticeMatch = (): void => {
	if (vortexConnector.markPracticeMatch()) renderPracticeMode();
};
export const trackVortexMatchJoined = (): Promise<boolean> =>
	vortexConnector.trackMatchJoined();
export const trackVortexMatchCompleted = (won: boolean): Promise<boolean> =>
	vortexConnector.trackMatchCompleted(won);
