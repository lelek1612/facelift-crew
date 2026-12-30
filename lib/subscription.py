"""Which model login does Hermes have, and may the stack use it? Reads `hermes auth list` (provider names and
credential types only, never tokens). Default: subscriptions only, a paid API key is used only with models.auth = "api-key"."""
import re, subprocess
import config

# provider: (light model, strong model), ids from the Hermes model catalog. Order = order of preference.
SUBSCRIPTIONS = {
    "anthropic": ("claude-haiku-5-5", "claude-sonnet-5-5"),
    "openai-codex": ("gpt-6-luna", "gpt-6-sol"),
    "nous": ("anthropic/claude-haiku-5.5", "anthropic/claude-sonnet-5.6"),
    "xai-oauth": ("grok-4.3", "grok-4.6"),
    "minimax-oauth": ("MiniMax-M2.7", "MiniMax-M3"),
}
PLAN_TOKENS = ("copilot", "copilot-acp")  # a subscription even when Hermes lists its token as a key
LOGIN = ("log in with a subscription in your own terminal: `hermes model` (or `hermes auth add anthropic --type oauth`, "
         "`hermes auth add openai-codex`, `hermes auth add nous`)")


def auth_mode():
    return config.get("models", "auth", "subscription")


def _hermes(hermes, *args):
    r = subprocess.run([hermes, *args], capture_output=True, text=True, env=config.clean_env(), timeout=300)
    if r.returncode:
        raise RuntimeError(f"hermes {' '.join(args)}: exit {r.returncode}: {(r.stderr or r.stdout).strip()[-300:]}")
    return r.stdout


def logins(profile="default", hermes="hermes"):
    """{provider: {"oauth", "api_key"}} as the profile sees it, inherited logins and environment keys included."""
    found, provider = {}, None
    for line in _hermes(hermes, "-p", profile, "auth", "list").splitlines():
        head = re.match(r"(\S+) \(\d+ credentials\):", line)
        row = re.match(r"\s+#\d+\s.*?\s(oauth|api_key)\s+id=", line)
        if head:
            provider = head[1]
        elif row and provider:
            found.setdefault(provider, set()).add("oauth" if provider in PLAN_TOKENS else row[1])
    return found


def problem(found, provider):
    """None when this provider may be used, else why not and what to do."""
    types = found.get(provider, set())
    if auth_mode() == "api-key":
        return None if "api_key" in types else f"no API key for {provider}: hermes auth add {provider} --type api-key"
    if "api_key" not in types:
        return None if "oauth" in types else f"no subscription login for {provider}; {LOGIN}"
    if "oauth" not in types:
        return (f"only an API key for {provider}; not switching to paid API. {LOGIN[0].upper()}{LOGIN[1:]}. "
                + ("While an Anthropic API key is set, Hermes uses it instead of a Claude login: remove it "
                   f"(`hermes auth list anthropic`, `hermes auth remove anthropic <number>`). " if provider == "anthropic" else "")
                + 'To pay per use on purpose, set models.auth = "api-key"')
    return (f"{provider} has a subscription AND a paid API key, so Hermes may bill the key. Remove the key "
            f"(`hermes auth list {provider}`, `hermes auth remove {provider} <number>`; add -p <profile> if it is the profile's own) "
            'or set models.auth = "api-key"')


def select(hermes="hermes"):
    """(provider, None) for the login the new profiles will use, or (None, why not)."""
    if auth_mode() not in ("subscription", "api-key"):
        return None, f'models.auth must be "subscription" or "api-key", not {auth_mode()!r}'
    found, want = logins(hermes=hermes), config.get("models", "provider")
    if not want:
        if auth_mode() == "api-key":
            return None, 'models.auth = "api-key" also needs models.provider'
        order = [*SUBSCRIPTIONS, *sorted(set(found) - set(SUBSCRIPTIONS))]
        usable = [p for p in order if not problem(found, p)]
        if not usable:
            mixed = [p for p in order if "oauth" in found.get(p, ())]
            keys = [p for p in order if "api_key" in found.get(p, ())]
            if mixed or keys:
                return None, problem(found, (mixed or keys)[0])
            return None, f"Hermes has no model login; {LOGIN}"
        want = usable[0]
    why = problem(found, want) or (None if models(want) else f"no default models for {want}: set models.light, models.design and models.review")
    return (None, why) if why else (want, None)


def models(provider):
    """{"light": id, "design": id, "review": id} for the provider, or None."""
    light, strong = SUBSCRIPTIONS.get(provider, ("", ""))
    if auth_mode() == "api-key" and provider not in SUBSCRIPTIONS:
        light = strong = ""
    m = {tier: config.get("models", tier, light if tier == "light" else strong) for tier in ("light", "design", "review")}
    return m if all(m.values()) else None


def configured_provider(profile, hermes="hermes"):
    """model.provider of a profile, "" when none is set."""
    lines = [l.strip() for l in _hermes(hermes, "-p", profile, "config", "get", "model.provider").splitlines()]
    lines = [l for l in lines if l and re.fullmatch(r"[a-z0-9][a-z0-9:_.-]*", l)]
    return lines[-1] if lines else ""


def check_profile(profile, hermes="hermes"):
    """(provider, None) when the profile can work on it without a surprise bill, else (provider, why not)."""
    provider = configured_provider(profile, hermes)
    if not provider:
        return "", f"no model set; {LOGIN}, then run ./install"
    return provider, problem(logins(profile, hermes), provider)
