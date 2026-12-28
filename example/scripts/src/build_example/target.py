"""The TwinCAT runtime the example PLC is built for and run on."""

from argparse import ArgumentParser
from dataclasses import dataclass
from datetime import datetime

from pytc.ads import AdsPort
from pytc.log import logger
from pytc.sysman.constants import PlatformType
from pytc.sysman.system_manager import SystemManager
from pytc.wait import Wait

from build_example.container import SoftPlcContainers
from build_example.errors import BuildExampleError
from build_example.plc_state import PlcState


ANSWER_WAIT = Wait(timeout_s=20.0, interval_s=0.5)
"""How long a target that is still starting gets to answer over ADS."""
SOFT_PLC_NET_ID = "15.15.15.15.1.1"
"""AmsNetId of the soft PLC in Docker, the default target."""


@dataclass(frozen=True)
class Target:
    """A TwinCAT runtime, on a real PLC or in Docker, by AmsNetId and platform."""

    net_id: str
    """AmsNetId of the runtime, which this PC needs an ADS route to."""
    platform: PlatformType = PlatformType.TwinCAT_OS_x64_E
    """Platform the solution builds for, which must match the runtime's."""
    containers: SoftPlcContainers | None = None
    """The Docker containers the runtime needs; None when it doesn't run in Docker."""

    @classmethod
    def from_command_line(cls, description: str) -> Target:
        """The target `--net-id` and `--platform` name; the soft PLC in Docker by default."""
        platforms = [platform.value for platform in PlatformType]
        parser = ArgumentParser(description=description)
        parser.add_argument("--net-id", default=SOFT_PLC_NET_ID, help="AmsNetId of the PLC to use (default: the soft PLC in Docker, %(default)s)")
        parser.add_argument("--platform", choices=platforms, default=PlatformType.TwinCAT_OS_x64_E.value, help="the PLC's platform (default: %(default)s)")
        args = parser.parse_args()

        containers = SoftPlcContainers() if args.net_id == SOFT_PLC_NET_ID else None
        return cls(args.net_id, PlatformType(args.platform), containers)

    def require_ready(self) -> None:
        """Raise BuildExampleError, saying how to fix it, unless the runtime answers over ADS."""
        if self.system_service.read() is None:
            self.wait_until_started()

        logger.info(f"{self.net_id} answers over ADS.")

    def wait_until_started(self) -> None:
        """Give a silent runtime time to start; raises BuildExampleError when its containers are down or it stays silent."""
        if self.containers is not None:
            self.containers.require_running()

        try:
            self.system_service.wait_for_answer(ANSWER_WAIT)
        except TimeoutError as error:
            raise BuildExampleError(f"{self.net_id} doesn't answer over ADS. Check that the PLC is on, that TwinCAT is running on this PC, and that this PC has an ADS route to the PLC.") from error

    def missing_licenses(self, since: datetime) -> list[str]:
        """Names of the licenses the runtime has reported missing since a time; empty when it doesn't run in Docker, where its log can be read."""
        return [] if self.containers is None else self.containers.missing_licenses(since)

    def select(self, system_manager: SystemManager) -> None:
        """Point the TwinCAT project at this runtime, then make its platform the active one."""
        system_manager.TargetNetId = self.net_id
        system_manager.ActiveTargetPlatform = self.platform
        logger.info(f"Selected target {self.net_id} on {system_manager.ActiveTargetPlatform}.")

    @property
    def plc(self) -> PlcState:
        """The ADS state of PLC runtime 1."""
        return PlcState(self.net_id, AdsPort.TC3PLC1)

    @property
    def system_service(self) -> PlcState:
        """The ADS state of the system service, which reports TwinCAT's own state."""
        return PlcState(self.net_id, AdsPort.SYSTEMSERVICE)
