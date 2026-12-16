"""Deploy from the repository root with modal deploy -m backend.modal_app."""

import modal

from . import scoring

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("pydantic==2.13.4")
    .add_local_python_source("backend")
)
app = modal.App("wingman-scoring", image=image)


@app.function()
def score_group(members):
    return scoring.score_group(members)


@app.function()
def score_activity(venue, members):
    return scoring.score_activity(venue, members)
