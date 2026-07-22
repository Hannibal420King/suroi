import { describe, expect, test } from "bun:test";
import { InputActions } from "@common/constants";
import {
	formatPracticeBotName,
	isPracticeBotName,
} from "@common/utils/practiceBots";
import { Vec } from "@common/utils/vector";
import {
	createPracticeBotInput,
	shouldDeployPracticeBots,
	shouldYieldPracticeBots,
} from "./practiceBotPolicy";

describe("server-owned practice bots", () => {
	test("uses a reserved, bounded display name without creating an identity", () => {
		expect(formatPracticeBotName(1)).toBe("Practice Bot 01");
		expect(formatPracticeBotName(999)).toBe("Practice Bot 99");
		expect(isPracticeBotName("Practice Bot 03")).toBe(true);
		expect(isPracticeBotName("Practice Bot 3")).toBe(false);
	});

	test("deploys only for one waiting solo human and yields to human matchmaking", () => {
		expect(
			shouldDeployPracticeBots({
				enabled: true,
				isTeamMode: false,
				started: false,
				humanCount: 1,
				botCount: 0,
			}),
		).toBe(true);
		expect(
			shouldDeployPracticeBots({
				enabled: true,
				isTeamMode: false,
				started: false,
				humanCount: 2,
				botCount: 0,
			}),
		).toBe(false);
		expect(
			shouldDeployPracticeBots({
				enabled: true,
				isTeamMode: true,
				started: false,
				humanCount: 1,
				botCount: 0,
			}),
		).toBe(false);
		expect(shouldYieldPracticeBots({ humanCount: 2, botCount: 3 })).toBe(true);
		expect(shouldYieldPracticeBots({ humanCount: 0, botCount: 3 })).toBe(true);
		expect(shouldYieldPracticeBots({ humanCount: 1, botCount: 3 })).toBe(false);
	});

	test("approaches distant targets, retreats up close, fires in range, and reloads", () => {
		const distant = createPracticeBotInput({
			botPosition: Vec(0, 0),
			targetPosition: Vec(100, 0),
			botID: 2,
			now: 0,
			avoidanceSign: 1,
			reload: false,
		});
		expect(distant.movement.right).toBe(true);
		expect(distant.attacking).toBe(false);

		const close = createPracticeBotInput({
			botPosition: Vec(0, 0),
			targetPosition: Vec(5, 0),
			botID: 2,
			now: 0,
			avoidanceSign: 1,
			reload: true,
		});
		expect(close.movement.left).toBe(true);
		expect(close.attacking).toBe(true);
		expect(close.actions).toEqual([{ type: InputActions.Reload }]);
	});
});
