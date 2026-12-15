// Runs at build time, so each deploy picks up the current count.
async function fetchGithubStars(): Promise<string | null> {
  const token = process.env.GITHUB_TOKEN;
  try {
    const response = await fetch("https://api.github.com/repos/pingdotgg/t3code", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`GitHub API responded ${response.status}`);
    const data = (await response.json()) as { stargazers_count?: unknown } | null;
    const stars = data?.stargazers_count;
    if (typeof stars !== "number" || !Number.isSafeInteger(stars) || stars < 0) {
      throw new Error("GitHub API returned an invalid star count");
    }
    return stars < 1000 ? String(stars) : `${Math.floor(stars / 1000)}k+`;
  } catch (error) {
    console.warn("Could not fetch GitHub stars", error);
    return null;
  }
}

export const MARKETING_STATS = {
  githubStars: await fetchGithubStars(),
  users: "500,000",
} as const;
