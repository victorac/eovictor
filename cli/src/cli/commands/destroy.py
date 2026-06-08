import click

@click.command()
@click.argument("name")
def destroy(name):
    """Destroy the app at <name>.eovictor.com"""
    click.echo(f"Destroying {name}")
