"""Watches a restarting target until it is in Run, and explains a restart that ends in Config."""

import time
from datetime import UTC, datetime

from pytc.ads import AdsState
from pytc.log import logger

from build_example.errors import BuildExampleError
from build_example.target import Target


CONFIG_GRACE_S = 5.0
"""How long a restarting target may report Config, which it passes through on the way to Run."""


class RestartWatch:
    """One restart of TwinCAT on a target; create it just before the restart is requested."""

    def __init__(self, target: Target):
        self.target = target
        self.system_service = target.system_service
        self.requested_at = datetime.now(UTC)
        self.config_since: float | None = None
        """Monotonic time of the first of the current run of Config reads."""

    def in_run(self) -> bool:
        """Whether TwinCAT is in Run; raises BuildExampleError once it is clear that it refused to start."""
        state = self.system_service.read()
        if state is not AdsState.Config:
            self.config_since = None
            return state is AdsState.Run

        now = time.monotonic()
        if self.config_since is None:
            self.config_since = now

        missing = self.target.missing_licenses(self.requested_at)
        if missing or now - self.config_since >= CONFIG_GRACE_S:
            logger.warning("TwinCAT refused to start. Click OK on XAE's error popup, or XAE can't close.")
            raise BuildExampleError(self.explanation(missing))

        return False

    def explanation(self, missing: list[str]) -> str:
        """Why the target is in Config, as far as it can be told, and how to renew a trial license."""
        net_id = self.target.net_id
        if missing:
            reason = f"TwinCAT on {net_id} went back to Config because it has no valid license for {', '.join(missing)}."
        else:
            reason = f"TwinCAT on {net_id} stayed in Config instead of going to Run. XAE's error popup gives the reason; an expired trial license is a common one."

        return (
            f"{reason} A trial license lasts 7 days. To renew it:\n"
            "  1. Open the solution in TcXaeShell.\n"
            f"  2. Choose {net_id} as the target system in the toolbar.\n"
            "  3. Open SYSTEM > License in the Solution Explorer, and the Order Information (Runtime) tab.\n"
            "  4. Click 7 Days Trial License and type the code it shows.\n"
            "  5. Close the solution and run the command again."
        )
