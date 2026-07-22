import { GameConstants, InputActions } from "@common/constants";
import { type InputData } from "@common/packets/inputPacket";
import { PacketType } from "@common/packets/packet";
import { Numeric } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";

const BOT_ATTACK_RANGE = 92;
const BOT_RETREAT_DISTANCE = 12;
const BOT_APPROACH_DISTANCE = 34;

export interface PracticeBotPolicyState {
	readonly enabled: boolean;
	readonly isTeamMode: boolean;
	readonly started: boolean;
	readonly humanCount: number;
	readonly botCount: number;
}

export function shouldDeployPracticeBots(
	state: PracticeBotPolicyState,
): boolean {
	return (
		state.enabled &&
		!state.isTeamMode &&
		!state.started &&
		state.humanCount === 1 &&
		state.botCount === 0
	);
}

export function shouldYieldPracticeBots(
	state: Pick<PracticeBotPolicyState, "humanCount" | "botCount">,
): boolean {
	return state.botCount > 0 && state.humanCount !== 1;
}

interface PracticeBotInputOptions {
	readonly botPosition: Vector;
	readonly targetPosition: Vector;
	readonly botID: number;
	readonly now: number;
	readonly avoidanceSign: -1 | 1;
	readonly reload: boolean;
}

export function createPracticeBotInput({
	botPosition,
	targetPosition,
	botID,
	now,
	avoidanceSign,
	reload,
}: PracticeBotInputOptions): InputData {
	const offset = Vec.sub(targetPosition, botPosition);
	const distance = Vec.len(offset);
	const towardTarget = Vec.normalizeSafe(offset);
	const strafeSign =
		((Math.floor(now / 2400) + botID) % 2 === 0 ? 1 : -1) * avoidanceSign;
	const strafe = Vec(-towardTarget.y * strafeSign, towardTarget.x * strafeSign);

	let movement: Vector;
	if (distance > BOT_APPROACH_DISTANCE) {
		movement = Vec.add(Vec.scale(towardTarget, 0.82), Vec.scale(strafe, 0.36));
	} else if (distance < BOT_RETREAT_DISTANCE) {
		movement = Vec.add(Vec.scale(towardTarget, -0.9), Vec.scale(strafe, 0.45));
	} else {
		movement = strafe;
	}

	const aimWobble = Math.sin(now / 520 + botID) * 0.045;
	const rotation = Math.atan2(offset.y, offset.x) + aimWobble;

	return {
		type: PacketType.Input,
		movement: {
			up: movement.y < -0.2,
			down: movement.y > 0.2,
			left: movement.x < -0.2,
			right: movement.x > 0.2,
		},
		attacking: distance <= BOT_ATTACK_RANGE,
		actions: reload ? [{ type: InputActions.Reload }] : [],
		pingSeq: 0,
		isMobile: false,
		turning: true,
		rotation,
		distanceToMouse: Numeric.clamp(
			distance,
			0,
			GameConstants.player.maxMouseDist,
		),
	};
}
