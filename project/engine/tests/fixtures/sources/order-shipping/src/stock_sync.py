"""在庫の差し引き。注文を受けたときに、その場で在庫を減らす。"""
from lib import database


class SoldOut(Exception):
    pass


def reserve(order):
    for item in order["items"]:
        if database.stock_of(item["id"]) < item["count"]:
            raise SoldOut(item["id"])
        database.decrease_stock(item["id"], item["count"])


def cancel(order):
    for item in order["items"]:
        database.increase_stock(item["id"], item["count"])
