"""Stream an isolated PostgreSQL snapshot into a new, private staging file."""
import json
import os
from pathlib import Path
import subprocess
import sys
from decimal import Decimal

COLUMNS = json.loads(Path(__file__).with_name("columns.json").read_text())
ORDER = ("auth_identities profiles stores store_members suppliers product_categories products "
         "customers import_orders import_order_items sales_orders sales_order_items payments "
         "expenses stock_movements audit_logs").split()


def convert(value, kind):
    if value is None:
        return None
    if kind == "boolean":
        return {"true": 1, "false": 0}[value]
    if kind.startswith("numeric"):
        scale = int(kind.split(",")[1][:-1])
        scaled = Decimal(value).scaleb(scale)
        if scaled != scaled.to_integral_value():
            raise ValueError("Unexpected precision")
        return int(scaled)
    if kind == "integer":
        return int(value)
    # Keep bigint strings until D1 applies INTEGER affinity, avoiding JS Number.
    return value


def snapshot():
    yield "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"
    yield "SET LOCAL TIME ZONE 'UTC';"
    for table in ORDER:
        source = "auth.users" if table == "auth_identities" else "public." + table
        fields = []
        for name, kind in COLUMNS[table].items():
            if kind == "timestamp with time zone":
                fields.append(f"""to_char({name}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')""")
            else:
                fields.append(f"{name}::text")
        yield f"SELECT json_build_array('{table}',{','.join(fields)}) FROM {source};"
    yield "COMMIT;"


def export(path):
    query = "\n".join(snapshot())
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as out:
        with subprocess.Popen(["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", query],
                              stdout=subprocess.PIPE, text=True) as proc:
            for line in proc.stdout:
                table, *values = json.loads(line)
                row = [convert(v, k) for v, k in zip(values, COLUMNS[table].values(), strict=True)]
                print(json.dumps([table, row], ensure_ascii=False), file=out)
            if proc.wait():
                raise RuntimeError("Snapshot failed. Do not import partial output.")
        print(json.dumps(["complete", ORDER]), file=out)


if __name__ == "__main__":
    export(sys.argv[1])
