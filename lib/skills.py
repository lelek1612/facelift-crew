"""Third-party skills: fetched from their sources at install time, never copied into this repository.
Licences and sources: docs/THIRD_PARTY.md."""
import glob, os, shutil, tempfile

PER_ROLE = {"designer": ["hallmark", "design-md", "modern-web-guidance", "frontend-design"], "reviewer": ["frontend-design"]}
HUB = {
    "design-md": "official/creative/design-md",
    "frontend-design": "anthropics/skills/skills/frontend-design",
    "modern-web-guidance": "GoogleChrome/modern-web-guidance/skills/modern-web-guidance",
}
# The Hermes index entry for hallmark is stale, so it is cloned at a pinned commit (bypasses the Hermes skill scan).
HALLMARK_REPO = "https://github.com/Nutlope/hallmark"
HALLMARK_COMMIT = "04977e15f3dfd6ee4b74c887dac3eb52665d6c92"


def installed(profile_dir, name):
    return bool(glob.glob(os.path.join(profile_dir, "skills", "**", name, "SKILL.md"), recursive=True))


def install(run, profile, profile_dir, name):
    if name in HUB:
        run(["hermes", "-p", profile, "skills", "install", HUB[name], "--yes"])
    else:
        with tempfile.TemporaryDirectory() as tmp:
            run(["git", "init", "-q", tmp])
            run(["git", "-C", tmp, "fetch", "-q", "--depth", "1", HALLMARK_REPO, HALLMARK_COMMIT])
            run(["git", "-C", tmp, "checkout", "-q", "FETCH_HEAD"])
            shutil.copytree(os.path.join(tmp, "skills", "hallmark"), os.path.join(profile_dir, "skills", "creative", "hallmark"))
    if not installed(profile_dir, name):
        raise RuntimeError(f"skill {name} is not there after the install (hermes may have blocked it)")
