export const PRACTICE_BOT_NAME_PREFIX = "Practice Bot ";

const PRACTICE_BOT_NAME_PATTERN = /^Practice Bot \d{2}$/;

export function formatPracticeBotName(index: number): string {
	const safeIndex = Math.max(1, Math.min(99, Math.trunc(index)));
	return `${PRACTICE_BOT_NAME_PREFIX}${safeIndex.toString().padStart(2, "0")}`;
}

export function isPracticeBotName(name: string): boolean {
	return PRACTICE_BOT_NAME_PATTERN.test(name);
}
