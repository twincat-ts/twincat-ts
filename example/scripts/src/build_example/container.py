"""The Docker containers a soft PLC can run in, checked through the `docker` command."""

import re
import subprocess
from dataclasses import dataclass
from datetime import datetime, timedelta
from subprocess import CompletedProcess

from build_example.errors import BuildExampleError


DOCKER_TIMEOUT_S = 15.0
"""How long one `docker` command gets to answer."""
CLOCK_MARGIN = timedelta(seconds=5)
"""How far the Docker engine's clock may run behind this PC's."""
LICENSE_VIOLATION = re.compile(r"License Violation: License '([^']+)' not found")
"""The line TwinCAT logs for each license it refuses to start without."""


def docker(*args: str) -> CompletedProcess[str]:
    """Run a `docker` command and return its result, whatever its exit code."""
    try:
        return subprocess.run(
            ("docker", *args),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=DOCKER_TIMEOUT_S,
        )
    except FileNotFoundError as error:
        raise BuildExampleError("The `docker` command isn't installed or isn't on PATH. The soft PLC runs in Docker.") from error
    except subprocess.TimeoutExpired as error:
        raise BuildExampleError(f"Docker didn't answer within {DOCKER_TIMEOUT_S:g} s. Check that Docker Desktop has finished starting, then run again.") from error


@dataclass(frozen=True)
class SoftPlcContainers:
    """The TwinCAT runtime's container and the MQTT broker that carries its ADS traffic."""

    runtime: str = "tc31-xar-base"
    """Container running TwinCAT."""
    broker: str = "ads-mosquitto"
    """Container running the MQTT broker."""

    def require_running(self) -> None:
        """Raise BuildExampleError, with the command that fixes it, unless both containers are running."""
        statuses = {name: self.status(name) for name in (self.broker, self.runtime)}
        down = {name: status for name, status in statuses.items() if status != "running"}
        if not down:
            return

        found = ", ".join(f"{name} is {status}" for name, status in down.items())
        raise BuildExampleError(f"The soft PLC's Docker containers aren't all running: {found}. Start them with `docker start {' '.join(down)}`, then run again.")

    def status(self, name: str) -> str:
        """Docker's word for the container's state, such as `running` or `exited`."""
        result = docker("container", "inspect", "--format", "{{.State.Status}}", name)
        if result.returncode == 0:
            return result.stdout.strip()

        reason = result.stderr.strip()
        if "no such" in reason.lower():
            raise BuildExampleError(f"Docker has no container named {name}. Create the soft PLC's containers with `docker compose up -d` in the folder holding their compose file.")

        raise BuildExampleError(f"Docker isn't answering. Start Docker Desktop, then run again. Docker said: {reason}")

    def missing_licenses(self, since: datetime) -> list[str]:
        """Names of the licenses TwinCAT has reported missing since a timezone-aware time."""
        start = (since - CLOCK_MARGIN).isoformat()
        result = docker("logs", "--since", start, self.runtime)
        if result.returncode != 0:
            raise BuildExampleError(f"Couldn't read the log of container {self.runtime}. Docker said: {result.stderr.strip()}")

        names = LICENSE_VIOLATION.findall(result.stdout + result.stderr)
        return sorted(set(names))
