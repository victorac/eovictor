import click
from importlib.metadata import version

from .commands.new import new
from .commands.destroy import destroy

@click.group()
@click.version_option(version("cli"))
def cli():
    pass

cli.add_command(new)
cli.add_command(destroy)



if __name__ == "__main__":
    cli()
