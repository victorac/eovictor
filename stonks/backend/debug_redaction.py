"""
Usage:
    uv run python debug_redaction.py <path-to-pdf>

Prints the extracted PDF text after redaction so you can verify what
would actually be sent to the AI — without making any API call.
"""

import sys
import difflib
import pdfplumber

from app.parsers.redactor import SensitiveProfile, redact

# ── fill in your real values ────────────────────────────────────────────────
PROFILE = SensitiveProfile(
    full_name="",
    cpf="",
    account="",
    address="",
    extra=[
        "",
        "",
        "",
        "",
        "",
        ""
    ],
)
# ────────────────────────────────────────────────────────────────────────────


def main():
    if len(sys.argv) < 2:
        print("Usage: uv run python debug_redaction.py <pdf>")
        sys.exit(1)

    path = sys.argv[1]
    with pdfplumber.open(path) as pdf:
        original = "\n".join(p.extract_text() or "" for p in pdf.pages)

    redacted = redact(original, PROFILE)

    replacements = original.count("[REDACTED]") - redacted.count(
        "[REDACTED]"
    )  # always 0
    n_replaced = redacted.count("[REDACTED]")

    print(f"\n{'─'*60}")
    print(f"  File      : {path}")
    print(f"  Redactions: {n_replaced} occurrence(s) replaced")
    print(f"{'─'*60}\n")

    if "--diff" in sys.argv:
        diff = difflib.unified_diff(
            original.splitlines(),
            redacted.splitlines(),
            fromfile="original",
            tofile="redacted",
            lineterm="",
        )
        print("\n".join(diff))
    else:
        print(redacted)

    if n_replaced == 0:
        print(
            "\n⚠  No redactions applied — double-check the profile values match the PDF text."
        )


if __name__ == "__main__":
    main()
