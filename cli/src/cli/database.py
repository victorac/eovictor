import pathlib
import json
import click

DB_PATH = pathlib.Path(__file__).parent.parent.parent.parent / "state.json"
if DB_PATH.exists():
    with open(DB_PATH, "r") as f:
        db = json.load(f)
else:
    click.echo("Creating a new db")
    db = {}

def save_db():
    with open(DB_PATH, "w+") as f:
        json.dump(db, f)