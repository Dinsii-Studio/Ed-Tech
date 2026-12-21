"""Format only. No availability, rights or playback checks."""

import re

PLACEHOLDER = "REPLACE_ME"
RESERVED = (
    PLACEHOLDER,
    "DEMO_VIDEO1",
    "SYNVIDEO0001",
    "SYNTHETIC-V1",
    "REPLACE_ME_2",
    "ABCDEF_123",
    "ABC123",
    "ABC",
)
PATTERNS = {"youtube": "[A-Za-z0-9_-]{11}", "vimeo": "[1-9][0-9]{0,63}"}
MIN_SECONDS, MAX_SECONDS = 1, 7200


def media_error(
    provider: str, external_id: str, duration_s: int | None, *, draft: bool = False
) -> str | None:
    if duration_s is not None and (
        type(duration_s) is not int or not MIN_SECONDS <= duration_s <= MAX_SECONDS
    ):
        return "Check the video duration."
    if provider in PATTERNS and external_id.isascii():
        key = external_id.upper()
        if key == PLACEHOLDER:
            return None if draft else "Replace the placeholder video id."
        if key not in RESERVED and re.fullmatch(PATTERNS[provider], external_id):
            return None
    return "Provide a valid YouTube or Vimeo video id."


MEDIA_PARAMS = {
    "reserved_media": list(RESERVED),
    "min_seconds": MIN_SECONDS,
    "max_seconds": MAX_SECONDS,
    **{f"{provider}_pattern": f"^{pattern}$" for provider, pattern in PATTERNS.items()},
}
