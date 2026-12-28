"""Build the example TwinCAT solution, activate it and run its PLC on a target."""

import sys

from pytc.ads import AdsState
from pytc.ide.solution import BuildResult
from pytc.ide.xae import Xae
from pytc.log import logger, setup_logging
from pytc.plc import PlcApplication, PlcProject
from pytc.sysman.constants import PlcAppExecutionState, PlcLoginFlags
from pytc.sysman.system_manager import SystemManager
from pytc.wait import Wait

from build_example.errors import BuildExampleError
from build_example.paths import ExampleLayout
from build_example.restart import RestartWatch
from build_example.target import Target


PROJECT_WAIT = Wait(timeout_s=60.0, interval_s=0.5, transient=(AttributeError,))
"""How long the opened solution gets to list its projects; a null project raises AttributeError."""
LEAVE_RUN_WAIT = Wait(timeout_s=15.0, interval_s=0.1)
"""How long a target in Run gets to drop out of Run once a restart is requested."""
RESTART_WAIT = Wait(timeout_s=60.0, interval_s=0.5)
"""How long a restarting target gets to report Run again."""
LOGIN_WAIT = Wait(timeout_s=20.0, interval_s=0.25, attempts=3)
"""How long a login with download gets to report the PLC logged in, and how often it is sent."""
DOWNLOAD_WAIT = Wait(timeout_s=60.0, interval_s=0.25)
"""How long a download gets to leave the application in a known state."""
NOT_DOWNLOADED = (PlcAppExecutionState.Unknown, PlcAppExecutionState.NotLoggedIn)
"""Application states that mean the download has not finished."""


class ExampleSolution:
    """The example solution, open in an XAE session."""

    def __init__(self, layout: ExampleLayout, xae: Xae):
        self.layout = layout
        self.solution = xae.OpenSolution(layout.solution_file)
        found: list[SystemManager] = []

        def find() -> bool:
            found.append(self.find_system_manager())
            return True

        # XAE can still list a project as null for a while after OpenSolution's own wait has passed.
        PROJECT_WAIT.until(find, f"Waiting for {layout.solution_file.name} to list its projects")
        self.system_manager = found[0]

    def find_system_manager(self) -> SystemManager:
        name = self.layout.project_name
        project = next((project for project in self.solution.Projects if project.Name == name), None)
        if project is None:
            raise LookupError(f"{self.layout.solution_file} has no TwinCAT project named {name}")

        return project.SystemManager

    @property
    def plc_project(self) -> PlcProject:
        name = self.layout.plc_project_name
        project = next((project for project in self.system_manager.PlcProjects if project.Name == name), None)
        if project is None:
            raise LookupError(f"TwinCAT project {self.layout.project_name} has no PLC project named {name}")

        return project


class ExampleBuild:
    """One pass from the solution on disk to its PLC running on the target."""

    def __init__(self, example: ExampleSolution, target: Target):
        self.example = example
        self.target = target

    def run(self) -> bool:
        """Run every step; False when the build fails, after its compiler errors are printed."""
        system_manager = self.example.system_manager
        self.target.select(system_manager)
        result = self.example.solution.Build()
        if not result.succeeded:
            print_errors(result)
            return False

        plc_project = self.example.plc_project
        system_manager.Activate()
        self.restart_twincat(system_manager)
        self.start(plc_project.Application)
        return True

    def restart_twincat(self, system_manager: SystemManager) -> None:
        """Restart TwinCAT on the target and wait, over ADS, until the restart has run its course and the target is back in Run."""
        system_service = self.target.system_service
        restart = RestartWatch(self.target)

        # StartRestartTwinCat returns while a target already in Run still reports Run, so its own wait passes before the restart begins.
        system_manager.StartRestartTwinCat(wait=None)
        system_service.wait_to_leave(AdsState.Run, LEAVE_RUN_WAIT)
        system_service.poll(
            restart.in_run,
            f"Waiting for {system_service} to report Run",
            RESTART_WAIT,
        )
        logger.success(f"Confirmed over ADS that {system_service} is in Run.")

    def start(self, application: PlcApplication) -> None:
        """Download and run the application unless the restart already booted it into Run, then confirm Run over ADS."""
        plc = self.target.plc
        if plc.read() is AdsState.Run:
            logger.info(f"The restart booted the activated PLC; {plc} is in Run.")
        else:
            # Right after a restart XAE sometimes drops a login without an error: the runtime sees no request and IsLoggedIn stays false.
            application.Login(PlcLoginFlags.ForceDownload, LOGIN_WAIT)
            wait_for_download(application)
            application.Run()

        plc.wait_for(AdsState.Run)


def wait_for_download(application: PlcApplication) -> None:
    """Wait until the application reports a state other than not logged in, which it does once the download is done."""
    # Login returns once IsLoggedIn holds, while the application state still reads NotLoggedIn and a Run sent then is ignored.
    DOWNLOAD_WAIT.until(lambda: application.OnlineApplicationState not in NOT_DOWNLOADED, f"Waiting for the download to {application.Name}")
    logger.info(f"Downloaded {application.Name}; it reports {application.OnlineApplicationState.name}.")


def print_errors(result: BuildResult) -> None:
    """Print the build's compiler errors to stderr, or its whole output when none of its lines parse as one."""
    print(f"Build failed: {result.failed_projects} project(s), {len(result.errors)} error(s).", file=sys.stderr)
    if not result.errors:
        print(result.output, file=sys.stderr)
        return

    for error in result.errors:
        print(error, file=sys.stderr)


def main() -> int:
    setup_logging()
    layout = ExampleLayout()
    target = Target.from_command_line("Build, activate and run the example PLC. This replaces the target's boot project and restarts it.")
    try:
        target.require_ready()
        with Xae(use_existing=False) as xae:
            built = ExampleBuild(ExampleSolution(layout, xae), target).run()
    except BuildExampleError as error:
        logger.error(str(error))
        return 1

    if built:
        logger.success(f"The example PLC is running on {target.net_id}. Its types are in {layout.tmc}.")

    return 0 if built else 1


if __name__ == "__main__":
    sys.exit(main())
