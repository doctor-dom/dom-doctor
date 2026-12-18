/** GitHub owner for sandbox repos; matches profile GitHub account. */
export const SANDBOX_GITHUB_OWNER = "doctor-dom";

const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function sandboxRepoName(repo: string): string {
	const name = repo.trim();
	if (!REPO_NAME.test(name) || name.includes("/")) {
		throw new Error(
			`sandbox repo must be a doctor-dom repository name only (got "${repo}"). Use a name like "dom-doctor", not a URL.`,
		);
	}
	return name;
}

export function sandboxGitHubUrl(repo: string): string {
	return `https://github.com/${SANDBOX_GITHUB_OWNER}/${sandboxRepoName(repo)}`;
}