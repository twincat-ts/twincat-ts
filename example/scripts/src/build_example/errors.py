"""The error these scripts raise for a problem the person running them can fix."""


class BuildExampleError(Exception):
    """A setup problem whose message says what is wrong and how to fix it, so it is logged without a traceback."""
