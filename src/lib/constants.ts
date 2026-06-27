export const SKILLS_REPO = "git@github.com:Uaena1711/hai-skills.git";
export const SKILLS_REPO_HTTPS = "https://github.com/Uaena1711/hai-skills.git";
export const COPY_DIRS = ["skills", "agents"] as const;
export type CopyDir = (typeof COPY_DIRS)[number];
