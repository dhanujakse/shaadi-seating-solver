"""Puts the whole website on AWS, or brings it up to date. Needs only Python, Node.js and the AWS CLI, signed in.

    python infra/deploy.py --profile vivahsthan --demo      put everything online
    python infra/deploy.py --check                          build everything, upload nothing

It uses: Amplify Hosting (the website), API Gateway and Lambda (the API), Step Functions (the planner), DynamoDB, S3 and
Secrets Manager. What they may do is in template.yaml. Running it again updates the same website and keeps all weddings.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / ".aws-sam" / "deploy"  # not part of the repository
STACK = BRANCH = ""
LIMIT = 250 * 1024 * 1024  # what Lambda allows for the code and its layer together, unpacked


def stop(text: str) -> None:
    sys.exit(f"\nStopped: {text}")


def tool(name: str) -> str:
    return shutil.which(name) or stop(f"{name} is not installed, or not on the PATH.")  # type: ignore[return-value]


def aws(*args: str, quiet: bool = False) -> dict:
    done = subprocess.run([tool("aws"), *args, "--output", "json"], capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        if quiet:
            return {}
        stop(f"aws {args[0]} {args[1]}\n{done.stderr.strip()}")
    return json.loads(done.stdout) if done.stdout.strip().startswith(("{", "[")) else {}


def size(folder: Path) -> int:
    return sum(f.stat().st_size for f in folder.rglob("*") if f.is_file())


def packages(requirements: Path, target: Path) -> None:
    """Downloads the Linux versions that Lambda needs, also on Windows and Mac. Kept for the next time, until the list changes."""
    done_before, wanted = target.parent / f"{target.name}.done", requirements.read_text(encoding="utf-8")
    if done_before.exists() and done_before.read_text(encoding="utf-8") == wanted:
        return
    done_before.unlink(missing_ok=True)
    shutil.rmtree(target, ignore_errors=True)
    print(f"  Downloading {requirements.parent.name}/{requirements.name}. This takes a few minutes the first time.", flush=True)
    platforms = [x for p in ("manylinux_2_28_x86_64", "manylinux_2_27_x86_64", "manylinux2014_x86_64") for x in ("--platform", p)]
    done = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--disable-pip-version-check", "--no-compile", "--target", str(target), *platforms,
                           "--python-version", "3.12", "--implementation", "cp", "--only-binary=:all:", "-r", str(requirements)],
                          capture_output=True, text=True)  # pip also warns about other programs on this computer, which are not touched
    if done.returncode:
        stop(f"the Python packages could not be downloaded.\n{done.stderr.strip()}")
    for name in ("pandas", "numpy"):  # their own tests are a quarter of the planner library, which is close to the limit with them
        for tests in [d for d in (target / name).rglob("tests") if d.is_dir()]:
            shutil.rmtree(tests, ignore_errors=True)
    done_before.write_text(wanted, encoding="utf-8")


def build_server() -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    api, layer = OUT / "api", OUT / "layer"
    packages(ROOT / "backend" / "requirements.txt", api)
    shutil.rmtree(api / "app", ignore_errors=True)
    shutil.copytree(ROOT / "backend" / "app", api / "app", ignore=shutil.ignore_patterns("__pycache__"))
    packages(ROOT / "infra" / "solver-layer" / "requirements.txt", layer / "python")
    total = size(api) + size(layer)
    print(f"  Server: {size(api) / 1048576:.0f} MB, planner library: {size(layer) / 1048576:.0f} MB. Lambda allows 250 MB together.")
    if total > LIMIT:
        stop("the planner is too big for Lambda.")
    text = (ROOT / "infra" / "template.yaml").read_text(encoding="utf-8")
    function = "    Type: AWS::Serverless::Function\n    Properties:\n"
    # The AWS CLI does not read CodeUri under Globals: it would upload this whole folder instead. So every function says it itself.
    for source, built, times in (("    CodeUri: ../backend/\n", "", 1), ("ContentUri: solver-layer/", "ContentUri: layer/", 1), (function, function + "      CodeUri: api/\n", 3)):
        if text.count(source) != times:
            stop(f"template.yaml has changed: “{source.strip()}” was expected {times} time(s). Please adjust infra/deploy.py.")
        text = text.replace(source, built)
    (OUT / "template.yaml").write_text(text, encoding="utf-8")
    return OUT / "template.yaml"


def build_website(api_url: str) -> Path:
    site, npm = ROOT / "frontend", tool("npm")
    if not (site / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=site, check=True)
    built = OUT / "website"
    if subprocess.run([npm, "run", "build", "--", "--outDir", str(built), "--emptyOutDir", "--logLevel", "error"], cwd=site, env={**os.environ, "VITE_API_URL": api_url}).returncode:
        stop("the website could not be built.")
    packed = OUT / "website.zip"
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as z:  # the files themselves, not the folder around them
        for f in sorted(built.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(built).as_posix())
    print(f"  Website: {packed.stat().st_size / 1048576:.0f} MB.")
    return packed


def website_app() -> tuple:
    """The Amplify app, made once. Returns its ID and the address of the website."""
    apps = [a for a in aws("amplify", "list-apps", "--max-results", "100").get("apps", []) if a["name"] == STACK]
    if apps:
        app = apps[0]
    else:
        # Addresses such as /invite/… are opened by the website itself, not by a file
        rule = OUT / "rule.json"
        rule.write_text(json.dumps([{"source": "/<*>", "target": "/index.html", "status": "404-200"}]), encoding="utf-8")
        app = aws("amplify", "create-app", "--name", STACK, "--platform", "WEB", "--custom-rules", f"file://{rule}")["app"]
    if not aws("amplify", "get-branch", "--app-id", app["appId"], "--branch-name", BRANCH, quiet=True):
        aws("amplify", "create-branch", "--app-id", app["appId"], "--branch-name", BRANCH, "--stage", "PRODUCTION")
    return app["appId"], f"https://{BRANCH}.{app['defaultDomain']}"


def publish_website(app_id: str, packed: Path) -> None:
    job = aws("amplify", "create-deployment", "--app-id", app_id, "--branch-name", BRANCH)
    request = urllib.request.Request(job["zipUploadUrl"], data=packed.read_bytes(), method="PUT", headers={"Content-Type": "application/zip"})
    with urllib.request.urlopen(request, timeout=300):
        pass
    aws("amplify", "start-deployment", "--app-id", app_id, "--branch-name", BRANCH, "--job-id", job["jobId"])
    for _ in range(100):
        state = aws("amplify", "get-job", "--app-id", app_id, "--branch-name", BRANCH, "--job-id", job["jobId"])["job"]["summary"]["status"]
        if state == "SUCCEED":
            return
        if state in ("FAILED", "CANCELLED"):
            break
        time.sleep(3)
    stop("Amplify did not finish. Look at the app in the Amplify console.")


def publish_server(template: Path, bucket: str, website: str, demo: bool) -> str:
    if subprocess.run([tool("aws"), "s3api", "head-bucket", "--bucket", bucket], capture_output=True).returncode:  # not there yet
        region = os.environ["AWS_REGION"]
        where = [] if region == "us-east-1" else ["--create-bucket-configuration", f"LocationConstraint={region}"]
        aws("s3api", "create-bucket", "--bucket", bucket, *where)
        aws("s3api", "put-public-access-block", "--bucket", bucket, "--public-access-block-configuration",
            "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true")
    ready = OUT / "packaged.yaml"
    for step in (["package", "--template-file", str(template), "--s3-bucket", bucket, "--output-template-file", str(ready)],
                 ["deploy", "--template-file", str(ready), "--stack-name", STACK, "--capabilities", "CAPABILITY_IAM", "CAPABILITY_AUTO_EXPAND", "--no-fail-on-empty-changeset",
                  "--parameter-overrides", f"WebsiteUrl={website}", f"DemoEnabled={'true' if demo else 'false'}"]):
        if subprocess.run([tool("aws"), "cloudformation", *step]).returncode:
            stop(f"AWS refused the {step[0]} step. The reason is in the CloudFormation console, under “{STACK}”, Events.")
    outputs = aws("cloudformation", "describe-stacks", "--stack-name", STACK)["Stacks"][0]["Outputs"]
    return next(o["OutputValue"] for o in outputs if o["OutputKey"] == "ApiUrl")


def main() -> None:
    global STACK, BRANCH
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument("--profile", help="the AWS CLI profile to use")
    ask.add_argument("--region", default="ap-south-1", help="where it runs (default: Mumbai)")
    ask.add_argument("--name", default="vivahsthan", help="name of the stack and the website")
    ask.add_argument("--demo", action="store_true", help="let visitors open a sample wedding without an account")
    ask.add_argument("--check", action="store_true", help="build everything, upload nothing")
    ask.add_argument("--yes", action="store_true", help="do not ask before using the account")
    a = ask.parse_args()
    STACK, BRANCH = a.name, "main"
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)  # type: ignore[union-attr]
    os.environ.update(AWS_REGION=a.region, AWS_DEFAULT_REGION=a.region, AWS_PAGER="")
    if a.profile:
        os.environ["AWS_PROFILE"] = a.profile
    if not a.check:
        me = aws("sts", "get-caller-identity")
        print(f"AWS account {me['Account']}, region {a.region}. This creates or updates “{STACK}” there.")
        if not a.yes and input("Is this the right account? Type yes: ").strip().lower() != "yes":
            stop("nothing was changed.")
    print("1. Building the server")
    template = build_server()
    if a.check:
        print("2. Building the website")
        build_website("https://example.execute-api.ap-south-1.amazonaws.com")
        return print("\nEverything can be built. Nothing was uploaded.")
    print("2. Preparing the website address")
    app_id, website = website_app()
    print(f"   {website}\n3. Putting the server online. The first time takes a few minutes.")
    api = publish_server(template, f"{STACK}-deploy-{me['Account']}-{a.region}", website, a.demo)
    print("4. Building and publishing the website")
    publish_website(app_id, build_website(api))
    with urllib.request.urlopen(f"{api}/api/health", timeout=60) as answer:
        print(f"5. The server answers: {answer.read().decode()}")
    print(f"\nOnline: {website}")


if __name__ == "__main__":
    main()
