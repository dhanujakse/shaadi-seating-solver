"""One small key-value interface with two implementations.

Both store rows as (pk, sk) -> JSON. DynamoDB is used on AWS, SQLite on your own computer,
so the rest of the app is identical in both places.
"""
from __future__ import annotations

import json
import random
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

ABSENT = "__absent__"  # "this row must not exist yet"


class Conflict(Exception):
    """Somebody else changed the row first, or it already exists."""


@dataclass
class Row:
    pk: str
    sk: str
    data: Dict[str, Any]
    rev: Optional[str] = None      # changes on every write; used to detect lost updates
    index: Optional[str] = None    # lets a row be listed from a second angle (GSI1)
    index_sort: str = ""
    ttl: Optional[int] = None      # epoch seconds; DynamoDB removes the row after this


@dataclass
class Write:
    row: Row
    expect: Optional[str] = None   # None = always write, ABSENT = only create, else the rev we read
    delete: bool = False


class LocalTable:
    name = "local"

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS items (pk TEXT, sk TEXT, d TEXT, rev TEXT, g1 TEXT, g2 TEXT, ttl INTEGER, PRIMARY KEY (pk, sk))"
        )
        self._db.execute("CREATE INDEX IF NOT EXISTS items_g1 ON items (g1, g2)")

    @staticmethod
    def _row(r: Tuple) -> Row:
        return Row(pk=r[0], sk=r[1], data=json.loads(r[2]), rev=r[3], index=r[4], index_sort=r[5] or "", ttl=r[6])

    def get(self, pk: str, sk: str) -> Optional[Row]:
        with self._lock:
            r = self._db.execute("SELECT * FROM items WHERE pk=? AND sk=?", (pk, sk)).fetchone()
        return self._row(r) if r else None

    def query(self, pk: str, prefix: str = "", newest_first: bool = False, limit: Optional[int] = None) -> List[Row]:
        sql = "SELECT * FROM items WHERE pk=? AND sk>=? AND sk<? ORDER BY sk " + ("DESC" if newest_first else "ASC")
        if limit:
            sql += f" LIMIT {int(limit)}"
        with self._lock:
            rows = self._db.execute(sql, (pk, prefix, prefix + "\U0010ffff")).fetchall()
        return [self._row(r) for r in rows]

    def query_index(self, index: str) -> List[Row]:
        with self._lock:
            rows = self._db.execute("SELECT * FROM items WHERE g1=? ORDER BY g2", (index,)).fetchall()
        return [self._row(r) for r in rows]

    def write(self, writes: Iterable[Write]) -> None:
        """All writes happen, or none do."""
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                for w in writes:
                    if w.expect is not None:
                        cur = self._db.execute("SELECT rev FROM items WHERE pk=? AND sk=?", (w.row.pk, w.row.sk)).fetchone()
                        if (cur is not None) if w.expect == ABSENT else (cur is None or cur[0] != w.expect):
                            raise Conflict(f"{w.row.pk}/{w.row.sk}")
                    if w.delete:
                        self._db.execute("DELETE FROM items WHERE pk=? AND sk=?", (w.row.pk, w.row.sk))
                    else:
                        self._db.execute(
                            "INSERT OR REPLACE INTO items VALUES (?,?,?,?,?,?,?)",
                            (w.row.pk, w.row.sk, json.dumps(w.row.data), uuid.uuid4().hex, w.row.index, w.row.index_sort, w.row.ttl),
                        )
                self._db.execute("COMMIT")
            except BaseException:
                self._db.execute("ROLLBACK")
                raise

    def put_many(self, rows: List[Row]) -> None:
        self.write([Write(r) for r in rows])

    def delete_many(self, keys: List[Tuple[str, str]]) -> None:
        self.write([Write(Row(pk, sk, {}), delete=True) for pk, sk in keys])


