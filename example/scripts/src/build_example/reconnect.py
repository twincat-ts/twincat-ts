"""Stop and run the example PLC through pytwincat while a live client checks that its subscriptions resume, then report the PLC state read over ADS at each step.

Run it from the repo root with `uv run --project example/scripts python -m build_example.reconnect`. It starts its own gateway on the web page's config and its own client.
"""

import json
import socket
import subprocess
import sys
import time
from dataclasses import dataclass
from subprocess import Popen

from pytc.ads import AdsState
from pytc.ide.xae import Xae
from pytc.log import logger, setup_logging
from pytc.plc import PlcApplication
from pytc.sysman.constants import PlcLoginFlags
from pytc.wait import Wait

from build_example.build import LOGIN_WAIT, ExampleSolution
from build_example.errors import BuildExampleError
from build_example.paths import REPO_ROOT, ExampleLayout
from build_example.target import Target


GATEWAY_COMMAND = ("node", "packages/gateway/src/main.ts", "example/hmi/gateway.mqtt.config.json")
"""The gateway the web page uses, on its own config and NetID."""
GATEWAY_ADDRESS = ("127.0.0.1", 8851)
"""Where that gateway listens, and where the client connects."""
GATEWAY_WAIT = Wait(timeout_s=30.0, interval_s=0.25)
"""How long the gateway gets to start listening."""
CLIENT_COMMAND = ("node", "example/scripts/clients/reconnect-client.ts")
"""The live client; it reads the commands below from stdin and writes JSON events to stdout."""
STOPPED_COMMAND = "stopped"
"""Tells the client the PLC is confirmed in Stop."""
RUNNING_COMMAND = "running"
"""Tells the client the PLC is confirmed back in Run."""
RESTART_WAIT = Wait(timeout_s=15.0, interval_s=0.25, attempts=3)
"""How long a restart gets to take, and how often it is sent."""
PROCESS_EXIT_TIMEOUT_S = 10.0
"""How long a child process gets to exit before it is killed."""


@dataclass(frozen=True)
class Reading:
    """One read of the PLC's ADS state, taken over a connection of its own rather than through the gateway."""

    label: str
    state: str
    """The state's name, or "no answer"."""
    at_ms: int
    """[ms since the epoch] When the read returned."""

    def __str__(self) -> str:
        return f"{self.label}: {self.state} (at {self.at_ms})"


