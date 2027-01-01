"""Lists the robots the robot_descriptions index has as plain URDF: where the file is, who made it, its licence.

    python3 library/index.py <folder of a robot_descriptions checkout> > index.json

Only reads the index as text. None of its code is run.
"""
import ast
import json
import os
import sys

folder = os.path.join(sys.argv[1], "robot_descriptions")


def read(name):
    with open(os.path.join(folder, name + ".py"), encoding="utf-8") as f:
        return ast.parse(f.read())


def plain(node):
    """The value of a literal, or of a name like Format.URDF as its last word. None for anything else."""
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, (ast.Set, ast.List, ast.Tuple)):
        return [plain(e) for e in node.elts]
    try:
        return ast.literal_eval(node)
    except ValueError:
        return None


def entries(module, table):
    """The records in `table = {"name": Record(key=value, ...), ...}`."""
    for node in ast.walk(read(module)):
        target = node.target if isinstance(node, ast.AnnAssign) else node.targets[0] if isinstance(node, ast.Assign) else None
        if getattr(target, "id", None) == table and isinstance(node.value, ast.Dict):
            return {plain(k): {a.arg: plain(a.value) for a in v.keywords} for k, v in zip(node.value.keys, node.value.values)}
    raise SystemExit(f"The index has changed: no {table} in {module}.py")


def urdf_of(name):
    """The repository and path written in a robot's own file, if its URDF is a file that is simply there."""
    known, repo = {}, None
    for node in read(name).body:
        if not isinstance(node, (ast.Assign, ast.AnnAssign)):
            continue
        target, value = getattr(node, "target", None) or node.targets[0], node.value
        if not isinstance(value, ast.Call):
            continue
        called = getattr(value.func, "attr", None) or getattr(value.func, "id", "")
        if called.endswith("clone_to_cache") and value.args:
            repo = plain(value.args[0])
            known[target.id] = ""
        elif called == "join":
            parts = [known.get(a.id) if isinstance(a, ast.Name) else plain(a) for a in value.args]
            if None not in parts:
                known[target.id] = os.path.join(*parts)
    return repo, known.get("URDF_PATH")


robots, skipped = [], []
repositories = entries("_repositories", "REPOSITORIES")
for name, about in sorted(entries("_descriptions", "DESCRIPTIONS").items()):
    if "URDF" not in (about.get("formats") or []):
        continue
    repo, urdf = urdf_of(name)
    source = repositories.get(repo) or {}
    if not urdf or not source.get("url") or not source.get("commit"):
        skipped.append(name)
        continue
    robots.append({
        "id": name.removesuffix("_description"), "title": about.get("robot"), "maker": about.get("maker"), "tags": sorted(about.get("tags") or []),
        "licence": about.get("license_spdx"), "terms": about.get("license_file"), "url": source["url"].removesuffix(".git"), "commit": source["commit"], "urdf": os.path.normpath(urdf),
    })
json.dump({"robots": robots, "skipped": skipped}, sys.stdout, indent=1)
