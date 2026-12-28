"""The ADS state a port of a TwinCAT target reports, read with pyads, so the scripts confirm restarts and Run itself."""

from collections.abc import Callable

import pyads
from pytc.ads import AdsPort, AdsState
from pytc.log import logger
from pytc.wait import Wait


STATE_WAIT = Wait(timeout_s=30.0, interval_s=0.25)
"""How long a port gets to reach or leave a state, and how often it is read."""


class PlcState:
    """The ADS state of one port on a PLC target: a PLC runtime, or the system service for TwinCAT itself."""

    def __init__(self, net_id: str, port: int = AdsPort.TC3PLC1):
        self.net_id = net_id
        self.port = port
        self.last: AdsState | None = None
        """The state the last read returned; None when the port did not answer."""

    def __str__(self) -> str:
        return f"ADS port {self.net_id}:{self.port}"

    def read(self) -> AdsState | None:
        """The port's current ADS state, or None when it does not answer."""
        try:
            with pyads.Connection(self.net_id, self.port) as connection:
                state = connection.read_state()
        except pyads.ADSError:
            self.last = None
            return None

        if state is None:
            raise RuntimeError(f"Reading the ADS state of {self} returned nothing")

        ads_state, _ = state
        self.last = AdsState(ads_state)
        return self.last

    def wait_for(self, state: AdsState, wait: Wait = STATE_WAIT) -> None:
        """Poll until the port reports `state`; raises TimeoutError naming the last state read otherwise."""
        self.poll(lambda: self.read() is state, f"Waiting for {self} to report {state.name}", wait)
        logger.success(f"Confirmed over ADS that {self} is in {state.name}.")

    def wait_to_leave(self, state: AdsState, wait: Wait = STATE_WAIT) -> None:
        """Poll until the port reports any state but `state`, or stops answering."""
        self.poll(lambda: self.read() is not state, f"Waiting for {self} to leave {state.name}", wait)
        logger.info(f"{self} left {state.name}; it reports {self.last_name}.")

    def wait_for_answer(self, wait: Wait = STATE_WAIT) -> None:
        """Poll until the port reports any state at all."""
        self.poll(lambda: self.read() is not None, f"Waiting for {self} to answer", wait)

    def poll(self, condition: Callable[[], bool], description: str, wait: Wait) -> None:
        """Wait for `condition`, adding the last state read to a timeout."""
        try:
            wait.until(condition, description)
        except TimeoutError as error:
            # pytwincat's console log drops exception notes, so the state goes in the message.
            raise TimeoutError(f"{error}. The last ADS state read was {self.last_name}.") from None

    @property
    def last_name(self) -> str:
        """The last state read, by name, or "no answer"."""
        return "no answer" if self.last is None else self.last.name
