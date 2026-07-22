import {
	GameConstants,
	MapObjectSpawnMode,
	ObjectCategory,
} from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { Loots } from "@common/definitions/loots";
import { PacketType } from "@common/packets/packet";
import { CircleHitbox } from "@common/utils/hitbox";
import { Numeric } from "@common/utils/math";
import { type Timeout } from "@common/utils/misc";
import { formatPracticeBotName } from "@common/utils/practiceBots";
import { randomPointInsideCircle } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "./game";
import { GunItem } from "./inventory/gunItem";
import type { Player } from "./objects/player";
import {
	createPracticeBotInput,
	type PracticeBotPolicyState,
	shouldDeployPracticeBots,
	shouldYieldPracticeBots,
} from "./practiceBotPolicy";
import { Config } from "./utils/config";

const DEFAULT_SPAWN_DELAY_MS = 8000;
const DEFAULT_BOT_COUNT = 3;
const BOT_THINK_INTERVAL_MS = 100;
const BOT_SPAWN_MIN_DISTANCE = 28;
const BOT_SPAWN_MAX_DISTANCE = 52;

function readIntegerEnvironment(
	name: string,
	fallback: number,
	min: number,
	max: number,
): number {
	const raw = process.env[name]?.trim();
	if (!raw) return fallback;
	const parsed = Number(raw);
	return Number.isInteger(parsed) ? Numeric.clamp(parsed, min, max) : fallback;
}

class PracticeBotController {
	private nextThinkTime = 0;
	private avoidanceSign: -1 | 1;
	private lastPosition: Vector;
	private lastProgressTime: number;

	constructor(readonly player: Player) {
		this.avoidanceSign = player.id % 2 === 0 ? 1 : -1;
		this.lastPosition = Vec.clone(player.position);
		this.lastProgressTime = player.game.now;
	}

	update(now: number, target: Player | undefined): void {
		const bot = this.player;
		if (bot.dead || bot.disconnected || !target || now < this.nextThinkTime)
			return;
		this.nextThinkTime = now + BOT_THINK_INTERVAL_MS;

		if (Vec.squaredLen(Vec.sub(bot.position, this.lastPosition)) >= 1) {
			this.lastPosition = Vec.clone(bot.position);
			this.lastProgressTime = now;
		} else if (now - this.lastProgressTime >= 1200) {
			this.avoidanceSign = this.avoidanceSign === 1 ? -1 : 1;
			this.lastProgressTime = now;
		}

		bot.processInputs(
			createPracticeBotInput({
				botPosition: bot.position,
				targetPosition: target.position,
				botID: bot.id,
				now,
				avoidanceSign: this.avoidanceSign,
				reload: bot.activeItem.isGun === true && bot.activeItem.ammo <= 0,
			}),
		);
	}
}

export class PracticeBotManager {
	private readonly enabled: boolean;
	private readonly spawnDelayMs: number;
	private readonly desiredBotCount: number;
	private readonly bots = new Map<Player, PracticeBotController>();
	private spawnTimeout?: Timeout;

	constructor(private readonly game: Game) {
		const config = Config.practiceBots;
		const enabledEnvironment = process.env.SUROI_PRACTICE_BOTS_ENABLED?.trim();
		this.enabled =
			enabledEnvironment === undefined
				? config?.enabled === true
				: enabledEnvironment === "true";
		this.spawnDelayMs = readIntegerEnvironment(
			"SUROI_PRACTICE_BOTS_SPAWN_DELAY_MS",
			config?.spawnDelayMs ?? DEFAULT_SPAWN_DELAY_MS,
			1000,
			60000,
		);
		this.desiredBotCount = readIntegerEnvironment(
			"SUROI_PRACTICE_BOTS_COUNT",
			config?.count ?? DEFAULT_BOT_COUNT,
			1,
			8,
		);
	}

	get count(): number {
		return this.bots.size;
	}

	onPlayerJoined(player: Player): void {
		if (player.isPracticeBot) return;
		this.reconcile();
	}

	onPlayerRemoved(player: Player): void {
		if (player.isPracticeBot) {
			this.bots.delete(player);
		}
		this.reconcile();
	}

	update(): void {
		for (const [bot] of this.bots) {
			if (bot.dead || bot.disconnected) this.bots.delete(bot);
		}

		const humans = this.getLivingHumans();
		if (
			shouldYieldPracticeBots({
				humanCount: humans.length,
				botCount: this.bots.size,
			})
		) {
			this.despawnAll();
			return;
		}

		if (!this.game.started) return;
		for (const controller of this.bots.values()) {
			controller.update(
				this.game.now,
				this.getNearestOpponent(controller.player),
			);
		}
	}

