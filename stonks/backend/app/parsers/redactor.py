import re
import unicodedata
from dataclasses import dataclass, field


@dataclass
class SensitiveProfile:
    full_name: str = ""
    cpf: str = ""       # "123.456.789-00" or "12345678900"
    account: str = ""   # "12345-6", "0001/12345-6", etc.
    address: str = ""   # full address string
    extra: list[str] = field(default_factory=list)  # any other tokens to redact


def _strip_accents(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()


def _cpf_pattern(cpf: str) -> str | None:
    d = re.sub(r"\D", "", cpf)
    if len(d) != 11:
        return None
    # matches: 123.456.789-00 / 123 456 789-00 / 12345678900 / etc.
    return rf"{d[0:3]}[\.\s]?{d[3:6]}[\.\s]?{d[6:9]}[\-\s]?{d[9:11]}"


def _account_pattern(account: str) -> str | None:
    groups = [g for g in re.split(r"\D+", account.strip()) if g]
    if not groups:
        return None
    # allow any single separator (dash, slash, space, dot) between groups
    return r"[\s\-\.\/]?".join(re.escape(g) for g in groups)


def _name_patterns(full_name: str) -> list[str]:
    patterns = [re.escape(full_name)]
    no_accents = _strip_accents(full_name)
    if no_accents != full_name:
        patterns.append(re.escape(no_accents))
    parts = full_name.strip().split()
    if len(parts) >= 3:
        # first + last without middle names
        first_last = f"{parts[0]} {parts[-1]}"
        patterns.append(re.escape(first_last))
        no_accents_fl = _strip_accents(first_last)
        if no_accents_fl != first_last:
            patterns.append(re.escape(no_accents_fl))
    return list(dict.fromkeys(patterns))


def _address_patterns(address: str) -> list[str]:
    patterns = [re.escape(address)]
    no_accents = _strip_accents(address)
    if no_accents != address:
        patterns.append(re.escape(no_accents))
    # also match any CEP found inside the address string
    for cep in re.findall(r"\d{5}-?\d{3}", address):
        d = re.sub(r"\D", "", cep)
        patterns.append(rf"{d[:5]}[\-\s]?{d[5:]}")
    return list(dict.fromkeys(patterns))


def redact(text: str, profile: SensitiveProfile, placeholder: str = "[REDACTED]") -> str:
    patterns: list[str] = []

    if profile.cpf:
        p = _cpf_pattern(profile.cpf)
        if p:
            patterns.append(p)

    if profile.full_name:
        patterns.extend(_name_patterns(profile.full_name))

    if profile.account:
        p = _account_pattern(profile.account)
        if p:
            patterns.append(p)

    if profile.address:
        patterns.extend(_address_patterns(profile.address))

    for token in profile.extra:
        if token.strip():
            patterns.append(re.escape(token))
            no_accents = _strip_accents(token)
            if no_accents != token:
                patterns.append(re.escape(no_accents))

    for pattern in patterns:
        text = re.sub(pattern, placeholder, text, flags=re.IGNORECASE)

    return text
