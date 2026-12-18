declare module "*?raw" {
	const src: string;
	export default src;
}

declare module "virtual:notebook-media" {
	const manifest: Record<
		string,
		{
			src: string;
			aspect: number;
		}
	>;
	export default manifest;
}