"""注文の受付。"""
import config
from lib import http, numbers, queue


def accept(order):
    order["number"] = numbers.next_number()
    queue.put(config.QUEUE_NAME, order)
    return {"number": order["number"], "status": "accepted"}


def serve():
    http.listen("/orders", accept)
