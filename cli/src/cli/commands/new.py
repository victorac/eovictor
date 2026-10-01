import json
import subprocess
import re
import click
from jinja2 import Environment, FileSystemLoader
from ..database import db, save_db

from pathlib import Path

CLI_DIR = Path(__file__).parent.parent.resolve()
TEMPLATES_DIR = CLI_DIR / "templates"
INFRASTRUCTURE_DIR = CLI_DIR.parent.parent.parent / "infrastructure/dev"
WORKFLOWS_DIR = CLI_DIR.parent.parent.parent / ".github/workflows"
BASE_PORT = 8000
env = Environment(loader=FileSystemLoader(TEMPLATES_DIR), trim_blocks=True)


def run(cmd: list[str], cwd: Path = None, capture_output=False):
    result = subprocess.run(cmd, cwd=cwd, text=True, capture_output=capture_output)
    if result.returncode != 0:
        raise click.ClickException(f"Command failed: {' '.join(cmd)}\n{result.stderr}")
    return result


def delete_files(name: str):
    files = [
        f"{WORKFLOWS_DIR}/{name}-deploy.yml",
        f"{INFRASTRUCTURE_DIR}/app_{name}.tf",
    ]
    for file_path in files:
        Path(file_path).unlink(missing_ok=True)
    if name in db:
        del db[name]
    if db:
        distributions = [app for app in db]
        tf_iam_template = env.get_template("iam.tf.j2")
        tf_iam_rendered = tf_iam_template.render(distributions=distributions)
        with open(f"{INFRASTRUCTURE_DIR}/iam.tf", "w") as f:
            f.write(tf_iam_rendered)
    else:
        iam_file_path = f"{INFRASTRUCTURE_DIR}/iam.tf"
        Path(iam_file_path).unlink(missing_ok=True)


def run_terraform():
    run(["terraform", "init"], cwd=INFRASTRUCTURE_DIR)
    run(["terraform", "apply", "-auto-approve"], cwd=INFRASTRUCTURE_DIR)
    result = run(
        ["terraform", "output", "-json"],
        cwd=INFRASTRUCTURE_DIR,
        capture_output=True,
    )
    return result


def set_github_vars(github_repo: str, variables: dict[str, str]):
    for var_name, value in variables.items():
        run(
            [
                "gh",
                "variable",
                "set",
                var_name,
                "--body",
                value,
                "-R",
                github_repo,
            ]
        )


@click.command()
@click.argument("name")
@click.option("--backend", is_flag=True, help="Include a FastAPI backend")
@click.option(
    "--godot",
    is_flag=True,
    help="Static Godot web export: <name>/ is synced to S3 as-is (no npm build)",
)
def new(name: str, backend: bool, godot: bool):
    """Create a new app at <name>.eovictor.com"""
    if godot and backend:
        raise click.UsageError("--godot and --backend cannot be combined")
    if name in db:
        click.echo(f"App {name} already exists")
        return
    run(["gh", "auth", "status"], capture_output=True)
    click.echo(f"Creating {name}")

    # GITHUB ACTIONS
    click.echo(f"\n----\nWriting github action file")
    gh_var_name = re.sub(r"[^a-zA-Z0-9_]", "", name)
    gh_deploy_action_template = env.get_template(
        "deploy-godot.yml.j2" if godot else "deploy.yml.j2"
    )
    gh_deploy_action_rendered = gh_deploy_action_template.render(
        name=name, backend=backend, gh_var_name=gh_var_name
    )
    with open(f"{WORKFLOWS_DIR}/{name}-deploy.yml", "w") as f:
        f.write(gh_deploy_action_rendered)

    # TERRAFORM FILES
    click.echo(f"\n----\nWriting terraform files")
    port = BASE_PORT
    if backend and db:
        port = max(app.get("port", BASE_PORT - 1) for app in db.values()) + 1
    tf_app_template = env.get_template("app.tf.j2")
    tf_app_rendered = tf_app_template.render(name=name, backend=backend, port=port)
    with open(f"{INFRASTRUCTURE_DIR}/app_{name}.tf", "w") as f:
        f.write(tf_app_rendered)

    db[name] = {"backend": backend}
    if godot:
        db[name]["godot"] = True
    if backend:
        db[name]["port"] = port

    distributions = [app for app in db]
    tf_iam_template = env.get_template("iam.tf.j2")
    tf_iam_rendered = tf_iam_template.render(distributions=distributions)
    with open(f"{INFRASTRUCTURE_DIR}/iam.tf", "w") as f:
        f.write(tf_iam_rendered)

    click.echo(f"\n----\nRunning terraform apply")
    # TERRAFORM APPLY
    try:
        result = run_terraform()
        outputs = json.loads(result.stdout)
        bucket = outputs[f"{name}_frontend_bucket"]["value"]
        cf_id = outputs[f"{name}_cloudfront_distribution_id"]["value"]
    except Exception as e:
        run(
            ["terraform", "destroy", "-target", f"module.{name}", "-auto-approve"],
            cwd=INFRASTRUCTURE_DIR,
        )
        delete_files(name)
        raise e

    click.echo(f"\n----\nSetting up github variables")
    # GITHUB VARIABLES SETUP
    github_repo = ""
    with open(f"{INFRASTRUCTURE_DIR}/terraform.tfvars", "r") as f:
        lines = f.readlines()
        for line in lines:
            items = line.split("=")
            if len(items) < 2:
                continue
            if items[0].strip() == "github_repo":
                github_repo = items[1].strip().strip('"')
    if not github_repo:
        run(
            ["terraform", "destroy", "-target", f"module.{name}", "-auto-approve"],
            cwd=INFRASTRUCTURE_DIR,
        )
        delete_files(name)
        raise click.ClickException(f"Github repository not found")

    github_variables = {
        f"{gh_var_name.upper()}_FRONTEND_BUCKET": bucket,
        f"{gh_var_name.upper()}_CLOUDFRONT_DISTRIBUTION_ID": cf_id,
    }
    click.echo(f"Github variables: {github_variables}")
    try:
        set_github_vars(github_repo=github_repo, variables=github_variables)
    except Exception as e:
        run(
            ["terraform", "destroy", "-target", f"module.{name}", "-auto-approve"],
            cwd=INFRASTRUCTURE_DIR,
        )
        delete_files(name)
        raise e

    save_db()
    if godot:
        click.echo(
            f"\nDone. Export your Godot project (Web) as index.html into {name}/ "
            f"and push to main to deploy to https://{name}.eovictor.com"
        )
