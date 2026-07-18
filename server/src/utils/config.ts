import type { ConfigSchema } from "./config.d";
import { dirname, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const configPath = resolve(process.env.SUROI_CONFIG_PATH ?? "config.json");
const examplePath = resolve(
	process.env.SUROI_CONFIG_EXAMPLE_PATH ?? "config.example.json",
);

if (!existsSync(configPath)) {
	if (!existsSync(examplePath)) {
		throw new Error(
			`Suroi config not found at ${configPath} and no template exists at ${examplePath}`,
		);
	}
	mkdirSync(dirname(configPath), { recursive: true });
	writeFileSync(configPath, readFileSync(examplePath, "utf8"));
}

export const Config = JSON.parse(
	readFileSync(configPath, "utf8"),
) as ConfigSchema;
