const vortexOrigin = Bun.env.VORTEX_PUBLIC_URL?.trim();
const sdkUrl = Bun.env.VORTEX_SDK_URL?.trim();

const config =
	vortexOrigin && sdkUrl
		? { enabled: true, vortexOrigin, sdkUrl }
		: { enabled: false };

await Bun.write("/tmp/vortex-config.json", JSON.stringify(config));