class LiveClient:
    """The client process: commands go to its stdin, and JSON events come back from its stdout."""

    def __init__(self):
        self.process: Popen[str] = Popen(CLIENT_COMMAND, cwd=REPO_ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
        logger.info(f"Started the live client, PID {self.process.pid}.")

    def send(self, command: str) -> None:
        """Send one command line."""
        assert self.process.stdin is not None
        self.process.stdin.write(f"{command}\n")
        self.process.stdin.flush()

    def expect(self, event: str) -> dict[str, object]:
        """The client's next event, which must be `event`; raises when it reports anything else or exits."""
        assert self.process.stdout is not None
        line = self.process.stdout.readline()
        if not line:
            raise RuntimeError(f"The live client exited with {self.process.wait()} before reporting {event}.")

        received = json.loads(line)
        if received["event"] != event:
            raise RuntimeError(f"The live client reported {received} instead of {event}.")

        logger.info(f"The live client reported {line.strip()}")
        return received


def gateway_listening() -> bool:
    """Whether something accepts connections on the gateway's address."""
    try:
        with socket.create_connection(GATEWAY_ADDRESS, timeout=1.0):
            return True
    except OSError:
        return False


def stop_process(name: str, process: Popen[str]) -> None:
    """End a child process this run started, and only that one."""
    if process.poll() is None:
        process.terminate()

    try:
        process.wait(PROCESS_EXIT_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(PROCESS_EXIT_TIMEOUT_S)

    logger.info(f"Stopped the {name}, PID {process.pid}.")


class ReconnectRun:
    """One Stop/Run of the PLC, with the ADS state read at each step and the client's verdict on what its subscriptions did."""

    def __init__(self, target: Target, layout: ExampleLayout):
        self.target = target
        self.layout = layout
        self.readings: list[Reading] = []
        self.events: list[dict[str, object]] = []

    def read_state(self, label: str) -> AdsState | None:
        """Read and record the PLC's ADS state."""
        plc = self.target.plc
        state = plc.read()
        self.readings.append(Reading(label, plc.last_name, time.time_ns() // 1_000_000))
        return state

    def run(self) -> bool:
        """Log in through XAE and drive the check; the PLC goes back to Run even when the check fails."""
        with Xae(use_existing=False) as xae:
            application = ExampleSolution(self.layout, xae).plc_project.Application
            application.Login(PlcLoginFlags.Regular, LOGIN_WAIT)
            try:
                return self.drive(application)
            finally:
                self.restart(application)
                application.Logout()

    def restart(self, application: PlcApplication) -> None:
        """Put the PLC back in Run unless it already is."""
        if self.target.plc.read() is not AdsState.Run:
            logger.warning("The PLC is not in Run after the check, so restarting it.")
            application.Run(RESTART_WAIT)

        self.target.plc.wait_for(AdsState.Run)

    def drive(self, application: PlcApplication) -> bool:
        """Start the gateway and the client, and end both whatever happens."""
        gateway: Popen[str] = Popen(GATEWAY_COMMAND, cwd=REPO_ROOT, text=True)
        logger.info(f"Started the gateway, PID {gateway.pid}.")
        client: LiveClient | None = None
        try:
            # The client's one-socket check would count a connection attempt made before the gateway listens.
            GATEWAY_WAIT.until(gateway_listening, "Waiting for the gateway to listen")
            client = LiveClient()
            return self.stop_and_resume(application, client, gateway)
        finally:
            if client is not None:
                stop_process("live client", client.process)

            stop_process("gateway", gateway)

    def stop_and_resume(self, application: PlcApplication, client: LiveClient, gateway: Popen[str]) -> bool:
        """Take the PLC through Stop and Run with the client watching; True when it reports its subscriptions resumed."""
        self.events.append(client.expect("ready"))
        if gateway.poll() is not None:
            raise RuntimeError(f"The gateway this run started exited with {gateway.returncode}, so the client is on another one.")

        if self.read_state("before Stop") is not AdsState.Run:
            raise RuntimeError(f"The check needs the PLC in Run; it reports {self.target.plc.last_name}.")

        application.Stop()
        self.target.plc.wait_for(AdsState.Stop)
        at_stop = self.read_state("stopped window, first read")

        client.send(STOPPED_COMMAND)
        self.events.append(client.expect("stopped"))
        after_hold = self.read_state("stopped window, read after the client's hold")

        run_requested_ms = time.time_ns() // 1_000_000
        application.Run()
        self.target.plc.wait_for(AdsState.Run)
        self.read_state("after Run")

        client.send(RUNNING_COMMAND)
        resumed = client.expect("resumed")
        self.events.append(resumed | {"runRequestedAt": run_requested_ms})
        return at_stop is AdsState.Stop and after_hold is AdsState.Stop and resumed["passed"] is True

    def report(self, passed: bool) -> None:
        """Print every reading and client event."""
        print(f"\nSubscriptions resumed after Stop/Run: {'PASS' if passed else 'FAIL'}")
        for reading in self.readings:
            print(reading)

        for event in self.events:
            print(json.dumps(event))


def main() -> int:
    setup_logging()
    target = Target.from_command_line("Check that subscriptions resume after the PLC stops and runs again.")
    try:
        target.require_ready()
    except BuildExampleError as error:
        logger.error(str(error))
        return 1

    run = ReconnectRun(target, ExampleLayout())
    passed = False
    try:
        passed = run.run()
    finally:
        final = run.read_state("final, after XAE closed")
        run.report(passed)

    return 0 if passed and final is AdsState.Run else 1


if __name__ == "__main__":
    sys.exit(main())
