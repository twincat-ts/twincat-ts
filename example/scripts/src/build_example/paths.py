"""Where the example's TwinCAT solution lives."""

from dataclasses import dataclass
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[4]
"""The twincat-ts checkout this script belongs to."""


@dataclass(frozen=True)
class ExampleLayout:
    """The example's TwinCAT files, and the names of the projects in its solution."""

    root: Path = REPO_ROOT / "example" / "plc"
    """The folder holding the solution."""
    project_name: str = "Example"
    """Name of the `.sln` and of the TwinCAT project inside it."""
    plc_project_name: str = "ExamplePlc"
    """Name of the PLC project, which also names its folder, `.plcproj` and `.tmc`."""

    @property
    def solution_file(self) -> Path:
        return self.root / f"{self.project_name}.sln"

    @property
    def tmc(self) -> Path:
        """The type file a build writes beside the `.plcproj`, which codegen reads."""
        return self.root / self.plc_project_name / f"{self.plc_project_name}.tmc"
