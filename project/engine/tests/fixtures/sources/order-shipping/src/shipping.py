"""発送の依頼。毎晩 config.SHIPPING_HOUR 時に起動する。"""
from lib import database, files


def send_daily_file():
    # 夜はデータベースが空いているので、まとめて処理する
    orders = database.find(status="paid", sent=False)
    files.upload("warehouse/orders.csv", orders)
    for order in orders:
        for item in order["items"]:
            database.decrease_stock(item["id"], item["count"])
        database.mark_sent(order)