class DynamoTable:
    name = "dynamodb"

    def __init__(self, table_name: str) -> None:
        import boto3

        self._table = boto3.resource("dynamodb").Table(table_name)

    @staticmethod
    def _item(r: Row) -> Dict[str, Any]:
        item: Dict[str, Any] = {"pk": r.pk, "sk": r.sk, "d": json.dumps(r.data), "rev": uuid.uuid4().hex}
        if r.index:
            item.update(g1=r.index, g2=r.index_sort)
        if r.ttl:
            item["ttl"] = r.ttl
        return item

    @staticmethod
    def _row(i: Dict[str, Any]) -> Row:
        ttl = i.get("ttl")
        return Row(i["pk"], i["sk"], json.loads(i["d"]), i["rev"], i.get("g1"), i.get("g2", ""), int(ttl) if ttl else None)

    def get(self, pk: str, sk: str) -> Optional[Row]:
        item = self._table.get_item(Key={"pk": pk, "sk": sk}, ConsistentRead=True).get("Item")
        return self._row(item) if item else None

    def _query_all(self, limit: Optional[int], **kw: Any) -> List[Row]:
        out: List[Row] = []
        while True:  # DynamoDB returns at most 1 MB per page
            resp = self._table.query(**kw)
            out += [self._row(i) for i in resp.get("Items", [])]
            if "LastEvaluatedKey" not in resp or (limit and len(out) >= limit):
                return out[:limit] if limit else out
            kw["ExclusiveStartKey"] = resp["LastEvaluatedKey"]

    def query(self, pk: str, prefix: str = "", newest_first: bool = False, limit: Optional[int] = None) -> List[Row]:
        from boto3.dynamodb.conditions import Key

        cond = Key("pk").eq(pk)
        if prefix:
            cond = cond & Key("sk").begins_with(prefix)
        kw: Dict[str, Any] = dict(KeyConditionExpression=cond, ConsistentRead=True, ScanIndexForward=not newest_first)
        if limit:
            kw["Limit"] = limit
        return self._query_all(limit, **kw)

    def query_index(self, index: str) -> List[Row]:
        from boto3.dynamodb.conditions import Key

        return self._query_all(None, IndexName="gsi1", KeyConditionExpression=Key("g1").eq(index))

    def write(self, writes: Iterable[Write]) -> None:
        from botocore.exceptions import ClientError

        ops = []
        for w in writes:
            cond: Dict[str, Any] = {}
            if w.expect == ABSENT:
                cond = {"ConditionExpression": "attribute_not_exists(pk)"}
            elif w.expect is not None:
                cond = {"ConditionExpression": "rev = :r", "ExpressionAttributeValues": {":r": w.expect}}
            base = {"TableName": self._table.name, **cond}
            if w.delete:
                ops.append({"Delete": {**base, "Key": {"pk": w.row.pk, "sk": w.row.sk}}})
            else:
                ops.append({"Put": {**base, "Item": self._item(w.row)}})
        if not ops:
            return
        try:
            self._table.meta.client.transact_write_items(TransactItems=ops)
        except ClientError as err:
            reasons = {r.get("Code") for r in err.response.get("CancellationReasons", [])}
            if reasons & {"ConditionalCheckFailed", "TransactionConflict"}:
                raise Conflict(str(reasons)) from err
            raise

    def put_many(self, rows: List[Row]) -> None:
        with self._table.batch_writer() as batch:  # batches of 25, retries unprocessed rows
            for r in rows:
                batch.put_item(Item=self._item(r))

    def delete_many(self, keys: List[Tuple[str, str]]) -> None:
        with self._table.batch_writer() as batch:
            for pk, sk in keys:
                batch.delete_item(Key={"pk": pk, "sk": sk})


def change(table: Any, pk: str, sk: str, edit: Callable[[Dict[str, Any]], Optional[Dict[str, Any]]]) -> Optional[Dict[str, Any]]:
    """Read, edit, write back. If somebody else wrote in between, start again from their version."""
    for attempt in range(10):
        row = table.get(pk, sk)
        if row is None:
            return None
        new = edit(row.data)
        if new is None:
            return row.data
        row.data = new
        try:
            table.write([Write(row, expect=row.rev)])
            return new
        except Conflict:
            time.sleep(random.uniform(0, 0.02 * (attempt + 1)))
    raise Conflict(f"{pk}/{sk} is being changed by too many people at once")