	private reconcile(): void {
		const state: PracticeBotPolicyState = {
			enabled: this.enabled,
			isTeamMode: this.game.isTeamMode,
			started: this.game.started,
			humanCount: this.getLivingHumans().length,
			botCount: this.bots.size,
		};

		if (shouldYieldPracticeBots(state)) {
			this.cancelSpawn();
			this.despawnAll();
			return;
		}

		if (!shouldDeployPracticeBots(state) || this.spawnTimeout) return;

		this.spawnTimeout = this.game.addTimeout(() => {
			this.spawnTimeout = undefined;
			const currentState: PracticeBotPolicyState = {
				...state,
				started: this.game.started,
				humanCount: this.getLivingHumans().length,
				botCount: this.bots.size,
			};
			if (shouldDeployPracticeBots(currentState)) this.spawnBots();
		}, this.spawnDelayMs);
	}

	private cancelSpawn(): void {
		this.spawnTimeout?.kill();
		this.spawnTimeout = undefined;
	}

	private getLivingHumans(): Player[] {
		return [...this.game.livingPlayers].filter(
			(player) => !player.isPracticeBot && !player.dead && !player.disconnected,
		);
	}

	private getNearestOpponent(bot: Player): Player | undefined {
		let nearest: Player | undefined;
		let nearestDistance = Number.POSITIVE_INFINITY;
		for (const candidate of this.game.livingPlayers) {
			if (candidate === bot || candidate.dead || candidate.disconnected)
				continue;
			const distance = Vec.squaredLen(
				Vec.sub(candidate.position, bot.position),
			);
			if (distance < nearestDistance) {
				nearest = candidate;
				nearestDistance = distance;
			}
		}
		return nearest;
	}

	private spawnBots(): void {
		const human = this.getLivingHumans()[0];
		if (!human) return;

		for (let index = 1; index <= this.desiredBotCount; index++) {
			const bot = this.game.addPlayer();
			if (!bot) break;

			const nearHuman = this.game.map.getRandomPosition(
				new CircleHitbox(GameConstants.player.radius),
				{
					getPosition: () => {
						const candidate = randomPointInsideCircle(
							human.position,
							BOT_SPAWN_MAX_DISTANCE,
							BOT_SPAWN_MIN_DISTANCE,
						);
						return Vec(
							Numeric.clamp(
								candidate.x,
								GameConstants.player.radius,
								this.game.map.width - GameConstants.player.radius,
							),
							Numeric.clamp(
								candidate.y,
								GameConstants.player.radius,
								this.game.map.height - GameConstants.player.radius,
							),
						);
					},
					collidableObjects: {
						[ObjectCategory.Player]: true,
						[ObjectCategory.Obstacle]: true,
						[ObjectCategory.Building]: true,
					},
					spawnMode: MapObjectSpawnMode.GrassAndSand,
					maxAttempts: 200,
				},
			);
			if (nearHuman) bot.position = nearHuman;

			bot.isPracticeBot = true;
			this.bots.set(bot, new PracticeBotController(bot));
			this.game.activatePlayer(bot, {
				type: PacketType.Join,
				protocolVersion: GameConstants.protocolVersion,
				name: formatPracticeBotName(index),
				isMobile: false,
				skin: Loots.fromString("hazel_jumpsuit"),
				emotes: Array.from({ length: 8 }, () => undefined),
			});

			const gunDefinition = Guns.fromString("mp5k");
			bot.inventory.addOrReplaceWeapon(0, gunDefinition);
			const gun = bot.inventory.getWeapon(0) as GunItem;
			gun.ammo = gunDefinition.capacity;
			bot.inventory.items.setItem(gunDefinition.ammoType, 160);
			bot.inventory.setActiveWeaponIndex(0);
			bot.disableInvulnerability();

			// Server-owned bots do not need update packets or a network identity of their own.
			this.game.connectedPlayers.delete(bot);
		}

		this.game.log(`Deployed ${this.bots.size} server-owned practice bots`);
	}

	private despawnAll(): void {
		for (const bot of this.bots.keys()) {
			this.game.despawnPracticeBot(bot);
		}
		if (this.bots.size > 0)
			this.game.log(
				"Removed server-owned practice bots after the human roster changed",
			);
		this.bots.clear();
	}
}
